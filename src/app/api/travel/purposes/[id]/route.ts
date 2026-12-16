import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  PURPOSE_DEFAULT_CATEGORIES,
  defaultPurposeColor,
  defaultPurposeIcon,
  fieldsSignature,
  normalizePurposeCode,
  resolvePurposeCategory,
  sanitizePurposeColor,
  sanitizePurposeFields,
  sanitizePurposeIcon,
  type PurposeFieldDef,
} from "@/lib/travel/purpose-schema";
import { TravelInvoice, WorkPurpose } from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

function plainFields(fields: unknown[] | undefined): PurposeFieldDef[] {
  return (fields || []).map((raw) => {
    const f = raw as Record<string, unknown>;
    return {
      key: String(f.key || ""),
      label: String(f.label || ""),
      labelBn: String(f.labelBn || ""),
      type: String(f.type || "text") as PurposeFieldDef["type"],
      required: Boolean(f.required),
      options: Array.isArray(f.options) ? f.options.map(String) : [],
      placeholder: String(f.placeholder || ""),
      helpText: String(f.helpText || ""),
      defaultValue: String(f.defaultValue || ""),
      archived: Boolean(f.archived),
      condition: (f.condition || null) as PurposeFieldDef["condition"],
    };
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:purposes.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));

  const purpose = await WorkPurpose.findById(id);
  if (!purpose) return NextResponse.json({ error: "not_found" }, { status: 404 });

  // The service code is a stable identifier used by historical invoices and
  // reporting. It is never editable, for system or custom services.
  if (body.code !== undefined && normalizePurposeCode(body.code) !== purpose.code) {
    return NextResponse.json(
      { error: "code_immutable", message: `Service code "${purpose.code}" is a stable identifier and cannot be changed.` },
      { status: 400 },
    );
  }

  const previousFields = plainFields(purpose.formFields as unknown[]);
  const previousActive = purpose.isActive !== false;
  const metaChanged: string[] = [];

  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 120);
    if (!name) return NextResponse.json({ error: "name_required", message: "Service name is required." }, { status: 400 });
    if (name !== purpose.name) {
      purpose.name = name;
      metaChanged.push("name");
    }
  }
  if (body.nameBn !== undefined && String(body.nameBn).trim() !== (purpose.nameBn || "")) {
    purpose.nameBn = String(body.nameBn).trim();
    metaChanged.push("nameBn");
  }
  if (body.category !== undefined) {
    const existingCategories = [
      ...new Set([
        ...PURPOSE_DEFAULT_CATEGORIES,
        ...((await WorkPurpose.find({}).select("category").lean()) as Array<{ category?: string }>)
          .map((p) => String(p.category || "")).filter(Boolean),
      ]),
    ];
    const category = resolvePurposeCategory(body.category, existingCategories);
    if (category !== purpose.category) {
      purpose.category = category;
      metaChanged.push("category");
    }
  }
  if (body.description !== undefined && String(body.description).trim().slice(0, 500) !== (purpose.description || "")) {
    purpose.description = String(body.description).trim().slice(0, 500);
    metaChanged.push("description");
  }
  if (body.sortOrder !== undefined && Number.isFinite(Number(body.sortOrder)) && Number(body.sortOrder) !== purpose.sortOrder) {
    purpose.sortOrder = Number(body.sortOrder);
    metaChanged.push("sortOrder");
  }
  if (body.icon !== undefined) {
    const icon = sanitizePurposeIcon(body.icon, purpose.icon || defaultPurposeIcon(purpose.code, purpose.category));
    if (icon !== (purpose.icon || "")) {
      purpose.icon = icon;
      metaChanged.push("icon");
    }
  }
  if (body.color !== undefined) {
    const color = sanitizePurposeColor(body.color, purpose.color || defaultPurposeColor(purpose.code, purpose.category));
    if (color !== (purpose.color || "")) {
      purpose.color = color;
      metaChanged.push("color");
    }
  }
  if (typeof body.isActive === "boolean" && body.isActive !== purpose.isActive) {
    purpose.isActive = body.isActive;
  }

  let fieldsChanged = false;
  let fieldChanges: { added: string[]; updated: string[]; archived: string[]; restored: string[] } = {
    added: [],
    updated: [],
    archived: [],
    restored: [],
  };
  if (Array.isArray(body.formFields)) {
    const sanitized = sanitizePurposeFields(body.formFields, { existingFields: previousFields });
    if (sanitized.errors.length) {
      return NextResponse.json(
        { error: "validation_error", message: sanitized.errors.join(" "), errors: sanitized.errors },
        { status: 400 },
      );
    }
    fieldsChanged = fieldsSignature(previousFields) !== fieldsSignature(sanitized.fields);
    fieldChanges = {
      added: sanitized.added,
      updated: sanitized.updated,
      archived: sanitized.archivedKeys,
      restored: sanitized.restoredKeys,
    };
    if (fieldsChanged) {
      purpose.formFields = sanitized.fields as never;
      purpose.schemaVersion = (Number(purpose.schemaVersion) || 1) + 1;
    }
  }

  await purpose.save();

  if (metaChanged.length) {
    await recordTravelAudit({
      module: "purposes",
      entityType: "WorkPurpose",
      entityId: id,
      action: "update",
      summary: `Updated service "${purpose.name}" (${metaChanged.join(", ")})`,
      actorId: session.id,
      actorName: session.name,
      meta: { changed: metaChanged, category: purpose.category },
    });
  }
  if (typeof body.isActive === "boolean" && body.isActive !== previousActive) {
    await recordTravelAudit({
      module: "purposes",
      entityType: "WorkPurpose",
      entityId: id,
      action: body.isActive ? "activate" : "deactivate",
      summary: `${body.isActive ? "Activated" : "Deactivated"} service "${purpose.name}" (${purpose.code})`,
      actorId: session.id,
      actorName: session.name,
      meta: { code: purpose.code, usageCount: await TravelInvoice.countDocuments({ purposeId: id, isVoided: false }) },
    });
  }
  if (fieldsChanged) {
    await recordTravelAudit({
      module: "purposes",
      entityType: "WorkPurpose",
      entityId: id,
      action: "fields_updated",
      summary: `Updated dynamic fields for "${purpose.name}" (schema v${purpose.schemaVersion})`,
      actorId: session.id,
      actorName: session.name,
      meta: fieldChanges,
    });
  }

  return NextResponse.json({ data: { ...(purpose.toObject() as Record<string, unknown>), usageCount: await TravelInvoice.countDocuments({ purposeId: id, isVoided: false }) } });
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
