import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, recordTravelAudit } from "@/lib/travel/defaults";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { AGE_POLICY_DEFAULTS } from "@/lib/travel/purpose-schema";
import { TravelSettings } from "@/models/travel";

function policyFrom(settings: Record<string, unknown> | null) {
  return {
    childMinAge: Number(settings?.childMinAge ?? AGE_POLICY_DEFAULTS.childMinAge),
    adultMinAge: Number(settings?.adultMinAge ?? AGE_POLICY_DEFAULTS.adultMinAge),
    agePolicyNote: String(settings?.agePolicyNote ?? AGE_POLICY_DEFAULTS.agePolicyNote),
  };
}

export async function GET() {
  const { session, error } = await requireTravelPermission("travel:purposes.view");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const settings = (await TravelSettings.findOne({ key: "default" }).lean()) as Record<string, unknown> | null;
  return NextResponse.json({
    data: policyFrom(settings),
    defaults: AGE_POLICY_DEFAULTS,
    capabilities: { canManage: hasTravelPermission(session.role, "travel:purposes.manage") },
  });
}

export async function PUT(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:purposes.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();
  const body = await req.json().catch(() => ({}));

  const childMinAge = Number(body.childMinAge);
  const adultMinAge = Number(body.adultMinAge);
  if (
    !Number.isInteger(childMinAge) ||
    !Number.isInteger(adultMinAge) ||
    childMinAge < 0 ||
    adultMinAge < 1 ||
    childMinAge > 98 ||
    adultMinAge > 99 ||
    childMinAge >= adultMinAge
  ) {
    return NextResponse.json(
      {
        error: "invalid_age_thresholds",
        message: "Age thresholds must be whole years with 0 ≤ Child minimum < Adult minimum ≤ 99.",
      },
      { status: 400 },
    );
  }
  const agePolicyNote = String(body.agePolicyNote ?? "").trim().slice(0, 500);
  const previous = policyFrom((await TravelSettings.findOne({ key: "default" }).lean()) as Record<string, unknown> | null);
  await TravelSettings.updateOne(
    { key: "default" },
    { $set: { childMinAge, adultMinAge, agePolicyNote: agePolicyNote || AGE_POLICY_DEFAULTS.agePolicyNote } },
    { upsert: true },
  );

  await recordTravelAudit({
    module: "purposes",
    entityType: "TravelSettings",
    entityId: "default",
    action: "age_policy_update",
    summary: `Updated age category policy (Child ≥ ${childMinAge}, Adult ≥ ${adultMinAge})`,
    actorId: session.id,
    actorName: session.name,
    meta: {
      before: { childMinAge: previous.childMinAge, adultMinAge: previous.adultMinAge },
      after: { childMinAge, adultMinAge },
    },
  });

  return NextResponse.json({
    data: policyFrom((await TravelSettings.findOne({ key: "default" }).lean()) as Record<string, unknown> | null),
  });
}
