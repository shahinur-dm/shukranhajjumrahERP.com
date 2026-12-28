import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ingestInboundLead } from "@/lib/crm-webhooks";

export async function POST(req: NextRequest) {
  await connectDB();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  // Honeypot field against spam bots
  if (String(body.website_url || "").trim() !== "") {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const name = String(body.name || "").trim();
  const mobile = String(body.mobile || "").trim();
  if (!name || !mobile) {
    return NextResponse.json(
      { ok: false, error: "validation_error", message: "Your name and mobile number are required." },
      { status: 400 },
    );
  }

  const utmSource = String(body.utm_source || "").trim();
  const sourceLabel = utmSource
    ? `${utmSource}${body.utm_campaign ? ` · ${String(body.utm_campaign)}` : ""}`
    : "Website Inquiry Form";

  const result = await ingestInboundLead({
    channel: utmSource.toLowerCase().includes("fb") || utmSource.toLowerCase().includes("facebook")
      ? "facebook"
      : "public_form",
    name,
    mobile,
    whatsapp: String(body.whatsapp || mobile).trim(),
    email: String(body.email || "").trim(),
    company: String(body.city || "").trim(),
    product: String(body.package || "Umrah Package").trim(),
    source: sourceLabel,
    estimatedBudget: Number(body.budget || 0) || 0,
    notes: String(body.notes || "").trim(),
    sourceDetails: {
      channel: "public_form",
      campaignName: String(body.utm_campaign || ""),
      pageUrl: String(body.pageUrl || req.headers.get("referer") || "/inquiry"),
    },
  });

  return NextResponse.json(
    {
      ok: true,
      leadId: String((result.lead as { _id?: unknown })?._id || ""),
      message: "Thank you! Your inquiry has been received and our team will call you shortly.",
    },
    { status: 201 },
  );
}
