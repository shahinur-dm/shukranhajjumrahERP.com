import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelSettings } from "@/models/travel";

export async function GET() {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();
  const doc = await TravelSettings.findOne({ key: "default" }).lean();
  return NextResponse.json({ data: doc });
}

export async function PUT(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:purposes.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json();

  const adultMinAge = Math.max(1, Number(body.adultMinAge ?? 12));
  const childMinAge = Math.max(0, Number(body.childMinAge ?? 2));
  if (childMinAge >= adultMinAge) {
    return NextResponse.json(
      { error: "invalid_age_thresholds", message: "Child minimum age must be less than Adult minimum age." },
      { status: 400 },
    );
  }

  const update: Record<string, unknown> = {
    adultMinAge,
    childMinAge,
  };
  if (typeof body.agePolicyNote === "string") update.agePolicyNote = body.agePolicyNote.trim();
  if (typeof body.zktecoHost === "string") update.zktecoHost = body.zktecoHost.trim();
  if (body.zktecoPort != null) update.zktecoPort = Number(body.zktecoPort) || 4370;
  if (typeof body.zktecoDeviceId === "string") update.zktecoDeviceId = body.zktecoDeviceId.trim();
  if (typeof body.zktecoCommKey === "string") update.zktecoCommKey = body.zktecoCommKey.trim();
  if (typeof body.zktecoEnabled === "boolean") update.zktecoEnabled = body.zktecoEnabled;

  const updated = await TravelSettings.findOneAndUpdate(
    { key: "default" },
    { $set: update },
    { new: true, upsert: true },
  ).lean();

  await recordTravelAudit({
    module: "settings",
    entityType: "TravelSettings",
    entityId: "default",
    action: "update",
    summary: `Updated travel settings (Adult >= ${adultMinAge}, Child >= ${childMinAge})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: updated });
}
