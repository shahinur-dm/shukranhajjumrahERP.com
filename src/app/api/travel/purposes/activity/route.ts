import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelAuditLog } from "@/models/travel";

/** Module-scoped audit trail for services, age policy and device configuration. */
export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:purposes.view");
  if (error) return error!;
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const entityId = String(sp.get("entityId") || "").trim();
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit") || 100)));
  const filter: Record<string, unknown> = { module: "purposes" };
  if (entityId) filter.entityId = entityId;

  const rows = (await TravelAuditLog.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean()) as Array<Record<string, unknown>>;

  return NextResponse.json({
    data: rows.map((row) => ({
      id: String(row._id),
      action: String(row.action || ""),
      entityType: String(row.entityType || ""),
      entityId: String(row.entityId || ""),
      summary: String(row.summary || ""),
      actorName: String(row.actorName || ""),
      meta: (row.meta && typeof row.meta === "object" ? row.meta : {}) as Record<string, unknown>,
      createdAt: row.createdAt ? new Date(String(row.createdAt)).toISOString() : null,
    })),
  });
}
