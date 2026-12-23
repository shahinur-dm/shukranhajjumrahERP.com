import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { listCommissionRules, replaceCommissionRules, type CommissionRuleDraft } from "@/lib/travel/commission-rules";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:agents.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  const rules = await listCommissionRules(id);
  return NextResponse.json({ data: rules });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:agents.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();
  try {
    const rules = await replaceCommissionRules({
      agentId: id,
      rules: Array.isArray(body.rules) ? (body.rules as CommissionRuleDraft[]) : [],
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: rules });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
