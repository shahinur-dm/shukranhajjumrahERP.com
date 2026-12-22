import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import {
  COST_ESTIMATE_ASSUMPTIONS,
  listCostEstimates,
} from "@/lib/travel/cost-estimates-query";
import {
  createCostEstimate,
  estimateErrorPayload,
} from "@/lib/travel/cost-estimate-service";

function truthy(value: string | null): boolean {
  return value === "1" || value === "true" || value === "yes";
}

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.view");
  if (error || !session) return error!;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  try {
    const result = await listCostEstimates({
      invoiceId: sp.get("invoiceId") || undefined,
      passengerId: sp.get("passengerId") || undefined,
      purposeCode: sp.get("purposeCode") || undefined,
      serviceType: sp.get("serviceType") || undefined,
      status: sp.get("status") || undefined,
      isCurrent: sp.get("isCurrent") === null ? undefined : sp.get("isCurrent") || undefined,
      from: sp.get("from") || undefined,
      to: sp.get("to") || undefined,
      q: sp.get("q") || undefined,
      includeUnestimated: truthy(sp.get("includeUnestimated")),
      page: Number(sp.get("page") || 1),
      limit: Number(sp.get("limit") || 100),
      groupBy: sp.get("groupBy") || undefined,
    });
    return NextResponse.json({
      ...result,
      capabilities: {
        canManage: hasTravelPermission(session.role, "travel:finance.manage"),
      },
      assumptions: COST_ESTIMATE_ASSUMPTIONS,
    });
  } catch (err) {
    const payload = estimateErrorPayload(err);
    return NextResponse.json(payload.body, { status: payload.status });
  }
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "invalid_payload", message: "A JSON object payload is required." },
      { status: 400 },
    );
  }
  try {
    const result = await createCostEstimate({
      body: body as Record<string, unknown>,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json(
      { data: result.estimate, deduplicated: result.deduplicated },
      { status: result.deduplicated ? 200 : 201 },
    );
  } catch (err) {
    const payload = estimateErrorPayload(err);
    return NextResponse.json(payload.body, { status: payload.status });
  }
}
