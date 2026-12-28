"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Megaphone,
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

  const [fbAppSecretInput, setFbAppSecretInput] = useState("");
  const [fbTokenInput, setFbTokenInput] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/crm/integrations");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load integrations");
      setConfig(json.data.config);
      setLogs(json.data.logs || []);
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
          urgentScoreThreshold: Number(config.urgentScoreThreshold || 75),
          ...(fbAppSecretInput.trim() ? { fbAppSecret: fbAppSecretInput.trim() } : {}),
          ...(fbTokenInput.trim() ? { fbPageAccessToken: fbTokenInput.trim() } : {}),
        }),
      });
      if (!res.ok) throw new Error("Could not save settings");
      setFbAppSecretInput("");
      setFbTokenInput("");
      setNotice("Webhook & automation settings saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function runAction(action: string, successLabel: string) {
    setBusyKey(action);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/crm/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Action failed");
      setNotice(successLabel);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyKey("");
    }
  }

  const websiteWebhookUrl = `${origin}/api/crm/webhooks/website`;
  const fbWebhookUrl = `${origin}/api/crm/webhooks/facebook`;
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
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-[#0F172A]">Live Webhook Delivery Logs ({logs.length})</h2>
          <button type="button" onClick={() => void load()} className="gp-btn gp-btn-ghost text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr><th>Time</th><th>Channel</th><th>Lead</th><th>Source</th><th>MCP Score</th><th>Status</th><th>Automation Result</th></tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr><td colSpan={7} className="p-4 text-center text-xs text-[#64748B]">No webhook deliveries yet — click &ldquo;Send Test Website Lead&rdquo; or &ldquo;Simulate Facebook Ad Lead&rdquo; above.</td></tr>
              ) : logs.map((row) => (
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
