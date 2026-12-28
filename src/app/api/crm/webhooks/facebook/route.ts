import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  fetchFacebookLeadFromGraphApi,
  getOrCreateCrmIntegrationConfig,
  ingestInboundLead,
  parseMetaFieldData,
  safeEqualSecret,
  verifyFacebookSignature,
} from "@/lib/crm-webhooks";
import { CrmWebhookLog } from "@/models";

/**
 * Meta Webhook Verification Handshake (`hub.mode=subscribe&hub.verify_token=...&hub.challenge=...`)
 */
export async function GET(req: NextRequest) {
  await connectDB();
  const config = await getOrCreateCrmIntegrationConfig();
  const sp = req.nextUrl.searchParams;
  const mode = sp.get("hub.mode");
  const token = sp.get("hub.verify_token") || "";
  const challenge = sp.get("hub.challenge") || "";

  if (mode === "subscribe" && safeEqualSecret(token, config.fbVerifyToken)) {
    return new NextResponse(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return NextResponse.json({ error: "verification_failed" }, { status: 403 });
}

type MetaChangeValue = {
  leadgen_id?: string;
  form_id?: string;
  ad_id?: string;
  ad_name?: string;
  form_name?: string;
  campaign_name?: string;
  field_data?: Array<{ name?: string; values?: string[] }>;
  name?: string;
  full_name?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  product?: string;
  notes?: string;
};

/**
 * Meta Lead Ads Webhook Receiver (`entry[].changes[].value`)
 */
export async function POST(req: NextRequest) {
  await connectDB();
  const config = await getOrCreateCrmIntegrationConfig();

  if (!config.facebookEnabled) {
    return NextResponse.json({ ok: false, error: "facebook_webhook_disabled" }, { status: 403 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256") || "";
  if (config.fbAppSecret && !verifyFacebookSignature(rawBody, signature, config.fbAppSecret)) {
    await CrmWebhookLog.create({
      channel: "facebook",
      status: "error",
      sourceLabel: "Facebook Lead Ads",
      summary: "Rejected Meta webhook: invalid X-Hub-Signature-256",
    });
    return NextResponse.json({ ok: false, error: "invalid_signature" }, { status: 401 });
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const entries = Array.isArray(payload.entry)
    ? (payload.entry as Array<{ changes?: Array<{ field?: string; value?: MetaChangeValue }> }>)
    : [];

  const processed: Array<{ leadId: string; mcpScore: number }> = [];

  if (entries.length > 0) {
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        if (change.field && change.field !== "leadgen") continue;
        const val = change.value || {};
        const leadgenId = String(val.leadgen_id || "");

        let fieldData = val.field_data;
        let adName = String(val.ad_name || "");
        let campaignName = String(val.campaign_name || "");
        const formId = String(val.form_id || "");
        const adId = String(val.ad_id || "");

        if ((!fieldData || fieldData.length === 0) && leadgenId && config.fbPageAccessToken) {
          try {
            const graphLead = await fetchFacebookLeadFromGraphApi(leadgenId, config.fbPageAccessToken);
            if (graphLead) {
              fieldData = graphLead.field_data || [];
              if (!adName && graphLead.ad_name) adName = graphLead.ad_name;
              if (!campaignName && graphLead.campaign_name) campaignName = graphLead.campaign_name;
            }
          } catch (err) {
            await CrmWebhookLog.create({
              channel: "facebook",
              status: "error",
              externalLeadId: leadgenId,
              sourceLabel: "Facebook Lead Ads",
              summary: err instanceof Error ? err.message : "Failed to fetch Meta Graph API lead",
            });
          }
        }

        const parsed = parseMetaFieldData(fieldData, val as unknown as Record<string, unknown>);
        const leadName = parsed.fullName || parsed.mobile || (leadgenId ? `FB Lead #${leadgenId.slice(-6)}` : "Facebook Ad Lead");

        const result = await ingestInboundLead({
          channel: "facebook",
          name: leadName,
          mobile: parsed.mobile,
          whatsapp: parsed.whatsapp,
          email: parsed.email,
          company: parsed.company,
          product: parsed.product,
          source: adName ? `Facebook Ads · ${adName}` : "Facebook Ads",
          notes:
            parsed.notes ||
            (fieldData?.length
              ? ""
              : `Meta leadgen_id: ${leadgenId} (Add Page Access Token in CRM Integrations to hydrate form answers automatically)`),
          estimatedBudget: parsed.estimatedBudget,
          externalLeadId: leadgenId ? `fb:${leadgenId}` : undefined,
          sourceDetails: {
            channel: "facebook",
            formId,
            formName: String(val.form_name || ""),
            adId,
            adName,
            campaignName,
          },
        });
        processed.push({
          leadId: String((result.lead as { _id?: unknown })?._id || ""),
          mcpScore: (result.lead as { mcpScore?: number })?.mcpScore || 75,
        });
      }
    }
  } else if (payload.name || payload.full_name || payload.mobile || payload.phone_number || payload.field_data) {
    // Support Make / Zapier / Direct Facebook Lead Ads JSON forwarding
    const parsed = parseMetaFieldData(
      Array.isArray(payload.field_data) ? (payload.field_data as Array<{ name?: string; values?: string[] }>) : undefined,
      payload,
    );
    const result = await ingestInboundLead({
      channel: "facebook",
      name: parsed.fullName || parsed.mobile || "Facebook Lead",
      mobile: parsed.mobile,
      whatsapp: parsed.whatsapp,
      email: parsed.email,
      company: parsed.company,
      product: parsed.product,
      source: String(payload.ad_name ? `Facebook Ads · ${payload.ad_name}` : "Facebook Ads"),
      notes: parsed.notes,
      estimatedBudget: parsed.estimatedBudget,
      externalLeadId: payload.leadgen_id ? `fb:${String(payload.leadgen_id)}` : undefined,
    });
    processed.push({
      leadId: String((result.lead as { _id?: unknown })?._id || ""),
      mcpScore: (result.lead as { mcpScore?: number })?.mcpScore || 75,
    });
  }

  return NextResponse.json({ ok: true, received: processed.length, leads: processed });
}
