import crypto from "crypto";
import {
  Contact,
  CrmDeal,
  CrmFollowUp,
  CrmIntegrationConfig,
  CrmWebhookLog,
  CrmWhatsAppMessage,
  Lead,
  User,
} from "@/models";
import { computeLeadMcpScore } from "@/lib/mcp-crm";
import {
  getOrCreateCrmIntegrationConfig,
  type IntegrationConfigDoc,
  safeEqualSecret,
} from "@/lib/crm-webhooks";

export const META_GRAPH_API_VERSION = "v21.0";

export type WhatsAppAdReferral = {
  sourceType?: string;
  sourceId?: string;
  sourceUrl?: string;
  headline?: string;
  body?: string;
  ctwaClid?: string;
  adId?: string;
  adName?: string;
  campaignName?: string;
};

export type NormalizedWhatsAppInbound = {
  wamid: string;
  fromPhone: string;
  profileName: string;
  phoneNumberId?: string;
  businessNumber?: string;
  wabaId?: string;
  timestamp: Date;
  messageType: string;
  text: string;
  mediaId?: string;
  mediaMimeType?: string;
  mediaFileName?: string;
  mediaCaption?: string;
  mediaSha256?: string;
  referral?: WhatsAppAdReferral;
  isTest?: boolean;
};

const ENC_PREFIX = "enc:v1:";

function deriveCrmKey(): Buffer {
  const raw = process.env.CRM_ENCRYPTION_KEY || process.env.AUTH_SECRET || "shukran-crm-fallback-dev-only";
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function encryptCrmSecret(plain: string): string {
  const trimmed = String(plain || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith(ENC_PREFIX)) return trimmed;
  const iv = crypto.randomBytes(12);
  const key = deriveCrmKey();
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptCrmSecret(stored?: string | null): string {
  const val = String(stored || "").trim();
  if (!val) return "";
  if (!val.startsWith(ENC_PREFIX)) return val;
  try {
    const rest = val.slice(ENC_PREFIX.length);
    const [ivHex, tagHex, dataHex] = rest.split(":");
    if (!ivHex || !tagHex || !dataHex) return "";
    const key = deriveCrmKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, "hex")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    return "";
  }
}

export function maskCrmSecret(storedOrPlain?: string | null): string {
  const plain = decryptCrmSecret(storedOrPlain);
  if (!plain) return "";
  if (plain.length <= 6) return "••••••";
  return `${plain.slice(0, 4)}••••${plain.slice(-4)}`;
}

export function generateWhatsAppVerifyToken() {
  return `shukran_wa_${crypto.randomBytes(14).toString("hex")}`;
}

export type WhatsAppConfigDoc = IntegrationConfigDoc & {
  save: () => Promise<unknown>;
};

export async function ensureWhatsAppIntegrationConfig(): Promise<WhatsAppConfigDoc> {
  await getOrCreateCrmIntegrationConfig();
  const doc = (await CrmIntegrationConfig.findOne({ key: "default" })) as WhatsAppConfigDoc | null;
  if (!doc) {
    throw new Error("CrmIntegrationConfig missing after initialization");
  }
  let dirty = false;
  if (!doc.waVerifyToken) {
    doc.waVerifyToken = generateWhatsAppVerifyToken();
    dirty = true;
  }
  if (!doc.waWelcomeMessageBn) {
    doc.waWelcomeMessageBn =
      "আসসালামু আলাইকুম! শুকরান হজ ও ওমরাহ এয়ার ইন্টারন্যাশনাল-এ যোগাযোগ করার জন্য ধন্যবাদ। আমাদের একজন প্রতিনিধি শীঘ্রই আপনার সাথে যোগাযোগ করবেন।";
    dirty = true;
  }
  if (!doc.waWelcomeMessageEn) {
    doc.waWelcomeMessageEn =
      "Assalamu Alaikum! Thank you for contacting Shukran Air International. One of our travel advisors will assist you shortly.";
    dirty = true;
  }
  if (dirty) {
    await doc.save();
  }
  return doc;
}

export function normalizeWhatsAppPhone(input: string): string {
  let digits = String(input || "").replace(/[^\d]/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("01") && digits.length === 11) {
    digits = `880${digits.slice(1)}`;
  } else if (digits.startsWith("1") && digits.length === 10) {
    digits = `880${digits}`;
  }
  return digits;
}

export function buildPhoneMatchCandidates(input: string): string[] {
  const canonical = normalizeWhatsAppPhone(input);
  const rawDigits = String(input || "").replace(/[^\d]/g, "");
  const set = new Set<string>();
  if (canonical) {
    set.add(canonical);
    set.add(`+${canonical}`);
    if (canonical.startsWith("880") && canonical.length === 13) {
      const local = `0${canonical.slice(3)}`;
      set.add(local);
      set.add(canonical.slice(3));
      set.add(`+88${local}`);
    }
  }
  if (rawDigits) {
    set.add(rawDigits);
    set.add(`+${rawDigits}`);
  }
  return Array.from(set).filter(Boolean);
}

export function formatWhatsAppDisplayPhone(input: string): string {
  const canonical = normalizeWhatsAppPhone(input);
  if (!canonical) return String(input || "").trim();
  if (canonical.startsWith("880") && canonical.length === 13) {
    return `+${canonical}`;
  }
  return `+${canonical}`;
}

export function verifyWhatsAppSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string,
): boolean {
  if (!appSecret) return true;
  if (!signatureHeader) return false;
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  return safeEqualSecret(signatureHeader, expected);
}

export function classifyTravelServiceIntent(text: string): {
  service: string;
  matched: boolean;
  isBengali: boolean;
} {
  const raw = String(text || "").trim();
  const isBengali = /[\u0980-\u09FF]/.test(raw);
  const lower = raw.toLowerCase();

  if (!lower) {
    return { service: "Other Travel Services", matched: false, isBengali };
  }

  // Check Visit Visa before generic Visa
  if (
    /visit\s*visa|tourist\s*visa|dubai\s*visa|thailand\s*visa|malaysia\s*visa|umrah\s*visit|টুরিস্ট\s*ভিসা|ভিজিট\s*ভিসা|ভ্রমণ\s*ভিসা/.test(
      lower,
    )
  ) {
    return { service: "Visit Visa", matched: true, isBengali };
  }
  if (/\bhajj\b|\bhaj\b|হজ্ব|হজ্জ|হজ|হাজ্জ|আরাফাত|মিনা/.test(lower)) {
    return { service: "Hajj", matched: true, isBengali };
  }
  if (/\bumrah\b|\bomrah\b|\bumra\b|ওমরাহ|উমরাহ|ওমরা|মক্কা|মদিনা/.test(lower)) {
    return { service: "Umrah", matched: true, isBengali };
  }
  if (/ticket|air\s*ticket|flight|airline|biman|saudia|emirates|pnr|টিকেট|টিকিট|ফ্লাইট|বিমান/.test(lower)) {
    return { service: "Flight Ticketing", matched: true, isBengali };
  }
  if (/medical|gamca|fit\s*card|মেডিকেল|মেডিক্যাল|গামকা/.test(lower)) {
    return { service: "Medical", matched: true, isBengali };
  }
  if (/visa|iqama|work\s*permit|saudi\s*visa|ভিসা|ওয়ার্ক ভিসা|ইকামা/.test(lower)) {
    return { service: "Visa Processing", matched: true, isBengali };
  }

  return { service: "Other Travel Services", matched: false, isBengali };
}

export async function getActiveSalesAssignees(): Promise<Array<{ _id: string; name: string; role: string }>> {
  const users = await User.find({
    isActive: { $ne: false },
    role: { $in: ["admin", "manager", "cashier", "accountant", "sales"] },
  })
    .select("name role")
    .sort({ name: 1 })
    .lean();
  return users.map((u) => ({
    _id: String(u._id),
    name: String(u.name || "Sales Advisor"),
    role: String(u.role || "sales"),
  }));
}

function isWithinBangladeshBusinessHours(startHHMM: string, endHHMM: string): boolean {
  try {
    const nowParts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const hh = Number(nowParts.find((p) => p.type === "hour")?.value || "12");
    const mm = Number(nowParts.find((p) => p.type === "minute")?.value || "0");
    const nowMin = hh * 60 + mm;

    const [sH, sM] = String(startHHMM || "09:00").split(":").map(Number);
    const [eH, eM] = String(endHHMM || "20:00").split(":").map(Number);
    const startMin = (Number.isFinite(sH) ? sH : 9) * 60 + (Number.isFinite(sM) ? sM : 0);
    const endMin = (Number.isFinite(eH) ? eH : 20) * 60 + (Number.isFinite(eM) ? eM : 0);

    if (endMin >= startMin) return nowMin >= startMin && nowMin <= endMin;
    return nowMin >= startMin || nowMin <= endMin;
  } catch {
    return true;
  }
}

export async function testWhatsAppCloudConnection(opts?: {
  phoneNumberId?: string;
  accessToken?: string;
}) {
  const config = await ensureWhatsAppIntegrationConfig();
  const phoneNumberId = String(opts?.phoneNumberId || config.waPhoneNumberId || "").trim();
  const accessToken = String(opts?.accessToken || decryptCrmSecret(config.waAccessTokenEnc) || "").trim();

  if (!phoneNumberId || !accessToken) {
    config.waConnectionStatus = "not_configured";
    config.waLastError = "Phone Number ID and System User Access Token are required to test the live Meta Cloud API.";
    config.waLastErrorAt = new Date();
    await config.save();
    return {
      ok: false,
      status: "not_configured",
      error: config.waLastError,
    };
  }

  try {
    const url = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${encodeURIComponent(
      phoneNumberId,
    )}?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = data?.error?.message || `Meta Graph API returned HTTP ${res.status}`;
      config.waConnectionStatus = "error";
      config.waLastError = errMsg;
      config.waLastErrorAt = new Date();
      await config.save();
      return { ok: false, status: "error", error: errMsg, details: data?.error || null };
    }

    config.waConnectionStatus = "connected";
    config.waVerifiedName = String(data.verified_name || "");
    if (data.display_phone_number && !config.waBusinessNumber) {
      config.waBusinessNumber = String(data.display_phone_number);
    }
    config.waLastSyncAt = new Date();
    config.waLastError = "";
    await config.save();

    return {
      ok: true,
      status: "connected",
      verifiedName: data.verified_name || "",
      displayPhoneNumber: data.display_phone_number || "",
      qualityRating: data.quality_rating || "",
      codeVerificationStatus: data.code_verification_status || "",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error reaching Meta Graph API";
    config.waConnectionStatus = "error";
    config.waLastError = msg;
    config.waLastErrorAt = new Date();
    await config.save();
    return { ok: false, status: "error", error: msg };
  }
}

async function fetchAdReferralDetails(adId: string, accessToken: string) {
  if (!adId || !accessToken) return null;
  try {
    const url = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${encodeURIComponent(
      adId,
    )}?fields=id,name,campaign{name},adset{name}&access_token=${encodeURIComponent(accessToken)}`;
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const data = await res.json();
    return {
      adId: String(data.id || adId),
      adName: String(data.name || ""),
      campaignName: String(data.campaign?.name || ""),
    };
  } catch {
    return null;
  }
}

async function maybeSendAutoReply(opts: {
  config: Awaited<ReturnType<typeof ensureWhatsAppIntegrationConfig>>;
  leadId: string;
  leadWelcomeSentAt?: Date | null;
  recipientPhone: string;
  isBengali: boolean;
}) {
  const { config, leadId, leadWelcomeSentAt, recipientPhone, isBengali } = opts;
  if (!config.waAutoReplyEnabled || !config.whatsappEnabled) return { sent: false, reason: "disabled" };

  const accessToken = decryptCrmSecret(config.waAccessTokenEnc);
  const phoneNumberId = String(config.waPhoneNumberId || "").trim();
  if (!accessToken || !phoneNumberId) return { sent: false, reason: "missing_credentials" };

  // Duplicate welcome prevention (within 24h)
  if (leadWelcomeSentAt && Date.now() - new Date(leadWelcomeSentAt).getTime() < 24 * 3_600_000) {
    return { sent: false, reason: "duplicate_prevented" };
  }

  const inHours = isWithinBangladeshBusinessHours(
    config.waBusinessHoursStart || "09:00",
    config.waBusinessHoursEnd || "20:00",
  );
  const messageText = inHours
    ? isBengali
      ? config.waWelcomeMessageBn
      : config.waWelcomeMessageEn
    : config.waOutsideHoursMessage || config.waWelcomeMessageEn;

  if (!messageText?.trim()) return { sent: false, reason: "empty_template" };

  const toDigits = normalizeWhatsAppPhone(recipientPhone);
  if (!toDigits) return { sent: false, reason: "invalid_recipient" };

  try {
    const url = `https://graph.facebook.com/${META_GRAPH_API_VERSION}/${encodeURIComponent(
      phoneNumberId,
    )}/messages`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: toDigits,
        type: "text",
        text: { preview_url: false, body: messageText.trim() },
      }),
    });
    const data = await res.json().catch(() => ({}));
    const outWamid = data?.messages?.[0]?.id ? String(data.messages[0].id) : undefined;
    const deliveryStatus = res.ok ? "sent" : "failed";

    await CrmWhatsAppMessage.create({
      leadId,
      wamid: outWamid,
      waPhone: formatWhatsAppDisplayPhone(toDigits),
      normalizedPhone: toDigits,
      waPhoneNumberId: phoneNumberId,
      waBusinessNumber: config.waBusinessNumber || "",
      direction: "outbound",
      messageType: "text",
      text: messageText.trim(),
      deliveryStatus,
      assignedEmployeeName: "Auto Reply",
      isAutoReply: true,
      timestamp: new Date(),
    });

    if (res.ok) {
      await Lead.updateOne({ _id: leadId }, { $set: { waWelcomeSentAt: new Date() } });
    }
    return { sent: res.ok, wamid: outWamid, status: deliveryStatus };
  } catch {
    return { sent: false, reason: "network_error" };
  }
}

export async function ingestWhatsAppInboundEvent(input: NormalizedWhatsAppInbound) {
  const config = await ensureWhatsAppIntegrationConfig();
  const canonicalPhone = normalizeWhatsAppPhone(input.fromPhone);
  const displayPhone = formatWhatsAppDisplayPhone(input.fromPhone);
  const candidates = buildPhoneMatchCandidates(input.fromPhone);

  // 1. WAMID idempotency guard
  if (input.wamid) {
    const existingMsg = await CrmWhatsAppMessage.findOne({ wamid: input.wamid }).lean();
    if (existingMsg) {
      await CrmWebhookLog.create({
        channel: input.isTest ? "test" : "whatsapp",
        status: "duplicate",
        externalLeadId: input.wamid,
        leadId: existingMsg.leadId,
        leadName: input.profileName || existingMsg.profileName || displayPhone,
        mobile: displayPhone,
        sourceLabel: existingMsg.referral?.ctwaClid || existingMsg.referral?.sourceId ? "WhatsApp Ads" : "WhatsApp Organic",
        summary: `Duplicate WhatsApp webhook delivery ignored (wamid ${input.wamid}).`,
      });
      return { status: "duplicate" as const, leadId: String(existingMsg.leadId || ""), wamid: input.wamid };
    }
  }

  // 2. Referral / Click-to-WhatsApp Ads detection
  const hasReferral = Boolean(
    input.referral &&
      (input.referral.sourceType === "ad" ||
        input.referral.ctwaClid ||
        input.referral.sourceId ||
        input.referral.headline ||
        input.referral.sourceUrl),
  );
  const sourceLabel = hasReferral ? "WhatsApp Ads" : "WhatsApp Organic";

  let enrichedReferral: WhatsAppAdReferral | undefined = hasReferral ? { ...input.referral } : undefined;
  const accessToken = decryptCrmSecret(config.waAccessTokenEnc);
  if (hasReferral && enrichedReferral?.sourceId && accessToken && !enrichedReferral.adName) {
    const fetchedAd = await fetchAdReferralDetails(enrichedReferral.sourceId, accessToken);
    if (fetchedAd) {
      enrichedReferral = {
        ...enrichedReferral,
        adId: fetchedAd.adId,
        adName: fetchedAd.adName,
        campaignName: fetchedAd.campaignName,
      };
    }
  }

  // 3. Bilingual intent classification
  const combinedText = [input.text, input.mediaCaption, enrichedReferral?.headline]
    .filter(Boolean)
    .join(" ");
  const intent = classifyTravelServiceIntent(combinedText);

  // 4. Duplicate lead / existing customer detection
  const existingCustomer =
    candidates.length > 0
      ? await Contact.findOne({
          type: { $in: ["customer", "both"] },
          $or: [{ whatsapp: { $in: candidates } }, { mobile: { $in: candidates } }],
        })
          .select("_id name mobile whatsapp")
          .lean()
      : null;

  const activeLead =
    candidates.length > 0
      ? await Lead.findOne({
          status: "open",
          $or: [
            { normalizedPhone: canonicalPhone || "__none__" },
            { whatsapp: { $in: candidates } },
            { mobile: { $in: candidates } },
          ],
        }).sort({ updatedAt: -1 })
      : null;

  // Check if returning customer (had prior won/lost lead or ERP customer)
  const priorClosedLead =
    !activeLead && candidates.length > 0
      ? await Lead.findOne({
          status: { $in: ["won", "lost"] },
          $or: [
            { normalizedPhone: canonicalPhone || "__none__" },
            { whatsapp: { $in: candidates } },
            { mobile: { $in: candidates } },
          ],
        })
          .select("_id name status")
          .lean()
      : null;

  const isReturningCustomer = Boolean(existingCustomer || priorClosedLead);
  const autoFollowHours = Math.max(0.25, Number(config.waAutoFollowUpHours || 1));

  // Case A: Append to existing open lead without creating duplicate lead or duplicate follow-up
  if (activeLead) {
    activeLead.whatsappMessageCount = Number(activeLead.whatsappMessageCount || 0) + 1;
    activeLead.lastInboundMessageAt = input.timestamp;
    if (!activeLead.normalizedPhone && canonicalPhone) activeLead.normalizedPhone = canonicalPhone;
    if (existingCustomer && !activeLead.customerId) activeLead.customerId = existingCustomer._id;
    if (isReturningCustomer) activeLead.isReturningCustomer = true;

    if (hasReferral && enrichedReferral) {
      activeLead.source = "WhatsApp Ads";
      activeLead.adReferral = enrichedReferral;
      activeLead.sourceDetails = {
        ...(activeLead.sourceDetails || {}),
        channel: "whatsapp_ads",
        isWhatsappAds: true,
        adId: enrichedReferral.adId || enrichedReferral.sourceId || "",
        adName: enrichedReferral.adName || enrichedReferral.headline || "",
        campaignName: enrichedReferral.campaignName || "",
        waMessageId: input.wamid,
        waPhoneNumberId: input.phoneNumberId || config.waPhoneNumberId || "",
        waBusinessNumber: input.businessNumber || config.waBusinessNumber || "",
      };
    }

    if ((!activeLead.product || activeLead.product === "Other Travel Services") && intent.matched) {
      activeLead.product = intent.service;
    }

    if (input.text) {
      const msgPreview = `[WA ${input.timestamp.toISOString().slice(0, 16).replace("T", " ")}]: ${input.text.slice(0, 180)}`;
      activeLead.notes = activeLead.notes ? `${activeLead.notes}\n${msgPreview}` : msgPreview;
    }
    if (config.autoScoreEnabled) {
      activeLead.mcpScore = computeLeadMcpScore({
        rating: activeLead.rating,
        mobile: activeLead.mobile,
        whatsapp: activeLead.whatsapp,
        estimatedBudget: activeLead.estimatedBudget,
        nextFollowUp: activeLead.nextFollowUp,
        status: activeLead.status,
      });
    }
    await activeLead.save();

    await CrmWhatsAppMessage.create({
      leadId: activeLead._id,
      customerId: existingCustomer?._id || activeLead.customerId,
      wamid: input.wamid || undefined,
      waPhone: displayPhone,
      normalizedPhone: canonicalPhone,
      waPhoneNumberId: input.phoneNumberId || config.waPhoneNumberId || "",
      waBusinessNumber: input.businessNumber || config.waBusinessNumber || "",
      profileName: input.profileName || activeLead.name,
      direction: "inbound",
      messageType: input.messageType || "text",
      text: input.text || "",
      mediaId: input.mediaId,
      mediaMimeType: input.mediaMimeType,
      mediaFileName: input.mediaFileName,
      mediaCaption: input.mediaCaption,
      mediaSha256: input.mediaSha256,
      referral: enrichedReferral,
      deliveryStatus: "received",
      assignedEmployeeName: activeLead.ownerName || "",
      serviceIntent: intent.service,
      timestamp: input.timestamp,
    });

    await CrmWebhookLog.create({
      channel: input.isTest ? "test" : hasReferral ? "whatsapp_ads" : "whatsapp_organic",
      status: "processed",
      externalLeadId: input.wamid,
      leadId: activeLead._id,
      leadName: activeLead.name,
      mobile: displayPhone,
      sourceLabel,
      mcpScore: activeLead.mcpScore,
      summary: `Appended WhatsApp message to active lead "${activeLead.name}" (${intent.service}).`,
    });

    const autoReplyResult = input.isTest
      ? { sent: false, reason: "test_mode" }
      : await maybeSendAutoReply({
          config,
          leadId: String(activeLead._id),
          leadWelcomeSentAt: activeLead.waWelcomeSentAt,
          recipientPhone: displayPhone,
          isBengali: intent.isBengali,
        });

    config.waLastSyncAt = new Date();
    await config.save();

    return {
      status: "appended" as const,
      leadId: String(activeLead._id),
      leadName: activeLead.name,
      sourceLabel,
      serviceIntent: intent.service,
      mcpScore: activeLead.mcpScore,
      autoReplyResult,
    };
  }

  // Case B: Create new Lead + assign employee (Round-Robin or configured default owner)
  let assignedToId: string | undefined;
  let ownerName = String(config.waOwnerName || "").trim();

  if (config.waAutoAssignEnabled) {
    const assignees = await getActiveSalesAssignees();
    if (assignees.length > 0) {
      if (ownerName) {
        const matched = assignees.find((u) => u.name.toLowerCase() === ownerName.toLowerCase());
        if (matched) assignedToId = matched._id;
      }
      if (!assignedToId) {
        const idx = Math.max(0, Number(config.waRoundRobinIndex || 0)) % assignees.length;
        const picked = assignees[idx];
        assignedToId = picked._id;
        ownerName = picked.name;
        config.waRoundRobinIndex = (idx + 1) % assignees.length;
      }
    }
  }
  if (!ownerName) ownerName = "Shukran Admin";

  const rating = config.waDefaultRating || (hasReferral ? "hot" : "warm");
  const baseLeadName =
    input.profileName?.trim() ||
    existingCustomer?.name ||
    `WhatsApp Inquiry ${displayPhone.slice(-4)}`;

  const mcpScore = config.autoScoreEnabled
    ? Math.min(
        100,
        computeLeadMcpScore({
          rating,
          mobile: displayPhone,
          whatsapp: displayPhone,
          status: "open",
        }) + (hasReferral ? 8 : 0),
      )
    : 65;

  const urgencyLevel =
    mcpScore >= Number(config.urgentScoreThreshold || 75)
      ? "critical"
      : rating === "hot"
        ? "high"
        : "normal";

  const nextFollowUp = config.autoScheduleFollowUp
    ? new Date(Date.now() + autoFollowHours * 3_600_000)
    : undefined;

  const createdLead = await Lead.create({
    name: baseLeadName,
    mobile: displayPhone,
    whatsapp: displayPhone,
    normalizedPhone: canonicalPhone,
    source: sourceLabel,
    lifeStage: config.waDefaultStatus || "new",
    status: "open",
    rating,
    product: intent.service,
    ownerName,
    assignedTo: assignedToId || undefined,
    notes: input.text
      ? `[${sourceLabel}] ${input.text}`
      : `[${sourceLabel}] Inbound ${input.messageType} message`,
    nextFollowUp,
    mcpScore,
    urgencyLevel,
    externalLeadId: input.wamid || undefined,
    whatsappMessageCount: 1,
    lastInboundMessageAt: input.timestamp,
    isReturningCustomer,
    customerId: existingCustomer?._id || undefined,
    adReferral: enrichedReferral,
    sourceDetails: {
      channel: hasReferral ? "whatsapp_ads" : "whatsapp_organic",
      isWhatsappAds: hasReferral,
      waMessageId: input.wamid || "",
      waPhoneNumberId: input.phoneNumberId || config.waPhoneNumberId || "",
      waBusinessNumber: input.businessNumber || config.waBusinessNumber || "",
      serviceIntent: intent.service,
      adId: enrichedReferral?.adId || enrichedReferral?.sourceId || "",
      adName: enrichedReferral?.adName || enrichedReferral?.headline || "",
      campaignName: enrichedReferral?.campaignName || "",
      pageUrl: enrichedReferral?.sourceUrl || "",
    },
    isCrmDemo: Boolean(input.isTest),
  });

  await CrmWhatsAppMessage.create({
    leadId: createdLead._id,
    customerId: existingCustomer?._id || undefined,
    wamid: input.wamid || undefined,
    waPhone: displayPhone,
    normalizedPhone: canonicalPhone,
    waPhoneNumberId: input.phoneNumberId || config.waPhoneNumberId || "",
    waBusinessNumber: input.businessNumber || config.waBusinessNumber || "",
    profileName: baseLeadName,
    direction: "inbound",
    messageType: input.messageType || "text",
    text: input.text || "",
    mediaId: input.mediaId,
    mediaMimeType: input.mediaMimeType,
    mediaFileName: input.mediaFileName,
    mediaCaption: input.mediaCaption,
    mediaSha256: input.mediaSha256,
    referral: enrichedReferral,
    deliveryStatus: "received",
    assignedEmployeeName: ownerName,
    serviceIntent: intent.service,
    timestamp: input.timestamp,
  });

  if (nextFollowUp) {
    await CrmFollowUp.create({
      leadId: createdLead._id,
      leadName: createdLead.name,
      kind: "lead",
      scheduledAt: nextFollowUp,
      status: "scheduled",
      priority: urgencyLevel === "critical" || rating === "hot" ? "urgent" : "normal",
      channel: "whatsapp",
      notes: `[MCP Auto · ${sourceLabel}] Assigned to ${ownerName}. Service: ${intent.service}${
        hasReferral && enrichedReferral?.headline ? ` · Ad: ${enrichedReferral.headline}` : ""
      }`,
    });
  }

  if (config.autoCreateDeal && mcpScore >= Number(config.urgentScoreThreshold || 75)) {
    await CrmDeal.create({
      title: `${createdLead.name} — ${intent.service}`,
      leadId: createdLead._id,
      leadName: createdLead.name,
      stage: "new_inquiry",
      value: 0,
      probability: rating === "hot" ? 60 : 35,
      ownerName,
      notes: `[Auto ${sourceLabel}] Created automatically from inbound WhatsApp inquiry`,
    });
  }

  await CrmWebhookLog.create({
    channel: input.isTest ? "test" : hasReferral ? "whatsapp_ads" : "whatsapp_organic",
    status: "processed",
    externalLeadId: input.wamid || String(createdLead._id),
    leadId: createdLead._id,
    leadName: createdLead.name,
    mobile: displayPhone,
    sourceLabel,
    mcpScore,
    summary: `${sourceLabel}: Created lead "${createdLead.name}" (${intent.service}), assigned to ${ownerName} (Score ${mcpScore}).`,
  });

  const autoReplyResult = input.isTest
    ? { sent: false, reason: "test_mode" }
    : await maybeSendAutoReply({
        config,
        leadId: String(createdLead._id),
        leadWelcomeSentAt: null,
        recipientPhone: displayPhone,
        isBengali: intent.isBengali,
      });

  config.waLastSyncAt = new Date();
  config.waLastError = "";
  await config.save();

  return {
    status: "created" as const,
    leadId: String(createdLead._id),
    leadName: createdLead.name,
    sourceLabel,
    serviceIntent: intent.service,
    ownerName,
    mcpScore,
    autoReplyResult,
  };
}

type MetaWebhookMessage = {
  id?: string;
  from?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: {
    type?: string;
    button_reply?: { title?: string };
    list_reply?: { title?: string; description?: string };
  };
  image?: { id?: string; mime_type?: string; sha256?: string; caption?: string };
  document?: { id?: string; mime_type?: string; sha256?: string; filename?: string; caption?: string };
  video?: { id?: string; mime_type?: string; sha256?: string; caption?: string };
  audio?: { id?: string; mime_type?: string; sha256?: string };
  referral?: {
    source_type?: string;
    source_id?: string;
    source_url?: string;
    headline?: string;
    body?: string;
    ctwa_clid?: string;
  };
};

type MetaWebhookStatus = {
  id?: string;
  status?: string;
  timestamp?: string;
  errors?: Array<{ message?: string }>;
};

export async function processWhatsAppWebhookPayload(payload: Record<string, unknown>) {
  const config = await ensureWhatsAppIntegrationConfig();
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const results: Array<Record<string, unknown>> = [];
  let statusUpdates = 0;

  for (const entry of entries as Array<{ id?: string; changes?: Array<Record<string, unknown>> }>) {
    const entryWabaId = String(entry?.id || "").trim();
    if (config.waWabaId && entryWabaId && config.waWabaId.trim() !== entryWabaId) {
      await CrmWebhookLog.create({
        channel: "whatsapp",
        status: "ignored",
        sourceLabel: "WABA Mismatch",
        summary: `Ignored event for WABA ${entryWabaId}; expected ${config.waWabaId}.`,
      });
      continue;
    }

    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      if (change?.field !== "messages") continue;
      const value = (change.value || {}) as {
        metadata?: { display_phone_number?: string; phone_number_id?: string };
        contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
        messages?: MetaWebhookMessage[];
        statuses?: MetaWebhookStatus[];
      };

      const incomingPhoneNumberId = String(value.metadata?.phone_number_id || "").trim();
      const businessNumber = String(value.metadata?.display_phone_number || "").trim();

      if (
        config.waPhoneNumberId &&
        incomingPhoneNumberId &&
        config.waPhoneNumberId.trim() !== incomingPhoneNumberId
      ) {
        await CrmWebhookLog.create({
          channel: "whatsapp",
          status: "ignored",
          sourceLabel: "Phone Number ID Mismatch",
          summary: `Ignored event for Phone ID ${incomingPhoneNumberId}; expected ${config.waPhoneNumberId}.`,
        });
        continue;
      }

      // Update outbound delivery statuses (sent, delivered, read, failed)
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      for (const st of statuses) {
        if (!st?.id || !st?.status) continue;
        await CrmWhatsAppMessage.updateOne(
          { wamid: String(st.id) },
          { $set: { deliveryStatus: String(st.status) } },
        );
        statusUpdates += 1;
      }

      const contactMap = new Map<string, string>();
      for (const c of Array.isArray(value.contacts) ? value.contacts : []) {
        if (c.wa_id) {
          contactMap.set(normalizeWhatsAppPhone(c.wa_id), String(c.profile?.name || "").trim());
        }
      }

      const messages = Array.isArray(value.messages) ? value.messages : [];
      for (const msg of messages) {
        const from = String(msg.from || "").trim();
        if (!from) continue;

        const normFrom = normalizeWhatsAppPhone(from);
        const profileName = contactMap.get(normFrom) || "";
        const msgType = String(msg.type || "text");
        const tsNum = Number(msg.timestamp || 0);
        const tsDate = Number.isFinite(tsNum) && tsNum > 0 ? new Date(tsNum * 1000) : new Date();

        let text = "";
        let mediaId: string | undefined;
        let mediaMimeType: string | undefined;
        let mediaFileName: string | undefined;
        let mediaCaption: string | undefined;
        let mediaSha256: string | undefined;

        if (msgType === "text") {
          text = String(msg.text?.body || "");
        } else if (msgType === "button") {
          text = String(msg.button?.text || msg.button?.payload || "[Button Reply]");
        } else if (msgType === "interactive") {
          text = String(
            msg.interactive?.button_reply?.title ||
              msg.interactive?.list_reply?.title ||
              msg.interactive?.list_reply?.description ||
              "[Interactive Reply]",
          );
        } else if (msgType === "image" && msg.image) {
          mediaId = msg.image.id;
          mediaMimeType = msg.image.mime_type;
          mediaSha256 = msg.image.sha256;
          mediaCaption = msg.image.caption;
          text = msg.image.caption || "[Image received]";
        } else if (msgType === "document" && msg.document) {
          mediaId = msg.document.id;
          mediaMimeType = msg.document.mime_type;
          mediaFileName = msg.document.filename;
          mediaSha256 = msg.document.sha256;
          mediaCaption = msg.document.caption;
          text = msg.document.caption || `[Document: ${msg.document.filename || "attachment"}]`;
        } else if (msgType === "video" && msg.video) {
          mediaId = msg.video.id;
          mediaMimeType = msg.video.mime_type;
          mediaSha256 = msg.video.sha256;
          mediaCaption = msg.video.caption;
          text = msg.video.caption || "[Video received]";
        } else if (msgType === "audio" && msg.audio) {
          mediaId = msg.audio.id;
          mediaMimeType = msg.audio.mime_type;
          mediaSha256 = msg.audio.sha256;
          text = "[Voice / Audio message received]";
        } else {
          text = `[${msgType} message received]`;
        }

        const referral: WhatsAppAdReferral | undefined = msg.referral
          ? {
              sourceType: msg.referral.source_type,
              sourceId: msg.referral.source_id,
              sourceUrl: msg.referral.source_url,
              headline: msg.referral.headline,
              body: msg.referral.body,
              ctwaClid: msg.referral.ctwa_clid,
            }
          : undefined;

        const out = await ingestWhatsAppInboundEvent({
          wamid: String(msg.id || ""),
          fromPhone: from,
          profileName,
          phoneNumberId: incomingPhoneNumberId,
          businessNumber,
          wabaId: entryWabaId,
          timestamp: tsDate,
          messageType: msgType,
          text,
          mediaId,
          mediaMimeType,
          mediaFileName,
          mediaCaption,
          mediaSha256,
          referral,
        });
        results.push(out);
      }
    }
  }

  return { processed: results.length, statusUpdates, results };
}
