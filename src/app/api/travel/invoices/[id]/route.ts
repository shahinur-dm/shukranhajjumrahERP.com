import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { recordTravelPaymentAtomic } from "@/lib/travel/invoice-service";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";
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
