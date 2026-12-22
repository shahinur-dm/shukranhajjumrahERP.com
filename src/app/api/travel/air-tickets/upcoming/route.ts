import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireAirTicketAccess } from "@/lib/travel/air-ticket-auth";
import { queryUpcomingFlightsAndDues } from "@/lib/travel/air-ticket-queries";

export async function GET(req: NextRequest) {
  const { error } = await requireAirTicketAccess("view");
  if (error) return error;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const data = await queryUpcomingFlightsAndDues({
    window: sp.get("window") || "all_upcoming",
    dueFilter: sp.get("dueFilter") || "all",
    q: sp.get("q") || undefined,
    airline: sp.get("airline") || undefined,
  });

  return NextResponse.json(data);
}
