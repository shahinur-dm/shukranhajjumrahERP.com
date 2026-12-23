import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { createTravelCommission } from "@/lib/travel/commission-service";
import { TravelCommission, TravelCommissionPayout } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:agents.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  const commissions = await TravelCommission.find({ agentId: id })
    .sort({ createdAt: -1 })
    .populate("invoiceId", "invoiceNo purposeName totalAmount paidAmount outstandingAmount")
    .populate("passengerId", "fullName paxCode")
    .lean();
  const commissionIds = commissions.map((c) => c._id);
  const payouts = commissionIds.length
    ? await TravelCommissionPayout.find({ commissionId: { $in: commissionIds } }).sort({ paymentDate: -1 }).lean()
    : [];
  return NextResponse.json({ data: { commissions, payouts } });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();
  try {
    const result = await createTravelCommission({
      agentId: id,
      invoiceId: String(body.invoiceId || ""),
      amount: Number(body.amount || 0),
      note: body.note,
      idempotencyKey: body.idempotencyKey,
      actorId: session.id,
      actorName: session.name,
      allowAnyService: Boolean(body.allowAnyService),
      overrideReason: body.overrideReason,
    });
    return NextResponse.json({ data: result }, { status: result.deduplicated ? 200 : 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
