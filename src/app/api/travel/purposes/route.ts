import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import {
  PURPOSE_DEFAULT_CATEGORIES,
  defaultPurposeColor,
  defaultPurposeIcon,
  normalizePurposeCode,
  resolvePurposeCategory,
  sanitizePurposeColor,
  sanitizePurposeFields,
  sanitizePurposeIcon,
} from "@/lib/travel/purpose-schema";
import { TravelInvoice, WorkPurpose } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:purposes.view");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const activeOnly = req.nextUrl.searchParams.get("activeOnly") === "1";
  const allPurposes = await WorkPurpose.find({}).sort({ sortOrder: 1, name: 1 }).lean();
  const purposes = activeOnly ? allPurposes.filter((p) => p.isActive !== false) : allPurposes;

  const usageAgg = await TravelInvoice.aggregate([
    { $match: { isVoided: false } },
    { $group: { _id: "$purposeId", count: { $sum: 1 } } },
  ]);
  const usageMap = new Map<string, number>();
  for (const row of usageAgg) usageMap.set(String(row._id), Number(row.count || 0));
  const uniqueInvoiceCount = await TravelInvoice.countDocuments({ isVoided: false });

  const data = purposes.map((p) => ({
    ...p,
    usageCount: usageMap.get(String(p._id)) || 0,
  }));

  // KPI counts are always derived from the complete database state, not hardcoded.
  const categories = [
    ...new Set<string>([
      ...PURPOSE_DEFAULT_CATEGORIES,
      ...allPurposes.map((p) => String((p as { category?: string }).category || "other").trim().toLowerCase()).filter(Boolean),
    ]),
  ].sort((a, b) => a.localeCompare(b));
  const usedServices = allPurposes.filter((p) => (usageMap.get(String(p._id)) || 0) > 0).length;
  const summary = {
    totalServices: allPurposes.length,
    activeServices: allPurposes.filter((p) => p.isActive !== false).length,
    inactiveServices: allPurposes.filter((p) => p.isActive === false).length,
    categoryCount: categories.length,
    systemServices: allPurposes.filter((p) => Boolean(p.isSystem)).length,
    customServices: allPurposes.filter((p) => !p.isSystem).length,
    usedServices,
    unusedServices: allPurposes.length - usedServices,
    totalUsageCount: [...usageMap.values()].reduce((sum, n) => sum + n, 0),
    uniqueInvoiceCount,
  };

  return NextResponse.json({
    data,
    summary,
    categories,
    capabilities: {
      canManage: hasTravelPermission(session.role, "travel:purposes.manage"),
      canZkteco: hasTravelPermission(session.role, "travel:zkteco.manage"),
      canViewInvoices: hasTravelPermission(session.role, "travel:invoices.view"),
    },
  });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:purposes.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json().catch(() => ({}));
  const name = String(body.name || "").trim().slice(0, 120);
  const rawCode = normalizePurposeCode(body.code || name);

  if (!name || !rawCode) {
    return NextResponse.json(
      { error: "validation_error", message: "Purpose name and a valid service code are required." },
      { status: 400 },
    );
  }

  const dup = await WorkPurpose.findOne({ code: rawCode }).lean();
  if (dup) {
    return NextResponse.json(
      { error: "duplicate_code", message: `Purpose code "${rawCode}" already exists.` },
      { status: 409 },
    );
  }

  const existingCategories = [
    ...new Set([
      ...PURPOSE_DEFAULT_CATEGORIES,
      ...((await WorkPurpose.find({}).select("category").lean()) as Array<{ category?: string }>)
        .map((p) => String(p.category || "")).filter(Boolean),
    ]),
  ];
  const category = resolvePurposeCategory(body.category, existingCategories);
  const sanitized = sanitizePurposeFields(body.formFields);
  if (sanitized.errors.length) {
    return NextResponse.json(
      { error: "validation_error", message: sanitized.errors.join(" "), errors: sanitized.errors },
      { status: 400 },
    );
  }
  const icon = sanitizePurposeIcon(body.icon, defaultPurposeIcon(rawCode, category));
  const color = sanitizePurposeColor(body.color, defaultPurposeColor(rawCode, category));

  // A new purpose always starts as a non-system definition; privileged system
  // behavior can never be inherited from request input.
  const created = await WorkPurpose.create({
    code: rawCode,
    name,
    nameBn: String(body.nameBn || "").trim(),
    category,
    description: String(body.description || "").trim().slice(0, 500),
    isActive: body.isActive !== false,
    isSystem: false,
    sortOrder: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : 50,
    icon,
    color,
    schemaVersion: 1,
    formFields: sanitized.fields,
  });

  await recordTravelAudit({
    module: "purposes",
    entityType: "WorkPurpose",
    entityId: String(created._id),
    action: "create",
    summary: `Created service "${name}" (${rawCode})`,
    actorId: session.id,
    actorName: session.name,
    meta: { code: rawCode, category, fields: sanitized.fields.length },
  });

  return NextResponse.json({ data: { ...(created.toObject() as Record<string, unknown>), usageCount: 0 } }, { status: 201 });
}
