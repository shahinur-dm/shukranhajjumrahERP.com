import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { recoverCommission } from "@/lib/travel/commission-service";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  try {
    const method = normalizeTravelPaymentMethod(body.method);
    const result = await recoverCommission({
      recoveryId: id,
      amount: Number(body.amount || 0),
      method,
      bankAccountId: method !== "cash" ? String(body.bankAccountId || "") : undefined,
      paymentDate: body.paymentDate ? String(body.paymentDate) : undefined,
      transactionRef: body.transactionRef ? String(body.transactionRef) : undefined,
      note: body.note ? String(body.note) : undefined,
      idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result }, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
