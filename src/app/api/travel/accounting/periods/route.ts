import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelAccountingPeriod } from "@/models/travel";
import { recordTravelAudit } from "@/lib/travel/defaults";

function validPeriodKey(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const rows = await TravelAccountingPeriod.find({}).sort({ periodKey: -1 }).lean();
  return NextResponse.json({ data: rows });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const periodKey = String(body.periodKey || "").trim();
  const action = body.action === "unlock" ? "unlock" : "lock";
  if (!validPeriodKey(periodKey)) {
    return NextResponse.json({ error: "invalid_period", message: "Use a YYYY-MM accounting period." }, { status: 400 });
  }
  const doc = await TravelAccountingPeriod.findOneAndUpdate(
    { periodKey },
    {
      $set: {
        status: action === "lock" ? "locked" : "open",
        lockedAt: action === "lock" ? new Date() : null,
        lockedBy: action === "lock" ? session.id : null,
        note: String(body.note || "").trim(),
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  await recordTravelAudit({
    module: "accounting",
    entityType: "TravelAccountingPeriod",
    entityId: periodKey,
    action: action === "lock" ? "lock_period" : "unlock_period",
    summary: `Accounting period ${periodKey} ${action === "lock" ? "locked" : "reopened"}`,
    meta: { periodKey, action, note: String(body.note || "").trim() },
    actorId: session.id,
    actorName: session.name,
  });
  return NextResponse.json({ data: doc });
}
