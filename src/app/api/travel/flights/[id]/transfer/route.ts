import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { seatOccupancyFor } from "@/lib/travel/flights";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { FlightPassenger, FlightSegment, Passenger } from "@/models/travel";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = (await req.json()) as { passengerIds?: unknown; targetFlightId?: unknown };
  const targetId = String(body.targetFlightId || "");
  const passengerIds = Array.isArray(body.passengerIds)
    ? [...new Set(body.passengerIds.map((v) => String(v)).filter((v) => mongoose.isValidObjectId(v)))]
    : [];
  if (!mongoose.isValidObjectId(targetId)) {
    return NextResponse.json({ error: "validation_error", message: "Target flight is required." }, { status: 400 });
  }
  if (targetId === id) {
    return NextResponse.json({ error: "validation_error", message: "Source and target flight are the same." }, { status: 400 });
  }
  if (!passengerIds.length) {
    return NextResponse.json({ error: "validation_error", message: "Select at least one passenger to transfer." }, { status: 400 });
  }

  const [source, target] = await Promise.all([
    FlightSegment.findById(id).select("flightReference flightNumber"),
    FlightSegment.findById(targetId).select("status seatCapacity flightReference flightNumber"),
  ]);
  if (!source || !target) return NextResponse.json({ error: "not_found", message: "Flight not found." }, { status: 404 });
  if (target.status === "cancelled") {
    return NextResponse.json(
      { error: "target_cancelled", message: "Passengers cannot be transferred to a cancelled flight." },
      { status: 409 },
    );
  }

  // Only transfer passengers that are on the source flight.
  const sourceAssignments = await FlightPassenger.find({ flightId: id, passengerId: { $in: passengerIds } })
    .select("passengerId seatOccupancy")
    .lean();
  const moving = sourceAssignments.map((a) => String(a.passengerId));
  if (!moving.length) {
    return NextResponse.json({ error: "validation_error", message: "None of the selected passengers are on this flight." }, { status: 400 });
  }

  const passengers = await Passenger.find({ _id: { $in: moving }, isDeleted: false })
    .select("_id ageCategory")
    .lean();
  const ageMap = new Map(passengers.map((p) => [String(p._id), String(p.ageCategory || "adult")]));

  const targetExisting = await FlightPassenger.find({ flightId: targetId, passengerId: { $in: moving } })
    .select("passengerId")
    .lean();
  const alreadyOnTarget = new Set(targetExisting.map((a) => String(a.passengerId)));
  const toAdd = moving.filter((pid) => !alreadyOnTarget.has(pid));

  if (toAdd.length) {
    const targetSeats = await FlightPassenger.find({ flightId: targetId }).select("seatOccupancy").lean();
    const seatsUsed = targetSeats.reduce((s, a) => s + Number(a.seatOccupancy || 0), 0);
    const seatsAdding = toAdd.reduce((s, pid) => s + seatOccupancyFor(ageMap.get(pid)), 0);
    const capacity = target.seatCapacity === null || target.seatCapacity === undefined ? null : Number(target.seatCapacity);
    if (capacity !== null && seatsUsed + seatsAdding > capacity) {
      return NextResponse.json(
        {
          error: "over_capacity",
          message: `Target flight capacity ${capacity} exceeded (${seatsUsed} used, adding ${seatsAdding}).`,
          details: { capacity, seatsUsed, seatsAdding },
        },
        { status: 409 },
      );
    }

    await FlightPassenger.insertMany(
      toAdd.map((pid) => ({
        flightId: targetId,
        passengerId: pid,
        seatOccupancy: seatOccupancyFor(ageMap.get(pid)),
        assignedBy: session.id,
        assignedByName: session.name,
      })),
      { ordered: false },
    ).catch((err) => {
      const hasWriteErrors = Array.isArray((err as { writeErrors?: unknown[] }).writeErrors);
      if (!hasWriteErrors) throw err;
    });
  }

  const removed = await FlightPassenger.deleteMany({ flightId: id, passengerId: { $in: moving } });

  const actor = {
    changedBy: session.id,
    changedByName: session.name,
    changedAt: new Date(),
  };
  if (toAdd.length) {
    await FlightSegment.updateOne(
      { _id: targetId },
      {
        $push: {
          history: {
            action: "Passenger transferred in",
            summary: `${toAdd.length} passenger(s) transferred in from ${source.flightReference || source.flightNumber}`,
            ...actor,
            meta: { count: toAdd.length, fromFlightId: id },
          },
        },
      },
    );
  }
  await FlightSegment.updateOne(
    { _id: id },
    {
      $push: {
        history: {
          action: "Passenger transferred out",
          summary: `${moving.length} passenger(s) transferred to ${target.flightReference || target.flightNumber}`,
          ...actor,
          meta: { count: moving.length, toFlightId: targetId },
        },
      },
    },
  );

  try {
    const { reconcileFlightReminderJobs } = await import("@/lib/travel/sms");
    await reconcileFlightReminderJobs();
  } catch {
    /* reminder reconciliation must never block passenger transfer */
  }

  return NextResponse.json({
    data: { transferred: moving.length, addedToTarget: toAdd.length, alreadyOnTarget: moving.length - toAdd.length, removed },
  });
}
