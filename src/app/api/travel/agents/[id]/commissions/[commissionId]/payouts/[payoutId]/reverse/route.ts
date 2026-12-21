import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { reverseCommissionPayout } from "@/lib/travel/commission-service";
import { TravelCommission, TravelCommissionPayout } from "@/models/travel";

type Ctx = { params: Promise<{ id: string; commissionId: string; payoutId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id, commissionId, payoutId } = await ctx.params;
  const [commission, payout] = await Promise.all([
    TravelCommission.findById(commissionId).select("agentId").lean() as Promise<{ agentId?: unknown } | null>,
    TravelCommissionPayout.findById(payoutId).select("agentId commissionId status").lean() as Promise<{ agentId?: unknown; commissionId?: unknown; status?: string } | null>,
  ]);
  if (!commission || !payout) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (String(commission.agentId || "") !== id) return NextResponse.json({ error: "commission_agent_mismatch" }, { status: 400 });
  if (String(payout.commissionId || "") !== commissionId) return NextResponse.json({ error: "payout_commission_mismatch" }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  try {
    const result = await reverseCommissionPayout({
      payoutId,
      reason: String(body.reason || "Reversed by authorized user").trim(),
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
