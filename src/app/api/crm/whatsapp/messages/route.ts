import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";
import { CrmWhatsAppMessage, Lead } from "@/models";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!hasPermission(session.role, "read")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const leadId = req.nextUrl.searchParams.get("leadId")?.trim();
  if (!leadId) {
    return NextResponse.json({ error: "leadId_required" }, { status: 400 });
  }

  await connectDB();
  const lead = await Lead.findById(leadId)
    .select("name mobile whatsapp source ownerName adReferral sourceDetails whatsappMessageCount lastInboundMessageAt isReturningCustomer")
    .lean();

  if (!lead) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const messages = await CrmWhatsAppMessage.find({ leadId })
    .sort({ timestamp: 1, createdAt: 1 })
    .limit(200)
    .lean();

  return NextResponse.json({
    data: messages,
    meta: {
      leadName: lead.name,
      mobile: lead.mobile,
      whatsapp: lead.whatsapp,
      source: lead.source,
      ownerName: lead.ownerName,
      adReferral: lead.adReferral || null,
      whatsappMessageCount: lead.whatsappMessageCount || messages.length,
      lastInboundMessageAt: lead.lastInboundMessageAt || null,
      isReturningCustomer: Boolean(lead.isReturningCustomer),
    },
  });
}
