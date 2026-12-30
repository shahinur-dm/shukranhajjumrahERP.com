import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { paymentErrorMessage } from "@/lib/travel/payment-accounts";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { generateConsolidatedSettlement, type SettlementPeriodType } from "@/lib/travel/settlement-service";
import { TravelSettlementDocument } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const type = sp.get("type") || "";
  const partyId = sp.get("partyId") || "";
  const approvalStatus = sp.get("approvalStatus") || "";

  const filter: Record<string, unknown> = {};
  if (type === "agent" || type === "vendor") filter.settlementType = type;
  if (partyId) {
    if (type === "agent") filter.agentId = partyId;
    else if (type === "vendor") filter.vendorId = partyId;
    else filter.$or = [{ agentId: partyId }, { vendorId: partyId }];
  }
  if (approvalStatus) filter.approvalStatus = approvalStatus;

  const docs = await TravelSettlementDocument.find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();

  return NextResponse.json({ data: docs });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();

  const body = await req.json();
  try {
    const doc = await generateConsolidatedSettlement({
      settlementType: body.settlementType === "agent" ? "agent" : "vendor",
      partyId: String(body.partyId || ""),
      periodType: (body.periodType || "custom") as SettlementPeriodType,
      startDate: body.startDate ? String(body.startDate) : undefined,
      endDate: body.endDate ? String(body.endDate) : undefined,
      invoiceIds: Array.isArray(body.invoiceIds) ? body.invoiceIds : undefined,
      vendorBillIds: Array.isArray(body.vendorBillIds) ? body.vendorBillIds : undefined,
      passengerId: body.passengerId ? String(body.passengerId) : undefined,
      serviceType: body.serviceType ? String(body.serviceType) : undefined,
      onlyOutstanding: Boolean(body.onlyOutstanding),
      approvalStatus: body.approvalStatus === "pending_approval" ? "pending_approval" : "draft",
      adjustments: Number(body.adjustments || 0),
      notes: body.notes ? String(body.notes) : "",
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: doc }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "settlement_error";
    return NextResponse.json({ error: code, message: paymentErrorMessage(code) }, { status: 400 });
  }
}
