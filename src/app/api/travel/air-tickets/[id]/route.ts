import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireAirTicketAccess } from "@/lib/travel/air-ticket-auth";
import { getAirTicketDetail } from "@/lib/travel/air-ticket-queries";
import { airTicketErrorMessage, softDeleteAirTicket, updateAirTicket } from "@/lib/travel/air-ticket-service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireAirTicketAccess("view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const detail = await getAirTicketDetail(id);
  if (!detail) {
    return NextResponse.json({ error: "ticket_not_found", message: airTicketErrorMessage("ticket_not_found") }, { status: 404 });
  }
  return NextResponse.json(detail);
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireAirTicketAccess("edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  try {
    const updated = await updateAirTicket({
      ticketId: id,
      ...body,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: updated });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json(
      { error: code, message: airTicketErrorMessage(code) },
      { status: code === "ticket_not_found" ? 404 : 400 },
    );
  }
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireAirTicketAccess("delete");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  try {
    const res = await softDeleteAirTicket({
      ticketId: id,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json(res);
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json(
      { error: code, message: airTicketErrorMessage(code) },
      { status: code === "ticket_not_found" ? 404 : 400 },
    );
  }
}
