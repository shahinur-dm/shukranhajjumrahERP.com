import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { parseDueQuery, buildDueList } from "@/lib/travel/due-list";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:invoices.view");
  if (error || !session) return error!;
  await connectDB();

  const payload = await buildDueList(parseDueQuery(req.nextUrl.searchParams));
  return NextResponse.json({
    ...payload,
    canRecordPayment: hasTravelPermission(session.role, "travel:payments.record"),
    role: session.role,
  });
}
