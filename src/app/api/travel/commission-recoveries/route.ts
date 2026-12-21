import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelCommissionRecovery } from "@/models/travel";

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const rows = await TravelCommissionRecovery.find({})
    .populate("agentId", "name agentCode")
    .populate("invoiceId", "invoiceNo")
    .populate("commissionId", "commissionNo amount paidAmount outstandingAmount")
    .sort({ createdAt: -1 })
    .lean();
  return NextResponse.json({ data: rows });
}
