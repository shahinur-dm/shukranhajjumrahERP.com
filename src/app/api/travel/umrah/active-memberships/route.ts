import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { findActiveUmrahMemberships } from "@/lib/travel/umrah-membership";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:umrah.view");
  if (error) return error;
  await connectDB();
  const ids = (req.nextUrl.searchParams.get("passengerIds") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 50);
  const data = await findActiveUmrahMemberships(ids);
  return NextResponse.json({ data });
}
