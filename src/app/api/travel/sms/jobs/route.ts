import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { listSmsJobs, smsProviderStatus } from "@/lib/travel/sms";

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:umrah.view");
  if (error || !session) return error!;
  if (!["admin", "manager"].includes(session.role)) {
    return NextResponse.json({ error: "forbidden", message: "Only administrative users can view SMS history." }, { status: 403 });
  }
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(200, Math.max(1, Number(sp.get("limit") || 100)));
  const status = sp.get("status") || "";
  const jobs = await listSmsJobs(limit, status);
  return NextResponse.json({ data: jobs, provider: smsProviderStatus(), canManage: session.role === "admin" });
}
