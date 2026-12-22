import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  approveCostEstimate,
  estimateErrorPayload,
} from "@/lib/travel/cost-estimate-service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  try {
    const result = await approveCostEstimate({
      id,
      approvalReference: String(body?.approvalReference || ""),
      note: body?.note ? String(body.note) : undefined,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result.estimate, deduplicated: result.deduplicated });
  } catch (err) {
    const payload = estimateErrorPayload(err);
    return NextResponse.json(payload.body, { status: payload.status });
  }
}
