import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { listVendorCategories } from "@/lib/travel/vendor-category-store";

export async function GET() {
  const { error } = await requireTravelPermission("travel:vendors.view");
  if (error) return error;
  await connectDB();

  const categories = await listVendorCategories();
  return NextResponse.json({ data: categories });
}
