import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  estimateErrorPayload,
  submitCostEstimate,
} from "@/lib/travel/cost-estimate-service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  try {
    const result = await submitCostEstimate({
      id,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result.estimate, deduplicated: result.deduplicated });
  } catch (err) {
    const payload = estimateErrorPayload(err);
    return NextResponse.json(payload.body, { status: payload.status });
  }
}
