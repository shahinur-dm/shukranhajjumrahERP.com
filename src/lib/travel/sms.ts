import crypto from "node:crypto";
import { businessDateString, zonedDateTimeToUtc } from "@/lib/travel/flights";
import { FlightPassenger, FlightSegment, FlightSmsJob, FlightSmsSetting, Passenger, UmrahGroup } from "@/models/travel";

export const SMS_SETTING_KEY = "flight";
export const SMS_TEMPLATE_VARIABLES = [
  "passenger_name",
  "flight_number",
  "airline",
  "flight_date",
  "flight_time",
  "departure_airport",
  "arrival_airport",
  "route",
  "group_name",
  "company_name",
  "office_phone",
] as const;
export const DEFAULT_SMS_TEMPLATE =
  "Dear {passenger_name}, your flight {flight_number} is scheduled on {flight_date} at {flight_time}. Route: {route}. Please contact Shukran Air International for reporting instructions.";
export const SMS_OFFSETS_ALLOWED = [7, 3, 1, 0];
export const COMPANY_NAME = "Shukran Air International";
export const OFFICE_PHONE = "";

export type SmsSettingsView = {
  enabled: boolean;
  outboundEnabled: boolean;
  returnEnabled: boolean;
  offsets: number[];
  sendTime: string;
  template: string;
  senderId: string;
  updatedAt: string | null;
  updatedByName: string;
  lastReconciledAt: string | null;
};

export function smsProviderConfig() {
  const provider = String(process.env.SMS_PROVIDER || "").trim();
  const endpoint = String(process.env.SMS_API_URL || "").trim();
  const apiKey = String(process.env.SMS_API_KEY || "").trim();
  const senderId = String(process.env.SMS_SENDER_ID || "").trim();
  return {
    provider,
    endpoint,
    senderId,
    apiKey,
    configured: Boolean(provider && endpoint && apiKey),
  };
}

/** Never expose credentials — only a readiness snapshot. */
export function smsProviderStatus() {
  const cfg = smsProviderConfig();
  return {
    configured: cfg.configured,
    provider: cfg.provider || "Not configured",
    senderId: cfg.senderId || "Not configured",
    missing: [
      !cfg.provider ? "SMS_PROVIDER" : "",
      !cfg.endpoint ? "SMS_API_URL" : "",
      !cfg.apiKey ? "SMS_API_KEY" : "",
    ].filter(Boolean),
  };
}

export function normalizeBdMobile(raw: unknown): string | null {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.startsWith("880")) digits = digits.slice(2);
  if (digits.startsWith("88")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10 && digits.startsWith("1")) return `880${digits}`;
  if (digits.length === 11 && digits.startsWith("01")) return `880${digits.slice(1)}`;
  return null;
}

export function maskMobile(raw: unknown): string {
  const normalized = normalizeBdMobile(raw);
  const digits = normalized || String(raw ?? "").replace(/\D/g, "");
  if (digits.length < 6) return "***";
  return `${digits.slice(0, 4)}*****${digits.slice(-2)}`;
}

export function validateSmsTemplate(template: string): { ok: boolean; invalidVariables: string[]; length: number; segments: number } {
  const tokens = [...String(template || "").matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]);
  const invalidVariables = [...new Set(tokens.filter((t) => !SMS_TEMPLATE_VARIABLES.includes(t as (typeof SMS_TEMPLATE_VARIABLES)[number])))];
  const text = String(template || "");
  return { ok: invalidVariables.length === 0 && text.trim().length > 0, invalidVariables, length: text.length, segments: estimateSmsSegments(text) };
}

/** Rough GSM-7 / UCS-2 segment estimate (160/153 and 70/67 characters). */
export function estimateSmsSegments(text: string): number {
  if (!text) return 0;
  const gsm = /^[\u0000-\u007F£€¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà]*$/.test(text);
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  return text.length <= single ? 1 : Math.ceil(text.length / multi);
}

export type SmsTemplateVars = {
  passengerName: string;
  flightNumber: string;
  airline: string;
  flightDate: string;
  flightTime: string;
  departureAirport: string;
  arrivalAirport: string;
  route: string;
  groupName: string;
};

export function renderSmsTemplate(template: string, vars: SmsTemplateVars): string {
  const map: Record<string, string> = {
    passenger_name: vars.passengerName || "Pilgrim",
    flight_number: vars.flightNumber || "",
    airline: vars.airline || "",
    flight_date: vars.flightDate || "",
    flight_time: vars.flightTime || "",
    departure_airport: vars.departureAirport || "",
    arrival_airport: vars.arrivalAirport || "",
    route: vars.route || "",
    group_name: vars.groupName || "",
    company_name: COMPANY_NAME,
    office_phone: OFFICE_PHONE || "—",
  };
  const rendered = String(template || "").replace(/\{([a-zA-Z0-9_]+)\}/g, (whole, token: string) => {
    if (!(token in map)) return whole;
    return map[token];
  });
  const unresolved = [...rendered.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]);
  if (unresolved.length) throw new Error("template_variables_unresolved");
  return rendered;
}

export async function getSmsSettingsView(): Promise<SmsSettingsView> {
  const doc = (await FlightSmsSetting.findOne({ key: SMS_SETTING_KEY }).lean()) as Record<string, unknown> | null;
  const offsets = Array.isArray(doc?.offsets) ? (doc!.offsets as unknown[]).map((x) => Number(x)).filter((x) => Number.isFinite(x)) : [7, 1];
  return {
    enabled: Boolean(doc?.enabled),
    outboundEnabled: doc?.outboundEnabled !== false,
    returnEnabled: doc?.returnEnabled !== false,
    offsets,
    sendTime: String(doc?.sendTime || "09:00"),
    template: String(doc?.template || DEFAULT_SMS_TEMPLATE),
    senderId: String(doc?.senderId || smsProviderConfig().senderId || ""),
    updatedAt: doc?.updatedAt ? new Date(String(doc.updatedAt)).toISOString() : null,
    updatedByName: String(doc?.updatedByName || ""),
    lastReconciledAt: doc?.lastReconciledAt ? new Date(String(doc.lastReconciledAt)).toISOString() : null,
  };
}

export async function sendSmsMessage(input: { to: string; message: string }): Promise<{ ok: true; providerMessageId: string; status: "sent" | "delivered" }> {
  const cfg = smsProviderConfig();
  if (!cfg.configured) throw new Error("sms_not_configured");
  const to = normalizeBdMobile(input.to);
  if (!to) throw new Error("invalid_mobile");
  const message = String(input.message || "").trim();
  if (!message) throw new Error("invalid_message");
  if (message.length > 1000) throw new Error("message_too_long");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(cfg.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
        "X-Sender-Id": cfg.senderId,
      },
      body: JSON.stringify({ to, message, senderId: cfg.senderId, provider: cfg.provider }),
      signal: controller.signal,
    });
    const text = await res.text().catch(() => "");
    if (!res.ok) throw new Error(`provider_http_${res.status}`);
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      /* non-JSON acknowledgement */
    }
    const data = (payload.data as Record<string, unknown> | undefined) || {};
    const providerMessageId = String(payload.messageId || payload.id || data.messageId || payload.requestId || "");
    const delivered = String(payload.status || data.status || "").toLowerCase() === "delivered";
    return { ok: true, providerMessageId, status: delivered ? "delivered" : "sent" };
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError") throw new Error("provider_timeout");
    throw err instanceof Error ? err : new Error("provider_error");
  } finally {
    clearTimeout(timer);
  }
}

function addDaysToKey(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const PENDING_STATUSES = ["scheduled", "queued"];

async function cancelPendingJobs(reason: string, filter: Record<string, unknown> = {}) {
  const result = await FlightSmsJob.updateMany(
    { status: { $in: PENDING_STATUSES }, ...filter },
    { $set: { status: "cancelled", lastError: reason } },
  );
  return result.modifiedCount || 0;
}

/**
 * Builds/cancels pending reminder jobs from the current settings, flights and
 * passenger assignments. Idempotent: job keys include the flight schedule
 * version and settings version, and obsolete pending jobs are cancelled.
 * Never back-fills reminders that are already due in the past.
 */
export async function reconcileFlightReminderJobs(): Promise<{ scheduled: number; created: number; cancelled: number; disabled: boolean }> {
  const settingsDoc = (await FlightSmsSetting.findOne({ key: SMS_SETTING_KEY }).lean()) as Record<string, unknown> | null;
  const settings = await getSmsSettingsView();
  const now = new Date();
  if (!settings.enabled) {
    const cancelled = await cancelPendingJobs("Automatic SMS reminders disabled");
    return { scheduled: 0, created: 0, cancelled, disabled: true };
  }

  const settingsVersion = settingsDoc?.updatedAt ? String(new Date(String(settingsDoc.updatedAt)).getTime()) : "default";
  const flights = (await FlightSegment.find({ status: { $ne: "cancelled" }, departureAt: { $gt: now } })
    .select("_id flightReference flightNumber airlineName departureAt departureAirport arrivalAirport segmentType status umrahGroupId")
    .lean()) as Array<Record<string, unknown>>;
  const flightIds = flights.map((f) => f._id);
  const assignments = flightIds.length
    ? ((await FlightPassenger.find({ flightId: { $in: flightIds } }).select("flightId passengerId").lean()) as Array<Record<string, unknown>>)
    : [];

  const paxIds = [...new Set(assignments.map((a) => String(a.passengerId)))];
  const passengers = paxIds.length
    ? ((await Passenger.find({ _id: { $in: paxIds }, isDeleted: false }).select("fullName mobile").lean()) as Array<Record<string, unknown>>)
    : [];
  const groupIds = [...new Set(flights.map((f) => (f.umrahGroupId ? String(f.umrahGroupId) : "")).filter(Boolean))];
  const groups = groupIds.length
    ? ((await UmrahGroup.find({ _id: { $in: groupIds } }).select("groupName").lean()) as Array<Record<string, unknown>>)
    : [];
  const paxMap = new Map(passengers.map((p) => [String(p._id), p]));
  const groupMap = new Map(groups.map((g) => [String(g._id), g]));
  const byFlight = new Map<string, string[]>();
  for (const a of assignments) {
    const fid = String(a.flightId);
    byFlight.set(fid, [...(byFlight.get(fid) || []), String(a.passengerId)]);
  }

  const expectedKeys = new Set<string>();
  let created = 0;

  for (const flight of flights) {
    const fid = String(flight._id);
    const type = String(flight.segmentType || "outbound") === "return" ? "return" : "outbound";
    if (type === "outbound" && !settings.outboundEnabled) continue;
    if (type === "return" && !settings.returnEnabled) continue;
    if (!flight.departureAt) continue;
    const dep = new Date(String(flight.departureAt));
    const dateKey = businessDateString(dep);
    const version = `${dep.toISOString()}|${String(flight.status || "")}`;
    const members = byFlight.get(fid) || [];
    const groupName = flight.umrahGroupId ? String(groupMap.get(String(flight.umrahGroupId))?.groupName || "") : "";

    for (const pid of members) {
      const pax = paxMap.get(pid);
      if (!pax) continue;
      const mobile = normalizeBdMobile(pax.mobile);
      if (!mobile) continue;
      for (const offset of settings.offsets) {
        const reminderDay = addDaysToKey(dateKey, -offset);
        let scheduledAt = zonedDateTimeToUtc(`${reminderDay}T${settings.sendTime}`, "Asia/Dhaka");
        if (!scheduledAt) continue;
        if (offset === 0 && scheduledAt.getTime() >= dep.getTime() - 60_000) {
          scheduledAt = new Date(dep.getTime() - 60 * 60 * 1000);
        }
        const jobKey = `${fid}:${pid}:${type}:${offset}:${version}:${settingsVersion}`;
        expectedKeys.add(jobKey);
        if (scheduledAt.getTime() <= now.getTime()) continue; // never backfill past reminders
        const message = renderSmsTemplate(settings.template, {
          passengerName: String(pax.fullName || ""),
          flightNumber: String(flight.flightNumber || ""),
          airline: String(flight.airlineName || ""),
          flightDate: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric" }).format(dep),
          flightTime: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: true }).format(dep),
          departureAirport: String(flight.departureAirport || ""),
          arrivalAirport: String(flight.arrivalAirport || ""),
          route: `${String(flight.departureAirport || "")} → ${String(flight.arrivalAirport || "")}`,
          groupName,
        });
        const jobFields = {
          jobKey,
          flightId: flight._id,
          passengerId: pax._id,
          groupId: flight.umrahGroupId || null,
          flightVersion: version,
          reminderType: type,
          daysBefore: offset,
          scheduledAt,
          departureAt: dep,
          flightNumber: String(flight.flightNumber || ""),
          airline: String(flight.airlineName || ""),
          route: `${String(flight.departureAirport || "")} → ${String(flight.arrivalAirport || "")}`,
          passengerName: String(pax.fullName || ""),
          mobile,
          mobileMasked: maskMobile(mobile),
          message,
        };
        // Re-activate a previously cancelled reminder when the same
        // flight/passenger/settings combination applies again.
        const reactivated = await FlightSmsJob.updateOne(
          { jobKey, status: "cancelled" },
          { $set: { ...jobFields, status: "scheduled", attempts: 0, lastError: "" } },
        );
        if (reactivated.modifiedCount) {
          created += 1;
        } else {
          const res = await FlightSmsJob.updateOne(
            { jobKey },
            { $setOnInsert: { ...jobFields, status: "scheduled" } },
            { upsert: true },
          );
          if (res.upsertedCount) created += 1;
        }
      }
    }
  }

  const pending = (await FlightSmsJob.find({ status: { $in: PENDING_STATUSES } }).select("_id jobKey").lean()) as Array<{ _id: unknown; jobKey: string }>;
  const obsolete = pending.filter((j) => !expectedKeys.has(j.jobKey)).map((j) => j._id);
  let cancelled = 0;
  if (obsolete.length) {
    const r = await FlightSmsJob.updateMany({ _id: { $in: obsolete }, status: { $in: PENDING_STATUSES } }, { $set: { status: "cancelled", lastError: "Flight schedule, assignment or settings changed" } });
    cancelled = r.modifiedCount || 0;
  }

  await FlightSmsSetting.updateOne({ key: SMS_SETTING_KEY }, { $set: { lastReconciledAt: new Date() } });
  return { scheduled: expectedKeys.size, created, cancelled, disabled: false };
}

/** Claims and sends due reminder jobs. Never runs when automation/provider are not ready. */
export async function processFlightSmsJobs(limit = 20): Promise<{ processed: number; sent: number; failed: number; cancelled: number; reason?: string }> {
  const settings = await getSmsSettingsView();
  if (!settings.enabled) return { processed: 0, sent: 0, failed: 0, cancelled: 0, reason: "disabled" };
  if (!smsProviderConfig().configured) return { processed: 0, sent: 0, failed: 0, cancelled: 0, reason: "provider_not_configured" };

  let processed = 0;
  let sent = 0;
  let failed = 0;
  let cancelled = 0;
  const claimOwner = crypto.randomUUID();

  for (let i = 0; i < limit; i += 1) {
    const job = await FlightSmsJob.findOneAndUpdate(
      { status: "scheduled", scheduledAt: { $lte: new Date() }, attempts: { $lt: 3 } },
      { $set: { status: "processing", claimedAt: new Date(), claimOwner }, $inc: { attempts: 1 } },
      { sort: { scheduledAt: 1 }, new: true },
    );
    if (!job) break;
    processed += 1;
    try {
      const flight = (await FlightSegment.findById(job.flightId).select("departureAt status segmentType").lean()) as
        | { departureAt?: Date; status?: string }
        | null;
      const pax = (await Passenger.findOne({ _id: job.passengerId, isDeleted: false }).select("mobile").lean()) as { mobile?: string } | null;
      const pastDeparture = !flight?.departureAt || new Date(flight.departureAt).getTime() <= Date.now();
      const typeDisabled = (job.reminderType === "outbound" && !settings.outboundEnabled) || (job.reminderType === "return" && !settings.returnEnabled);
      if (!flight || flight.status === "cancelled" || pastDeparture || typeDisabled || !pax || !normalizeBdMobile(pax.mobile)) {
        await FlightSmsJob.updateOne({ _id: job._id }, { $set: { status: "cancelled", lastError: "No longer applicable (flight/passenger/settings changed or already departed)" } });
        cancelled += 1;
        continue;
      }
      const result = await sendSmsMessage({ to: job.mobile, message: job.message });
      await FlightSmsJob.updateOne(
        { _id: job._id },
        { $set: { status: result.status, providerMessageId: result.providerMessageId, sentAt: new Date(), deliveredAt: result.status === "delivered" ? new Date() : null, lastError: "" } },
      );
      sent += 1;
    } catch (err) {
      const code = err instanceof Error ? err.message : "provider_error";
      if (code === "provider_timeout") {
        // Ambiguous result: do not blindly retry a send that may have gone out.
        await FlightSmsJob.updateOne({ _id: job._id }, { $set: { status: "unknown", lastError: "Provider timeout — delivery status unknown; reconcile with provider before retry" } });
      } else if (code === "sms_not_configured" || code === "invalid_mobile" || job.attempts >= 3) {
        await FlightSmsJob.updateOne({ _id: job._id }, { $set: { status: "failed", lastError: code } });
      } else {
        await FlightSmsJob.updateOne({ _id: job._id }, { $set: { status: "scheduled", scheduledAt: new Date(Date.now() + 5 * 60_000), lastError: code } });
      }
      failed += 1;
    }
  }
  return { processed, sent, failed, cancelled };
}

export type SmsJobView = {
  _id: string;
  passengerName: string;
  flightNumber: string;
  mobileMasked: string;
  reminderType: string;
  daysBefore: number;
  scheduledAt: string;
  sentAt: string | null;
  status: string;
  attempts: number;
  lastError: string;
  departureAt: string | null;
};

export async function listSmsJobs(limit = 100, status = ""): Promise<SmsJobView[]> {
  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  const jobs = (await FlightSmsJob.find(filter).sort({ scheduledAt: -1 }).limit(Math.min(200, Math.max(1, limit))).lean()) as Array<Record<string, unknown>>;
  return jobs.map((j) => ({
    _id: String(j._id),
    passengerName: String(j.passengerName || ""),
    flightNumber: String(j.flightNumber || ""),
    mobileMasked: String(j.mobileMasked || ""),
    reminderType: String(j.reminderType || ""),
    daysBefore: Number(j.daysBefore || 0),
    scheduledAt: j.scheduledAt ? new Date(String(j.scheduledAt)).toISOString() : "",
    sentAt: j.sentAt ? new Date(String(j.sentAt)).toISOString() : null,
    status: String(j.status || ""),
    attempts: Number(j.attempts || 0),
    lastError: String(j.lastError || ""),
    departureAt: j.departureAt ? new Date(String(j.departureAt)).toISOString() : null,
  }));
}
