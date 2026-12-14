import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { passengerIdsForUmrahGroup, seatOccupancyFor } from "@/lib/travel/flights";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  FlightPassenger,
  FlightSegment,
  HajjRegistration,
  Passenger,
  UmrahGroup,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const flight = await FlightSegment.findById(id).select("status seatCapacity route departureAt");
  if (!flight) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (flight.status === "cancelled") {
    return NextResponse.json(
      { error: "flight_cancelled", message: "Passengers cannot be assigned to a cancelled flight." },
      { status: 409 },
    );
  }

  const body = (await req.json()) as {
    passengerIds?: unknown;
    groupId?: unknown;
    groupType?: unknown;
  };

  let requested: string[] = [];
  const groupType = String(body.groupType || "");
  const groupId = String(body.groupId || "");
  if (groupId && (groupType === "umrah" || groupType === "hajj")) {
    if (!mongoose.isValidObjectId(groupId)) {
      return NextResponse.json({ error: "validation_error", message: "Selected group is invalid." }, { status: 400 });
    }
    if (groupType === "umrah") {
      const exists = await UmrahGroup.exists({ _id: groupId, isDeleted: false });
      if (!exists) return NextResponse.json({ error: "not_found", message: "Umrah group not found." }, { status: 404 });
      requested = await passengerIdsForUmrahGroup(groupId);
    } else {
      const regs = await HajjRegistration.find({ seasonId: groupId }).select("passengerId").lean();
      requested = regs.map((r) => String(r.passengerId));
    }
  } else if (Array.isArray(body.passengerIds)) {
    requested = body.passengerIds.map((v) => String(v)).filter((v) => mongoose.isValidObjectId(v));
  }

  requested = [...new Set(requested)];
  if (requested.length === 0) {
    return NextResponse.json({ error: "validation_error", message: "Select at least one passenger." }, { status: 400 });
  }
  if (requested.length > 500) {
    return NextResponse.json({ error: "validation_error", message: "At most 500 passengers can be assigned at once." }, { status: 400 });
  }

  const passengers = await Passenger.find({ _id: { $in: requested }, isDeleted: false })
    .select("_id ageCategory")
    .lean();
  const paxMap = new Map(passengers.map((p) => [String(p._id), String(p.ageCategory || "adult")]));
  const validIds = requested.filter((pid) => paxMap.has(pid));
  if (validIds.length === 0) {
    return NextResponse.json({ error: "validation_error", message: "No matching passengers were found." }, { status: 400 });
  }

  const existing = await FlightPassenger.find({ flightId: id }).select("passengerId seatOccupancy").lean();
  const existingSet = new Set(existing.map((e) => String(e.passengerId)));
  const seatsUsed = existing.reduce((s, e) => s + Number(e.seatOccupancy || 0), 0);
  const toAdd = validIds.filter((pid) => !existingSet.has(pid));
  const seatsAdding = toAdd.reduce((s, pid) => s + seatOccupancyFor(paxMap.get(pid)), 0);
  const capacity = flight.seatCapacity === null || flight.seatCapacity === undefined ? null : Number(flight.seatCapacity);

  if (capacity !== null && seatsUsed + seatsAdding > capacity) {
    return NextResponse.json(
      {
        error: "over_capacity",
        message: `Capacity ${capacity} exceeded: ${seatsUsed} seat(s) used, trying to add ${seatsAdding}.`,
        details: { capacity, seatsUsed, availableSeats: Math.max(0, capacity - seatsUsed), adding: seatsAdding },
      },
      { status: 409 },
    );
  }

  if (toAdd.length) {
    const docs = toAdd.map((pid) => ({
      flightId: id,
      passengerId: pid,
      seatOccupancy: seatOccupancyFor(paxMap.get(pid)),
      assignedBy: session.id,
      assignedByName: session.name,
    }));
    try {
      await FlightPassenger.insertMany(docs, { ordered: false });
    } catch (err) {
      const code = (err as { code?: number })?.code;
      // 11000 duplicates from a concurrent request are fine; anything else is a real failure.
      if (code !== 11000 && !(Array.isArray((err as { writeErrors?: unknown[] }).writeErrors))) throw err;
    }
    const addedCount = await FlightPassenger.countDocuments({ flightId: id, passengerId: { $in: toAdd } });
    if (addedCount > 0) {
      await FlightSegment.updateOne(
        { _id: id },
        {
          $push: {
            history: {
              action: "Passengers assigned",
              summary: `${addedCount} passenger(s) assigned${validIds.length - toAdd.length ? `, ${validIds.length - toAdd.length} already assigned` : ""}`,
              changedBy: session.id,
              changedByName: session.name,
              changedAt: new Date(),
              meta: { count: addedCount },
            },
          },
        },
      );
    }
  }

  const totalAssigned = await FlightPassenger.countDocuments({ flightId: id });
  try {
    const { reconcileFlightReminderJobs } = await import("@/lib/travel/sms");
    await reconcileFlightReminderJobs();
  } catch {
    /* reminder reconciliation must never block passenger assignment */
  }
  return NextResponse.json({
    data: {
      assigned: toAdd.length,
      alreadyAssigned: validIds.length - toAdd.length,
      invalid: requested.length - validIds.length,
      totalPax: totalAssigned,
    },
  });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const sp = req.nextUrl.searchParams;
  let passengerIds: string[] = sp.getAll("passengerId").filter((v) => mongoose.isValidObjectId(v));
  if (!passengerIds.length) {
    const body = await req.json().catch(() => ({}));
    if (Array.isArray(body?.passengerIds)) {
      passengerIds = body.passengerIds.map((v: unknown) => String(v)).filter((v: string) => mongoose.isValidObjectId(v));
    }
  }
  if (!passengerIds.length) {
    return NextResponse.json({ error: "validation_error", message: "Passenger is required." }, { status: 400 });
  }

  const result = await FlightPassenger.deleteMany({ flightId: id, passengerId: { $in: passengerIds } });
  if (result.deletedCount > 0) {
    await FlightSegment.updateOne(
      { _id: id },
      {
        $push: {
          history: {
            action: "Passenger removed",
            summary: `${result.deletedCount} passenger(s) removed from this flight`,
            changedBy: session.id,
            changedByName: session.name,
            changedAt: new Date(),
            meta: { count: result.deletedCount },
          },
        },
      },
    );
  }
  try {
    const { reconcileFlightReminderJobs } = await import("@/lib/travel/sms");
    await reconcileFlightReminderJobs();
  } catch {
    /* reminder reconciliation must never block passenger removal */
  }
  return NextResponse.json({ data: { removed: result.deletedCount } });
}