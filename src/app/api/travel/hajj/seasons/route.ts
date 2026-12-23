import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { sanitizeCostComponents } from "@/lib/travel/profit-engine";
import { HajjRegistration, HajjSeason } from "@/models/travel";

export async function GET() {
  const { error } = await requireTravelPermission("travel:hajj.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const seasons = await HajjSeason.find().sort({ seasonYear: -1, createdAt: -1 }).lean();
  const regAgg = await HajjRegistration.aggregate([
    {
      $group: {
        _id: "$seasonId",
        totalPassengers: { $sum: 1 },
        totalBilling: { $sum: "$totalPackagePrice" },
        totalCollected: { $sum: "$paidAmount" },
        totalRemaining: { $sum: "$remainingAmount" },
      },
    },
  ]);

  const map = new Map<
    string,
    { totalPassengers: number; totalBilling: number; totalCollected: number; totalRemaining: number }
  >();
  for (const r of regAgg) {
    map.set(String(r._id), {
      totalPassengers: Number(r.totalPassengers || 0),
      totalBilling: roundMoney(r.totalBilling || 0),
      totalCollected: roundMoney(r.totalCollected || 0),
      totalRemaining: roundMoney(r.totalRemaining || 0),
    });
  }

  const data = seasons.map((s) => ({
    ...s,
    ...(map.get(String(s._id)) || {
      totalPassengers: 0,
      totalBilling: 0,
      totalCollected: 0,
      totalRemaining: 0,
    }),
  }));

  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:hajj.manage");
  if (error || !session) return error!;
  await connectDB();
  await ensureTravelDefaults();

  const body = await req.json();
  const seasonYear = Number(body.seasonYear || new Date().getFullYear());
  const title = String(body.title || "").trim();
  const packageName = String(body.packageName || "").trim();
  const defaultPrice = roundMoney(body.defaultPrice || 0);
  const defaultInstallments = Math.min(12, Math.max(1, Number(body.defaultInstallments || 3)));

  if (!title || !packageName) {
    return NextResponse.json({ error: "validation_error", message: "Season title and package name are required." }, { status: 400 });
  }

  const seasonCode = await nextTravelCode("travel_hajj_season", `HAJ-${seasonYear}`);
  const created = await HajjSeason.create({
    seasonCode,
    seasonYear,
    title,
    packageName,
    defaultPrice,
    defaultInstallments,
    status: body.status || "open",
    quota: body.quota !== undefined && body.quota !== "" && body.quota !== null ? Number(body.quota) : null,
    notes: String(body.notes || "").trim(),
    costComponents: sanitizeCostComponents(body.costComponents),
    createdBy: session.id,
  });

  await recordTravelAudit({
    module: "hajj",
    entityType: "HajjSeason",
    entityId: String(created._id),
    action: "create",
    summary: `Created Hajj season ${title} (${seasonCode})`,
    actorId: session.id,
    actorName: session.name,
  });

  return NextResponse.json({ data: created }, { status: 201 });
}
