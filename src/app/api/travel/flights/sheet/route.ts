import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { buildAutomatedFlightSheet } from "@/lib/travel/flight-sheet";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:passengers.view");
  if (error || !session) return error!;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const payload = await buildAutomatedFlightSheet({
    q: sp.get("q") || undefined,
    month: sp.get("month") || undefined,
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
    agentId: sp.get("agentId") || undefined,
    dueState: sp.get("dueState") || undefined,
    source: sp.get("source") || undefined,
    sortDir: sp.get("sortDir") === "asc" ? "asc" : "desc",
  });

  return NextResponse.json({
    ...payload,
    permissions: {
      canRecordPayment: hasTravelPermission(session.role, "travel:payments.record"),
      canApplyDiscount: hasTravelPermission(session.role, "travel:finance.manage"),
    },
  });
}
