import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  decryptCrmSecret,
  ensureWhatsAppIntegrationConfig,
  processWhatsAppWebhookPayload,
  verifyWhatsAppSignature,
} from "@/lib/crm-whatsapp";
import { safeEqualSecret } from "@/lib/crm-webhooks";
import { CrmWebhookLog } from "@/models";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  await connectDB();
  const config = await ensureWhatsAppIntegrationConfig();
  const sp = req.nextUrl.searchParams;
  const mode = sp.get("hub.mode");
  const token = sp.get("hub.verify_token");
  const challenge = sp.get("hub.challenge");

  if (mode === "subscribe" && token && challenge && safeEqualSecret(token, config.waVerifyToken || "")) {
    config.waConnectionStatus = config.waAccessTokenEnc ? "connected" : "configured";
    config.waLastSyncAt = new Date();
    config.waLastError = "";
    await config.save();
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  if (mode === "subscribe") {
    return NextResponse.json({ error: "verify_token_mismatch" }, { status: 403 });
  }

  return NextResponse.json({
    ok: true,
    channel: "whatsapp",
    enabled: Boolean(config.whatsappEnabled),
    status: config.waConnectionStatus || "not_configured",
  });
}

export async function POST(req: NextRequest) {
  await connectDB();
  const config = await ensureWhatsAppIntegrationConfig();

  const rawBody = await req.text();
  const appSecret = decryptCrmSecret(config.waAppSecretEnc);
  const sig = req.headers.get("x-hub-signature-256");

  if (appSecret && !verifyWhatsAppSignature(rawBody, sig, appSecret)) {
    const errText = "Invalid X-Hub-Signature-256 header on WhatsApp webhook request.";
    config.waLastError = errText;
    config.waLastErrorAt = new Date();
    await config.save();
    await CrmWebhookLog.create({
      channel: "whatsapp",
      status: "error",
      sourceLabel: "WhatsApp Cloud API",
      summary: "Rejected WhatsApp webhook: invalid X-Hub-Signature-256.",
      errorDetail: errText,
    });
    return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  }

  if (!config.whatsappEnabled) {
    await CrmWebhookLog.create({
      channel: "whatsapp",
      status: "ignored",
      sourceLabel: "WhatsApp Cloud API",
      summary: "Ignored incoming WhatsApp webhook because integration toggle is Inactive.",
    });
    return NextResponse.json({ ok: true, ignored: true, reason: "disabled" });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  if (payload?.object !== "whatsapp_business_account") {
    return NextResponse.json({ ok: true, ignored: true, reason: "non_whatsapp_object" });
  }

  try {
    const result = await processWhatsAppWebhookPayload(payload);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed processing WhatsApp webhook payload";
    config.waLastError = msg;
    config.waLastErrorAt = new Date();
    await config.save();
    await CrmWebhookLog.create({
      channel: "whatsapp",
      status: "error",
      sourceLabel: "WhatsApp Cloud API",
      summary: `WhatsApp webhook processing error: ${msg}`,
      errorDetail: msg,
    });
    return NextResponse.json({ error: "processing_failed", message: msg }, { status: 500 });
  }
}
