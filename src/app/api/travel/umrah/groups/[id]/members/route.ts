import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { assignPassengerToUmrahGroupAtomic } from "@/lib/travel/invoice-service";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { AgentLedgerEntry, TravelInvoice, UmrahGroup, UmrahGroupMember } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:umrah.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const { id } = await ctx.params;
  const body = await req.json();

  if (!body.passengerId) {
    return NextResponse.json({ error: "passenger_required" }, { status: 400 });
  }

  const group = await UmrahGroup.findById(id).select("isActive").lean() as { isActive?: boolean } | null;
  if (!group) return NextResponse.json({ error: "group_not_found" }, { status: 404 });
  if (group.isActive === false) {
    return NextResponse.json(
      { error: "group_inactive", message: "This group is inactive. Reactivate it before adding members." },
      { status: 409 },
    );
  }

  try {
    const result = await assignPassengerToUmrahGroupAtomic({
      groupId: id,
      passengerId: String(body.passengerId),
      packageSubOption: body.packageSubOption ? String(body.packageSubOption).trim() : "",
      agreedPrice: body.agreedPrice != null ? Number(body.agreedPrice) : undefined,
      notes: body.notes ? String(body.notes).trim() : "",
      actorId: session.id,
      actorName: session.name,
    });
    return NextResponse.json({ data: result }, { status: 201 });
  } catch (err) {
    const code = err instanceof Error ? err.message : "error";
    if (code === "duplicate_group_member") {
      return NextResponse.json(
        { error: code, message: "Passenger is already assigned to this Umrah group." },
        { status: 409 },
      );
    }
    if (code === "already_in_active_group") {
      const details = (err as Error & { details?: Record<string, unknown> }).details || {};
      return NextResponse.json(
        {
          error: code,
          message: "This passenger belongs to another active Umrah group.",
          details,
        },
        { status: 409 },
      );
    }
    if (code === "membership_busy") {
      return NextResponse.json(
        { error: code, message: "Another membership operation is in progress for this passenger or group. Please retry." },
        { status: 409 },
      );
    }
    if (code === "group_capacity_exceeded") {
      return NextResponse.json(
        { error: code, message: "Group Pax Limit reached. Cannot assign more passengers." },
        { status: 400 },
      );
    }
    if (code === "group_not_found" || code === "passenger_not_found") {
      return NextResponse.json({ error: code }, { status: 404 });
    }
    return NextResponse.json({ error: code }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:umrah.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const memberId = req.nextUrl.searchParams.get("memberId");
  if (!memberId) return NextResponse.json({ error: "memberId_required" }, { status: 400 });

  const member = await UmrahGroupMember.findOne({ _id: memberId, groupId: id });
  if (!member) return NextResponse.json({ error: "not_found" }, { status: 404 });

  if (member.invoiceId) {
    const inv = await TravelInvoice.findById(member.invoiceId);
    if (inv && inv.paidAmount > 0) {
      return NextResponse.json(
        {
          error: "has_payments",
          message: "Cannot remove passenger with recorded payments on group invoice. Issue a refund or void payment first.",
        },
        { status: 409 },
      );
    }
    if (inv && !inv.isVoided) {
      inv.isVoided = true;
      inv.voidReason = "Removed from Umrah group";
      await inv.save();
      await AgentLedgerEntry.create({
        agentId: inv.agentId || undefined,
        clientType: inv.clientType,
        passengerId: inv.passengerId,
        invoiceId: inv._id,
        entryType: "adjustment",
        debit: 0,
        credit: inv.totalAmount,
        referenceNo: inv.invoiceNo,
        note: "Reversal: passenger removed from Umrah group",
        createdBy: session.id,
      });
    }
  }

  await UmrahGroupMember.deleteOne({ _id: memberId });
  await UmrahGroup.updateOne({ _id: id, status: "full" }, { $set: { status: "open" } });

  await recordTravelAudit({
    module: "umrah",
    entityType: "UmrahGroupMember",
    entityId: memberId,
    action: "remove",
    summary: `Removed passenger from Umrah group ${id}`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ ok: true });
}
