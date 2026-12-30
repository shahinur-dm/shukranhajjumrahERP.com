import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { postTravelJournal } from "@/lib/travel/accounting";
import { ensureTravelDefaults, nextUniqueTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { cleanupUnusedVendorCategory, resolveVendorCategory } from "@/lib/travel/vendor-category-store";
import { computeVendorBalances, type VendorOpeningDirection } from "@/lib/travel/vendor-opening-balance";
import { TravelVendor, VendorBill, VendorPayment } from "@/models/travel";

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
  const [billAgg, payAgg] = vendorIds.length
    ? await Promise.all([
        VendorBill.aggregate([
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
        ]),
        VendorPayment.aggregate([
          { $match: { isReversed: false, paymentType: { $ne: "advance_apply" }, vendorId: { $in: vendorIds } } },
          { $group: { _id: "$vendorId", cashPaid: { $sum: "$amount" } } },
        ]),
      ])
    : [[], []];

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
  const payMap = new Map<string, number>();
  for (const p of payAgg) {
    payMap.set(String(p._id), roundMoney(p.cashPaid));
  }

  const data = vendors.map((v) => {
    const agg = billMap.get(String(v._id)) || {
      totalBilled: 0,
      totalPaid: 0,
      outstandingBalance: 0,
      billCount: 0,
    };
    const cashPaid = payMap.get(String(v._id));
    const balances = computeVendorBalances({
      openingBalance: Number((v as { openingBalance?: number }).openingBalance || 0),
      advanceBalance: Number((v as { advanceBalance?: number }).advanceBalance || 0),
      billBilled: agg.totalBilled,
      billPaid: agg.totalPaid,
      billOutstanding: agg.outstandingBalance,
      totalCashPaid: cashPaid !== undefined ? cashPaid : agg.totalPaid,
    });
    return {
      ...v,
      billCount: agg.billCount,
      ...balances,
    };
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

  const rawOpening = Number(body.openingBalance ?? 0);
  if (!Number.isFinite(rawOpening) || rawOpening < 0) {
    return NextResponse.json(
      { error: "invalid_opening_balance", message: "Opening balance must be 0 or greater." },
      { status: 400 },
    );
  }
  const openingAmount = roundMoney(rawOpening);
  const openingType: VendorOpeningDirection | undefined =
    openingAmount > 0
      ? body.openingBalanceType === "vendor_receivable"
        ? "vendor_receivable"
        : "vendor_payable"
      : undefined;
  const signedOpening =
    openingAmount === 0 ? 0 : openingType === "vendor_payable" ? openingAmount : -openingAmount;
  let openingDate: Date | null = null;
  if (openingAmount > 0) {
    openingDate = String(body.openingBalanceDate || "").trim()
      ? new Date(String(body.openingBalanceDate))
      : new Date();
    if (Number.isNaN(openingDate.getTime())) {
      return NextResponse.json(
        { error: "invalid_opening_balance_date", message: "Enter a valid effective date for opening balance." },
        { status: 400 },
      );
    }
  }
  const openingRef =
    openingAmount > 0
      ? String(body.openingBalanceRef || "").trim().slice(0, 120) ||
        `VOB-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`
      : "";

  const vendorCode = await nextUniqueTravelCode(TravelVendor, "vendorCode", "travel_vendor_code", "VND");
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
      openingBalance: signedOpening,
      openingBalanceType: openingType || undefined,
      openingBalanceDate: openingDate,
      openingBalanceRef: openingRef,
      notes: String(body.notes || "").trim(),
      createdBy: session.id,
      updatedBy: session.id,
    });
  } catch (err) {
    // Failed vendor save must not leave a newly created category behind.
    if (resolvedCategory.created) await cleanupUnusedVendorCategory(resolvedCategory.value);
    throw err;
  }

  if (openingAmount > 0 && openingType) {
    try {
      await postTravelJournal({
        postingKey: `vendor-opening:${String(created._id)}:opening`,
        action: "opening_balance",
        sourceType: "TravelVendor",
        sourceId: String(created._id),
        sourceNo: openingRef || vendorCode,
        entryDate: openingDate || new Date(),
        memo: `Opening balance for ${vendorCode} ${name} (${openingType})`,
        lines:
          openingType === "vendor_payable"
            ? [
                { role: "openingEquity", debit: openingAmount, memo: `Vendor opening payable ${vendorCode}` },
                { role: "payable", credit: openingAmount, memo: `Opening payable ${vendorCode}` },
              ]
            : [
                { role: "receivable", debit: openingAmount, memo: `Vendor opening receivable ${vendorCode}` },
                { role: "openingEquity", credit: openingAmount, memo: `Vendor opening receivable equity ${vendorCode}` },
              ],
        meta: { vendorId: String(created._id), vendorCode, openingType, openingAmount, openingRef },
        actorId: session.id,
        actorName: session.name,
        optional: true,
      });
    } catch (err) {
      await TravelVendor.deleteOne({ _id: created._id });
      if (resolvedCategory.created) await cleanupUnusedVendorCategory(resolvedCategory.value);
      throw err;
    }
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
