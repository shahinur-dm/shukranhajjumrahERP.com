import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { FlightSegment, UmrahGroup } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

/** Link an existing flight segment to this Umrah group (does not assign passengers). */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:umrah.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();
  const flightId = String(body.flightId || "");
  if (!flightId) return NextResponse.json({ error: "flight_required" }, { status: 400 });

  const [group, flight] = await Promise.all([
    UmrahGroup.findOne({ _id: id, isDeleted: false }).lean() as Promise<{ _id: unknown; groupName: string; groupCode: string } | null>,
    FlightSegment.findById(flightId),
  ]);
  if (!group) return NextResponse.json({ error: "group_not_found" }, { status: 404 });
  if (!flight) return NextResponse.json({ error: "flight_not_found" }, { status: 404 });

  if (flight.umrahGroupId && String(flight.umrahGroupId) !== String(group._id)) {
    const other = await UmrahGroup.findById(flight.umrahGroupId).select("groupName groupCode").lean() as
      | { groupName?: string; groupCode?: string }
      | null;
    return NextResponse.json(
      {
        error: "flight_linked_other_group",
        message: `This flight is already linked to ${other?.groupName || "another group"}${other?.groupCode ? ` (${other.groupCode})` : ""}. Unlink it there first, or share it by assigning passengers directly.`,
        linkedGroup: other ? { groupCode: other.groupCode || "", groupName: other.groupName || "" } : null,
      },
      { status: 409 },
    );
  }
  if (String(flight.umrahGroupId || "") === String(group._id)) {
    return NextResponse.json({ data: { linked: true, alreadyLinked: true } });
  }

  flight.umrahGroupId = group._id as never;
  flight.history = [
    ...(flight.history || []),
    {
      action: "group_linked",
      summary: `Linked to Umrah group ${group.groupCode} (${group.groupName})`,
      changedBy: session.id,
      changedByName: session.name,
      changedAt: new Date(),
      meta: { groupId: String(group._id) },
    },
  ] as never;
  flight.updatedBy = session.id as never;
  await flight.save();

  await recordTravelAudit({
    module: "umrah",
    entityType: "UmrahGroup",
    entityId: id,
    action: "flight_link",
    summary: `Linked flight ${flight.flightNumber || ""} (${flight.flightReference}) to group ${group.groupCode}`,
    meta: { groupId: id, flightId },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: { linked: true } }, { status: 201 });
}

/** Unlink a flight from this group. The flight and its passenger assignments are preserved. */
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:umrah.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const flightId = req.nextUrl.searchParams.get("flightId") || "";
  if (!flightId) return NextResponse.json({ error: "flight_required" }, { status: 400 });

  const [group, flight] = await Promise.all([
    UmrahGroup.findOne({ _id: id, isDeleted: false }).lean() as Promise<{ _id: unknown; groupName: string; groupCode: string } | null>,
    FlightSegment.findById(flightId),
  ]);
  if (!group) return NextResponse.json({ error: "group_not_found" }, { status: 404 });
  if (!flight) return NextResponse.json({ error: "flight_not_found" }, { status: 404 });
  if (String(flight.umrahGroupId || "") !== String(group._id)) {
    return NextResponse.json({ error: "flight_not_linked" }, { status: 400 });
  }

  flight.umrahGroupId = null as never;
  flight.history = [
    ...(flight.history || []),
    {
      action: "group_unlinked",
      summary: `Unlinked from Umrah group ${group.groupCode} (${group.groupName}) — flight preserved`,
      changedBy: session.id,
      changedByName: session.name,
      changedAt: new Date(),
      meta: { groupId: String(group._id) },
    },
  ] as never;
  flight.updatedBy = session.id as never;
  await flight.save();

  await recordTravelAudit({
    module: "umrah",
    entityType: "UmrahGroup",
    entityId: id,
    action: "flight_unlink",
    summary: `Unlinked flight ${flight.flightNumber || ""} (${flight.flightReference}) from group ${group.groupCode} (flight preserved)`,
    meta: { groupId: id, flightId },
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: { unlinked: true } });
}
