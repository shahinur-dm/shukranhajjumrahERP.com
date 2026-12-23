import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { syncCommissionsForInvoice } from "@/lib/travel/commission-service";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import {
  FlightPassenger,
  FlightSegment,
  PassengerTask,
  TravelAuditLog,
  TravelGroupCost,
  TravelInvoice,
  UmrahGroup,
  UmrahGroupMember,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:umrah.view");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const isAdmin = session.role === "admin";

  const group = (await UmrahGroup.findOne({ _id: id, isDeleted: false }).lean()) as {
    _id: unknown;
    paxLimit?: number;
    isActive?: boolean;
  } | null;
  if (!group) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (group.isActive === false && !isAdmin) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const members = await UmrahGroupMember.find({ groupId: id })
    .populate({
      path: "passengerId",
      select: "fullName passportNumber passportExpiryDate paxCode mobile ageCategory gender photoName agentId",
      populate: { path: "agentId", select: "name agentCode" },
    })
    .populate("invoiceId", "invoiceNo subtotal discount tax totalAmount paidAmount outstandingAmount paymentStatus dueDate")
    .sort({ assignedAt: -1 })
    .lean();

  const occupiedSeats = members.length;
  const availableSeats = Math.max(0, Number(group.paxLimit || 0) - occupiedSeats);
  const sharedCosts = await TravelGroupCost.find({ groupId: id })
    .populate("vendorId", "name vendorCode")
    .populate("vendorBillId", "billNo serviceType totalCost paidAmount outstandingAmount status")
    .populate("allocations.passengerId", "fullName paxCode")
    .populate("allocations.invoiceId", "invoiceNo")
    .sort({ createdAt: -1 })
    .lean();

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

  const passengerIds = members
    .map((m) => {
      const pax = m.passengerId as { _id?: unknown } | null;
      return pax?._id ? String(pax._id) : "";
    })
    .filter(Boolean);

  const [assignments, tasks, activity] = await Promise.all([
    passengerIds.length
      ? FlightPassenger.find({ passengerId: { $in: passengerIds } }).select("passengerId flightId").lean()
      : [],
    passengerIds.length
      ? PassengerTask.find({ passengerId: { $in: passengerIds } })
          .select("passengerId taskType status flightDate pnrNumber ticketNumber")
          .lean()
      : [],
    TravelAuditLog.find({
      $or: [
        { entityType: "UmrahGroup", entityId: id },
        ...(members.length
          ? [{ entityType: "UmrahGroupMember", entityId: { $in: members.map((m) => String(m._id)) } }]
          : []),
      ],
    })
      .sort({ createdAt: -1 })
      .limit(40)
      .select("module entityType entityId action summary actorName createdAt")
      .lean(),
  ]);

  const flightIds = [...new Set(assignments.map((a) => String(a.flightId)))];
  const [linkedFlights, assignedFlights] = await Promise.all([
    FlightSegment.find({ umrahGroupId: id })
      .select("flightReference flightNumber airlineName departureAirport arrivalAirport departureLocal arrivalLocal departureAt arrivalAt status segmentType serviceType seatCapacity umrahGroupId notes updatedAt")
      .lean(),
    flightIds.length
      ? FlightSegment.find({ _id: { $in: flightIds } })
          .select("flightReference flightNumber airlineName departureAirport arrivalAirport departureLocal arrivalLocal departureAt arrivalAt status segmentType serviceType seatCapacity umrahGroupId notes updatedAt")
          .lean()
      : [],
  ]);
  const segmentMap = new Map<string, Record<string, unknown>>();
  for (const s of [...(linkedFlights as Array<Record<string, unknown>>), ...(assignedFlights as Array<Record<string, unknown>>)]) {
    segmentMap.set(String(s._id), s);
  }
  const allFlightIds = [...segmentMap.keys()];
  const flightCounts = new Map<string, number>();
  await Promise.all(
    allFlightIds.map(async (fid) => {
      flightCounts.set(fid, await FlightPassenger.countDocuments({ flightId: fid }));
    }),
  );
  const groupAssignmentsByFlight = new Map<string, string[]>();
  for (const a of assignments) {
    const fid = String(a.flightId);
    const arr = groupAssignmentsByFlight.get(fid) || [];
    arr.push(String(a.passengerId));
    groupAssignmentsByFlight.set(fid, arr);
  }
  const memberFlights = new Map<string, Array<Record<string, unknown>>>();
  for (const a of assignments) {
    const seg = segmentMap.get(String(a.flightId));
    if (!seg) continue;
    const pid = String(a.passengerId);
    const list = memberFlights.get(pid) || [];
    list.push({ ...seg, passengerId: pid });
    memberFlights.set(pid, list);
  }
  const taskMap = new Map<string, Array<Record<string, unknown>>>();
  for (const t of tasks) {
    const pid = String((t as { passengerId?: unknown }).passengerId);
    const list = taskMap.get(pid) || [];
    list.push(t as Record<string, unknown>);
    taskMap.set(pid, list);
  }

  const enrichedMembers = members.map((m) => {
    const paxId = String((m.passengerId as { _id?: unknown } | null)?._id || "");
    return {
      ...m,
      flights: memberFlights.get(paxId) || [],
      tasks: taskMap.get(paxId) || [],
    };
  });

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
        ...await (async () => {
          const financials = await (await import("@/lib/travel/booking-financials")).groupFinancialSummary(id);
          const { totalOutstanding: _ignored, totalCollections: _collections, netBilledAmount: _billed, ...rest } = financials;
          return rest;
        })(),
      },
      members: enrichedMembers,
      sharedCosts,
      flights: allFlightIds.map((fid) => {
        const seg = segmentMap.get(fid) || {};
        const groupPassengerIds = (groupAssignmentsByFlight.get(fid) || []).filter((pid) => passengerIds.includes(pid));
        return {
          ...seg,
          assignedCount: flightCounts.get(fid) || 0,
          groupAssignedCount: groupPassengerIds.length,
          groupPassengerIds,
          linkedToGroup: seg.umrahGroupId ? String(seg.umrahGroupId) === id : false,
        };
      }),
      activity,
      canManage: hasTravelPermission(session.role, "travel:umrah.manage"),
      canRecordPayment: hasTravelPermission(session.role, "travel:payments.record"),
      canApplyDiscount: hasTravelPermission(session.role, "travel:finance.manage"),
      isAdmin,
      canViewSms: ["admin", "manager"].includes(session.role),
      canManageSms: session.role === "admin",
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

  if (body.isActive !== undefined && session.role !== "admin") {
    return NextResponse.json(
      { error: "forbidden", message: "Only the highest administrator can activate or deactivate a group." },
      { status: 403 },
    );
  }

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
  if (body.costComponents !== undefined) {
    const { sanitizeCostComponents } = await import("@/lib/travel/profit-engine");
    group.costComponents = sanitizeCostComponents(body.costComponents);
  }
  if (body.paxLimit !== undefined) group.paxLimit = Number(body.paxLimit);
  if (body.status !== undefined) group.status = body.status;
  if (body.isActive !== undefined) group.isActive = Boolean(body.isActive);
  if (body.airline !== undefined) group.airline = String(body.airline).trim();
  if (body.tier !== undefined) group.tier = String(body.tier).trim();
  if (body.makkahHotel !== undefined) group.makkahHotel = String(body.makkahHotel).trim();
  if (body.madinahHotel !== undefined) group.madinahHotel = String(body.madinahHotel).trim();
  if (body.makkahDistance !== undefined) group.makkahDistance = String(body.makkahDistance).trim();
  if (body.madinahDistance !== undefined) group.madinahDistance = String(body.madinahDistance).trim();
  if (body.foodIncluded !== undefined) group.foodIncluded = String(body.foodIncluded).trim();
  if (body.transport !== undefined) group.transport = String(body.transport).trim();
  if (body.notes !== undefined) group.notes = String(body.notes).trim();
  await group.save();

  if (body.status === "completed") {
    // Provisional completion event; approved commissions become payable only when
    // each passenger invoice is also fully settled.
    const groupInvoices = await TravelInvoice.find({ umrahGroupId: id, isVoided: false }).select("_id").lean();
    for (const invoice of groupInvoices) {
      try {
        await syncCommissionsForInvoice(String(invoice._id));
      } catch (err) {
        console.error("[umrah] commission eligibility sync failed", String(invoice._id), err);
      }
    }
  }

  await recordTravelAudit({
    module: "umrah",
    entityType: "UmrahGroup",
    entityId: id,
    action:
      body.isActive === true ? "activate" : body.isActive === false ? "deactivate" : "update",
    summary:
      body.isActive === true
        ? `Activated Umrah group ${group.groupName}`
        : body.isActive === false
          ? `Deactivated Umrah group ${group.groupName}`
          : `Updated Umrah group ${group.groupName}`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: group });
}
