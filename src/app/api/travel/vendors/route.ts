import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { cleanupUnusedVendorCategory, resolveVendorCategory } from "@/lib/travel/vendor-category-store";
import { TravelVendor, VendorBill } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:vendors.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const category = sp.get("category") || "";
  const status = sp.get("status") || "";

  const filter: Record<string, unknown> = { isDeleted: false };
  if (q) {
    filter.$or = [
      { name: { $regex: q, $options: "i" } },
      { vendorCode: { $regex: q, $options: "i" } },
      { phone: { $regex: q, $options: "i" } },
    ];
  }
  if (category) filter.category = category;
  if (status) filter.status = status;

  const vendors = await TravelVendor.find(filter)
    .sort({ isSystem: -1, name: 1 })
    .lean();

  const vendorIds = vendors.map((v) => v._id);
  const billAgg = vendorIds.length
    ? await VendorBill.aggregate([
        { $match: { isVoided: false, vendorId: { $in: vendorIds } } },
        {
          $group: {
            _id: "$vendorId",
            totalBilled: { $sum: "$totalCost" },
            totalPaid: { $sum: "$paidAmount" },
            outstandingBalance: { $sum: "$outstandingAmount" },
            billCount: { $sum: 1 },
          },
        },
      ])
    : [];

  const billMap = new Map<
    string,
    { totalBilled: number; totalPaid: number; outstandingBalance: number; billCount: number }
  >();
  for (const b of billAgg) {
    billMap.set(String(b._id), {
      totalBilled: roundMoney(b.totalBilled),
      totalPaid: roundMoney(b.totalPaid),
      outstandingBalance: roundMoney(b.outstandingBalance),
      billCount: Number(b.billCount || 0),
    });
  }

  const data = vendors.map((v) => {
    const agg = billMap.get(String(v._id)) || {
      totalBilled: 0,
      totalPaid: 0,
      outstandingBalance: 0,
      billCount: 0,
    };
    return { ...v, ...agg };
  });

  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:vendors.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const name = String(body.name || "").trim();
  if (!name) {
    return NextResponse.json({ error: "validation_error", message: "Vendor name is required." }, { status: 400 });
  }

  const rawCategory = body.category;
  const categoryInput =
    rawCategory === undefined ||
    rawCategory === null ||
    (typeof rawCategory === "string" && rawCategory.trim() === "")
      ? "other"
      : rawCategory;

  let resolvedCategory;
  try {
    resolvedCategory = await resolveVendorCategory(categoryInput, {
      id: session.id,
      name: session.name,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "invalid_category",
        message: err instanceof Error ? err.message : "Unknown vendor category.",
      },
      { status: 400 },
    );
  }

  const vendorCode = await nextTravelCode("travel_vendor_code", "VND");
  let created;
  try {
    created = await TravelVendor.create({
      vendorCode,
      name,
      category: resolvedCategory.value,
      isSystem: false,
      contactPerson: String(body.contactPerson || "").trim(),
      phone: String(body.phone || "").trim(),
      address: String(body.address || "").trim(),
      country: String(body.country || "Bangladesh").trim(),
      paymentTerms: String(body.paymentTerms || "").trim(),
      status: body.status === "inactive" ? "inactive" : "active",
      notes: String(body.notes || "").trim(),
      createdBy: session.id,
      updatedBy: session.id,
    });
  } catch (err) {
    // Failed vendor save must not leave a newly created category behind.
    if (resolvedCategory.created) await cleanupUnusedVendorCategory(resolvedCategory.value);
    throw err;
  }

  await recordTravelAudit({
    module: "vendors",
    entityType: "TravelVendor",
    entityId: String(created._id),
    action: "create",
    summary: `Created vendor ${name} (${vendorCode})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: created }, { status: 201 });
}
