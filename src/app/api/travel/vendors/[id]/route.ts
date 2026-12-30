import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { cleanupUnusedVendorCategory, resolveVendorCategory } from "@/lib/travel/vendor-category-store";
import {
  applyVendorOpeningBalanceDelta,
  computeVendorBalances,
  type VendorOpeningDirection,
} from "@/lib/travel/vendor-opening-balance";
import { TravelVendor, VendorBill, VendorPayment } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:vendors.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const vendor = await TravelVendor.findOne({ _id: id, isDeleted: false }).lean();
  if (!vendor) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const sp = req.nextUrl.searchParams;
  const from = sp.get("from");
  const to = sp.get("to");

  const billFilter: Record<string, unknown> = { vendorId: id, isVoided: false };
  const payFilter: Record<string, unknown> = { vendorId: id, isReversed: false };
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999Z`);
    billFilter.billDate = range;
    payFilter.paymentDate = range;
  }

  const [bills, payments, allTimeAgg, cashPaidAgg] = await Promise.all([
    VendorBill.find(billFilter)
      .populate("passengerId", "fullName passportNumber paxCode")
      .populate("invoiceId", "invoiceNo purposeName")
      .sort({ billDate: -1 })
      .lean(),
    VendorPayment.find(payFilter)
      .populate("vendorBillId", "billNo serviceType")
      .populate("passengerId", "fullName paxCode")
      .sort({ paymentDate: -1 })
      .lean(),
    VendorBill.aggregate([
      { $match: { vendorId: new mongoose.Types.ObjectId(id), isVoided: false } },
      {
        $group: {
          _id: "$vendorId",
          totalBilled: { $sum: "$totalCost" },
          totalPaid: { $sum: "$paidAmount" },
          outstandingBalance: { $sum: "$outstandingAmount" },
        },
      },
    ]),
    VendorPayment.aggregate([
      { $match: { vendorId: new mongoose.Types.ObjectId(id), isReversed: false, paymentType: { $ne: "advance_apply" } } },
      { $group: { _id: null, cashPaid: { $sum: "$amount" } } },
    ]),
  ]);

  const liveBill = allTimeAgg[0] || { totalBilled: 0, totalPaid: 0, outstandingBalance: 0 };
  const balances = computeVendorBalances({
    openingBalance: Number((vendor as { openingBalance?: number }).openingBalance || 0),
    advanceBalance: Number((vendor as { advanceBalance?: number }).advanceBalance || 0),
    billBilled: Number(liveBill.totalBilled || 0),
    billPaid: Number(liveBill.totalPaid || 0),
    billOutstanding: Number(liveBill.outstandingBalance || 0),
    totalCashPaid: cashPaidAgg[0] ? Number(cashPaidAgg[0].cashPaid || 0) : Number(liveBill.totalPaid || 0),
  });

  return NextResponse.json({
    data: {
      vendor,
      summary: balances,
      bills,
      payments,
    },
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:vendors.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const existing = await TravelVendor.findOne({ _id: id, isDeleted: false });
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });

  if (!existing.isSystem && body.name !== undefined) existing.name = String(body.name).trim();
  let resolvedCategory: { value: string; label: string; created: boolean } | null = null;
  if (body.category !== undefined) {
    try {
      resolvedCategory = await resolveVendorCategory(body.category, {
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
    existing.category = resolvedCategory.value;
  }
  if (body.contactPerson !== undefined) existing.contactPerson = String(body.contactPerson).trim();
  if (body.phone !== undefined) existing.phone = String(body.phone).trim();
  if (body.address !== undefined) existing.address = String(body.address).trim();
  if (body.country !== undefined) existing.country = String(body.country).trim();
  if (body.paymentTerms !== undefined) existing.paymentTerms = String(body.paymentTerms).trim();
  if (body.status !== undefined) existing.status = body.status === "inactive" ? "inactive" : "active";
  if (body.notes !== undefined) existing.notes = String(body.notes).trim();
  existing.updatedBy = session.id as never;
  try {
    await existing.save();
  } catch (err) {
    if (resolvedCategory?.created) await cleanupUnusedVendorCategory(resolvedCategory.value);
    throw err;
  }

  if (body.openingBalance !== undefined) {
    const rawOpening = Number(body.openingBalance ?? 0);
    if (!Number.isFinite(rawOpening) || rawOpening < 0) {
      return NextResponse.json(
        { error: "invalid_opening_balance", message: "Opening balance must be 0 or greater." },
        { status: 400 },
      );
    }
    const openingAmount = roundMoney(rawOpening);
    const direction: VendorOpeningDirection =
      body.openingBalanceType === "vendor_receivable" ? "vendor_receivable" : "vendor_payable";
    const signedOpening =
      openingAmount === 0 ? 0 : direction === "vendor_payable" ? openingAmount : -openingAmount;
    const dateStr = String(body.openingBalanceDate || "").trim();
    const effectiveDate = openingAmount === 0 ? null : dateStr ? new Date(dateStr) : new Date();
    if (effectiveDate && Number.isNaN(effectiveDate.getTime())) {
      return NextResponse.json(
        { error: "invalid_opening_balance_date", message: "Enter a valid effective date for opening balance." },
        { status: 400 },
      );
    }
    const refNo =
      openingAmount === 0
        ? ""
        : String(body.openingBalanceRef ?? "").trim().slice(0, 120) || existing.openingBalanceRef || "";

    await applyVendorOpeningBalanceDelta({
      vendorId: id,
      targetSignedBalance: signedOpening,
      effectiveDate,
      referenceNo: refNo,
      actorId: session.id,
      actorName: session.name,
      reasonMemo: `Updated opening balance for ${existing.vendorCode} ${existing.name}`,
    });
  }

  const finalVendor = await TravelVendor.findById(id).lean();

  await recordTravelAudit({
    module: "vendors",
    entityType: "TravelVendor",
    entityId: id,
    action: "update",
    summary: `Updated vendor ${existing.name}`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: finalVendor || existing });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:vendors.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const vendor = await TravelVendor.findOne({ _id: id, isDeleted: false });
  if (!vendor) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (vendor.isSystem) {
    return NextResponse.json({ error: "system_vendor_protected", message: "System vendors cannot be deleted." }, { status: 409 });
  }

  const billCount = await VendorBill.countDocuments({ vendorId: id, isVoided: false });
  if (billCount > 0) {
    return NextResponse.json({ error: "in_use", message: "Cannot delete vendor with existing bills." }, { status: 409 });
  }

  vendor.isDeleted = true;
  vendor.updatedBy = session.id as never;
  await vendor.save();
  return NextResponse.json({ ok: true });
}
