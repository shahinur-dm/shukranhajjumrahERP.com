"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  Bot,
  Briefcase,
  Database,
  Flame,
  MessageCircle,
  PhoneCall,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
  Webhook,
  Zap,
} from "lucide-react";
import { EmptyState } from "@/components/ui";
import { McpAlertBar } from "@/components/crm/McpAlertBar";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { formatBDT, formatDateBD } from "@/lib/utils";

type Summary = {
  leads: { total: number; open: number; won: number; lost: number; hot: number; warm: number; cold: number };
  whatsapp: {
    total: number;
    today: number;
    organic: number;
    ads: number;
    hot: number;
    pendingFollowUps: number;
    converted: number;
    conversionRate: number;
  };
  owners?: string[];
  followups: { total: number; overdue: number; today: number; upcoming: number };
  deals: { total: number; value: number; byStage: { _id: string; count: number; value: number }[] };
  campaigns: { total: number };
  clients: { total: number };
  recentLeads: { _id: string; name: string; status?: string; rating?: string; mobile?: string; product?: string; avatarUrl?: string; mcpScore?: number }[];
  overdueFollows: { _id: string; leadName?: string; clientName?: string; scheduledAt: string; status?: string; priority?: string }[];
  recentDeals: { _id: string; title: string; stage?: string; value?: number; clientName?: string; leadName?: string }[];
};

const STAGE_STYLE: Record<string, string> = {
  prospect: "from-sky-500 to-cyan-500",
  qualified: "from-violet-500 to-indigo-500",
  proposal: "from-amber-500 to-orange-500",
  negotiation: "from-pink-500 to-rose-500",
  won: "from-emerald-500 to-teal-500",
};

export default function CrmPage() {
  const t = useTranslations();
  const [data, setData] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoMsg, setDemoMsg] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const sp = new URLSearchParams();
      if (ownerFilter !== "all") sp.set("ownerName", ownerFilter);
      if (fromDate) sp.set("from", fromDate);
      if (toDate) sp.set("to", toDate);
      const qs = sp.toString();
      const res = await fetch(`/api/crm/summary${qs ? `?${qs}` : ""}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setData(json.data);
    } catch {
      setError(t("common.error"));
    } finally {
      setLoading(false);
    }
  }, [ownerFilter, fromDate, toDate, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function runDemoAction(action: "seed_demo" | "clear_demo") {
    setDemoBusy(true);
    setDemoMsg("");
    try {
      const res = await fetch("/api/crm/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        if (action === "seed_demo") {
          setDemoMsg(
            json.result?.alreadySeeded
              ? "CRM demo data is already active."
              : `Loaded CRM demo data (${json.result?.customers || 0} clients, ${json.result?.leads || 0} leads).`,
          );
        } else {
          setDemoMsg("Cleared CRM demo records cleanly.");
        }
        await load();
      }
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <div className="gp-desk space-y-4">
      {/* Dynamic MCP CRM Hero */}
      <section
        className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_20px_50px_rgba(11,17,32,0.3)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #111D38 50%, #162E52 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }}
        />
        <div
          className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, #8B5CF6 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#38BDF8]">
              <Bot className="h-3.5 w-3.5" /> SHUKRAN MCP CRM · AUTOMATED COMMAND CENTER
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white">
              Intelligent Sales &amp; Client Hub
            </h1>
            <p className="mt-1 max-w-2xl text-xs font-medium text-[#CBD5E1] sm:text-sm">
              Automated lead scoring, client portrait cards, urgent overdue escalation, and smart callback scheduling in one vibrant workspace.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/crm/integrations"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#38BDF8]/40 bg-[#0EA5E9]/20 px-3 py-2 text-xs font-bold text-[#BAE6FD] hover:bg-[#0EA5E9]/30"
            >
              <Webhook className="h-3.5 w-3.5" /> Webhooks &amp; API
            </Link>
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => void runDemoAction("seed_demo")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/15 cursor-pointer disabled:opacity-60"
            >
              <Database className="h-3.5 w-3.5 text-[#38BDF8]" />
              Load Demo Data
            </button>
            <button
              type="button"
              disabled={demoBusy}
              onClick={() => void runDemoAction("clear_demo")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25 cursor-pointer disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Demo
            </button>
            <Link
              href="/crm/leads"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#6366F1] px-3.5 py-2 text-xs font-extrabold text-white shadow-md hover:opacity-95"
            >
              <Zap className="h-3.5 w-3.5" /> All Leads
            </Link>
            <Link
              href="/contacts/customers"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-[#0F172A] shadow-sm hover:bg-[#F1F5F9]"
            >
              <Users className="h-3.5 w-3.5 text-[#0284C7]" /> Customers
            </Link>
          </div>
        </div>
      </section>

      {demoMsg ? (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800">
          <span>
            <Sparkles className="mr-1.5 inline h-3.5 w-3.5" />
            {demoMsg}
          </span>
          <button type="button" onClick={() => setDemoMsg("")} className="text-emerald-700 hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      ) : null}

      <McpAlertBar defaultExpanded onActionComplete={() => void load()} />

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}
      {loading ? <p className="text-sm text-[#64748B]">{t("common.loading")}</p> : null}

      {!loading && data ? (
        <>
          {/* Vibrant Colorful KPI Grid */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Link
              href="/crm/leads"
              className="group relative overflow-hidden rounded-2xl border border-sky-200 bg-gradient-to-br from-white via-[#F0F9FF] to-[#E0F2FE] p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0284C7]">Active Leads</span>
                  <p className="gp-money mt-1 text-3xl font-extrabold text-[#0F172A]">{data.leads.total}</p>
                  <p className="mt-1 text-xs font-semibold text-[#475569]">
                    <span className="text-rose-600 font-bold">{data.leads.hot} Hot</span> · {data.leads.open} Open · {data.leads.won} Won
                  </p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-white shadow">
                  <Flame className="h-5 w-5" />
                </span>
              </div>
            </Link>

            <Link
              href="/crm/followups?view=overdue"
              className="group relative overflow-hidden rounded-2xl border border-rose-200 bg-gradient-to-br from-white via-[#FFF1F2] to-[#FFE4E6] p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">Urgent Follow-ups</span>
                  <p className="gp-money mt-1 text-3xl font-extrabold text-rose-700">
                    {data.followups.overdue + data.followups.today}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[#475569]">
                    <span className="text-rose-700 font-bold">{data.followups.overdue} Overdue</span> · {data.followups.today} Today · {data.followups.upcoming} Upcoming
                  </p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#F43F5E] to-[#EA580C] text-white shadow">
                  <AlertTriangle className="h-5 w-5" />
                </span>
              </div>
            </Link>

            <Link
              href="/crm/deals"
              className="group relative overflow-hidden rounded-2xl border border-violet-200 bg-gradient-to-br from-white via-[#F5F3FF] to-[#EDE9FE] p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">Pipeline Value</span>
                  <p className="gp-money mt-1 text-2xl font-extrabold text-[#0F172A]">{formatBDT(data.deals.value)}</p>
                  <p className="mt-1 text-xs font-semibold text-[#475569]">
                    {data.deals.total} active deals across stages
                  </p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#8B5CF6] to-[#EC4899] text-white shadow">
                  <TrendingUp className="h-5 w-5" />
                </span>
              </div>
            </Link>

            <Link
              href="/contacts/customers"
              className="group relative overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-br from-white via-[#ECFDF5] to-[#D1FAE5] p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">CRM Clients</span>
                  <p className="gp-money mt-1 text-3xl font-extrabold text-[#0F172A]">{data.clients.total}</p>
                  <p className="mt-1 text-xs font-semibold text-[#475569]">
                    {data.followups.total} total logged follow-ups
                  </p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#10B981] to-[#0284C7] text-white shadow">
                  <Briefcase className="h-5 w-5" />
                </span>
              </div>
            </Link>
          </div>

          {/* WhatsApp Business Cloud API Analytics & Filters */}
          <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#25D366] text-white">
                  <MessageCircle className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-extrabold text-[#0F172A]">WhatsApp Lead Acquisition &amp; Conversion</h2>
                  <p className="text-[11px] text-[#64748B]">Real-time Cloud API tracking across Organic and Click-to-WhatsApp Ads</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  className="gp-input max-w-[175px] !py-1 text-xs"
                  value={ownerFilter}
                  onChange={(e) => setOwnerFilter(e.target.value)}
                >
                  <option value="all">All Employees</option>
                  {(data.owners || []).map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
                <input
                  type="date"
                  className="gp-input max-w-[140px] !py-1 text-xs"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
                <input
                  type="date"
                  className="gp-input max-w-[140px] !py-1 text-xs"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
                {(ownerFilter !== "all" || fromDate || toDate) ? (
                  <button
                    type="button"
                    onClick={() => {
                      setOwnerFilter("all");
                      setFromDate("");
                      setToDate("");
                    }}
                    className="gp-btn gp-btn-ghost !py-1 text-xs"
                  >
                    Reset
                  </button>
                ) : null}
              </div>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-8">
              {[
                { label: "Total WA Leads", val: data.whatsapp?.total ?? 0, tone: "border-emerald-200 bg-emerald-50/50 text-emerald-800" },
                { label: "Today's WA Leads", val: data.whatsapp?.today ?? 0, tone: "border-sky-200 bg-sky-50/50 text-sky-800" },
                { label: "WA Organic", val: data.whatsapp?.organic ?? 0, tone: "border-teal-200 bg-teal-50/50 text-teal-800" },
                { label: "WA Ads (CTWA)", val: data.whatsapp?.ads ?? 0, tone: "border-pink-200 bg-pink-50/50 text-pink-800" },
                { label: "Hot WA Leads", val: data.whatsapp?.hot ?? 0, tone: "border-rose-200 bg-rose-50/50 text-rose-800" },
                { label: "Pending WA Follow-ups", val: data.whatsapp?.pendingFollowUps ?? 0, tone: "border-amber-200 bg-amber-50/50 text-amber-800" },
                { label: "Converted WA", val: data.whatsapp?.converted ?? 0, tone: "border-indigo-200 bg-indigo-50/50 text-indigo-800" },
                { label: "WA Conv. Rate", val: `${data.whatsapp?.conversionRate ?? 0}%`, tone: "border-violet-200 bg-violet-50/50 text-violet-800" },
              ].map((stat) => (
                <Link
                  key={stat.label}
                  href="/crm/leads"
                  className={`rounded-xl border p-2.5 transition hover:shadow-sm ${stat.tone}`}
                >
                  <p className="text-[10px] font-extrabold uppercase tracking-wide opacity-80">{stat.label}</p>
                  <p className="gp-money mt-1 text-lg font-extrabold">{stat.val}</p>
                </Link>
              ))}
            </div>
          </div>

          {/* Pipeline Stages */}
          {data.deals.byStage.length > 0 ? (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#0F172A]">Live Pipeline Stage Breakdown</h2>
                <Link href="/crm/deals" className="text-xs font-bold text-[#0284C7] hover:underline">
                  Open Deals Board →
                </Link>
              </div>
              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
                {data.deals.byStage.map((stage) => (
                  <div key={stage._id || "other"} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <div className={`mb-2 h-1.5 w-full rounded-full bg-gradient-to-r ${STAGE_STYLE[stage._id] || "from-slate-500 to-slate-400"}`} />
                    <p className="text-[11px] font-extrabold uppercase text-[#475569]">{stage._id || "Other"}</p>
                    <p className="gp-money mt-0.5 text-lg font-extrabold text-[#0F172A]">{formatBDT(stage.value)}</p>
                    <p className="text-[11px] text-[#64748B]">{stage.count} deal(s)</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* 3 Interactive Detail Panels */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-center gap-1.5 font-extrabold text-[#0F172A]">
                  <Flame className="h-4 w-4 text-rose-500" /> Recent Leads
                </p>
                <Link href="/crm/leads" className="text-xs font-bold text-[#0284C7] hover:underline">
                  View all →
                </Link>
              </div>
              {data.recentLeads.length === 0 ? (
                <EmptyState message={t("common.noData")} />
              ) : (
                <ul className="space-y-2.5 text-sm">
                  {data.recentLeads.map((row) => (
                    <li key={row._id} className="flex items-center justify-between gap-2 rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ClientAvatar name={row.name} avatarUrl={row.avatarUrl} size="sm" />
                        <div className="min-w-0">
                          <Link href={`/crm/leads`} className="block truncate text-xs font-bold text-[#0F172A] hover:text-[#0284C7]">
                            {row.name}
                          </Link>
                          <p className="truncate text-[11px] text-[#64748B]">{row.product || row.mobile || "Inquiry"}</p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          row.rating === "hot"
                            ? "bg-rose-100 text-rose-700"
                            : row.rating === "warm"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-sky-100 text-sky-700"
                        }`}
                      >
                        {row.rating || "warm"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-center gap-1.5 font-extrabold text-rose-700">
                  <PhoneCall className="h-4 w-4 text-rose-600" /> Overdue Callbacks
                </p>
                <Link href="/crm/followups?view=overdue" className="text-xs font-bold text-[#0284C7] hover:underline">
                  Resolve →
                </Link>
              </div>
              {data.overdueFollows.length === 0 ? (
                <EmptyState message="Zero overdue follow-ups!" />
              ) : (
                <ul className="space-y-2.5 text-sm">
                  {data.overdueFollows.map((row) => (
                    <li key={row._id} className="flex items-center justify-between gap-2 rounded-xl border border-rose-100 bg-rose-50/50 p-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#0F172A]">
                          {row.clientName || row.leadName || "Follow-up"}
                        </p>
                        <p className="text-[11px] font-semibold text-rose-600">
                          Due: {formatDateBD(row.scheduledAt)}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-rose-700">
                        Overdue
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <p className="flex items-center gap-1.5 font-extrabold text-violet-700">
                  <TrendingUp className="h-4 w-4 text-violet-600" /> Active Pipeline Deals
                </p>
                <Link href="/crm/deals" className="text-xs font-bold text-[#0284C7] hover:underline">
                  Deals →
                </Link>
              </div>
              {data.recentDeals.length === 0 ? (
                <EmptyState message={t("common.noData")} />
              ) : (
                <ul className="space-y-2.5 text-sm">
                  {data.recentDeals.map((row) => (
                    <li key={row._id} className="flex items-center justify-between gap-2 rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] p-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#0F172A]">{row.title}</p>
                        <p className="truncate text-[11px] text-[#64748B]">{row.clientName || row.leadName || row.stage}</p>
                      </div>
                      <span className="shrink-0 gp-money text-xs font-extrabold text-violet-700">
                        {formatBDT(row.value || 0)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
