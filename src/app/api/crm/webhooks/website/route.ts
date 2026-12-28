import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  getOrCreateCrmIntegrationConfig,
  ingestInboundLead,
  parseMetaFieldData,
  safeEqualSecret,
} from "@/lib/crm-webhooks";
import { CrmWebhookLog } from "@/models";

function corsHeaders(originHeader: string | null, allowed: string) {
  const allow =
    !allowed || allowed.trim() === "*"
      ? "*"
      : allowed
          .split(",")
          .map((s) => s.trim())
          .find((s) => s === originHeader) || "";
  return {
    "Access-Control-Allow-Origin": allow || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, x-crm-webhook-secret, Authorization",
  };
}

export async function OPTIONS(req: NextRequest) {
  await connectDB();
  const config = await getOrCreateCrmIntegrationConfig();
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(req.headers.get("origin"), config.allowedOrigins),
  });
}

export async function GET() {
  await connectDB();
  const config = await getOrCreateCrmIntegrationConfig();
  return NextResponse.json({
    ok: true,
    channel: "website",
    enabled: config.websiteEnabled,
  });
}

export async function POST(req: NextRequest) {
  await connectDB();
  const config = await getOrCreateCrmIntegrationConfig();
  const headers = corsHeaders(req.headers.get("origin"), config.allowedOrigins);

  if (!config.websiteEnabled) {
    return NextResponse.json(
      { ok: false, error: "webhook_disabled", message: "Website webhook is currently disabled." },
      { status: 403, headers },
    );
  }

  let body: Record<string, unknown> = {};
  const contentType = req.headers.get("content-type") || "";
  try {
    if (contentType.includes("application/json")) {
      body = (await req.json()) as Record<string, unknown>;
    } else if (
      contentType.includes("application/x-www-form-urlencoded") ||
      contentType.includes("multipart/form-data")
    ) {
      const fd = await req.formData();
      fd.forEach((v, k) => {
        body[k] = typeof v === "string" ? v : v.name;
      });
    } else {
      const raw = await req.text();
      if (raw.trim().startsWith("{")) body = JSON.parse(raw) as Record<string, unknown>;
    }
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_payload" }, { status: 400, headers });
  }

  const providedSecret =
    req.headers.get("x-crm-webhook-secret") ||
    req.nextUrl.searchParams.get("secret") ||
    String(body.secret || "");

  if (!safeEqualSecret(providedSecret, config.websiteSecret)) {
    await CrmWebhookLog.create({
      channel: "website",
      status: "error",
      sourceLabel: "Website Form",
      summary: "Rejected request: invalid or missing webhook secret",
    });
    return NextResponse.json(
      { ok: false, error: "invalid_webhook_secret", message: "Invalid webhook secret." },
      { status: 401, headers },
    );
  }

  const parsed = parseMetaFieldData(
    Array.isArray(body.field_data) ? (body.field_data as Array<{ name?: string; values?: string[] }>) : undefined,
    body,
  );
  if (!parsed.fullName && !parsed.mobile && !parsed.email) {
    return NextResponse.json(
      { ok: false, error: "missing_contact_info", message: "Lead name, phone, or email is required." },
      { status: 400, headers },
    );
  }

  const result = await ingestInboundLead({
    channel: "website",
    name: parsed.fullName || parsed.mobile || "Website Lead",
    mobile: parsed.mobile,
    whatsapp: parsed.whatsapp,
    email: parsed.email,
    company: parsed.company,
    product: parsed.product,
    source: String(body.utm_source || body.source || "Website Form").trim(),
    notes: parsed.notes,
    estimatedBudget: parsed.estimatedBudget,
    rating: ["hot", "warm", "cold"].includes(String(body.rating))
      ? (String(body.rating) as "hot" | "warm" | "cold")
      : undefined,
    externalLeadId: body.submission_id ? `web:${String(body.submission_id)}` : undefined,
    sourceDetails: {
      channel: "website",
      formName: String(body.form_name || body.formName || "Website Form"),
      campaignName: String(body.utm_campaign || body.campaign || ""),
      pageUrl: String(body.page_url || body.pageUrl || req.headers.get("referer") || ""),
    },
  });

  return NextResponse.json(
    {
      ok: true,
      deduplicated: result.deduplicated,
      leadId: String((result.lead as { _id?: unknown })?._id || ""),
      mcpScore: (result.lead as { mcpScore?: number })?.mcpScore || 60,
      rating: (result.lead as { rating?: string })?.rating || "warm",
      urgencyLevel: (result.lead as { urgencyLevel?: string })?.urgencyLevel || "normal",
      nextFollowUp: (result.lead as { nextFollowUp?: unknown })?.nextFollowUp || null,
    },
    { status: result.deduplicated ? 200 : 201, headers },
  );
}
