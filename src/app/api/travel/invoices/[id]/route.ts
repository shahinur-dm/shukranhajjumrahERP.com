import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { recordTravelPaymentAtomic, recordTravelPaymentOperationAtomic } from "@/lib/travel/invoice-service";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { accessAllows, resolveUserAccess } from "@/lib/access/server";
import {
  AgentLedgerEntry,
  TravelInvoice,
  TravelPayment,
  VendorBill,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:invoices.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const invoice = await TravelInvoice.findById(id)
    .populate("passengerId", "fullName passportNumber paxCode mobile address nationality")
    .populate("agentId", "name agentCode agentType phone")
    .populate("purposeId", "code name nameBn")
    .populate("umrahGroupId", "groupCode groupName travelMonth")
    .lean();
  if (!invoice) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const [payments, vendorBills] = await Promise.all([
    TravelPayment.find({ invoiceId: id, isReversed: false }).sort({ paymentDate: -1 }).lean(),
    VendorBill.find({ invoiceId: id, isVoided: false })
      .populate("vendorId", "name category")
      .lean(),
  ]);

  const now = new Date();
  const due = (invoice as { dueDate?: Date }).dueDate
    ? new Date((invoice as { dueDate: Date }).dueDate)
    : null;
  const isOverdue = Boolean(
    due && Number((invoice as { outstandingAmount?: number }).outstandingAmount || 0) > 0 && due.getTime() < now.getTime(),
  );

  return NextResponse.json({
    data: { ...invoice, isOverdue, payments, vendorBills },
  });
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
        idempotencyKey: body.idempotencyKey,
        actorId: session.id,
        actorName: session.name,
      });
      return NextResponse.json({ data: result }, { status: result.deduplicated ? 200 : 201 });
    }

    const result = await recordTravelPaymentAtomic({
      invoiceId: id,
      amount: Number(body.amount || 0),
      method: body.method === "bank" ? "bank" : "cash",
      bankAccountId: body.method === "bank" ? String(body.bankAccountId || "") : undefined,
      bankName: body.bankName,
      bankAccount: body.bankAccount,
      transactionRef: body.transactionRef,
      paymentDate: body.paymentDate,
      note: body.note,
      payerAgentId: body.payerAgentId ? String(body.payerAgentId) : undefined,
      idempotencyKey: body.idempotencyKey,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result }, { status: result.deduplicated ? 200 : 201 });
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

  await runInTransaction(async (txSession) => {
    invoice.isVoided = true;
    invoice.voidReason = reason;
    await invoice.save(txSession ? { session: txSession } : undefined);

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
