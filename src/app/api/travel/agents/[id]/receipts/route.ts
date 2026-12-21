import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod } from "@/lib/travel/payment-methods";
import { createAgentReceipt } from "@/lib/travel/receipt-service";
import { TravelReceipt } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:agents.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get("limit") || 50)));
  const receipts = await TravelReceipt.find({ agentId: id })
    .sort({ paymentDate: -1, createdAt: -1 })
    .limit(limit)
    .populate("allocations.invoiceId", "invoiceNo purposeName passengerId totalAmount outstandingAmount paymentStatus clientType")
    .populate("allocations.passengerId", "fullName paxCode")
    .lean();
  return NextResponse.json({ data: receipts });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();
  try {
    const result = await createAgentReceipt({
      agentId: id,
      payerType: "agent",
      payerName: body.payerName,
      amount: Number(body.amount || 0),
      method: normalizeTravelPaymentMethod(body.method),
      bankAccountId: body.bankAccountId ? String(body.bankAccountId) : undefined,
      transactionRef: body.transactionRef,
      paymentDate: body.paymentDate,
      note: body.note,
      allocations: Array.isArray(body.allocations) ? body.allocations : [],
      idempotencyKey: body.idempotencyKey,
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result }, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
