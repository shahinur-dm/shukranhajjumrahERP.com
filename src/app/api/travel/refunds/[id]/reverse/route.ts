import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { getTravelAccountingConfig, reverseTravelJournal } from "@/lib/travel/accounting";
import { reverseCommissionAccrualsForInvoice, syncCommissionsForInvoice } from "@/lib/travel/commission-service";
import { calcBillStatus, calcInvoiceAmounts, roundMoney } from "@/lib/travel/money";
import { postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import {
  applyShareAllocations,
  assertShareTotalsMatchParent,
  resolveShareAllocations,
  type RequestedShareAllocation,
  type ShareLike,
} from "@/lib/travel/passenger-shares";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { JournalEntry } from "@/models";
import { AgentLedgerEntry, TravelInvoice, TravelRefund, VendorBill } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

/** Reverse a recorded customer/vendor payment refund with audited wallet and GL reversal. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const reason = String(body.reason || "Refund reversed by authorized user").trim();
  const config = await getTravelAccountingConfig();
  if (!config) {
    return NextResponse.json({ error: "accounting_not_configured", message: "Approve the travel account mapping before reversing refunds." }, { status: 503 });
  }
  const existing = await TravelRefund.findById(id).lean();
  if (!existing) return NextResponse.json({ error: "refund_not_found" }, { status: 404 });
  if (existing.status === "reversed") {
    return NextResponse.json({ data: { refund: existing }, deduplicated: true });
  }

  try {
    let commissionSyncInvoiceId: string | null = null;
    const result = await runInTransaction(async (txSession) => {
      const refund = await TravelRefund.findById(id).session(txSession || null);
      if (!refund) throw new Error("refund_not_found");
      if (refund.status === "reversed") throw new Error("refund_already_reversed");
      const amount = roundMoney(refund.amount || 0);
      let invoice: Record<string, unknown> | null = null;
      let vendorBill: Record<string, unknown> | null = null;
      let referenceNo = "";

      if (refund.refundType === "customer_refund") {
        if (!refund.invoiceId) throw new Error("invoice_not_linked");
        const inv = await TravelInvoice.findOne({ _id: refund.invoiceId, isVoided: false }).session(txSession || null);
        if (!inv) throw new Error("invoice_not_found");
        if (amount > roundMoney(inv.outstandingAmount) + 0.005) throw new Error("refund_reversal_exceeds_outstanding");
        const next = calcInvoiceAmounts({
          subtotal: Number(inv.subtotal || 0),
          discount: Number(inv.discount || 0),
          tax: Number(inv.tax || 0),
          paidAmount: roundMoney(Number(inv.paidAmount || 0) + amount),
        });
        const rawInvShares = Array.isArray(inv.passengerShares) ? inv.passengerShares as unknown as Array<ShareLike & { toObject?: () => ShareLike }> : [];
        const invShares = rawInvShares.map((share) => (typeof share.toObject === "function" ? share.toObject() : { ...share }));
        if (invShares.length) {
          const requested = Array.isArray(refund.passengerAllocations) && refund.passengerAllocations.length
            ? (refund.passengerAllocations as unknown as RequestedShareAllocation[])
            : undefined;
          const resolvedRestore = resolveShareAllocations(invShares, amount, "payment", requested);
          const updatedShares = applyShareAllocations(
            invShares.map((share) => ({ ...share })) as ShareLike[],
            resolvedRestore.allocations,
            "payment",
          );
          assertShareTotalsMatchParent(
            {
              subtotal: next.subtotal,
              discount: next.discount,
              tax: next.tax,
              totalAmount: next.totalAmount,
              paidAmount: next.paidAmount,
              outstandingAmount: next.outstandingAmount,
            },
            updatedShares,
          );
          inv.passengerShares = updatedShares as never;
        }
        inv.paidAmount = next.paidAmount;
        inv.outstandingAmount = next.outstandingAmount;
        inv.paymentStatus = next.paymentStatus;
        await inv.save(txSession ? { session: txSession } : undefined);
        if (next.outstandingAmount > 0.005) {
          await reverseCommissionAccrualsForInvoice({
            invoiceId: String(inv._id),
            reason: `Refund ${refund.refundNo} reversal left the invoice unsettled`,
            actorId: session.id,
            actorName: session.name,
            session: txSession,
          });
        } else {
          commissionSyncInvoiceId = String(inv._id);
        }
        invoice = { _id: inv._id, invoiceNo: inv.invoiceNo, ...next };
        referenceNo = String(inv.invoiceNo || "");
        await AgentLedgerEntry.updateMany(
          { invoiceId: inv._id, entryType: "refund", referenceNo: refund.refundNo, isReversed: { $ne: true } },
          { $set: { isReversed: true, reversedAt: new Date(), reversedBy: session.id } },
          txSession ? { session: txSession } : undefined,
        );
      } else if (refund.refundType === "vendor_refund") {
        if (!refund.vendorBillId) throw new Error("vendor_bill_not_linked");
        const bill = await VendorBill.findOne({ _id: refund.vendorBillId, isVoided: false }).session(txSession || null);
        if (!bill) throw new Error("bill_not_found");
        if (amount > roundMoney(bill.outstandingAmount) + 0.005) throw new Error("refund_reversal_exceeds_outstanding");
        const next = calcBillStatus(Number(bill.totalCost || 0), roundMoney(Number(bill.paidAmount || 0) + amount));
        bill.paidAmount = next.paidAmount;
        bill.outstandingAmount = next.outstandingAmount;
        bill.status = next.status;
        await bill.save(txSession ? { session: txSession } : undefined);
        vendorBill = { _id: bill._id, billNo: bill.billNo, ...next };
        referenceNo = String(bill.billNo || "");
      } else {
        throw new Error("invalid_refund_type");
      }

      const wallet = await resolvePaymentAccount({
        method: normalizeTravelPaymentMethod(refund.method),
        bankAccountId: normalizeTravelPaymentMethod(refund.method) !== "cash" ? String(refund.bankAccountId || "") : undefined,
        session: txSession,
      });
      await postAccountMovement({
        account: wallet,
        direction: refund.refundType === "customer_refund" ? "in" : "out",
        amount,
        sourceType: "payment_reversal",
        sourceId: refund._id,
        sourceNo: `${refund.refundNo}-REV`,
        referenceType: "refund",
        referenceId: refund.invoiceId || refund.vendorBillId,
        referenceNo,
        transactionRef: refund.transactionRef || "",
        entryDate: new Date(),
        note: `Reversal of refund ${refund.refundNo}: ${reason}`,
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      const journal = await JournalEntry.findOne({ postingKey: `travel_refund:${String(refund._id)}:refund` }).session(txSession || null).lean();
      if (!journal) throw new Error("refund_journal_not_found");
      await reverseTravelJournal({
        journal: journal as Record<string, unknown>,
        reason: `Refund ${refund.refundNo} reversal: ${reason}`,
        actorId: session.id,
        actorName: session.name,
        session: txSession,
        optional: false,
      });

      refund.status = "reversed";
      refund.reversedAt = new Date();
      refund.reversedBy = session.id as never;
      refund.reversalReason = reason;
      await refund.save(txSession ? { session: txSession } : undefined);

      await recordTravelAudit({
        module: "refunds",
        entityType: "TravelRefund",
        entityId: String(refund._id),
        action: "reverse",
        summary: `Reversed ${refund.refundType} ${refund.refundNo} (${amount} BDT)`,
        meta: { refundNo: refund.refundNo, refundType: refund.refundType, amount, reason },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      return { refund: refund.toObject(), invoice, vendorBill };
    });
    if (commissionSyncInvoiceId) {
      try {
        await syncCommissionsForInvoice(commissionSyncInvoiceId);
      } catch (syncErr) {
        console.error("refund reversal commission sync failed", syncErr);
      }
    }
    return NextResponse.json({ data: result });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
