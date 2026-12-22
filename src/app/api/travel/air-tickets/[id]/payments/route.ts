import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireAirTicketAccess } from "@/lib/travel/air-ticket-auth";
import { airTicketErrorMessage, recordAirTicketPayment } from "@/lib/travel/air-ticket-service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, permissions, error } = await requireAirTicketAccess("receive_payment");
  if (error || !session || !permissions) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const side = body.side === "vendor" ? "vendor" : "customer";
  if (side === "vendor" && !permissions.canEdit && !permissions.canManageVendorFinance) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  try {
    const result = await recordAirTicketPayment({
      ticketId: id,
      side,
      amount: Number(body.amount || 0),
      method: body.method,
      bankAccountId: body.bankAccountId,
      transactionRef: body.transactionRef,
      txDate: body.txDate,
      note: body.note,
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
