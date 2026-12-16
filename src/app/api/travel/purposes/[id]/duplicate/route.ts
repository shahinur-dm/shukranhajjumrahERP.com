import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  defaultPurposeColor,
  defaultPurposeIcon,
  normalizePurposeCode,
  sanitizePurposeColor,
  sanitizePurposeFields,
  sanitizePurposeIcon,
  type PurposeFieldDef,
} from "@/lib/travel/purpose-schema";
import { WorkPurpose } from "@/models/travel";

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

/** Duplicate only configuration (never invoices, payments or system identity). */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:purposes.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const source = await WorkPurpose.findById(id).lean();
  if (!source) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const name = String(body.name || "").trim().slice(0, 120);
  const code = normalizePurposeCode(body.code || "");
  if (!name || !code) {
    return NextResponse.json(
      { error: "validation_error", message: "A new unique service name and code are required to duplicate the configuration." },
      { status: 400 },
    );
  }
  const dup = await WorkPurpose.findOne({ code }).lean();
  if (dup) {
    return NextResponse.json({ error: "duplicate_code", message: `Purpose code "${code}" already exists.` }, { status: 409 });
  }

  const activeSourceFields = plainFields(source.formFields as unknown[]).filter((f) => !f.archived);
  const sanitized = sanitizePurposeFields(activeSourceFields);
  if (sanitized.errors.length) {
    return NextResponse.json({ error: "validation_error", message: sanitized.errors.join(" "), errors: sanitized.errors }, { status: 400 });
  }

  const icon = sanitizePurposeIcon(source.icon, defaultPurposeIcon(code, source.category));
  const color = sanitizePurposeColor(source.color, defaultPurposeColor(code, source.category));
  const created = await WorkPurpose.create({
    code,
    name,
    nameBn: String(source.nameBn || ""),
    category: source.category || "other",
    description: source.description || "",
    isActive: true,
    isSystem: false,
    sortOrder: 50,
    icon,
    color,
    schemaVersion: 1,
    formFields: sanitized.fields.map((f) => ({ ...f, archived: false })),
  });

  await recordTravelAudit({
    module: "purposes",
    entityType: "WorkPurpose",
    entityId: String(created._id),
    action: "duplicate",
    summary: `Duplicated configuration "${source.name}" (${source.code}) into "${name}" (${code})`,
    actorId: session.id,
    actorName: session.name,
    meta: { sourceId: id, sourceCode: source.code, code, fields: sanitized.fields.length },
  });

  return NextResponse.json(
    { data: { ...(created.toObject() as Record<string, unknown>), usageCount: 0 } },
    { status: 201 },
  );
}
