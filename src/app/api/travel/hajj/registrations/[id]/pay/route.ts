import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelPaymentAtomic } from "@/lib/travel/invoice-service";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { HajjRegistration } from "@/models/travel";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { session, error } = await requireTravelPermission("travel:payments.record");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const reg = await HajjRegistration.findById(id).lean() as {
    _id: unknown;
    invoiceId?: unknown;
  } | null;
  if (!reg) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!reg.invoiceId) {
    return NextResponse.json({ error: "invoice_not_linked" }, { status: 400 });
  }

  try {
    const paymentMethod = normalizeTravelPaymentMethod(body.method);
    const result = await recordTravelPaymentAtomic({
      invoiceId: String(reg.invoiceId),
      amount: Number(body.amount || 0),
      method: paymentMethod,
      bankAccountId: paymentMethod !== "cash" ? String(body.bankAccountId || "") : undefined,
      bankName: body.bankName,
      bankAccount: body.bankAccount,
      transactionRef: body.transactionRef,
      paymentDate: body.paymentDate,
      note: body.note || "Hajj installment payment",
      idempotencyKey: body.idempotencyKey,
      actorId: session.id,
      actorName: session.name,
    });
    const updatedReg = await HajjRegistration.findById(id).lean();
    return NextResponse.json({ data: { ...result, registration: updatedReg } }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
