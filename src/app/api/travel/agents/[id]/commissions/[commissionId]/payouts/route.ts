import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import { createCommissionPayout } from "@/lib/travel/commission-service";
import { TravelCommission, TravelCommissionPayout } from "@/models/travel";

type Ctx = { params: Promise<{ id: string; commissionId: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:agents.view");
  if (error) return error;
  await connectDB();
  const { id, commissionId } = await ctx.params;
  const commission = await TravelCommission.findById(commissionId).select("agentId").lean() as { agentId?: unknown } | null;
  if (!commission) return NextResponse.json({ error: "commission_not_found" }, { status: 404 });
  if (String(commission.agentId || "") !== id) return NextResponse.json({ error: "commission_agent_mismatch" }, { status: 400 });
  const payouts = await TravelCommissionPayout.find({ commissionId }).sort({ paymentDate: -1 }).lean();
  return NextResponse.json({ data: payouts });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id, commissionId } = await ctx.params;
  const commission = await TravelCommission.findById(commissionId).select("agentId").lean() as { agentId?: unknown } | null;
  if (!commission) return NextResponse.json({ error: "commission_not_found" }, { status: 404 });
  if (String(commission.agentId || "") !== id) return NextResponse.json({ error: "commission_agent_mismatch" }, { status: 400 });
  const body = await req.json();
  try {
    const result = await createCommissionPayout({
      commissionId,
      amount: Number(body.amount || 0),
      method: normalizeTravelPaymentMethod(body.method),
      bankAccountId: body.bankAccountId ? String(body.bankAccountId) : undefined,
      paymentDate: body.paymentDate,
      transactionRef: body.transactionRef,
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
