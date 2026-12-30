import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import {
  editTravelInvoiceAtomic,
  getInvoiceEditState,
  recordTravelPaymentAtomic,
  recordTravelPaymentOperationAtomic,
} from "@/lib/travel/invoice-service";
import { syncCommissionsForInvoice } from "@/lib/travel/commission-service";
import { reverseTravelJournal } from "@/lib/travel/accounting";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import { roundMoney } from "@/lib/travel/money";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { accessAllows, resolveUserAccess } from "@/lib/access/server";
import { JournalEntry } from "@/models";
import {
  AgentLedgerEntry,
  TravelCreditNote,
  TravelCompletionRecord,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  TravelRefund,
  TravelSettlementDocument,
  VendorBill,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:invoices.view");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const invoice = await TravelInvoice.findById(id)
    .populate("passengerId", "fullName passportNumber paxCode mobile address nationality")
    .populate("agentId", "name agentCode agentType phone")
    .populate("purposeId", "code name nameBn")
    .populate("umrahGroupId", "groupCode groupName travelMonth")
    .lean();
  if (!invoice) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const [payments, vendorBills, agentReceipts, creditNotes, refunds, completionRecord, settlements] = await Promise.all([
    TravelPayment.find({ invoiceId: id, isReversed: false }).sort({ paymentDate: -1 }).lean(),
    VendorBill.find({ invoiceId: id, isVoided: false })
      .populate("vendorId", "name category advanceBalance")
      .lean(),
    TravelReceipt.find({ status: "posted", "allocations.invoiceId": id })
      .populate("agentId", "name agentCode")
      .lean(),
    TravelCreditNote.find({ invoiceId: id, creditType: "customer" })
      .sort({ issueDate: -1, createdAt: -1 })
      .lean(),
    TravelRefund.find({ invoiceId: id, refundType: "customer_refund" })
      .sort({ refundDate: -1, createdAt: -1 })
      .lean(),
    TravelCompletionRecord.findOne({ invoiceId: id }).lean(),
    TravelSettlementDocument.find({ sourceInvoiceIds: id })
      .select("settlementNo settlementType partyName approvalStatus totalBilled totalPaid outstandingBalance closingBalance createdAt")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const now = new Date();
  const due = (invoice as { dueDate?: Date }).dueDate
    ? new Date((invoice as { dueDate: Date }).dueDate)
    : null;
  const isOverdue = Boolean(
    due && Number((invoice as { outstandingAmount?: number }).outstandingAmount || 0) > 0 && due.getTime() < now.getTime(),
  );

  const agentReceiptAllocations = agentReceipts.flatMap((receipt) =>
    ((receipt.allocations as Array<{
      invoiceId?: unknown;
      amount?: number;
      source?: string;
      appliedAt?: Date | string;
    }>) || [])
      .filter((alloc) => String(alloc.invoiceId) === id)
      .map((alloc) => ({
        _id: `${String(receipt._id)}-${alloc.source || "receipt"}`,
        receiptId: receipt._id,
        receiptNo: receipt.receiptNo,
        amount: alloc.amount,
        method: receipt.method,
        bankName: receipt.bankName,
        transactionRef: receipt.transactionRef,
        paymentDate: alloc.source === "advance" && alloc.appliedAt ? alloc.appliedAt : receipt.paymentDate,
        payerName: receipt.agentId && typeof receipt.agentId === "object" ? (receipt.agentId as { name?: string }).name || "" : "",
        source: alloc.source === "advance" ? "agent_advance_application" : "agent_receipt",
      })),
  );

  const editState = await getInvoiceEditState(id);
  const canEdit =
    hasTravelPermission(session.role, "travel:invoices.create") ||
    hasTravelPermission(session.role, "travel:finance.manage");
  const canRecordPayment = hasTravelPermission(session.role, "travel:payments.record");
  const canApplyDiscount = hasTravelPermission(session.role, "travel:finance.manage");
  const canApprove = hasTravelPermission(session.role, "travel:finance.manage");

  return NextResponse.json({
    data: {
      ...invoice,
      approvalStatus: (invoice as { approvalStatus?: string }).approvalStatus || "approved",
      isOverdue,
      payments,
      vendorBills,
      agentReceipts,
      agentReceiptAllocations,
      creditNotes,
      refunds,
      completionRecord,
      settlements,
      editState,
      permissions: { canEdit, canRecordPayment, canApplyDiscount, canApprove },
    },
  });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:invoices.create");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  try {
    const res = await editTravelInvoiceAtomic({
      invoiceId: id,
      subtotal: body.subtotal !== undefined ? Number(body.subtotal) : undefined,
      discount: body.discount !== undefined ? Number(body.discount) : undefined,
      tax: body.tax !== undefined ? Number(body.tax) : undefined,
      dueDate: body.dueDate !== undefined ? (body.dueDate ? String(body.dueDate) : null) : undefined,
      notes: body.notes !== undefined ? String(body.notes) : undefined,
      serviceDetails:
        body.serviceDetails && typeof body.serviceDetails === "object"
          ? (body.serviceDetails as Record<string, unknown>)
          : undefined,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: res.invoice, isDraftEligible: res.isDraftEligible });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    if (code.startsWith("purpose_field_validation:")) {
      return NextResponse.json(
        { error: "purpose_field_validation", message: code.slice("purpose_field_validation:".length) },
        { status: 400 },
      );
    }
    const status =
      code === "invoice_not_found"
        ? 404
        : code === "posted_invoice_monetary_locked" || code.startsWith("accounting_period_locked:")
          ? 409
          : 400;
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:payments.record");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  try {
    const hasLines = Array.isArray(body.payments);
    if (body.discount !== undefined && body.discount !== null) {
      const rawDiscount = Number(body.discount?.value ?? 0);
      if (!Number.isFinite(rawDiscount) || rawDiscount <= 0 || (body.discount?.type === "percent" && rawDiscount > 100)) {
        return NextResponse.json(
          { error: "invalid_discount", message: paymentErrorMessage("invalid_discount") },
          { status: 400 },
        );
      }
    }
    const discountReq =
      body.discount && Number(body.discount?.value || 0) > 0
        ? {
            type: body.discount.type === "percent" ? ("percent" as const) : ("fixed" as const),
            value: Number(body.discount.value),
            reason: String(body.discount.reason || "").trim(),
          }
        : null;

    if (hasLines || discountReq) {
      // Authoritative Power Separator action checks (in addition to the
      // legacy travel role helpers below).
      const access = await resolveUserAccess(session.id);
      if (!access) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
      if (hasLines && !accessAllows(access, ["invoices"], "receive_payment")) {
        return NextResponse.json(
          { error: "payment_forbidden", message: "Your role is not allowed to receive payments." },
          { status: 403 },
        );
      }
      if (discountReq && !accessAllows(access, ["invoices"], "approve_discount")) {
        return NextResponse.json(
          { error: "discount_forbidden", message: "Your role is not allowed to approve discounts." },
          { status: 403 },
        );
      }
      if (discountReq && !hasTravelPermission(session.role, "travel:finance.manage")) {
        return NextResponse.json(
          { error: "discount_forbidden", message: "You are not authorized to apply discounts." },
          { status: 403 },
        );
      }
      if (discountReq && !discountReq.reason) {
        return NextResponse.json(
          { error: "discount_reason_required", message: "A reason is required for a manual discount." },
          { status: 400 },
        );
      }
      const result = await recordTravelPaymentOperationAtomic({
        invoiceId: id,
        payments: hasLines ? body.payments : [],
        discount: discountReq,
        paymentDate: body.paymentDate,
        note: body.note,
        payerAgentId: body.payerAgentId ? String(body.payerAgentId) : undefined,
        passengerAllocations: Array.isArray(body.passengerAllocations)
          ? body.passengerAllocations.map((allocation: Record<string, unknown>) => ({
              shareId: allocation.shareId ? String(allocation.shareId) : undefined,
              passengerId: allocation.passengerId ? String(allocation.passengerId) : undefined,
              amount: Number(allocation.amount || 0),
            }))
          : undefined,
        idempotencyKey: body.idempotencyKey,
        actorId: session.id,
        actorName: session.name,
      });
      let commissionSync: unknown = null;
      try {
        commissionSync = await syncCommissionsForInvoice(id);
      } catch (syncErr) {
        commissionSync = { error: syncErr instanceof Error ? syncErr.message : "commission_sync_failed" };
      }
      return NextResponse.json({ data: { ...result, commissionSync } }, { status: result.deduplicated ? 200 : 201 });
    }

    const paymentMethod = normalizeTravelPaymentMethod(body.method);
    const result = await recordTravelPaymentAtomic({
      invoiceId: id,
      amount: Number(body.amount || 0),
      method: paymentMethod,
      bankAccountId: paymentMethod !== "cash" ? String(body.bankAccountId || "") : undefined,
      bankName: body.bankName,
      bankAccount: body.bankAccount,
      transactionRef: body.transactionRef,
      paymentDate: body.paymentDate,
      note: body.note,
      payerAgentId: body.payerAgentId ? String(body.payerAgentId) : undefined,
      passengerAllocations: Array.isArray(body.passengerAllocations)
        ? body.passengerAllocations.map((allocation: Record<string, unknown>) => ({
            shareId: allocation.shareId ? String(allocation.shareId) : undefined,
            passengerId: allocation.passengerId ? String(allocation.passengerId) : undefined,
            amount: Number(allocation.amount || 0),
          }))
        : undefined,
      idempotencyKey: body.idempotencyKey,
      actorId: session.id,
      actorName: session.name,
    });
    let commissionSync: unknown = null;
    try {
      commissionSync = await syncCommissionsForInvoice(id);
    } catch (syncErr) {
      commissionSync = { error: syncErr instanceof Error ? syncErr.message : "commission_sync_failed" };
    }
    return NextResponse.json({ data: { ...result, commissionSync } }, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const reason = req.nextUrl.searchParams.get("reason") || "Voided by authorized user";

  const invoice = await TravelInvoice.findById(id);
  if (!invoice || invoice.isVoided) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (invoice.paidAmount > 0) {
    return NextResponse.json(
      { error: "has_payments", message: "Cannot void invoice with recorded payments. Record a refund instead." },
      { status: 409 },
    );
  }
  const activeCreditNotes = await TravelCreditNote.exists({
    invoiceId: id,
    creditType: "customer",
    approvalStatus: "approved",
  });
  if (activeCreditNotes) {
    return NextResponse.json(
      { error: "credit_notes_exist", message: "Reverse the approved credit notes before voiding this invoice." },
      { status: 409 },
    );
  }

  await runInTransaction(async (txSession) => {
    invoice.isVoided = true;
    invoice.voidReason = reason;
    await invoice.save(txSession ? { session: txSession } : undefined);

    const invoiceShares = Array.isArray(invoice.passengerShares) ? invoice.passengerShares as unknown as Array<{ _id?: unknown; passengerId?: unknown; passengerName?: string; totalAmount?: number }> : [];
    if (invoiceShares.length) {
      const voidEntries = invoiceShares
        .filter((share) => Number(share.totalAmount || 0) > 0)
        .map((share) => ({
          agentId: invoice.agentId || undefined,
          clientType: invoice.clientType,
          passengerId: share.passengerId,
          invoiceId: invoice._id,
          entryType: "adjustment",
          debit: 0,
          credit: roundMoney(Number(share.totalAmount || 0)),
          referenceNo: invoice.invoiceNo,
          note: `Invoice voided: ${reason} (${String(share.passengerName || "passenger share")})`,
          idempotencyKey: `void-${String(invoice._id)}-${String(share._id)}`,
          createdBy: session.id,
        }));
      if (voidEntries.length) {
        await AgentLedgerEntry.create(voidEntries, txSession ? { session: txSession, ordered: true } : undefined);
      }
    } else {
      await AgentLedgerEntry.create(
        [
          {
            agentId: invoice.agentId || undefined,
            clientType: invoice.clientType,
            passengerId: invoice.passengerId,
            invoiceId: invoice._id,
            entryType: "adjustment",
            debit: 0,
            credit: invoice.totalAmount,
            referenceNo: invoice.invoiceNo,
            note: `Invoice voided: ${reason}`,
            createdBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );
    }

    // Reverse posted revenue/AR journals for the voided invoice (e.g. revenue and any discount).
    const invoiceJournals = await JournalEntry.find({
      sourceType: "TravelInvoice",
      sourceId: id,
      isReversal: false,
      reversedBy: null,
    }).session(txSession || null).lean();
    for (const journal of invoiceJournals) {
      await reverseTravelJournal({
        journal: journal as unknown as Record<string, unknown>,
        reason: `Invoice void ${invoice.invoiceNo}: ${reason}`,
        actorId: session.id,
        actorName: session.name,
        session: txSession,
        optional: true,
      });
    }

    await recordTravelAudit({
      module: "invoices",
      entityType: "TravelInvoice",
      entityId: id,
      action: "void",
      summary: `Voided invoice ${invoice.invoiceNo} (${reason})`,
      actorId: session.id,
      actorName: session.name,
      session: txSession,
    });
  });

  return NextResponse.json({ ok: true });
}
