import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { UmrahGroup, UmrahGroupMember } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { error } = await requireTravelPermission("travel:umrah.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const group = await UmrahGroup.findOne({ _id: id, isDeleted: false }).lean() as {
    _id: unknown;
    paxLimit?: number;
  } | null;
  if (!group) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const members = await UmrahGroupMember.find({ groupId: id })
    .populate("passengerId", "fullName passportNumber paxCode mobile ageCategory gender")
    .populate("invoiceId", "invoiceNo totalAmount paidAmount outstandingAmount paymentStatus")
    .sort({ assignedAt: -1 })
    .lean();

  const occupiedSeats = members.length;
  const availableSeats = Math.max(0, Number(group.paxLimit || 0) - occupiedSeats);

  let totalBilling = 0;
  let totalCollected = 0;
  let totalOutstanding = 0;

  for (const m of members) {
    const inv = m.invoiceId as { totalAmount?: number; paidAmount?: number; outstandingAmount?: number } | null;
    if (inv) {
      totalBilling += roundMoney(inv.totalAmount || 0);
      totalCollected += roundMoney(inv.paidAmount || 0);
      totalOutstanding += roundMoney(inv.outstandingAmount || 0);
    }
  }

  return NextResponse.json({
    data: {
      group,
      summary: {
        occupiedSeats,
        availableSeats,
        totalGroupPrice: roundMoney(members.reduce((s, m) => s + roundMoney(m.agreedPrice), 0)),
        totalBilling: roundMoney(totalBilling),
        totalCollected: roundMoney(totalCollected),
        totalOutstanding: roundMoney(totalOutstanding),
      },
      members,
    },
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:umrah.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const group = await UmrahGroup.findOne({ _id: id, isDeleted: false });
  if (!group) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const occupied = await UmrahGroupMember.countDocuments({ groupId: id });
  if (body.paxLimit != null && Number(body.paxLimit) < occupied) {
    return NextResponse.json(
      { error: "pax_limit_below_occupied", message: `Cannot reduce pax limit below occupied seats (${occupied}).` },
      { status: 400 },
    );
  }

  if (body.groupName !== undefined) group.groupName = String(body.groupName).trim();
  if (body.travelMonth !== undefined) group.travelMonth = String(body.travelMonth).trim();
  if (body.departureDate !== undefined) group.departureDate = body.departureDate ? new Date(body.departureDate) : undefined;
  if (body.returnDate !== undefined) group.returnDate = body.returnDate ? new Date(body.returnDate) : undefined;
  if (body.packageName !== undefined) group.packageName = String(body.packageName).trim();
  if (body.packagePrice !== undefined) group.packagePrice = roundMoney(body.packagePrice);
  if (body.paxLimit !== undefined) group.paxLimit = Number(body.paxLimit);
  if (body.status !== undefined) group.status = body.status;
  if (body.notes !== undefined) group.notes = String(body.notes).trim();
  await group.save();

  await recordTravelAudit({
    module: "umrah",
    entityType: "UmrahGroup",
    entityId: id,
    action: "update",
    summary: `Updated Umrah group ${group.groupName}`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: group });
}
