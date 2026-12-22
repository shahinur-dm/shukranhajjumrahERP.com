import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireAirTicketAccess } from "@/lib/travel/air-ticket-auth";
import { airTicketErrorMessage, recordAirTicketRefund } from "@/lib/travel/air-ticket-service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireAirTicketAccess("edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  try {
    const result = await recordAirTicketRefund({
      ticketId: id,
      side: body.side === "vendor" ? "vendor" : "customer",
      amount: Number(body.amount || 0),
      method: body.method,
      bankAccountId: body.bankAccountId,
      transactionRef: body.transactionRef,
      txDate: body.txDate,
      note: body.note,
      markTicketRefunded: Boolean(body.markTicketRefunded),
      idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json(
      { data: result, deduplicated: result.deduplicated },
      { status: result.deduplicated ? 200 : 201 },
    );
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json(
      { error: code, message: airTicketErrorMessage(code) },
      { status: code === "ticket_not_found" ? 404 : 400 },
    );
  }
}
