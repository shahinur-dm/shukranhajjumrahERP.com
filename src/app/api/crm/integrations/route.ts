import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { canWrite } from "@/lib/rbac";
import {
  generateFbVerifyToken,
  generateWebsiteSecret,
  getOrCreateCrmIntegrationConfig,
  ingestInboundLead,
} from "@/lib/crm-webhooks";
import { CrmIntegrationConfig, CrmWebhookLog } from "@/models";

function maskSecret(val: string) {
  if (!val) return "";
  if (val.length <= 8) return "••••••••";
  return `${val.slice(0, 4)}••••••••${val.slice(-4)}`;
}

export async function GET() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  await connectDB();

  const [config, logs] = await Promise.all([
    getOrCreateCrmIntegrationConfig(),
    CrmWebhookLog.find().sort({ createdAt: -1 }).limit(30).lean(),
  ]);

  return NextResponse.json({
    data: {
      config: {
        websiteEnabled: config.websiteEnabled,
        websiteSecret: config.websiteSecret,
        websiteDefaultRating: config.websiteDefaultRating,
        websiteAutoFollowUpHours: config.websiteAutoFollowUpHours,
        websiteOwnerName: config.websiteOwnerName,
        allowedOrigins: config.allowedOrigins,

        facebookEnabled: config.facebookEnabled,
        fbVerifyToken: config.fbVerifyToken,
        hasFbAppSecret: Boolean(config.fbAppSecret),
        fbAppSecretMasked: maskSecret(config.fbAppSecret),
        hasFbPageAccessToken: Boolean(config.fbPageAccessToken),
        fbPageAccessTokenMasked: maskSecret(config.fbPageAccessToken),
        fbDefaultRating: config.fbDefaultRating,
        fbAutoFollowUpHours: config.fbAutoFollowUpHours,
        fbOwnerName: config.fbOwnerName,

        autoScoreEnabled: config.autoScoreEnabled,
        autoScheduleFollowUp: config.autoScheduleFollowUp,
        autoCreateDeal: config.autoCreateDeal,
        urgentScoreThreshold: config.urgentScoreThreshold,
      },
      logs,
    },
  });
}

export async function PUT(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canWrite(session.role)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await connectDB();
  await getOrCreateCrmIntegrationConfig();

  const body = (await req.json()) as Record<string, unknown>;
  const $set: Record<string, unknown> = { updatedBy: session.name || session.email || "" };

  for (const key of [
    "websiteEnabled",
    "websiteDefaultRating",
    "websiteAutoFollowUpHours",
    "websiteOwnerName",
    "allowedOrigins",
    "facebookEnabled",
    "fbDefaultRating",
    "fbAutoFollowUpHours",
    "fbOwnerName",
    "autoScoreEnabled",
    "autoScheduleFollowUp",
    "autoCreateDeal",
    "urgentScoreThreshold",
  ] as const) {
    if (body[key] !== undefined) $set[key] = body[key];
  }
  if (typeof body.fbAppSecret === "string" && body.fbAppSecret.trim()) {
    $set.fbAppSecret = body.fbAppSecret.trim();
  }
  if (typeof body.fbPageAccessToken === "string" && body.fbPageAccessToken.trim()) {
    $set.fbPageAccessToken = body.fbPageAccessToken.trim();
  }
  if (body.clearFbAppSecret === true) $set.fbAppSecret = "";
  if (body.clearFbPageAccessToken === true) $set.fbPageAccessToken = "";

  await CrmIntegrationConfig.updateOne({ key: "default" }, { $set });
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canWrite(session.role)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await connectDB();
  await getOrCreateCrmIntegrationConfig();

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || "");

  if (action === "regenerate_website_secret") {
    const nextSecret = generateWebsiteSecret();
    await CrmIntegrationConfig.updateOne({ key: "default" }, { $set: { websiteSecret: nextSecret } });
    return NextResponse.json({ ok: true, websiteSecret: nextSecret });
  }

  if (action === "regenerate_fb_verify_token") {
    const nextToken = generateFbVerifyToken();
    await CrmIntegrationConfig.updateOne({ key: "default" }, { $set: { fbVerifyToken: nextToken } });
    return NextResponse.json({ ok: true, fbVerifyToken: nextToken });
  }

  if (action === "test_website" || action === "test_facebook") {
    const isFb = action === "test_facebook";
    const result = await ingestInboundLead({
      channel: isFb ? "facebook" : "website",
      name: String(body.name || (isFb ? "Test FB Ad Lead (Tariq)" : "Test Website Lead (Kamal)")),
      mobile: String(body.mobile || (isFb ? "01799001122" : "01899001122")),
      email: String(body.email || "lead.test@example.com"),
      company: "Dhaka",
      product: isFb ? "VIP Umrah Family Package" : "Hajj 2027 Inquiry",
      source: isFb ? "Facebook Ads · Ramadan Promo (Test)" : "Website Form (Test)",
      estimatedBudget: isFb ? 350000 : 180000,
      notes: isFb
        ? "Simulated Facebook Lead Ad webhook submission with auto-scoring & callback."
        : "Simulated Website inquiry form submission with auto-scoring & callback.",
    });
    return NextResponse.json({ ok: true, result });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}
