import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { listMedicalCenters } from "@/lib/travel/medical-centers";
import { requireTravelPermission } from "@/lib/travel/rbac";

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;

  await connectDB();
  const q = req.nextUrl.searchParams.get("q") || "";
  const centers = await listMedicalCenters(q);

  return NextResponse.json({ data: centers });
}
