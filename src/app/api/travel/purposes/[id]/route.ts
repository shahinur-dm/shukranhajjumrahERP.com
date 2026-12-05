import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelInvoice, WorkPurpose } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:purposes.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const purpose = await WorkPurpose.findById(id);
  if (!purpose) return NextResponse.json({ error: "not_found" }, { status: 404 });

  if (body.name !== undefined) purpose.name = String(body.name).trim();
  if (body.nameBn !== undefined) purpose.nameBn = String(body.nameBn).trim();
  if (body.category !== undefined) purpose.category = body.category;
  if (body.description !== undefined) purpose.description = String(body.description).trim();
  if (typeof body.isActive === "boolean") purpose.isActive = body.isActive;
  if (body.sortOrder !== undefined) purpose.sortOrder = Number(body.sortOrder);
  if (Array.isArray(body.formFields)) purpose.formFields = body.formFields;
  await purpose.save();

  await recordTravelAudit({
    module: "purposes",
    entityType: "WorkPurpose",
    entityId: id,
    action: "update",
    summary: `Updated purpose "${purpose.name}" (active=${purpose.isActive})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: purpose });
}

export async function DELETE(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:purposes.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;

  const purpose = await WorkPurpose.findById(id);
  if (!purpose) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (purpose.isSystem) {
    return NextResponse.json(
      { error: "system_purpose_protected", message: "System purposes cannot be deleted; deactivate instead." },
      { status: 409 },
    );
  }

  const usedCount = await TravelInvoice.countDocuments({ purposeId: id });
  if (usedCount > 0) {
    return NextResponse.json(
      {
        error: "in_use",
        message: "This purpose is used in historical transactions and cannot be deleted. Deactivate it instead.",
      },
      { status: 409 },
    );
  }

  await WorkPurpose.deleteOne({ _id: id });

  await recordTravelAudit({
    module: "purposes",
    entityType: "WorkPurpose",
    entityId: id,
    action: "delete",
    summary: `Deleted unused purpose "${purpose.name}"`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ ok: true });
}
