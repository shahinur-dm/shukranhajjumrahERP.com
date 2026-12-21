import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { getTravelAccountingConfig, reverseTravelJournal } from "@/lib/travel/accounting";
import { reverseCommissionAccrualsForInvoice } from "@/lib/travel/commission-service";
import { calcBillStatus, calcInvoiceAmounts, roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { JournalEntry } from "@/models";
import { AgentLedgerEntry, TravelCreditNote, TravelInvoice, VendorBill } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

/** Reverse an approved credit note with explicit audit; restores invoice/bill value and AR/AP. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const reason = String(body.reason || "Credit note reversed by authorized user").trim();
  const config = await getTravelAccountingConfig();
  if (!config) {
    return NextResponse.json({ error: "accounting_not_configured", message: "Approve the travel account mapping before reversing credit notes." }, { status: 503 });
  }
  const existing = await TravelCreditNote.findById(id).lean();
  if (!existing) return NextResponse.json({ error: "credit_note_not_found" }, { status: 404 });
  if (existing.approvalStatus === "reversed") {
    return NextResponse.json({ data: { creditNote: existing }, deduplicated: true });
  }
  if (existing.approvalStatus !== "approved") {
    return NextResponse.json({ error: "credit_note_not_approved" }, { status: 400 });
  }

  try {
    const result = await runInTransaction(async (txSession) => {
      const creditNote = await TravelCreditNote.findById(id).session(txSession || null);
      if (!creditNote) throw new Error("credit_note_not_found");
      if (creditNote.approvalStatus !== "approved") throw new Error("credit_note_not_approved");
      const amount = roundMoney(creditNote.amount || 0);
      let invoice: Record<string, unknown> | null = null;
      let vendorBill: Record<string, unknown> | null = null;

      if (creditNote.creditType === "customer") {
        if (!creditNote.invoiceId) throw new Error("invoice_not_linked");
        const inv = await TravelInvoice.findOne({ _id: creditNote.invoiceId, isVoided: false }).session(txSession || null);
        if (!inv) throw new Error("invoice_not_found");
        if (Number(inv.discount || 0) + 0.005 < amount) throw new Error("credit_note_discount_mismatch");
        const next = calcInvoiceAmounts({
          subtotal: Number(inv.subtotal || 0),
          discount: roundMoney(Number(inv.discount || 0) - amount),
          tax: Number(inv.tax || 0),
          paidAmount: Number(inv.paidAmount || 0),
        });
        inv.discount = next.discount;
        inv.totalAmount = next.totalAmount;
        inv.outstandingAmount = next.outstandingAmount;
        inv.paymentStatus = next.paymentStatus;
        await inv.save(txSession ? { session: txSession } : undefined);
        if (next.outstandingAmount > 0.005) {
          await reverseCommissionAccrualsForInvoice({
            invoiceId: String(inv._id),
            reason: `Credit note ${creditNote.creditNoteNo} reversal made the invoice unsettled`,
            actorId: session.id,
            actorName: session.name,
            session: txSession,
          });
        }
        invoice = { _id: inv._id, invoiceNo: inv.invoiceNo, ...next };

        await AgentLedgerEntry.create(
          [
            {
              agentId: inv.agentId || undefined,
              clientType: inv.clientType,
              passengerId: inv.passengerId,
              invoiceId: inv._id,
              entryType: "adjustment",
              debit: amount,
              credit: 0,
              referenceNo: creditNote.creditNoteNo,
              note: `Reversal of credit note ${creditNote.creditNoteNo}: ${reason}`,
              entryDate: new Date(),
              idempotencyKey: `credit-note-reversal-ledger:${String(creditNote._id)}`,
              createdBy: session.id,
            },
          ],
          txSession ? { session: txSession } : undefined,
        );

        const journal = await JournalEntry.findOne({ postingKey: `travel_credit_note:${String(creditNote._id)}:issue` }).session(txSession || null).lean();
        if (!journal) throw new Error("credit_note_journal_not_found");
        await reverseTravelJournal({
          journal: journal as Record<string, unknown>,
          reason: `Credit note ${creditNote.creditNoteNo} reversal: ${reason}`,
          actorId: session.id,
          actorName: session.name,
          session: txSession,
          optional: false,
        });
      } else if (creditNote.creditType === "vendor") {
        if (!creditNote.vendorBillId) throw new Error("vendor_bill_not_linked");
        const bill = await VendorBill.findOne({ _id: creditNote.vendorBillId, isVoided: false }).session(txSession || null);
        if (!bill) throw new Error("bill_not_found");
        const next = calcBillStatus(roundMoney(Number(bill.totalCost || 0) + amount), Number(bill.paidAmount || 0));
        bill.totalCost = next.totalCost;
        bill.outstandingAmount = next.outstandingAmount;
        bill.status = next.status;
        await bill.save(txSession ? { session: txSession } : undefined);
        vendorBill = { _id: bill._id, billNo: bill.billNo, ...next };

        const journal = await JournalEntry.findOne({ postingKey: `travel_vendor_credit:${String(creditNote._id)}:issue` }).session(txSession || null).lean();
        if (!journal) throw new Error("credit_note_journal_not_found");
        await reverseTravelJournal({
          journal: journal as Record<string, unknown>,
          reason: `Vendor credit note ${creditNote.creditNoteNo} reversal: ${reason}`,
          actorId: session.id,
          actorName: session.name,
          session: txSession,
          optional: false,
        });
      } else {
        throw new Error("invalid_credit_type");
      }

      creditNote.approvalStatus = "reversed";
      creditNote.reversedAt = new Date();
      creditNote.reversedBy = session.id as never;
      creditNote.reversalReason = reason;
      await creditNote.save(txSession ? { session: txSession } : undefined);

      await recordTravelAudit({
        module: "credit_notes",
        entityType: "TravelCreditNote",
        entityId: String(creditNote._id),
        action: "reverse",
        summary: `Reversed ${creditNote.creditType} credit note ${creditNote.creditNoteNo} (${amount} BDT)`,
        meta: {
          creditNoteNo: creditNote.creditNoteNo,
          creditType: creditNote.creditType,
          amount,
          reason,
          invoiceId: creditNote.invoiceId ? String(creditNote.invoiceId) : null,
          vendorBillId: creditNote.vendorBillId ? String(creditNote.vendorBillId) : null,
        },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });

      return { creditNote: creditNote.toObject(), invoice, vendorBill };
    });
    return NextResponse.json({ data: result });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
