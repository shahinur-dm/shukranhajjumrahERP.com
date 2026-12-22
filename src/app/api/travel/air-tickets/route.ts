import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireAirTicketAccess } from "@/lib/travel/air-ticket-auth";
import { queryAirTicketRegistry } from "@/lib/travel/air-ticket-queries";
import { airTicketErrorMessage, bulkCreateAirTickets, createAirTicket } from "@/lib/travel/air-ticket-service";

export async function GET(req: NextRequest) {
  const { permissions, error } = await requireAirTicketAccess("view");
  if (error || !permissions) return error!;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const payload = await queryAirTicketRegistry({
    q: sp.get("q") || undefined,
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
    airline: sp.get("airline") || undefined,
    vendorId: sp.get("vendorId") || undefined,
    agentId: sp.get("agentId") || undefined,
    status: sp.get("status") || undefined,
    unsettledDueOnly: sp.get("unsettledDueOnly") === "1" || sp.get("unsettledDueOnly") === "true",
    sortBy: sp.get("sortBy") || "flightDate",
    sortDir: sp.get("sortDir") === "desc" ? "desc" : "asc",
    page: Number(sp.get("page") || 1),
    limit: Number(sp.get("limit") || 20),
    all: sp.get("all") === "true",
  });

  return NextResponse.json({
    ...payload,
    permissions,
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireAirTicketAccess("create");
  if (error || !session) return error!;
  await connectDB();

  const body = await req.json();
  try {
    if (Array.isArray(body.items)) {
      const created = await bulkCreateAirTickets({
        items: body.items,
        actorId: session.id,
        actorName: session.name,
      });
      return NextResponse.json({ data: created, count: created.length }, { status: 201 });
    }

    const result = await createAirTicket({
      ...body,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json(
      { data: result.data, deduplicated: result.deduplicated },
      { status: result.deduplicated ? 200 : 201 },
    );
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json(
      { error: code, message: airTicketErrorMessage(code) },
      { status: code === "passenger_not_found" || code === "vendor_not_found" ? 404 : 400 },
    );
  }
}
