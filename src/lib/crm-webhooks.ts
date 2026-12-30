import crypto from "crypto";
import { stampLeadNextFollowUp } from "@/lib/crm-follow";
import { computeLeadMcpScore } from "@/lib/mcp-crm";
import { CrmDeal, CrmFollowUp, CrmIntegrationConfig, CrmWebhookLog, Lead } from "@/models";

export type InboundChannel = "facebook" | "website" | "public_form" | "test";

export type IntegrationConfigDoc = {
  _id: unknown;
  key: string;
  websiteEnabled: boolean;
  websiteSecret: string;
  websiteDefaultRating: "hot" | "warm" | "cold";
  websiteAutoFollowUpHours: number;
  websiteOwnerName: string;
  allowedOrigins: string;

  facebookEnabled: boolean;
  fbVerifyToken: string;
  fbAppSecret: string;
  fbPageAccessToken: string;
  fbDefaultRating: "hot" | "warm" | "cold";
  fbAutoFollowUpHours: number;
  fbOwnerName: string;

  whatsappEnabled?: boolean;
  waWabaId?: string;
  waPhoneNumberId?: string;
  waBusinessNumber?: string;
  waMetaAppId?: string;
  waAppSecretEnc?: string;
  waAccessTokenEnc?: string;
  waVerifyToken?: string;
  waDefaultRating?: "hot" | "warm" | "cold";
  waDefaultStatus?: string;
  waAutoFollowUpHours?: number;
  waOwnerName?: string;
  waOwnerId?: string;
  waAutoAssignEnabled?: boolean;
  waRoundRobinIndex?: number;
  waAutoReplyEnabled?: boolean;
  waWelcomeMessageBn?: string;
  waWelcomeMessageEn?: string;
  waBusinessHoursStart?: string;
  waBusinessHoursEnd?: string;
  waOutsideHoursMessage?: string;
  waConnectionStatus?: "not_configured" | "configured" | "connected" | "error";
  waVerifiedName?: string;
  waLastSyncAt?: Date | null;
  waLastError?: string;
  waLastErrorAt?: Date | null;

  autoScoreEnabled: boolean;
  autoScheduleFollowUp: boolean;
  autoCreateDeal: boolean;
  urgentScoreThreshold: number;
};

export function generateWebsiteSecret() {
  return `whsec_${crypto.randomBytes(18).toString("hex")}`;
}

export function generateFbVerifyToken() {
  return `shukran_fb_${crypto.randomBytes(14).toString("hex")}`;
}

export async function getOrCreateCrmIntegrationConfig(): Promise<IntegrationConfigDoc> {
  let doc = (await CrmIntegrationConfig.findOne({ key: "default" }).lean()) as IntegrationConfigDoc | null;
  if (!doc) {
    const created = await CrmIntegrationConfig.create({
      key: "default",
      websiteEnabled: true,
      websiteSecret: generateWebsiteSecret(),
      websiteDefaultRating: "warm",
      websiteAutoFollowUpHours: 2,
      websiteOwnerName: "Sales Desk",
      allowedOrigins: "*",
      facebookEnabled: true,
      fbVerifyToken: generateFbVerifyToken(),
      fbAppSecret: "",
      fbPageAccessToken: "",
      fbDefaultRating: "hot",
      fbAutoFollowUpHours: 1,
      fbOwnerName: "Shukran Admin",
      autoScoreEnabled: true,
      autoScheduleFollowUp: true,
      autoCreateDeal: true,
      urgentScoreThreshold: 75,
    });
    doc = created.toObject() as unknown as IntegrationConfigDoc;
  }
  return doc;
}

export function safeEqualSecret(provided: string, expected: string) {
  const a = Buffer.from(String(provided || ""), "utf8");
  const b = Buffer.from(String(expected || ""), "utf8");
  if (!a.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function verifyFacebookSignature(rawBody: string, headerSig: string, appSecret: string) {
  if (!appSecret) return true;
  if (!headerSig || !headerSig.startsWith("sha256=")) return false;
  const expected =
    "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  return safeEqualSecret(headerSig, expected);
}

export function parseMetaFieldData(
  fieldData: Array<{ name?: string; values?: string[] }> | undefined,
  extra?: Record<string, unknown>,
) {
  const map: Record<string, string> = {};
  for (const row of fieldData || []) {
    const k = String(row.name || "").trim().toLowerCase();
    const v = Array.isArray(row.values) ? String(row.values[0] || "").trim() : "";
    if (k && v) map[k] = v;
  }
  const fullName =
    map.full_name ||
    map.name ||
    [map.first_name, map.last_name].filter(Boolean).join(" ") ||
    String(extra?.name || extra?.full_name || "").trim();
  const mobile =
    map.phone_number ||
    map.phone ||
    map.mobile ||
    map.whatsapp_number ||
    String(extra?.mobile || extra?.phone || extra?.phone_number || "").trim();
  const whatsapp = map.whatsapp || map.whatsapp_number || String(extra?.whatsapp || "").trim() || mobile;
  const email = map.email || String(extra?.email || "").trim();
  const company = map.city || map.location || map.company || String(extra?.company || extra?.city || "").trim();
  const product =
    map.package ||
    map.product ||
    map.service ||
    map.program ||
    map.interested_in ||
    String(extra?.product || extra?.package || extra?.service || "Umrah Package").trim();
  const budgetRaw = Number(
    String(map.budget || map.estimated_budget || extra?.estimatedBudget || extra?.budget || "0").replace(/[^\d.]/g, ""),
  );
  const estimatedBudget = Number.isFinite(budgetRaw) && budgetRaw > 0 ? budgetRaw : 0;
  const notes =
    map.message ||
    map.notes ||
    map.comments ||
    String(extra?.notes || extra?.message || "").trim();

  return { fullName, mobile, whatsapp, email, company, product, estimatedBudget, notes };
}

export async function fetchFacebookLeadFromGraphApi(leadgenId: string, pageAccessToken: string) {
  if (!pageAccessToken || !leadgenId) return null;
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(leadgenId)}?fields=field_data,created_time,ad_id,ad_name,form_id,campaign_name&access_token=${encodeURIComponent(pageAccessToken)}`;
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Meta Graph API error ${res.status}: ${errText.slice(0, 200)}`);
  }
  return (await res.json()) as {
    id?: string;
    field_data?: Array<{ name?: string; values?: string[] }>;
    ad_id?: string;
    ad_name?: string;
    form_id?: string;
    campaign_name?: string;
  };
}

export async function ingestInboundLead(input: {
  channel: InboundChannel;
  name: string;
  mobile?: string;
  whatsapp?: string;
  email?: string;
  company?: string;
  product?: string;
  source?: string;
  notes?: string;
  estimatedBudget?: number;
  rating?: "hot" | "warm" | "cold";
  externalLeadId?: string;
  sourceDetails?: {
    channel?: string;
    formId?: string;
    formName?: string;
    adId?: string;
    adName?: string;
    campaignName?: string;
    pageUrl?: string;
  };
}) {
  const config = await getOrCreateCrmIntegrationConfig();
  const cleanName = String(input.name || "").trim() || "Inbound Inquiry";
  const cleanMobile = String(input.mobile || "").trim();
  const extId = String(input.externalLeadId || "").trim();

  if (extId) {
    const dup = await Lead.findOne({ externalLeadId: extId }).lean();
    if (dup) {
      await CrmWebhookLog.create({
        channel: input.channel,
        status: "duplicate",
        externalLeadId: extId,
        leadId: dup._id,
        leadName: dup.name,
        mobile: dup.mobile,
        sourceLabel: input.source || input.channel,
        mcpScore: dup.mcpScore,
        summary: `Duplicate webhook skipped for ${extId}`,
      });
      return { deduplicated: true, lead: dup, followUp: null, deal: null };
    }
  } else if (cleanMobile) {
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000);
    const recentDup = await Lead.findOne({
      mobile: cleanMobile,
      createdAt: { $gte: fiveMinAgo },
    }).lean();
    if (recentDup) {
      await CrmWebhookLog.create({
        channel: input.channel,
        status: "duplicate",
        leadId: recentDup._id,
        leadName: recentDup.name,
        mobile: recentDup.mobile,
        sourceLabel: input.source || input.channel,
        mcpScore: recentDup.mcpScore,
        summary: `Duplicate submission within 5m for ${cleanMobile}`,
      });
      return { deduplicated: true, lead: recentDup, followUp: null, deal: null };
    }
  }

  const isFb = input.channel === "facebook";
  let rating: "hot" | "warm" | "cold" =
    input.rating || (isFb ? config.fbDefaultRating : config.websiteDefaultRating) || "warm";
  const sourceLabel =
    String(input.source || "").trim() ||
    (isFb ? "Facebook Ads" : input.channel === "public_form" ? "Inquiry Form" : "Website Form");
  const ownerName = isFb ? config.fbOwnerName || "Shukran Admin" : config.websiteOwnerName || "Sales Desk";
  const followHours = isFb
    ? Math.max(0.5, Number(config.fbAutoFollowUpHours || 1))
    : Math.max(0.5, Number(config.websiteAutoFollowUpHours || 2));

  const nextAt = config.autoScheduleFollowUp
    ? new Date(Date.now() + followHours * 3_600_000)
    : undefined;

  let mcpScore = computeLeadMcpScore({
    rating,
    status: "open",
    mobile: cleanMobile,
    email: input.email,
    whatsapp: input.whatsapp || cleanMobile,
    estimatedBudget: Number(input.estimatedBudget || 0),
    nextFollowUp: nextAt || null,
  });

  if (config.autoScoreEnabled) {
    if (isFb) mcpScore = Math.min(99, mcpScore + 8);
    else if (input.channel === "website" || input.channel === "public_form") mcpScore = Math.min(99, mcpScore + 5);
    if (mcpScore >= Number(config.urgentScoreThreshold || 75)) {
      rating = "hot";
    }
  }

  const urgencyLevel: "critical" | "high" | "normal" =
    mcpScore >= Number(config.urgentScoreThreshold || 75) || rating === "hot"
      ? "critical"
      : rating === "warm"
        ? "high"
        : "normal";

  const createdLead = await Lead.create({
    name: cleanName,
    mobile: cleanMobile,
    whatsapp: String(input.whatsapp || cleanMobile).trim(),
    email: String(input.email || "").trim(),
    company: String(input.company || "").trim(),
    product: String(input.product || "Umrah Package").trim(),
    source: sourceLabel,
    ownerName,
    rating,
    status: "open",
    estimatedBudget: Number(input.estimatedBudget || 0),
    mcpScore,
    urgencyLevel,
    nextFollowUp: nextAt,
    externalLeadId: extId || undefined,
    sourceDetails: {
      channel: input.channel,
      ...(input.sourceDetails || {}),
    },
    notes: String(input.notes || "").trim(),
  });

  let createdFollowUp = null;
  if (config.autoScheduleFollowUp && nextAt) {
    createdFollowUp = await CrmFollowUp.create({
      leadId: createdLead._id,
      leadName: createdLead.name,
      kind: "lead",
      scheduledAt: nextAt,
      status: "scheduled",
      priority: urgencyLevel === "critical" ? "urgent" : urgencyLevel === "high" ? "high" : "normal",
      channel: createdLead.whatsapp ? "whatsapp" : "call",
      notes: `[Auto ${sourceLabel}] Call ${createdLead.name} regarding ${createdLead.product || "package"}${input.notes ? ` — ${input.notes}` : ""}`,
    });
    await stampLeadNextFollowUp(String(createdLead._id), nextAt);
  }

  let createdDeal = null;
  if (config.autoCreateDeal && (Number(input.estimatedBudget || 0) > 0 || rating === "hot")) {
    createdDeal = await CrmDeal.create({
      title: `${createdLead.product || "Travel Package"} — ${createdLead.name}`,
      value: Number(input.estimatedBudget || 0),
      stage: rating === "hot" ? "qualified" : "prospect",
      leadId: createdLead._id,
      leadName: createdLead.name,
      notes: `[Auto from ${sourceLabel}] Score ${mcpScore} pts`,
    });
  }

  await CrmWebhookLog.create({
    channel: input.channel,
    status: "processed",
    externalLeadId: extId || undefined,
    leadId: createdLead._id,
    leadName: createdLead.name,
    mobile: createdLead.mobile,
    sourceLabel,
    mcpScore,
    summary: `Lead scored ${mcpScore} (${rating.toUpperCase()})${createdFollowUp ? `, callback auto-scheduled` : ""}${createdDeal ? `, deal opened` : ""}`,
  });

  return {
    deduplicated: false,
    lead: createdLead.toObject(),
    followUp: createdFollowUp?.toObject() || null,
    deal: createdDeal?.toObject() || null,
  };
}
