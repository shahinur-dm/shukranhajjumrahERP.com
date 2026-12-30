import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { transitionSettlementApproval } from "@/lib/travel/settlement-service";
import { TravelSettlementDocument } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const doc = await TravelSettlementDocument.findById(id).lean();
  if (!doc) return NextResponse.json({ error: "settlement_not_found" }, { status: 404 });
  return NextResponse.json({ data: doc });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  if (!["submit", "approve", "reject"].includes(action)) {
    return NextResponse.json({ error: "invalid_action" }, { status: 400 });
  }

  try {
    const res = await transitionSettlementApproval({
      settlementId: id,
      action: action as "submit" | "approve" | "reject",
      reason: body.reason ? String(body.reason) : "",
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: res.settlement, deduplicated: res.deduplicated });
  } catch (err) {
    const code = err instanceof Error ? err.message : "settlement_error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
