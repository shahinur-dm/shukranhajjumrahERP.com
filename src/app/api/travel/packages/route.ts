import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults } from "@/lib/travel/defaults";
import { ensureOfficialPackages } from "@/lib/travel/packages";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelPackage } from "@/models/travel";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:umrah.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();
  await ensureOfficialPackages();

  const packageType = req.nextUrl.searchParams.get("packageType") || "";
  const filter: Record<string, unknown> = {};
  if (packageType === "umrah" || packageType === "hajj") {
    filter.packageType = packageType;
  }

  const rows = await TravelPackage.find(filter).sort({ packageType: 1, basePrice: 1 }).lean();
  return NextResponse.json({ data: rows });
}
