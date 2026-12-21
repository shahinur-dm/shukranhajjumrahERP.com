import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus, calcInvoiceAmounts, roundMoney } from "@/lib/travel/money";
import {
  paymentAccountSnapshot,
  postAccountMovement,
  resolvePaymentAccount,
} from "@/lib/travel/payment-accounts";
import { getTravelAccountingConfig, postTravelJournal } from "@/lib/travel/accounting";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import {
  applyShareAllocations,
  assertShareTotalsMatchParent,
  resolveShareAllocations,
  type ShareAllocation,
  type ShareLike,
} from "@/lib/travel/passenger-shares";
import { reverseCommissionAccrualsForInvoice } from "@/lib/travel/commission-service";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  AgentLedgerEntry,
  TravelInvoice,
  TravelRefund,
  VendorBill,
} from "@/models/travel";

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();

  const rows = await TravelRefund.find()
    .populate("passengerId", "fullName paxCode")
    .populate("agentId", "name agentCode")
    .populate("vendorId", "name vendorCode")
    .populate("invoiceId", "invoiceNo")
    .populate("vendorBillId", "billNo")
    .sort({ refundDate: -1, createdAt: -1 })
    .lean();

  return NextResponse.json({ data: rows });
}

/**
 * Refund of a recorded customer payment or a recorded vendor payment.
 * Customer refund: increases invoice due (paid amount reduced) and posts Dr AR / Cr Cash/Bank.
 * Vendor refund: reduces vendor bill paid amount (increases AP) and posts Dr Cash/Bank / Cr AP.
 * Credit notes that reduce invoice value are a separate workflow and are not guessed here.
 */
export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const amount = roundMoney(body.amount || 0);
  const refundType = body.refundType === "vendor_refund" ? "vendor_refund" : "customer_refund";
  if (amount <= 0) return NextResponse.json({ error: "invalid_amount" }, { status: 400 });
  const method = normalizeTravelPaymentMethod(body.method);
  if (method !== "cash" && !String(body.bankAccountId || "").trim()) {
    return NextResponse.json({ error: "bank_account_required" }, { status: 400 });
  }
  const config = await getTravelAccountingConfig();
  if (!config) {
    return NextResponse.json({ error: "accounting_not_configured", message: "Approve the travel account mapping before recording refunds." }, { status: 503 });
  }
  if (refundType === "customer_refund" && !String(body.invoiceId || "").trim()) {
    return NextResponse.json({ error: "invoice_required", message: "Select the paid invoice being refunded." }, { status: 400 });
  }
  if (refundType === "vendor_refund" && !String(body.vendorBillId || "").trim()) {
    return NextResponse.json({ error: "vendor_bill_required", message: "Select the paid vendor bill being refunded." }, { status: 400 });
  }
  if (body.idempotencyKey) {
    const existing = await TravelRefund.findOne({ idempotencyKey: String(body.idempotencyKey) }).lean();
    if (existing) return NextResponse.json({ data: existing, deduplicated: true });
  }

  try {
    const result = await runInTransaction(async (txSession) => {
      const refundNo = await nextTravelCode("travel_refund_no", "SHU-RFD", txSession);
      const refundDate = body.refundDate ? new Date(body.refundDate) : new Date();
      if (Number.isNaN(refundDate.getTime())) throw new Error("invalid_refund_date");
      let invoice: Awaited<ReturnType<typeof TravelInvoice.findOne>> | null = null;
      let vendorBill: Awaited<ReturnType<typeof VendorBill.findOne>> | null = null;
      let invoiceNo = "";
      let billNo = "";
      let vendorId: unknown = undefined;
      let refundShareAllocations: ShareAllocation[] = [];

      if (refundType === "customer_refund") {
        invoice = await TravelInvoice.findOne({ _id: String(body.invoiceId), isVoided: false }).session(txSession || null);
        if (!invoice) throw new Error("invoice_not_found");
        if (invoice.hajjRegistrationId) throw new Error("receipt_reversal_hajj_pending_policy");
        if (amount > roundMoney(invoice.paidAmount || 0) + 0.005) throw new Error("refund_exceeds_paid");
        const nextCalc = calcInvoiceAmounts({
          subtotal: Number(invoice.subtotal || 0),
          discount: Number(invoice.discount || 0),
          tax: Number(invoice.tax || 0),
          paidAmount: roundMoney(Number(invoice.paidAmount || 0) - amount),
        });
        const rawInvoiceShares = Array.isArray(invoice.passengerShares) ? invoice.passengerShares as unknown as Array<ShareLike & { toObject?: () => ShareLike }> : [];
        const invoiceShares = rawInvoiceShares.map((share) => (typeof share.toObject === "function" ? share.toObject() : { ...share }));
        if (invoiceShares.length) {
          const resolvedRefund = resolveShareAllocations(invoiceShares, amount, "refund", body.passengerAllocations);
          refundShareAllocations = resolvedRefund.allocations;
          const updatedShares = applyShareAllocations(
            invoiceShares.map((share) => ({ ...share })) as ShareLike[],
            refundShareAllocations,
            "refund",
          );
          assertShareTotalsMatchParent(
            {
              subtotal: nextCalc.subtotal,
              discount: nextCalc.discount,
              tax: nextCalc.tax,
              totalAmount: nextCalc.totalAmount,
              paidAmount: nextCalc.paidAmount,
              outstandingAmount: nextCalc.outstandingAmount,
            },
            updatedShares,
          );
          invoice.passengerShares = updatedShares as never;
        }
        invoice.paidAmount = nextCalc.paidAmount;
        invoice.outstandingAmount = nextCalc.outstandingAmount;
        invoice.paymentStatus = nextCalc.paymentStatus;
        await invoice.save(txSession ? { session: txSession } : undefined);
        await reverseCommissionAccrualsForInvoice({
          invoiceId: String(invoice._id),
          reason: `Customer refund ${String(body.reason || "payment refund")} made the invoice unsettled`,
          actorId: session.id,
          actorName: session.name,
          session: txSession,
        });
        invoiceNo = String(invoice.invoiceNo || "");
        const refundLedgerEntries = refundShareAllocations.length
          ? refundShareAllocations.map((allocation) => ({
              agentId: invoice!.agentId || undefined,
              clientType: invoice!.clientType,
              passengerId: allocation.passengerId,
              invoiceId: invoice!._id,
              entryType: "refund",
              debit: allocation.amount,
              credit: 0,
              referenceNo: refundNo,
              note: `Payment refund: ${String(body.reason || "Customer refund")} (${allocation.passengerName || "passenger share"})`,
              entryDate: refundDate,
              idempotencyKey: `rfd-ledger-${refundNo}-${allocation.shareId}`,
              createdBy: session.id,
            }))
          : [
              {
                agentId: invoice.agentId || undefined,
                clientType: invoice.clientType,
                passengerId: invoice.passengerId,
                invoiceId: invoice._id,
                entryType: "refund",
                debit: amount,
                credit: 0,
                referenceNo: refundNo,
                note: `Payment refund: ${String(body.reason || "Customer refund")}`,
                entryDate: refundDate,
                idempotencyKey: `rfd-ledger-${refundNo}`,
                createdBy: session.id,
              },
            ];
        if (refundLedgerEntries.length) {
          await AgentLedgerEntry.create(refundLedgerEntries, txSession ? { session: txSession, ordered: true } : undefined);
        }
      } else {
        vendorBill = await VendorBill.findOne({ _id: String(body.vendorBillId), isVoided: false }).session(txSession || null);
        if (!vendorBill) throw new Error("bill_not_found");
        if (amount > roundMoney(vendorBill.paidAmount || 0) + 0.005) throw new Error("refund_exceeds_paid");
        const nextBill = calcBillStatus(Number(vendorBill.totalCost || 0), roundMoney(Number(vendorBill.paidAmount || 0) - amount));
        vendorBill.paidAmount = nextBill.paidAmount;
        vendorBill.outstandingAmount = nextBill.outstandingAmount;
        vendorBill.status = nextBill.status;
        await vendorBill.save(txSession ? { session: txSession } : undefined);
        billNo = String(vendorBill.billNo || "");
        vendorId = vendorBill.vendorId;
      }

      const wallet = await resolvePaymentAccount({
        method,
        bankAccountId: method !== "cash" ? String(body.bankAccountId || "") : undefined,
        session: txSession,
      });
      const walletSnap = method !== "cash" ? paymentAccountSnapshot(wallet) : null;
      const [created] = await TravelRefund.create(
        [
          {
            refundNo,
            refundType,
            invoiceId: invoice?._id,
            vendorBillId: vendorBill?._id,
            passengerId: invoice?.passengerId || vendorBill?.passengerId || body.passengerId || undefined,
            agentId: invoice?.agentId || body.agentId || undefined,
            vendorId,
            amount,
            method,
            ...(refundShareAllocations.length ? { passengerAllocations: refundShareAllocations } : {}),
            walletAccountId: wallet._id,
            bankAccountId: walletSnap?.bankAccountId,
            bankName: walletSnap?.bankName || "",
            bankAccount: walletSnap?.bankAccount || "",
            transactionRef: String(body.transactionRef || "").trim(),
            referenceNo: String(body.referenceNo || "").trim(),
            reason: String(body.reason || "").trim(),
            refundDate,
            idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
            createdBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );

      await postAccountMovement({
        account: wallet,
        direction: refundType === "vendor_refund" ? "in" : "out",
        amount,
        sourceType: "travel_refund",
        sourceId: created._id,
        sourceNo: refundNo,
        referenceType: "refund",
        referenceId: invoice?._id || vendorBill?._id,
        referenceNo: invoiceNo || billNo,
        transactionRef: String(body.transactionRef || "").trim(),
        entryDate: refundDate,
        note: String(body.reason || "").trim() || `${refundType} ${refundNo}`,
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      await postTravelJournal({
        postingKey: `travel_refund:${String(created._id)}:refund`,
        action: "refund",
        sourceType: "TravelRefund",
        sourceId: String(created._id),
        sourceNo: refundNo,
        entryDate: refundDate,
        memo: `${refundType === "vendor_refund" ? "Vendor" : "Customer"} refund ${refundNo}`,
        lines: refundType === "vendor_refund"
          ? [
              { walletId: String(wallet._id), debit: amount, memo: `Vendor refund ${refundNo}` },
              { role: "payable", credit: amount, memo: `Vendor bill ${billNo} refund` },
            ]
          : [
              { role: "receivable", debit: amount, memo: `Customer refund ${refundNo}` },
              { walletId: String(wallet._id), credit: amount, memo: `Refund ${refundNo}` },
            ],
        meta: {
          refundNo,
          refundType,
          invoiceId: invoice ? String(invoice._id) : null,
          invoiceNo: invoiceNo || null,
          vendorBillId: vendorBill ? String(vendorBill._id) : null,
          vendorBillNo: billNo || null,
          amount,
          method,
        },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
        optional: false,
      });

      await recordTravelAudit({
        module: "refunds",
        entityType: "TravelRefund",
        entityId: String(created._id),
        action: "create",
        summary: `Recorded ${refundType} ${refundNo} (${amount} BDT) against ${invoiceNo || billNo}`,
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      return created.toObject();
    });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (err: unknown) {
    if (body.idempotencyKey && (err as { code?: number })?.code === 11000) {
      const winner = await TravelRefund.findOne({ idempotencyKey: String(body.idempotencyKey) }).lean();
      if (winner) return NextResponse.json({ data: winner, deduplicated: true });
    }
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code }, { status: 400 });
  }
}
