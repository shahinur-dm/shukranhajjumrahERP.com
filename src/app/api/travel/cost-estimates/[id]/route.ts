import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { getCostEstimateDetail } from "@/lib/travel/cost-estimates-query";
import {
  estimateErrorPayload,
  updateCostEstimate,
} from "@/lib/travel/cost-estimate-service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  try {
    const detail = await getCostEstimateDetail(id);
    return NextResponse.json(detail);
  } catch (err) {
    const payload = estimateErrorPayload(err);
    return NextResponse.json(payload.body, { status: payload.status });
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "invalid_payload", message: "A JSON object payload is required." },
      { status: 400 },
    );
  }
  try {
    const result = await updateCostEstimate({
      id,
      body: body as Record<string, unknown>,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result.estimate, deduplicated: result.deduplicated });
  } catch (err) {
    const payload = estimateErrorPayload(err);
    return NextResponse.json(payload.body, { status: payload.status });
  }
}
