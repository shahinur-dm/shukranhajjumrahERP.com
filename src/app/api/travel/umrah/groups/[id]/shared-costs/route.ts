import { NextRequest, NextResponse } from "next/server";
import { connectDB, runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { postTravelJournal } from "@/lib/travel/accounting";
import { calcBillStatus, roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  TravelGroupCost,
  TravelVendor,
  UmrahGroup,
  UmrahGroupMember,
  VendorBill,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

type MemberAllocationSource = {
  passengerId?: unknown;
  agreedPrice?: number;
  invoiceId?: unknown;
};

const BASIS_VALUES = ["equal", "agreed_price", "invoice_amount", "custom"] as const;

function allocateByWeight(totalCost: number, weights: number[]): number[] {
  const cents = Math.round(totalCost * 100);
  const safeWeights = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const totalWeight = safeWeights.reduce((sum, w) => sum + w, 0);
  if (cents <= 0) return weights.map(() => 0);
  if (totalWeight <= 0) {
    // Even split fallback; caller validates non-zero weights for ordered bases.
    const base = Math.floor(cents / Math.max(weights.length, 1));
    let remainder = cents - base * Math.max(weights.length, 1);
    const even: number[] = [];
    for (let i = 0; i < weights.length; i += 1) {
      even.push((base + (remainder-- > 0 ? 1 : 0)) / 100);
    }
    return even;
  }
  const raw = safeWeights.map((w) => (cents * w) / totalWeight);
  const floors = raw.map((v) => Math.floor(v));
  let remainder = cents - floors.reduce((sum, v) => sum + v, 0);
  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const item of order) {
    if (remainder <= 0) break;
    floors[item.i] += 1;
    remainder -= 1;
  }
  return floors.map((v) => v / 100);
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:umrah.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;
  const rows = await TravelGroupCost.find({ groupId: id })
    .populate("vendorId", "name vendorCode")
    .populate("vendorBillId", "billNo serviceType totalCost paidAmount outstandingAmount status")
    .populate("allocations.passengerId", "fullName paxCode passportNumber")
    .populate("allocations.invoiceId", "invoiceNo")
    .sort({ createdAt: -1 })
    .lean();
  return NextResponse.json({ data: rows });
}

/**
 * Allocate one shared group cost source to passengers and their invoices.
 * The vendor bill posts the cost once; this allocation only splits that source
 * cost for passenger/package profitability and never creates a second purchase.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const { id } = await ctx.params;
  const body = await req.json();
  const basis = String(body.basis || "equal");
  if (!(BASIS_VALUES as readonly string[]).includes(basis)) {
    return NextResponse.json({ error: "invalid_basis" }, { status: 400 });
  }
  if (body.idempotencyKey) {
    const existing = await TravelGroupCost.findOne({ idempotencyKey: String(body.idempotencyKey) }).lean();
    if (existing) return NextResponse.json({ data: existing, deduplicated: true });
  }
  const group = await UmrahGroup.findOne({ _id: id, isDeleted: false }).lean();
  if (!group) return NextResponse.json({ error: "group_not_found" }, { status: 404 });
  const members = await UmrahGroupMember.find({ groupId: id })
    .populate({ path: "invoiceId", select: "invoiceNo totalAmount paidAmount outstandingAmount" })
    .lean() as Array<MemberAllocationSource & { passengerId: unknown; _id: unknown }>;
  if (!members.length) return NextResponse.json({ error: "group_has_no_members" }, { status: 400 });

  const memberByPassenger = new Map(members.map((m) => [String(m.passengerId), m]));
  const totalCost = roundMoney(Number(body.totalCost || 0));
  if (!(totalCost > 0)) return NextResponse.json({ error: "invalid_amount" }, { status: 400 });
  const vendorId = String(body.vendorId || "").trim();
  if (!vendorId) return NextResponse.json({ error: "vendor_required" }, { status: 400 });
  const vendor = await TravelVendor.findOne({ _id: vendorId, isDeleted: false }).lean() as { name?: string } | null;
  if (!vendor) return NextResponse.json({ error: "vendor_not_found" }, { status: 404 });
  const serviceType = String(body.serviceType || "other").trim() || "other";

  let passengers: Array<{ passengerId: string; invoiceId?: string; weight: number; amount?: number }>;
  if (basis === "custom") {
    const custom = Array.isArray(body.allocations) ? body.allocations as Array<{ passengerId?: string; amount?: number }> : [];
    const customRows: Array<{ passengerId: string; invoiceId?: string; weight: number; amount?: number }> = [];
    for (const row of custom) {
      const member = memberByPassenger.get(String(row.passengerId || ""));
      if (!member) {
        return NextResponse.json({ error: "allocation_passenger_not_in_group" }, { status: 400 });
      }
      customRows.push({
        passengerId: String(row.passengerId),
        invoiceId: member.invoiceId ? String((member.invoiceId as { _id?: unknown })._id || member.invoiceId) : undefined,
        weight: 1,
        amount: roundMoney(Number(row.amount || 0)),
      });
    }
    passengers = customRows;
    const sum = roundMoney(passengers.reduce((s, p) => s + Number(p.amount || 0), 0));
    if (Math.abs(sum - totalCost) > 0.005) {
      return NextResponse.json({ error: "allocation_sum_mismatch", message: `Custom allocations total ${sum}, source cost is ${totalCost}.` }, { status: 400 });
    }
  } else {
    const weights = members.map((m) => {
      if (basis === "equal") return 1;
      if (basis === "agreed_price") return Number(m.agreedPrice || 0);
      const inv = m.invoiceId as { totalAmount?: number } | null;
      return Number(inv?.totalAmount || 0);
    });
    if (weights.some((w) => w <= 0) && basis !== "equal") {
      return NextResponse.json(
        { error: "basis_weight_missing", message: `All group members need a positive ${basis === "agreed_price" ? "agreed package price" : "invoice value"} for this basis.` },
        { status: 400 },
      );
    }
    const amounts = allocateByWeight(totalCost, weights);
    passengers = members.map((m, idx) => ({
      passengerId: String(m.passengerId),
      invoiceId: m.invoiceId ? String((m.invoiceId as { _id?: unknown })._id || m.invoiceId) : undefined,
      weight: weights[idx],
      amount: amounts[idx],
    }));
  }
  if (!passengers.length) return NextResponse.json({ error: "no_allocations" }, { status: 400 });
  const sum = roundMoney(passengers.reduce((s, p) => s + Number(p.amount || 0), 0));
  if (Math.abs(sum - totalCost) > 0.005) {
    return NextResponse.json({ error: "allocation_sum_mismatch", message: `Allocations total ${sum}, source cost is ${totalCost}.` }, { status: 400 });
  }

  try {
    const result = await runInTransaction(async (txSession) => {
      const costNo = await nextTravelCode("travel_group_cost_no", "SHU-GC", txSession);
      const billNo = await nextTravelCode("travel_vendor_bill_no", "SHU-VB", txSession);
      const billDate = body.billDate ? new Date(body.billDate) : new Date();
      const calc = calcBillStatus(totalCost, 0);
      const [bill] = await VendorBill.create(
        [
          {
            billNo,
            vendorId,
            umrahGroupId: id,
            serviceType,
            description: String(body.description || "").trim(),
            totalCost: calc.totalCost,
            paidAmount: 0,
            outstandingAmount: calc.outstandingAmount,
            status: "unpaid",
            billDate,
            dueDate: body.dueDate ? new Date(body.dueDate) : undefined,
            idempotencyKey: body.idempotencyKey ? `group-cost-bill:${String(body.idempotencyKey)}` : undefined,
            createdBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );
      const [cost] = await TravelGroupCost.create(
        [
          {
            costNo,
            groupId: id,
            vendorBillId: bill._id,
            vendorId,
            serviceType,
            description: String(body.description || "").trim(),
            totalCost,
            basis,
            allocations: passengers.map((p) => ({
              passengerId: p.passengerId,
              invoiceId: p.invoiceId || undefined,
              weight: p.weight,
              amount: roundMoney(Number(p.amount || 0)),
            })),
            idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
            createdBy: session.id,
          },
        ],
        txSession ? { session: txSession } : undefined,
      );
      await postTravelJournal({
        postingKey: `vendor_bill:${String(bill._id)}:issue`,
        action: "issue",
        sourceType: "VendorBill",
        sourceId: String(bill._id),
        sourceNo: billNo,
        entryDate: billDate,
        memo: `Shared group vendor bill ${billNo}`,
        lines: [
          { role: "directCost", debit: totalCost, memo: `Shared group cost ${costNo}` },
          { role: "payable", credit: totalCost, memo: `Vendor payable ${billNo}` },
        ],
        meta: {
          billNo,
          vendorId,
          umrahGroupId: id,
          groupCostNo: costNo,
          basis,
          serviceType,
          allocationCount: passengers.length,
          allocationSum: sum,
        },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
        optional: true,
      });
      await recordTravelAudit({
        module: "umrah_groups",
        entityType: "TravelGroupCost",
        entityId: String(cost._id),
        action: "create",
        summary: `Allocated shared ${serviceType} cost ${totalCost} BDT across ${passengers.length} passenger(s) by ${basis}`,
        meta: { groupId: id, billNo, vendorId, basis, totalCost, allocationSum: sum },
        actorId: session.id,
        actorName: session.name,
        session: txSession,
      });
      return { cost: cost.toObject(), bill: bill.toObject(), groupCostNo: costNo };
    });
    return NextResponse.json({ data: result, deduplicated: false }, { status: 201 });
  } catch (err: unknown) {
    if (body.idempotencyKey && (err as { code?: number })?.code === 11000) {
      const winner = await TravelGroupCost.findOne({ idempotencyKey: String(body.idempotencyKey) }).lean();
      if (winner) return NextResponse.json({ data: winner, deduplicated: true });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : "failed" }, { status: 400 });
  }
}
