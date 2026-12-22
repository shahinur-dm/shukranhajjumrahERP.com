import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireAirTicketAccess } from "@/lib/travel/air-ticket-auth";
import { queryAirTicketReports } from "@/lib/travel/air-ticket-queries";

export async function GET(req: NextRequest) {
  const { error } = await requireAirTicketAccess("view");
  if (error) return error;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const data = await queryAirTicketReports({
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
  });

  return NextResponse.json(data);
}
