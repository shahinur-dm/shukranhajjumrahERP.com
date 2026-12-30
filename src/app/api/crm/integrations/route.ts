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
import {
  encryptCrmSecret,
  ensureWhatsAppIntegrationConfig,
  generateWhatsAppVerifyToken,
  getActiveSalesAssignees,
  ingestWhatsAppInboundEvent,
  maskCrmSecret,
  testWhatsAppCloudConnection,
} from "@/lib/crm-whatsapp";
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

  const [config, logs, salesOwners] = await Promise.all([
    ensureWhatsAppIntegrationConfig(),
    CrmWebhookLog.find().sort({ createdAt: -1 }).limit(40).lean(),
    getActiveSalesAssignees(),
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

        whatsappEnabled: Boolean(config.whatsappEnabled),
        waWabaId: config.waWabaId || "",
        waPhoneNumberId: config.waPhoneNumberId || "",
        waBusinessNumber: config.waBusinessNumber || "",
        waMetaAppId: config.waMetaAppId || "",
        hasWaAppSecret: Boolean(config.waAppSecretEnc),
        waAppSecretMasked: maskCrmSecret(config.waAppSecretEnc || ""),
        hasWaAccessToken: Boolean(config.waAccessTokenEnc),
        waAccessTokenMasked: maskCrmSecret(config.waAccessTokenEnc || ""),
        waVerifyToken: config.waVerifyToken || "",
        waDefaultRating: config.waDefaultRating || "hot",
        waDefaultStatus: config.waDefaultStatus || "new",
        waAutoFollowUpHours: Number(config.waAutoFollowUpHours ?? 1),
        waOwnerName: config.waOwnerName || "",
        waAutoAssignEnabled: Boolean(config.waAutoAssignEnabled ?? true),
        waAutoReplyEnabled: Boolean(config.waAutoReplyEnabled),
        waWelcomeMessageBn: config.waWelcomeMessageBn || "",
        waWelcomeMessageEn: config.waWelcomeMessageEn || "",
        waBusinessHoursStart: config.waBusinessHoursStart || "09:00",
        waBusinessHoursEnd: config.waBusinessHoursEnd || "20:00",
        waOutsideHoursMessage: config.waOutsideHoursMessage || "",
        waConnectionStatus: config.waConnectionStatus || "not_configured",
        waVerifiedName: config.waVerifiedName || "",
        waLastSyncAt: config.waLastSyncAt || null,
        waLastError: config.waLastError || "",
        waLastErrorAt: config.waLastErrorAt || null,

        autoScoreEnabled: config.autoScoreEnabled,
        autoScheduleFollowUp: config.autoScheduleFollowUp,
        autoCreateDeal: config.autoCreateDeal,
        urgentScoreThreshold: config.urgentScoreThreshold,
      },
      logs,
      salesOwners,
    },
  });
}

export async function PUT(req: NextRequest) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!canWrite(session.role)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await connectDB();
  await ensureWhatsAppIntegrationConfig();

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
    "whatsappEnabled",
    "waWabaId",
    "waPhoneNumberId",
    "waBusinessNumber",
    "waMetaAppId",
    "waDefaultRating",
    "waDefaultStatus",
    "waAutoFollowUpHours",
    "waOwnerName",
    "waAutoAssignEnabled",
    "waAutoReplyEnabled",
    "waWelcomeMessageBn",
    "waWelcomeMessageEn",
    "waBusinessHoursStart",
    "waBusinessHoursEnd",
    "waOutsideHoursMessage",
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

  if (typeof body.waAppSecret === "string" && body.waAppSecret.trim()) {
    $set.waAppSecretEnc = encryptCrmSecret(body.waAppSecret.trim());
  }
  if (typeof body.waAccessToken === "string" && body.waAccessToken.trim()) {
    $set.waAccessTokenEnc = encryptCrmSecret(body.waAccessToken.trim());
  }
  if (body.clearWaAppSecret === true) $set.waAppSecretEnc = "";
  if (body.clearWaAccessToken === true) $set.waAccessTokenEnc = "";

  const existing = await CrmIntegrationConfig.findOne({ key: "default" }).lean();
  const nextPhoneId = String(($set.waPhoneNumberId ?? existing?.waPhoneNumberId) || "").trim();
  const nextTokenEnc = String(($set.waAccessTokenEnc ?? existing?.waAccessTokenEnc) || "").trim();
  if (!nextPhoneId || !nextTokenEnc) {
    $set.waConnectionStatus = "not_configured";
  } else if (existing?.waConnectionStatus === "not_configured") {
    $set.waConnectionStatus = "configured";
  }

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

  if (action === "regenerate_wa_verify_token") {
    const nextToken = generateWhatsAppVerifyToken();
    await CrmIntegrationConfig.updateOne({ key: "default" }, { $set: { waVerifyToken: nextToken } });
    return NextResponse.json({ ok: true, waVerifyToken: nextToken });
  }

  if (action === "test_wa_connection") {
    const result = await testWhatsAppCloudConnection({
      phoneNumberId: typeof body.phoneNumberId === "string" ? body.phoneNumberId : undefined,
      accessToken: typeof body.accessToken === "string" ? body.accessToken : undefined,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  if (action === "test_whatsapp") {
    const isAd = body.mode === "ads";
    const uniqueSuffix = String(Date.now()).slice(-6);
    const result = await ingestWhatsAppInboundEvent({
      wamid: `wamid.TEST_${Date.now()}`,
      fromPhone: String(body.mobile || (isAd ? "8801711009988" : "8801811009977")),
      profileName: String(
        body.name ||
          (isAd ? `Mahmudul Hasan (Ad Test ${uniqueSuffix})` : `Sadia Rahman (WA Test ${uniqueSuffix})`),
      ),
      messageType: "text",
      text: String(
        body.text ||
          (isAd
            ? "আসসালামু আলাইকুম, আমি ডিসেম্বর ওমরাহ প্যাকেজ ও ফ্লাইট টিকিট সম্পর্কে জানতে চাই।"
            : "Assalamu Alaikum, I need Saudi Visa Processing and Medical GAMCA info."),
      ),
      timestamp: new Date(),
      referral: isAd
        ? {
            sourceType: "ad",
            sourceId: "120219988776655",
            sourceUrl: "https://fb.me/ad-umrah-promo",
            headline: "Umrah Economy & VIP Package 2026 — Shukran Air International",
            body: "Direct Saudia Flight + Makkah/Madinah 3-Star & 5-Star Hotels",
            ctwaClid: `ctwa_test_${uniqueSuffix}`,
          }
        : undefined,
      isTest: true,
    });
    return NextResponse.json({ ok: true, result });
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
