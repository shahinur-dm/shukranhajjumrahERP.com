import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { Passenger, TravelVendor, VendorBill } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const sp = req.nextUrl.searchParams;
  const vendorId = sp.get("vendorId") || "";
  const passengerId = sp.get("passengerId") || "";
  const status = sp.get("status") || "";

  const filter: Record<string, unknown> = { isVoided: false };
  if (vendorId) filter.vendorId = vendorId;
  if (passengerId) filter.passengerId = passengerId;
  if (status) filter.status = status;

  const rows = await VendorBill.find(filter)
    .populate("vendorId", "name vendorCode category")
    .populate("passengerId", "fullName passportNumber paxCode")
    .populate("invoiceId", "invoiceNo purposeName")
    .sort({ billDate: -1, createdAt: -1 })
    .lean();

  return NextResponse.json({ data: rows });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  if (!body.vendorId || Number(body.totalCost || 0) <= 0) {
    return NextResponse.json(
      { error: "validation_error", message: "Vendor and positive total cost are required." },
      { status: 400 },
    );
  }

  const vendor = await TravelVendor.findOne({ _id: body.vendorId, isDeleted: false }).lean() as {
    _id: unknown;
    name: string;
  } | null;
  if (!vendor) return NextResponse.json({ error: "vendor_not_found" }, { status: 404 });

  if (body.passengerId) {
    const pax = await Passenger.findOne({ _id: body.passengerId, isDeleted: false }).lean();
    if (!pax) return NextResponse.json({ error: "passenger_not_found" }, { status: 404 });
  }

  const billNo = await nextTravelCode("travel_vendor_bill_no", "SHU-VB");
  const calc = calcBillStatus(Number(body.totalCost), 0);
  const created = await VendorBill.create({
    billNo,
    vendorId: body.vendorId,
    passengerId: body.passengerId || undefined,
    invoiceId: body.invoiceId || undefined,
    serviceType: String(body.serviceType || "other"),
    description: String(body.description || "").trim(),
    totalCost: calc.totalCost,
    paidAmount: 0,
    outstandingAmount: calc.outstandingAmount,
    status: "unpaid",
    billDate: body.billDate ? new Date(body.billDate) : new Date(),
    dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
    createdBy: session.id,
  });

  await recordTravelAudit({
    module: "vendor_bills",
    entityType: "VendorBill",
    entityId: String(created._id),
    action: "create",
    summary: `Created vendor bill ${billNo} for ${vendor.name} (${calc.totalCost} BDT)`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: created }, { status: 201 });
}
