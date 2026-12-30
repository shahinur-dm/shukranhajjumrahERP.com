"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, Send, Settings2 } from "lucide-react";
import { Modal } from "@/components/ui";

type SettingsView = {
  enabled: boolean;
  outboundEnabled: boolean;
  returnEnabled: boolean;
  offsets: number[];
  sendTime: string;
  template: string;
  senderId: string;
  updatedAt: string | null;
  updatedByName: string;
};

type ProviderView = { configured: boolean; provider: string; senderId: string; missing: string[] };
type TemplateInfo = { ok: boolean; invalidVariables: string[]; length: number; segments: number };
type JobView = {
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

const SAMPLE: Record<string, string> = {
  passenger_name: "Test Passenger",
  flight_number: "TEST-FLIGHT",
  airline: "Test Airline",
  flight_date: "01 Jan 2027",
  flight_time: "09:00 AM",
  departure_airport: "DAC",
  arrival_airport: "JED",
  route: "DAC → JED",
  group_name: "Test Group",
  company_name: "Shukran Air International",
  office_phone: "—",
};

function renderPreview(template: string): { text: string; unresolved: string[]; segments: number } {
  const text = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (whole, token: string) => SAMPLE[token] ?? whole);
  const unresolved = [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]);
  const gsm = /^[\u0000-\u007F£€¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà]*$/.test(text);
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  return { text, unresolved, segments: text.length <= single ? 1 : Math.ceil(text.length / multi) };
}

function fmt(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(d);
}

const STATUS_STYLE: Record<string, string> = {
  scheduled: "border-sky-200 bg-sky-50 text-sky-700",
  queued: "border-sky-200 bg-sky-50 text-sky-700",
  processing: "border-indigo-200 bg-indigo-50 text-indigo-700",
  sent: "border-emerald-200 bg-emerald-50 text-emerald-700",
  delivered: "border-emerald-200 bg-emerald-50 text-emerald-700",
  failed: "border-rose-200 bg-rose-50 text-rose-700",
  cancelled: "border-slate-200 bg-slate-50 text-slate-600",
  unknown: "border-amber-200 bg-amber-50 text-amber-800",
};

export default function FlightSmsModal({
  open,
  onClose,
  canView,
  canManage,
}: {
  open: boolean;
  onClose: () => void;
  canView: boolean;
  canManage: boolean;
}) {
  const [tab, setTab] = useState<"settings" | "history">("settings");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [provider, setProvider] = useState<ProviderView | null>(null);
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [form, setForm] = useState({
    enabled: false,
    outboundEnabled: true,
    returnEnabled: true,
    offsets: [7, 1] as number[],
    sendTime: "09:00",
    template: "",
    senderId: "",
  });
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testMessage, setTestMessage] = useState("");
  const [useTemplate, setUseTemplate] = useState(true);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [retrying, setRetrying] = useState("");
  const [running, setRunning] = useState(false);
  const [reconcileNote, setReconcileNote] = useState("");

  const applySettings = useCallback((s: SettingsView) => {
    setSettings(s);
    setForm({
      enabled: s.enabled,
      outboundEnabled: s.outboundEnabled,
      returnEnabled: s.returnEnabled,
      offsets: s.offsets || [7, 1],
      sendTime: s.sendTime || "09:00",
      template: s.template || "",
      senderId: s.senderId || "",
    });
  }, []);

  const loadJobs = useCallback(async () => {
    setJobsLoading(true);
    try {
      const res = await fetch("/api/travel/sms/jobs?limit=100", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setJobs(json.data || []);
    } finally {
      setJobsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      setLoading(true);
      setError("");
      setMessage("");
      setTestResult(null);
      setReconcileNote("");
      setTab("settings");
      try {
        const res = await fetch("/api/travel/sms/settings", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.message || json.error || "Could not load SMS settings.");
        applySettings(json.data.settings);
        setProvider(json.data.provider);
        setTestMessage(renderPreview(json.data.settings.template).text);
        if (canView) void loadJobs();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load SMS settings.");
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [open, applySettings, canView, loadJobs]);

  const preview = useMemo(() => renderPreview(form.template), [form.template]);
  const testPreview = useMemo(() => renderPreview(useTemplate ? form.template : testMessage), [form.template, testMessage, useTemplate]);
  const providerReady = Boolean(provider?.configured);

  function toggleOffset(offset: number) {
    setForm((prev) => ({
      ...prev,
      offsets: prev.offsets.includes(offset) ? prev.offsets.filter((x) => x !== offset) : [...prev.offsets, offset].sort((a, b) => b - a),
    }));
  }

  async function saveSettings() {
    if (!canManage || saving) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/travel/sms/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, template: form.template, senderId: form.senderId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not save SMS settings.");
      applySettings(json.data.settings);
      setProvider(json.data.provider);
      const rec = json.data.reconcile;
      setReconcileNote(rec && !rec.disabled ? `${rec.created} new reminder(s) scheduled, ${rec.cancelled} cancelled.` : rec?.disabled ? "Automatic sending is disabled — pending reminders cancelled." : "");
      setMessage("SMS settings saved.");
      void loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save SMS settings.");
    } finally {
      setSaving(false);
    }
  }

  async function sendTest() {
    if (!canManage || testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/travel/sms/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: testTo, message: useTemplate ? form.template : testMessage, useTemplate, confirm: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Test SMS failed.");
      setTestResult({ ok: true, text: `${json.data.status === "delivered" ? "Delivered" : "Accepted by provider (status: sent)"}${json.data.providerMessageId ? ` · ID ${json.data.providerMessageId}` : ""} · ${json.data.segments} segment(s).` });
      void loadJobs();
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : "Test SMS failed." });
    } finally {
      setTesting(false);
    }
  }

  async function retryJob(jobId: string) {
    if (!canManage || retrying) return;
    setRetrying(jobId);
    setError("");
    try {
      const res = await fetch("/api/travel/sms/retry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Retry failed.");
      setMessage("Failed reminder queued for retry.");
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setRetrying("");
    }
  }

  async function runScheduler() {
    if (!canManage || running) return;
    setRunning(true);
    setError("");
    try {
      const res = await fetch("/api/travel/sms/cron", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Scheduler run failed.");
      const p = json.data?.process || {};
      setMessage(
        p.reason === "disabled"
          ? "Automatic sending is disabled — nothing was sent."
          : p.reason === "provider_not_configured"
            ? "SMS provider is not configured — nothing was sent."
            : `Scheduler run: ${p.processed || 0} processed, ${p.sent || 0} sent, ${p.failed || 0} failed, ${p.cancelled || 0} cancelled.`,
      );
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Scheduler run failed.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <Modal open={open} title="Flight Reminder Settings" onClose={onClose} wide scrollBody>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#1E293B] px-4 py-3 text-white" style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 55%, #0B2B45 100%)" }}>
          <div>
            <p className="text-[0.66rem] font-extrabold uppercase tracking-[0.16em] text-[#38BDF8]">Automatic Passenger Flight Reminders</p>
            <p className="mt-0.5 text-xs text-[#CBD5E1]">Server-side scheduler · Asia/Dhaka sending preferences · duplicate-safe job keys</p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-white/10 p-0.5 text-[11px] font-bold">
            <button type="button" onClick={() => setTab("settings")} className={`rounded-md px-2.5 py-1 ${tab === "settings" ? "bg-white text-[#0B1120]" : "text-white/80"}`}>Settings</button>
            <button type="button" onClick={() => { setTab("history"); void loadJobs(); }} className={`rounded-md px-2.5 py-1 ${tab === "history" ? "bg-white text-[#0B1120]" : "text-white/80"}`}>SMS History</button>
          </div>
        </div>

        {provider ? (
          <div className={`rounded-xl border px-3 py-2 text-xs font-semibold ${providerReady ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
            {providerReady ? (
              <span className="flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4" /> Provider: {provider.provider} · Sender ID: {provider.senderId || "not set"} · Ready</span>
            ) : (
              <span className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span><b>Configuration Required</b> — set {provider.missing.join(", ") || "provider credentials"} on the server and redeploy. Automatic sending stays disabled until configured, and no test/Live SMS can be sent.</span></span>
            )}
          </div>
        ) : null}
        {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p> : null}
        {message ? <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{message}{reconcileNote ? ` ${reconcileNote}` : ""}</p> : null}

        {loading ? (
          <p className="px-2 py-6 text-center text-xs text-[#64748B]">Loading SMS settings…</p>
        ) : tab === "settings" ? (
          jobs.length === 0 && !canManage ? (
            <p className="px-2 py-4 text-xs text-[#64748B]">You have read-only access.</p>
          ) : null
        ) : null}

        {!loading && tab === "settings" ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">Automation</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <label className="flex items-start gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#334155]">
                  <input type="checkbox" checked={form.enabled} disabled={!canManage || !providerReady} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} className="mt-0.5 accent-[#0EA5E9]" />
                  <span>Automatic SMS reminders enabled<br /><span className="font-normal text-[#64748B]">Reminders are only sent when a provider is configured.</span></span>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#334155]">
                    <input type="checkbox" checked={form.outboundEnabled} disabled={!canManage} onChange={(e) => setForm({ ...form, outboundEnabled: e.target.checked })} className="accent-[#0EA5E9]" /> Outbound
                  </label>
                  <label className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-bold text-[#334155]">
                    <input type="checkbox" checked={form.returnEnabled} disabled={!canManage} onChange={(e) => setForm({ ...form, returnEnabled: e.target.checked })} className="accent-[#0EA5E9]" /> Return
                  </label>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-[#64748B]">Only passengers currently assigned to non-cancelled flights receive reminders; cancelled flights, removed passengers, invalid mobile numbers and past departure dates are excluded automatically.</p>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">Reminder Schedule</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-[11px] font-bold text-[#475569]">Remind before departure</p>
                  <div className="flex flex-wrap gap-2">
                    {[7, 3, 1, 0].map((d) => (
                      <label key={d} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs font-bold text-[#334155]">
                        <input type="checkbox" checked={form.offsets.includes(d)} disabled={!canManage} onChange={() => toggleOffset(d)} className="accent-[#0EA5E9]" />
                        {d === 0 ? "On departure day" : `${d} day${d > 1 ? "s" : ""} before`}
                      </label>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className="mb-1 text-[11px] font-bold text-[#475569]">Preferred sending time (Asia/Dhaka)</p>
                    <input type="time" className="gp-input" value={form.sendTime} disabled={!canManage} onChange={(e) => setForm({ ...form, sendTime: e.target.value })} />
                  </div>
                  <div>
                    <p className="mb-1 text-[11px] font-bold text-[#475569]">Sender ID (provider dependent)</p>
                    <input className="gp-input" value={form.senderId} disabled={!canManage} onChange={(e) => setForm({ ...form, senderId: e.target.value })} placeholder="e.g. SHUKRAN" />
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">Message Template</p>
                <p className="text-[11px] text-[#64748B]">{preview.text.length} chars · ≈{preview.segments} SMS segment(s)</p>
              </div>
              <textarea className="gp-input mt-2 min-h-[92px] font-mono text-xs" value={form.template} disabled={!canManage} onChange={(e) => setForm({ ...form, template: e.target.value })} />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {Object.keys(SAMPLE).map((v) => (
                  <button key={v} type="button" disabled={!canManage} onClick={() => setForm((p) => ({ ...p, template: `${p.template}{${v}}` }))} className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] text-[#475569] hover:border-[#0EA5E9] disabled:opacity-50">{`{${v}}`}</button>
                ))}
              </div>
              {preview.unresolved.length ? (
                <p className="mt-1.5 text-[11px] font-semibold text-rose-700">Unresolved variable(s): {preview.unresolved.map((v) => `{${v}}`).join(", ")} — the message will not be sent.</p>
              ) : null}
              <div className="mt-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] text-[#334155]">
                <span className="font-bold uppercase tracking-wide text-[#64748B]">Preview · </span>{preview.text || "—"}
              </div>
              <p className="mt-1.5 text-[10px] text-[#64748B]">Template variables are validated on the server. Full passport numbers and financial details are intentionally not available as variables.</p>
            </div>

            {canManage ? (
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" className="gp-btn gp-btn-ghost" disabled={running} onClick={() => void runScheduler()}><Clock className="h-4 w-4" /> {running ? "Running..." : "Run Scheduler Now"}</button>
                <button type="button" className="gp-btn gp-btn-primary" disabled={saving || preview.unresolved.length > 0} onClick={() => void saveSettings()}><Settings2 className="h-4 w-4" /> {saving ? "Saving..." : "Save Settings"}</button>
              </div>
            ) : (
              <p className="text-[11px] text-[#64748B]">Only an administrator can change SMS settings or enable automatic sending.</p>
            )}

            {canManage ? (
              <div className="rounded-xl border border-[#DDD6FE] bg-[#F5F3FF] p-3">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#6D28D9]">Test SMS</p>
                <p className="mt-1 text-[11px] text-[#6D28D9]">A test message goes only to the number you enter here — never to passengers. Automation is not enabled by sending a test.</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <p className="mb-1 text-[11px] font-bold text-[#475569]">Recipient mobile</p>
                    <input className="gp-input" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="01XXXXXXXXX or +8801XXXXXXXXX" />
                  </div>
                  <div className="sm:col-span-8">
                    <p className="mb-1 text-[11px] font-bold text-[#475569]">Message</p>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#475569]"><input type="checkbox" checked={useTemplate} onChange={(e) => setUseTemplate(e.target.checked)} className="accent-[#6D28D9]" /> Use saved template</label>
                      {!useTemplate ? <input className="gp-input" value={testMessage} onChange={(e) => setTestMessage(e.target.value)} placeholder="Custom test message" /> : null}
                    </div>
                  </div>
                </div>
                <div className="mt-2 rounded-lg border border-[#DDD6FE] bg-white p-2.5 text-[11px] text-[#334155]">
                  <span className="font-bold uppercase tracking-wide text-[#64748B]">Recipient · </span>{testTo || "—"} · <span className="font-bold uppercase tracking-wide text-[#64748B]">Message · </span>{testPreview.text || "—"}
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#6D28D9]">{testPreview.unresolved.length ? "Resolve template variables before sending." : `${testPreview.segments} segment(s)`}</span>
                  <button type="button" className="gp-btn gp-btn-primary" disabled={testing || !testTo || testPreview.unresolved.length > 0} onClick={() => void sendTest()}><Send className="h-3.5 w-3.5" /> {testing ? "Sending..." : "Send Test SMS"}</button>
                </div>
                {testResult ? (
                  <p className={`mt-2 rounded-lg border px-2.5 py-2 text-[11px] font-semibold ${testResult.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>{testResult.text}</p>
                ) : null}
              </div>
            ) : null}

            {settings?.updatedAt ? (
              <p className="text-[10px] text-[#94A3B8]">Last updated {fmt(settings.updatedAt)}{settings.updatedByName ? ` by ${settings.updatedByName}` : ""}. Delivery status shows “Sent” when the provider accepts the request; “Delivered” requires provider delivery confirmation.</p>
            ) : null}
          </div>
        ) : null}

        {tab === "history" ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#475569]">SMS delivery history — {jobs.length} record(s)</p>
              <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void loadJobs()} disabled={jobsLoading}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
            </div>
            <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
              <table className="gp-table w-full min-w-[960px]">
                <thead><tr><th>Passenger</th><th>Flight</th><th>Mobile</th><th>Reminder</th><th>Scheduled</th><th>Sent</th><th>Status</th><th>Attempts</th><th>Reason</th><th></th></tr></thead>
                <tbody>
                  {jobsLoading && jobs.length === 0 ? (
                    <tr><td colSpan={10} className="px-3 py-5 text-center text-xs text-[#64748B]">Loading…</td></tr>
                  ) : jobs.length === 0 ? (
                    <tr><td colSpan={10} className="px-3 py-5 text-center text-xs text-[#64748B]">No SMS reminders recorded yet.</td></tr>
                  ) : (
                    jobs.map((j) => (
                      <tr key={j._id}>
                        <td className="text-xs font-bold">{j.passengerName || "—"}</td>
                        <td className="text-xs font-mono">{j.flightNumber || "—"}</td>
                        <td className="text-xs font-mono">{j.mobileMasked || "—"}</td>
                        <td className="text-xs uppercase">{j.reminderType} · {j.daysBefore === 0 ? "day" : `${j.daysBefore}d`}</td>
                        <td className="text-xs">{fmt(j.scheduledAt)}</td>
                        <td className="text-xs">{fmt(j.sentAt)}</td>
                        <td><span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.62rem] font-extrabold uppercase ${STATUS_STYLE[j.status] || "border-slate-200 bg-slate-50 text-slate-600"}`}>{j.status}</span></td>
                        <td className="text-xs">{j.attempts}</td>
                        <td className="max-w-[180px] truncate text-[10px] text-[#64748B]" title={j.lastError}>{j.lastError || "—"}</td>
                        <td>
                          {canManage && j.status === "failed" ? (
                            <button type="button" className="gp-btn gp-btn-ghost text-xs" disabled={retrying === j._id} onClick={() => void retryJob(j._id)}>{retrying === j._id ? "..." : "Retry"}</button>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-[10px] text-[#64748B]">Statuses: scheduled → processing → sent; delivered only with actual provider confirmation; failed can be retried (bounded); cancelled means the flight/passenger/settings changed; unknown = provider timeout requiring reconciliation before retry.</p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
