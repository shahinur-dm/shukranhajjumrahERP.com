import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { createServiceCost, listServiceCosts } from "@/lib/travel/service-cost-service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  return NextResponse.json({ data: await listServiceCosts(id) });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();
  try {
    const created = await createServiceCost({
      passengerId: id,
      service: String(body.service || "other"),
      vendorId: body.vendorId ? String(body.vendorId) : undefined,
      agentId: body.agentId ? String(body.agentId) : undefined,
      invoiceId: body.invoiceId ? String(body.invoiceId) : undefined,
      bookingRef: body.bookingRef,
      estimatedCost: body.estimatedCost !== undefined ? Number(body.estimatedCost) : undefined,
      actualCost: body.actualCost === "" || body.actualCost === undefined ? null : Number(body.actualCost),
      additionalFee: Number(body.additionalFee || 0),
      feeIncludedInCost: Boolean(body.feeIncludedInCost),
      commissionAmount: Number(body.commissionAmount || 0),
      notes: body.notes,
      createBill: Boolean(body.createBill),
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: created }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
