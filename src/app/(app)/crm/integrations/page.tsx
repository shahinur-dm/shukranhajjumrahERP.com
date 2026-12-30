"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Megaphone,
  MessageCircle,
  PlugZap,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Webhook,
  Zap,
} from "lucide-react";
import { AlertBanner, Field } from "@/components/ui";
import { McpAlertBar } from "@/components/crm/McpAlertBar";

type IntegrationConfig = {
  websiteEnabled: boolean;
  websiteSecret: string;
  websiteDefaultRating: "hot" | "warm" | "cold";
  websiteAutoFollowUpHours: number;
  websiteOwnerName: string;
  allowedOrigins: string;

  facebookEnabled: boolean;
  fbVerifyToken: string;
  hasFbAppSecret: boolean;
  fbAppSecretMasked: string;
  hasFbPageAccessToken: boolean;
  fbPageAccessTokenMasked: string;
  fbDefaultRating: "hot" | "warm" | "cold";
  fbAutoFollowUpHours: number;
  fbOwnerName: string;

  whatsappEnabled: boolean;
  waWabaId: string;
  waPhoneNumberId: string;
  waBusinessNumber: string;
  waMetaAppId: string;
  hasWaAppSecret: boolean;
  waAppSecretMasked: string;
  hasWaAccessToken: boolean;
  waAccessTokenMasked: string;
  waVerifyToken: string;
  waDefaultRating: "hot" | "warm" | "cold";
  waDefaultStatus: string;
  waAutoFollowUpHours: number;
  waOwnerName: string;
  waAutoAssignEnabled: boolean;
  waAutoReplyEnabled: boolean;
  waWelcomeMessageBn: string;
  waWelcomeMessageEn: string;
  waBusinessHoursStart: string;
  waBusinessHoursEnd: string;
  waOutsideHoursMessage: string;
  waConnectionStatus: "not_configured" | "configured" | "connected" | "error";
  waVerifiedName: string;
  waLastSyncAt: string | null;
  waLastError: string;
  waLastErrorAt: string | null;

  autoScoreEnabled: boolean;
  autoScheduleFollowUp: boolean;
  autoCreateDeal: boolean;
  urgentScoreThreshold: number;
};

type WebhookLogRow = {
  _id: string;
  channel: string;
  status: string;
  leadId?: string;
  leadName?: string;
  mobile?: string;
  sourceLabel?: string;
  mcpScore?: number;
  summary?: string;
  createdAt: string;
};

function fmtTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export default function CrmIntegrationsPage() {
  const [origin, setOrigin] = useState("https://shukraan.dawatit.online");
  const [config, setConfig] = useState<IntegrationConfig | null>(null);
  const [logs, setLogs] = useState<WebhookLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyKey, setBusyKey] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [showSnippet, setShowSnippet] = useState(false);
  const [showWaInstructions, setShowWaInstructions] = useState(false);
  const [logChannelFilter, setLogChannelFilter] = useState("all");
  const [salesOwners, setSalesOwners] = useState<Array<{ _id: string; name: string; role: string }>>([]);

  const [fbAppSecretInput, setFbAppSecretInput] = useState("");
  const [fbTokenInput, setFbTokenInput] = useState("");
  const [waAppSecretInput, setWaAppSecretInput] = useState("");
  const [waTokenInput, setWaTokenInput] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/crm/integrations");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load integrations");
      setConfig(json.data.config);
      setLogs(json.data.logs || []);
      setSalesOwners(json.data.salesOwners || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Load failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      if (typeof window !== "undefined" && window.location.origin) {
        setOrigin(window.location.origin);
      }
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  function copyText(key: string, text: string) {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? "" : prev)), 1800);
  }

  async function saveConfig(e: FormEvent) {
    e.preventDefault();
    if (!config) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/crm/integrations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...config,
          websiteAutoFollowUpHours: Number(config.websiteAutoFollowUpHours || 2),
          fbAutoFollowUpHours: Number(config.fbAutoFollowUpHours || 1),
          waAutoFollowUpHours: Number(config.waAutoFollowUpHours || 1),
          urgentScoreThreshold: Number(config.urgentScoreThreshold || 75),
          ...(fbAppSecretInput.trim() ? { fbAppSecret: fbAppSecretInput.trim() } : {}),
          ...(fbTokenInput.trim() ? { fbPageAccessToken: fbTokenInput.trim() } : {}),
          ...(waAppSecretInput.trim() ? { waAppSecret: waAppSecretInput.trim() } : {}),
          ...(waTokenInput.trim() ? { waAccessToken: waTokenInput.trim() } : {}),
        }),
      });
      if (!res.ok) throw new Error("Could not save settings");
      setFbAppSecretInput("");
      setFbTokenInput("");
      setWaAppSecretInput("");
      setWaTokenInput("");
      setNotice("Webhook & automation settings saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function runAction(action: string, successLabel: string, extraBody?: Record<string, unknown>) {
    setBusyKey(extraBody?.mode ? `${action}_${String(extraBody.mode)}` : action);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/crm/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(extraBody || {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Action failed");
      if (action === "test_wa_connection") {
        setNotice(
          `Connected to WhatsApp Cloud API: ${json.verifiedName || json.displayPhoneNumber || "Verified"}`,
        );
      } else {
        setNotice(successLabel);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
      if (action === "test_wa_connection") await load();
    } finally {
      setBusyKey("");
    }
  }

  const websiteWebhookUrl = `${origin}/api/crm/webhooks/website`;
  const fbWebhookUrl = `${origin}/api/crm/webhooks/facebook`;
  const waWebhookUrl = `${origin}/api/crm/webhooks/whatsapp`;
  const publicInquiryUrl = `${origin}/inquiry`;

  const embedSnippet = config
    ? `<form id="shukran-lead-form">
  <input name="name" placeholder="Full Name" required />
  <input name="mobile" placeholder="Mobile Number" required />
  <input name="email" type="email" placeholder="Email" />
  <input name="product" placeholder="Package (e.g. VIP Umrah)" />
  <input name="budget" type="number" placeholder="Budget (BDT)" />
  <textarea name="notes" placeholder="Message"></textarea>
  <button type="submit">Send Inquiry</button>
</form>
<script>
document.getElementById("shukran-lead-form").addEventListener("submit", async function(e) {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(e.target).entries());
  const res = await fetch("${websiteWebhookUrl}", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-crm-webhook-secret": "${config.websiteSecret}"
    },
    body: JSON.stringify({ ...data, page_url: window.location.href })
  });
  if (res.ok) { alert("Inquiry received! Our team will contact you soon."); e.target.reset(); }
});
</script>`
    : "";

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-4 text-white shadow-[0_18px_42px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F294A 50%, #24194A 100%)" }}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#38BDF8]">
              <Webhook className="h-3.5 w-3.5" /> MCP CRM · FACEBOOK &amp; WEBSITE INTEGRATIONS
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-white">
              Live Webhooks &amp; Lead Capture API
            </h1>
            <p className="mt-0.5 text-xs text-[#CBD5E1]">
              Connect Meta (Facebook) Lead Ads &amp; external Website forms so new inquiries enter your pipeline with automatic MCP scoring &amp; callbacks.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/inquiry"
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open Public Inquiry Form
            </Link>
            <Link
              href="/crm/leads"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#6366F1] px-4 py-2 text-xs font-extrabold text-white shadow-md hover:opacity-95"
            >
              <Zap className="h-3.5 w-3.5" /> View Leads Pipeline
            </Link>
          </div>
        </div>
      </section>

      <McpAlertBar onActionComplete={() => void load()} />

      {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}
      {notice ? <AlertBanner tone="success" message={notice} onClose={() => setNotice("")} /> : null}

      {loading || !config ? (
        <div className="gp-card p-6 text-sm text-[#64748B]">Loading webhook configuration...</div>
      ) : (
        <form onSubmit={saveConfig} className="space-y-4">
          {/* Direct Public Inquiry Link Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-gradient-to-r from-[#ECFDF5] via-white to-[#F0F9FF] p-4 shadow-sm">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                <Sparkles className="mr-1 inline h-3.5 w-3.5" /> Ready-to-Use Shukran Public Inquiry Form
              </p>
              <p className="mt-0.5 text-xs text-[#475569]">
                Share this URL on your Website &ldquo;Book Now&rdquo; button or Facebook Ads CTA — submissions score &amp; trigger callbacks automatically.
              </p>
              <p className="mt-1 font-mono text-xs font-bold text-[#0284C7]">{publicInquiryUrl}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copyText("pub", publicInquiryUrl)}
                className="gp-btn gp-btn-ghost bg-white text-xs"
              >
                {copiedKey === "pub" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                Copy Link
              </button>
              <Link href="/inquiry" target="_blank" className="gp-btn gp-btn-primary text-xs">
                <ExternalLink className="h-3.5 w-3.5" /> Open Form
              </Link>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Website Form Webhook */}
            <div className="rounded-2xl border border-sky-200 bg-white p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white">
                    <Globe className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-extrabold text-[#0F172A]">Website Form Webhook</h2>
                    <p className="text-[11px] text-[#64748B]">Supports WordPress, Elementor, Next.js, HTML &amp; Zapier</p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={config.websiteEnabled}
                    onChange={(e) => setConfig({ ...config, websiteEnabled: e.target.checked })}
                  />
                  Active
                </label>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2 text-xs">
                <div>
                  <span className="text-[10px] font-extrabold uppercase text-[#64748B]">Webhook POST URL</span>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded bg-white px-2 py-1 font-mono text-[11px] border border-[#E2E8F0]">
                      {websiteWebhookUrl}
                    </code>
                    <button type="button" className="gp-btn gp-btn-ghost px-2 py-1" onClick={() => copyText("webUrl", websiteWebhookUrl)}>
                      {copiedKey === "webUrl" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-extrabold uppercase text-[#64748B]">Header: x-crm-webhook-secret</span>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded bg-white px-2 py-1 font-mono text-[11px] border border-[#E2E8F0]">
                      {config.websiteSecret}
                    </code>
                    <button type="button" className="gp-btn gp-btn-ghost px-2 py-1" onClick={() => copyText("webSec", config.websiteSecret)}>
                      {copiedKey === "webSec" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === "regenerate_website_secret"}
                      className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                      onClick={() => void runAction("regenerate_website_secret", "Website webhook secret regenerated.")}
                      title="Regenerate Secret"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Default Rating">
                  <select
                    className="gp-input"
                    value={config.websiteDefaultRating}
                    onChange={(e) => setConfig({ ...config, websiteDefaultRating: e.target.value as "hot" | "warm" | "cold" })}
                  >
                    <option value="hot">Hot</option>
                    <option value="warm">Warm</option>
                    <option value="cold">Cold</option>
                  </select>
                </Field>
                <Field label="Callback (Hours)">
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    className="gp-input"
                    value={config.websiteAutoFollowUpHours}
                    onChange={(e) => setConfig({ ...config, websiteAutoFollowUpHours: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Assign Owner">
                  <input
                    className="gp-input"
                    value={config.websiteOwnerName}
                    onChange={(e) => setConfig({ ...config, websiteOwnerName: e.target.value })}
                  />
                </Field>
              </div>

              <Field label="Allowed Website Domains (CORS, or * for any)">
                <input
                  className="gp-input font-mono text-xs"
                  value={config.allowedOrigins}
                  onChange={(e) => setConfig({ ...config, allowedOrigins: e.target.value })}
                  placeholder="* or https://shukranhajjumrah.com"
                />
              </Field>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowSnippet((v) => !v)}
                  className="gp-btn gp-btn-ghost text-xs"
                >
                  <Code2 className="h-3.5 w-3.5" /> {showSnippet ? "Hide HTML/JS Code" : "View Website Embed Code"}
                </button>
                <button
                  type="button"
                  disabled={busyKey === "test_website"}
                  onClick={() => void runAction("test_website", "Test website lead created, scored, and scheduled!")}
                  className="gp-btn gp-btn-primary text-xs"
                >
                  <Send className="h-3.5 w-3.5" />
                  {busyKey === "test_website" ? "Sending..." : "Send Test Website Lead"}
                </button>
              </div>

              {showSnippet ? (
                <div className="space-y-1.5 rounded-xl border border-[#1E293B] bg-[#0B1120] p-3 text-white">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#38BDF8]">Copy &amp; Paste into Website HTML</span>
                    <button
                      type="button"
                      onClick={() => copyText("snip", embedSnippet)}
                      className="rounded bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-white/20 cursor-pointer"
                    >
                      {copiedKey === "snip" ? "Copied!" : "Copy Code"}
                    </button>
                  </div>
                  <pre className="max-h-52 overflow-auto text-[11px] text-[#E2E8F0]">{embedSnippet}</pre>
                </div>
              ) : null}
            </div>

            {/* Facebook Lead Ads Webhook */}
            <div className="rounded-2xl border border-indigo-200 bg-white p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#7C3AED] text-white">
                    <Megaphone className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-sm font-extrabold text-[#0F172A]">Facebook Lead Ads Webhook (Meta)</h2>
                    <p className="text-[11px] text-[#64748B]">Instant sync from Meta Instant Forms via Graph API v21.0</p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={config.facebookEnabled}
                    onChange={(e) => setConfig({ ...config, facebookEnabled: e.target.checked })}
                  />
                  Active
                </label>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2 text-xs">
                <div>
                  <span className="text-[10px] font-extrabold uppercase text-[#64748B]">Meta Callback URL</span>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded bg-white px-2 py-1 font-mono text-[11px] border border-[#E2E8F0]">
                      {fbWebhookUrl}
                    </code>
                    <button type="button" className="gp-btn gp-btn-ghost px-2 py-1" onClick={() => copyText("fbUrl", fbWebhookUrl)}>
                      {copiedKey === "fbUrl" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-extrabold uppercase text-[#64748B]">Meta Verify Token</span>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded bg-white px-2 py-1 font-mono text-[11px] border border-[#E2E8F0]">
                      {config.fbVerifyToken}
                    </code>
                    <button type="button" className="gp-btn gp-btn-ghost px-2 py-1" onClick={() => copyText("fbTok", config.fbVerifyToken)}>
                      {copiedKey === "fbTok" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === "regenerate_fb_verify_token"}
                      className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                      onClick={() => void runAction("regenerate_fb_verify_token", "Facebook verify token regenerated.")}
                      title="Regenerate Verify Token"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <Field label={`Meta App Secret ${config.hasFbAppSecret ? `(Saved: ${config.fbAppSecretMasked})` : "(Optional)"}`}>
                  <input
                    type="password"
                    className="gp-input font-mono text-xs"
                    placeholder={config.hasFbAppSecret ? "Leave blank to keep saved" : "Paste Meta App Secret"}
                    value={fbAppSecretInput}
                    onChange={(e) => setFbAppSecretInput(e.target.value)}
                  />
                </Field>
                <Field label={`Page Access Token ${config.hasFbPageAccessToken ? `(Saved: ${config.fbPageAccessTokenMasked})` : "(Recommended)"}`}>
                  <input
                    type="password"
                    className="gp-input font-mono text-xs"
                    placeholder={config.hasFbPageAccessToken ? "Leave blank to keep saved" : "Paste Page Access Token"}
                    value={fbTokenInput}
                    onChange={(e) => setFbTokenInput(e.target.value)}
                  />
                </Field>
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Default Rating">
                  <select
                    className="gp-input"
                    value={config.fbDefaultRating}
                    onChange={(e) => setConfig({ ...config, fbDefaultRating: e.target.value as "hot" | "warm" | "cold" })}
                  >
                    <option value="hot">Hot (Ad Lead)</option>
                    <option value="warm">Warm</option>
                    <option value="cold">Cold</option>
                  </select>
                </Field>
                <Field label="Callback (Hours)">
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    className="gp-input"
                    value={config.fbAutoFollowUpHours}
                    onChange={(e) => setConfig({ ...config, fbAutoFollowUpHours: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Assign Owner">
                  <input
                    className="gp-input"
                    value={config.fbOwnerName}
                    onChange={(e) => setConfig({ ...config, fbOwnerName: e.target.value })}
                  />
                </Field>
              </div>

              <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-2.5 text-[11px] text-[#334155]">
                <b>Meta Setup:</b> Meta Developers &rarr; App &rarr; Webhooks &rarr; Page object &rarr; Paste Callback URL + Verify Token &rarr; Subscribe to <code>leadgen</code> &rarr; Paste Page Access Token above &amp; Save.
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busyKey === "test_facebook"}
                  onClick={() => void runAction("test_facebook", "Simulated Facebook Ad Lead added to pipeline & auto-scored!")}
                  className="gp-btn gp-btn-primary text-xs"
                >
                  <Send className="h-3.5 w-3.5" />
                  {busyKey === "test_facebook" ? "Simulating..." : "Simulate Facebook Ad Lead"}
                </button>
              </div>
            </div>

            {/* WhatsApp Business Cloud API */}
            <div className="lg:col-span-2 rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#25D366] to-[#128C7E] text-white shadow-sm">
                    <MessageCircle className="h-5 w-5" />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-extrabold text-[#0F172A]">WhatsApp Business Cloud API</h2>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase border ${
                          config.waConnectionStatus === "connected"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : config.waConnectionStatus === "error"
                              ? "bg-rose-50 text-rose-700 border-rose-200"
                              : config.waConnectionStatus === "configured"
                                ? "bg-sky-50 text-sky-700 border-sky-200"
                                : "bg-slate-100 text-slate-600 border-slate-200"
                        }`}
                      >
                        {config.waConnectionStatus === "connected"
                          ? `Connected${config.waVerifiedName ? ` · ${config.waVerifiedName}` : ""}`
                          : config.waConnectionStatus === "error"
                            ? "Connection Error"
                            : config.waConnectionStatus === "configured"
                              ? "Credentials Saved (Unverified)"
                              : "Not Configured"}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      Official Meta Graph API v21.0 · Auto-create Organic &amp; Click-to-WhatsApp Ad leads with bilingual intent detection
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={config.whatsappEnabled}
                    onChange={(e) => setConfig({ ...config, whatsappEnabled: e.target.checked })}
                  />
                  Active
                </label>
              </div>

              {/* Sync & Error Status */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs">
                <span>
                  <b className="text-[#475569]">Last Successful Sync:</b>{" "}
                  <span className="font-semibold text-[#0F172A]">
                    {config.waLastSyncAt ? fmtTime(config.waLastSyncAt) : "No webhook sync yet"}
                  </span>
                </span>
                {config.waLastError ? (
                  <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    Last Error: {config.waLastError}
                  </span>
                ) : (
                  <span className="text-emerald-700 font-semibold">No active errors</span>
                )}
              </div>

              {/* Generated Webhook Endpoints */}
              <div className="grid gap-3 md:grid-cols-2 rounded-xl border border-emerald-100 bg-emerald-50/40 p-3 text-xs">
                <div>
                  <span className="text-[10px] font-extrabold uppercase text-[#475569]">
                    Webhook Callback URL (Auto-Generated)
                  </span>
                  <div className="mt-1 flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded bg-white px-2.5 py-1.5 font-mono text-[11px] border border-[#E2E8F0]">
                      {waWebhookUrl}
                    </code>
                    <button
                      type="button"
                      className="gp-btn gp-btn-ghost px-2.5 py-1.5"
                      onClick={() => copyText("waUrl", waWebhookUrl)}
                      title="Copy Webhook URL"
                    >
                      {copiedKey === "waUrl" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-extrabold uppercase text-[#475569]">
                    Webhook Verify Token (Auto-Generated)
                  </span>
                  <div className="mt-1 flex items-center gap-1.5">
                    <code className="flex-1 truncate rounded bg-white px-2.5 py-1.5 font-mono text-[11px] border border-[#E2E8F0]">
                      {config.waVerifyToken || "Generating..."}
                    </code>
                    <button
                      type="button"
                      className="gp-btn gp-btn-ghost px-2.5 py-1.5"
                      onClick={() => copyText("waTok", config.waVerifyToken)}
                      title="Copy Verify Token"
                    >
                      {copiedKey === "waTok" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === "regenerate_wa_verify_token"}
                      className="gp-btn gp-btn-ghost px-2.5 py-1.5 text-[11px]"
                      onClick={() => void runAction("regenerate_wa_verify_token", "WhatsApp verify token regenerated.")}
                      title="Regenerate Verify Token"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Meta Business Credentials */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="WhatsApp Business Account ID (WABA ID)">
                  <input
                    className="gp-input font-mono text-xs"
                    placeholder="e.g. 102938475612345"
                    value={config.waWabaId}
                    onChange={(e) => setConfig({ ...config, waWabaId: e.target.value })}
                  />
                </Field>
                <Field label="Phone Number ID">
                  <input
                    className="gp-input font-mono text-xs"
                    placeholder="e.g. 112233445566778"
                    value={config.waPhoneNumberId}
                    onChange={(e) => setConfig({ ...config, waPhoneNumberId: e.target.value })}
                  />
                </Field>
                <Field label="WhatsApp Business Number">
                  <input
                    className="gp-input font-mono text-xs"
                    placeholder="e.g. +880 1700-000000"
                    value={config.waBusinessNumber}
                    onChange={(e) => setConfig({ ...config, waBusinessNumber: e.target.value })}
                  />
                </Field>
                <Field label="Meta App ID">
                  <input
                    className="gp-input font-mono text-xs"
                    placeholder="e.g. 987654321012345"
                    value={config.waMetaAppId}
                    onChange={(e) => setConfig({ ...config, waMetaAppId: e.target.value })}
                  />
                </Field>
                <Field
                  label={
                    config.hasWaAppSecret
                      ? `Meta App Secret (Encrypted: ${config.waAppSecretMasked})`
                      : "Meta App Secret (Encrypted at rest)"
                  }
                >
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="gp-input font-mono text-xs"
                    placeholder={config.hasWaAppSecret ? "Saved & encrypted (leave blank to keep)" : "Paste Meta App Secret"}
                    value={waAppSecretInput}
                    onChange={(e) => setWaAppSecretInput(e.target.value)}
                  />
                </Field>
                <Field
                  label={
                    config.hasWaAccessToken
                      ? `System User Access Token (${config.waAccessTokenMasked})`
                      : "System User Access Token (Encrypted at rest)"
                  }
                >
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="gp-input font-mono text-xs"
                    placeholder={config.hasWaAccessToken ? "Saved & encrypted (leave blank to keep)" : "Paste Permanent System User Token"}
                    value={waTokenInput}
                    onChange={(e) => setWaTokenInput(e.target.value)}
                  />
                </Field>
              </div>

              {/* Lead Defaults & Routing */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
                <Field label="Default Lead Rating">
                  <select
                    className="gp-input"
                    value={config.waDefaultRating}
                    onChange={(e) => setConfig({ ...config, waDefaultRating: e.target.value as "hot" | "warm" | "cold" })}
                  >
                    <option value="hot">Hot (Immediate)</option>
                    <option value="warm">Warm</option>
                    <option value="cold">Cold</option>
                  </select>
                </Field>
                <Field label="Default Lead Status">
                  <select
                    className="gp-input"
                    value={config.waDefaultStatus}
                    onChange={(e) => setConfig({ ...config, waDefaultStatus: e.target.value })}
                  >
                    <option value="new">New</option>
                    <option value="contacted">Contacted</option>
                    <option value="qualified">Qualified</option>
                  </select>
                </Field>
                <Field label="Callback (Hours)">
                  <input
                    type="number"
                    min="0.25"
                    step="0.25"
                    className="gp-input"
                    value={config.waAutoFollowUpHours}
                    onChange={(e) => setConfig({ ...config, waAutoFollowUpHours: Number(e.target.value) })}
                  />
                </Field>
                <Field label="Assign Lead Owner">
                  <select
                    className="gp-input"
                    value={config.waOwnerName}
                    onChange={(e) => setConfig({ ...config, waOwnerName: e.target.value })}
                  >
                    <option value="">Round-Robin (Auto Rotate)</option>
                    {salesOwners.map((u) => (
                      <option key={u._id} value={u.name}>
                        {u.name} ({u.role})
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-bold text-[#0F172A]">
                  <input
                    type="checkbox"
                    checked={config.waAutoAssignEnabled}
                    onChange={(e) => setConfig({ ...config, waAutoAssignEnabled: e.target.checked })}
                  />
                  Auto Assign (Round-Robin)
                </label>
              </div>

              {/* Optional Automatic Reply Settings (Disabled by default) */}
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-[#0F172A]">
                      Optional Automatic Reply Settings (24h Window &amp; Duplicate Welcome Guard)
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      Disabled by default. Replies only inside Meta&apos;s 24-hour customer message window and never repeats welcome within 24h.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-xs font-bold border border-[#E2E8F0]">
                    <input
                      type="checkbox"
                      checked={config.waAutoReplyEnabled}
                      onChange={(e) => setConfig({ ...config, waAutoReplyEnabled: e.target.checked })}
                    />
                    Enable Auto Reply
                  </label>
                </div>

                {config.waAutoReplyEnabled ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <Field label="Bangla Welcome Message (Sent to Bengali inquiries)">
                      <textarea
                        rows={2}
                        className="gp-input text-xs"
                        value={config.waWelcomeMessageBn}
                        onChange={(e) => setConfig({ ...config, waWelcomeMessageBn: e.target.value })}
                      />
                    </Field>
                    <Field label="English Welcome Message">
                      <textarea
                        rows={2}
                        className="gp-input text-xs"
                        value={config.waWelcomeMessageEn}
                        onChange={(e) => setConfig({ ...config, waWelcomeMessageEn: e.target.value })}
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Business Hours Start (BST)">
                        <input
                          type="time"
                          className="gp-input text-xs"
                          value={config.waBusinessHoursStart}
                          onChange={(e) => setConfig({ ...config, waBusinessHoursStart: e.target.value })}
                        />
                      </Field>
                      <Field label="Business Hours End (BST)">
                        <input
                          type="time"
                          className="gp-input text-xs"
                          value={config.waBusinessHoursEnd}
                          onChange={(e) => setConfig({ ...config, waBusinessHoursEnd: e.target.value })}
                        />
                      </Field>
                    </div>
                    <Field label="Outside Business Hours Response">
                      <textarea
                        rows={2}
                        className="gp-input text-xs"
                        value={config.waOutsideHoursMessage}
                        onChange={(e) => setConfig({ ...config, waOutsideHoursMessage: e.target.value })}
                      />
                    </Field>
                  </div>
                ) : null}
              </div>

              {/* Expandable 9-Step Setup Instructions */}
              <div className="rounded-xl border border-[#E2E8F0] bg-white">
                <button
                  type="button"
                  onClick={() => setShowWaInstructions((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-extrabold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                >
                  <span>WhatsApp Setup Instructions (Meta Developers 9-Step Guide)</span>
                  {showWaInstructions ? <ChevronUp className="h-4 w-4 text-[#64748B]" /> : <ChevronDown className="h-4 w-4 text-[#64748B]" />}
                </button>
                {showWaInstructions ? (
                  <ol className="list-decimal space-y-1.5 border-t border-[#E2E8F0] px-7 py-3 text-xs text-[#334155]">
                    <li>Open <b>Meta for Developers</b> &rarr; Create or select your Business App &rarr; Add the <b>WhatsApp</b> product (WhatsApp Business Cloud API).</li>
                    <li>Copy your <b>WhatsApp Business Account ID (WABA ID)</b> from <i>WhatsApp &rarr; API Setup</i> or Business Manager and paste it above.</li>
                    <li>Copy the verified <b>Phone Number ID</b> and your live <b>WhatsApp Business Number</b>.</li>
                    <li>In <i>Meta Business Settings &rarr; System Users</i>, generate a permanent <b>System User Access Token</b> with <code>whatsapp_business_messaging</code>, <code>whatsapp_business_management</code>, and <code>ads_read</code> (optional for CTWA ad names), plus paste your <b>Meta App Secret</b> from <i>App Settings &rarr; Basic</i>.</li>
                    <li>Copy the auto-generated <b>Webhook Callback URL</b> above: <code>{waWebhookUrl}</code>.</li>
                    <li>Copy the <b>Webhook Verify Token</b> above and paste both into <i>WhatsApp &rarr; Configuration &rarr; Webhook</i> in Meta Developers.</li>
                    <li>Click <i>Verify and Save</i> in Meta, then subscribe to the <b><code>messages</code></b> webhook field.</li>
                    <li>Save settings below and click <b>Test Connection</b> to verify the live Graph API <code>v21.0</code> handshake with Meta.</li>
                    <li>Send a real message from another WhatsApp number to your business number and confirm it appears in <b>All Leads</b> &amp; <b>Webhook Activity Logs</b>.</li>
                  </ol>
                ) : null}
              </div>

              {/* Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="gp-btn gp-btn-primary text-xs"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {saving ? "Saving..." : "Save Settings"}
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === "test_wa_connection"}
                    onClick={() => void runAction("test_wa_connection", "WhatsApp Cloud API verified.")}
                    className="gp-btn gp-btn-ghost text-xs border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                  >
                    <PlugZap className="h-3.5 w-3.5" />
                    {busyKey === "test_wa_connection" ? "Testing API..." : "Test Connection"}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyKey === "test_whatsapp_organic"}
                    onClick={() =>
                      void runAction("test_whatsapp", "Test WhatsApp Organic lead created & scored!", { mode: "organic" })
                    }
                    className="gp-btn gp-btn-ghost text-xs"
                  >
                    <Send className="h-3.5 w-3.5 text-emerald-600" />
                    {busyKey === "test_whatsapp_organic" ? "Sending..." : "Send Test Lead (Organic)"}
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === "test_whatsapp_ads"}
                    onClick={() =>
                      void runAction("test_whatsapp", "Test Click-to-WhatsApp Ad lead created & scored!", { mode: "ads" })
                    }
                    className="gp-btn gp-btn-primary text-xs"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {busyKey === "test_whatsapp_ads" ? "Sending..." : "Send Test Ad Lead (CTWA)"}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Pipeline Scoring & Automation Rules */}
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#0284C7]" />
                <h2 className="text-sm font-extrabold text-[#0F172A]">MCP Scoring &amp; Pipeline Automation Rules</h2>
              </div>
              <button type="submit" disabled={saving} className="gp-btn gp-btn-primary text-xs">
                {saving ? "Saving..." : "Save All Integration Settings"}
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <label className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-semibold">
                <input
                  type="checkbox"
                  checked={config.autoScoreEnabled}
                  onChange={(e) => setConfig({ ...config, autoScoreEnabled: e.target.checked })}
                />
                Auto-Score Leads (0–100)
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-semibold">
                <input
                  type="checkbox"
                  checked={config.autoScheduleFollowUp}
                  onChange={(e) => setConfig({ ...config, autoScheduleFollowUp: e.target.checked })}
                />
                Auto-Schedule Urgent Callback
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-semibold">
                <input
                  type="checkbox"
                  checked={config.autoCreateDeal}
                  onChange={(e) => setConfig({ ...config, autoCreateDeal: e.target.checked })}
                />
                Auto-Create Pipeline Deal
              </label>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                <span className="text-[10px] font-extrabold uppercase text-[#64748B]">Urgent Score Threshold</span>
                <input
                  type="number"
                  min="40"
                  max="99"
                  className="gp-input mt-1"
                  value={config.urgentScoreThreshold}
                  onChange={(e) => setConfig({ ...config, urgentScoreThreshold: Number(e.target.value) })}
                />
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Live Delivery Logs */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold text-[#0F172A]">
            Webhook Activity Logs ({logs.filter((r) => logChannelFilter === "all" || r.channel.startsWith(logChannelFilter)).length})
          </h2>
          <div className="flex items-center gap-2">
            <select
              className="gp-input !py-1 text-xs"
              value={logChannelFilter}
              onChange={(e) => setLogChannelFilter(e.target.value)}
            >
              <option value="all">All Channels</option>
              <option value="whatsapp">WhatsApp Only</option>
              <option value="website">Website Form</option>
              <option value="facebook">Facebook Lead Ads</option>
            </select>
            <button type="button" onClick={() => void load()} className="gp-btn gp-btn-ghost text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
        </div>
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr><th>Time</th><th>Channel</th><th>Lead</th><th>Source</th><th>MCP Score</th><th>Status</th><th>Automation Result</th></tr>
            </thead>
            <tbody>
              {logs.filter((r) => logChannelFilter === "all" || r.channel.startsWith(logChannelFilter)).length === 0 ? (
                <tr><td colSpan={7} className="p-4 text-center text-xs text-[#64748B]">No webhook deliveries yet — send a test lead or connect Meta Webhooks above.</td></tr>
              ) : logs.filter((r) => logChannelFilter === "all" || r.channel.startsWith(logChannelFilter)).map((row) => (
                <tr key={row._id}>
                  <td className="whitespace-nowrap text-xs text-[#64748B]">{fmtTime(row.createdAt)}</td>
                  <td>
                    <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#0284C7]">
                      {row.channel}
                    </span>
                  </td>
                  <td>
                    <Link href="/crm/leads" className="font-bold text-[#0F172A] hover:text-[#0284C7] hover:underline">
                      {row.leadName || "—"}
                    </Link>
                    {row.mobile ? <p className="text-[11px] text-[#64748B]">{row.mobile}</p> : null}
                  </td>
                  <td className="text-xs">{row.sourceLabel || "—"}</td>
                  <td>
                    {row.mcpScore != null ? (
                      <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-extrabold text-violet-700">
                        {row.mcpScore} pts
                      </span>
                    ) : "—"}
                  </td>
                  <td>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                        row.status === "processed"
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : row.status === "duplicate"
                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                            : "bg-rose-50 text-rose-700 border border-rose-200"
                      }`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="text-xs text-[#475569]">{row.summary || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
