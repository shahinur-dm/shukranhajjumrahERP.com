import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelInvoice, WorkPurpose } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:purposes.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const activeOnly = req.nextUrl.searchParams.get("activeOnly") === "1";
  const filter = activeOnly ? { isActive: true } : {};

  const purposes = await WorkPurpose.find(filter).sort({ sortOrder: 1, name: 1 }).lean();
  const usageAgg = await TravelInvoice.aggregate([
    { $match: { isVoided: false } },
    { $group: { _id: "$purposeId", count: { $sum: 1 } } },
  ]);
  const usageMap = new Map<string, number>();
  for (const row of usageAgg) usageMap.set(String(row._id), Number(row.count || 0));

  const data = purposes.map((p) => ({
    ...p,
    usageCount: usageMap.get(String(p._id)) || 0,
  }));

  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:purposes.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const name = String(body.name || "").trim();
  const rawCode = String(body.code || name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!name || !rawCode) {
    return NextResponse.json({ error: "validation_error", message: "Purpose name is required." }, { status: 400 });
  }

  const dup = await WorkPurpose.findOne({ code: rawCode }).lean();
  if (dup) {
    return NextResponse.json({ error: "duplicate_code", message: `Purpose code "${rawCode}" already exists.` }, { status: 409 });
  }

  const formFields = Array.isArray(body.formFields) ? body.formFields : [];
  const created = await WorkPurpose.create({
    code: rawCode,
    name,
    nameBn: String(body.nameBn || "").trim(),
    category: body.category || "other",
    description: String(body.description || "").trim(),
    isActive: body.isActive !== false,
    isSystem: false,
    sortOrder: Number(body.sortOrder || 50),
    formFields,
  });

  await recordTravelAudit({
    module: "purposes",
    entityType: "WorkPurpose",
    entityId: String(created._id),
    action: "create",
    summary: `Created work purpose "${name}" (${rawCode})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: created }, { status: 201 });
}
