import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { sanitizeCostComponents } from "@/lib/travel/profit-engine";
import { TravelInvoice, UmrahGroup, UmrahGroupMember } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:umrah.view");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const isAdmin = session.role === "admin";

  const travelMonth = req.nextUrl.searchParams.get("travelMonth") || "";
  const status = req.nextUrl.searchParams.get("status") || "";

  const filter: Record<string, unknown> = { isDeleted: false };
  if (!isAdmin) filter.isActive = { $ne: false };
  if (travelMonth) filter.travelMonth = travelMonth;
  if (status) filter.status = status;

  const groups = await UmrahGroup.find(filter).sort({ travelMonth: -1, createdAt: -1 }).lean();
  const groupIds = groups.map((g) => g._id);

  const [memberAgg, invoiceAgg] = await Promise.all([
    groupIds.length
      ? UmrahGroupMember.aggregate([
          { $match: { groupId: { $in: groupIds } } },
          { $group: { _id: "$groupId", occupiedSeats: { $sum: 1 }, totalGroupPrice: { $sum: "$agreedPrice" } } },
        ])
      : [],
    groupIds.length
      ? TravelInvoice.aggregate([
          { $match: { isVoided: false, umrahGroupId: { $in: groupIds } } },
          {
            $group: {
              _id: "$umrahGroupId",
              totalBilling: { $sum: "$totalAmount" },
              totalCollected: { $sum: "$paidAmount" },
              totalOutstanding: { $sum: "$outstandingAmount" },
            },
          },
        ])
      : [],
  ]);

  const memMap = new Map<string, { occupiedSeats: number; totalGroupPrice: number }>();
  for (const m of memberAgg) {
    memMap.set(String(m._id), {
      occupiedSeats: Number(m.occupiedSeats || 0),
      totalGroupPrice: roundMoney(m.totalGroupPrice || 0),
    });
  }

  const invMap = new Map<string, { totalBilling: number; totalCollected: number; totalOutstanding: number }>();
  for (const inv of invoiceAgg) {
    invMap.set(String(inv._id), {
      totalBilling: roundMoney(inv.totalBilling || 0),
      totalCollected: roundMoney(inv.totalCollected || 0),
      totalOutstanding: roundMoney(inv.totalOutstanding || 0),
    });
  }

  const data = groups.map((g) => {
    const m = memMap.get(String(g._id)) || { occupiedSeats: 0, totalGroupPrice: 0 };
    const inv = invMap.get(String(g._id)) || { totalBilling: 0, totalCollected: 0, totalOutstanding: 0 };
    const limit = Number(g.paxLimit || 0);
    return {
      ...g,
      occupiedSeats: m.occupiedSeats,
      availableSeats: Math.max(0, limit - m.occupiedSeats),
      totalGroupPrice: m.totalGroupPrice,
      totalBilling: inv.totalBilling,
      totalCollected: inv.totalCollected,
      totalOutstanding: inv.totalOutstanding,
    };
  });

  return NextResponse.json({
    data,
    isAdmin,
    canManage: hasTravelPermission(session.role, "travel:umrah.manage"),
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:umrah.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const groupName = String(body.groupName || "").trim();
  const travelMonth = String(body.travelMonth || "").trim();
  const packageName = String(body.packageName || "").trim();
  const packagePrice = roundMoney(body.packagePrice || 0);
  const paxLimit = Math.max(1, Number(body.paxLimit || 0));

  if (!groupName || !travelMonth || !packageName) {
    return NextResponse.json(
      { error: "validation_error", message: "Group name, travel month, and package name are required." },
      { status: 400 },
    );
  }

  const groupCode = await nextTravelCode("travel_umrah_group", "UMR");
  const created = await UmrahGroup.create({
    groupCode,
    groupName,
    travelMonth,
    departureDate: body.departureDate ? new Date(body.departureDate) : undefined,
    returnDate: body.returnDate ? new Date(body.returnDate) : undefined,
    packageName,
    packagePrice,
    costComponents: sanitizeCostComponents(body.costComponents),
    paxLimit,
    status: body.status || "open",
    isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
    notes: String(body.notes || "").trim(),
    createdBy: session.id,
  });

  await recordTravelAudit({
    module: "umrah",
    entityType: "UmrahGroup",
    entityId: String(created._id),
    action: "create",
    summary: `Created Umrah group ${groupName} (${groupCode}, limit ${paxLimit})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: created }, { status: 201 });
}
