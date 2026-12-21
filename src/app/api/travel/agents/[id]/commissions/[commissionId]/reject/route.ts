import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { rejectTravelCommission } from "@/lib/travel/commission-service";
import { TravelCommission } from "@/models/travel";

type Ctx = { params: Promise<{ id: string; commissionId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id, commissionId } = await ctx.params;
  const commission = await TravelCommission.findById(commissionId).select("agentId").lean() as { agentId?: unknown } | null;
  if (!commission) return NextResponse.json({ error: "commission_not_found" }, { status: 404 });
  if (String(commission.agentId || "") !== id) return NextResponse.json({ error: "commission_agent_mismatch" }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  try {
    const result = await rejectTravelCommission({
      commissionId,
      reason: String(body.reason || "").trim(),
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
