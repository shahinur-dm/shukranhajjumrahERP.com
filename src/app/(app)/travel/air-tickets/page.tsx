"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Database,
  Download,
  Edit3,
  Eye,
  MessageCircle,
  Plane,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Ticket,
  Trash2,
  Wallet,
  Zap,
} from "lucide-react";
import { AlertBanner, EmptyState, TableSkeleton } from "@/components/ui";
import { fmtDate, moneyTk, TravelPrintLetterhead } from "@/components/travel/TravelUI";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import {
  AIR_TICKET_STATUS_META,
  AIR_TICKET_STATUS_VALUES,
} from "@/lib/travel/air-ticket-constants";
import { TicketFormModal } from "@/components/travel/air-tickets/TicketFormModal";
import { TicketDetailModal } from "@/components/travel/air-tickets/TicketDetailModal";
import { TicketPaymentModal } from "@/components/travel/air-tickets/TicketPaymentModal";
import {
  BulkAndBmetModals,
  TicketReportsView,
  TicketUpcomingView,
} from "@/components/travel/air-tickets/TicketUpcomingAndReports";
import type {
  AirTicketFilterOptions,
  AirTicketKpis,
  AirTicketPermissions,
  AirTicketRow,
} from "@/components/travel/air-tickets/types";
import { cn } from "@/lib/utils";

type ActiveTab = "registry" | "upcoming" | "reports";

function initialsOf(name: string) {
  return String(name || "PA")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
}

function flightCountdownPill(isoDate: string) {
  if (!isoDate) return null;
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const fd = new Date(isoDate);
  if (Number.isNaN(fd.getTime())) return null;
  const startFlight = new Date(fd.getFullYear(), fd.getMonth(), fd.getDate()).getTime();
  const diffDays = Math.round((startFlight - startToday) / 86_400_000);
  if (diffDays < 0) {
    return { label: "Departed", cls: "bg-slate-100 text-slate-600" };
  }
  if (diffDays === 0) {
    return { label: "TODAY", cls: "bg-rose-100 text-rose-700 animate-pulse" };
  }
  if (diffDays === 1) {
    return { label: "TOMORROW", cls: "bg-amber-100 text-amber-800" };
  }
  if (diffDays <= 7) {
    return { label: `In ${diffDays}d`, cls: "bg-sky-100 text-sky-700" };
  }
  return { label: `In ${diffDays}d`, cls: "bg-slate-100 text-slate-700" };
}

export default function AirTicketsManifestPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("registry");
  const [loading, setLoading] = useState(true);
  const [smartBusy, setSmartBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [rows, setRows] = useState<AirTicketRow[]>([]);
  const [kpis, setKpis] = useState<AirTicketKpis>({
    totalIssued: 0,
    totalActive: 0,
    totalSales: 0,
    avgTicketValue: 0,
    totalDueReceivables: 0,
    unsettledPassengersCount: 0,
    unsettledAgentsCount: 0,
    todaysConfirmations: 0,
    awaitingBmetCount: 0,
    totalVendorPayable: 0,
    totalGrossProfit: 0,
    hasDemoData: false,
  });
  const [smartStats, setSmartStats] = useState({ bookedCount: 0, urgent72hDueCount: 0, missingTktNoCount: 0 });
  const [options, setOptions] = useState<AirTicketFilterOptions>({
    airlines: [],
    vendors: [],
    agents: [],
    passengers: [],
  });
  const [permissions, setPermissions] = useState<AirTicketPermissions | null>(null);
  const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });

  // Filters
  const [q, setQ] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [airline, setAirline] = useState("all");
  const [vendorId, setVendorId] = useState("all");
  const [agentId, setAgentId] = useState("all");
  const [status, setStatus] = useState("all");
  const [unsettledOnly, setUnsettledOnly] = useState(false);
  const [sortBy, setSortBy] = useState("flightDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  // Modals
  const [formState, setFormState] = useState<{ open: boolean; mode: "create" | "edit" | "reissue"; row: AirTicketRow | null }>({
    open: false,
    mode: "create",
    row: null,
  });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [paymentModal, setPaymentModal] = useState<{
    open: boolean;
    ticket: AirTicketRow | null;
    mode: "customer_payment" | "vendor_payment" | "customer_refund" | "vendor_refund";
  }>({ open: false, ticket: null, mode: "customer_payment" });
  const [bottomModal, setBottomModal] = useState<"bulk" | "bmet" | "agency" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        page: String(page),
        limit: String(limit),
        sortBy,
        sortDir,
      });
      if (q.trim()) sp.set("q", q.trim());
      if (fromDate) sp.set("from", fromDate);
      if (toDate) sp.set("to", toDate);
      if (airline !== "all") sp.set("airline", airline);
      if (vendorId !== "all") sp.set("vendorId", vendorId);
      if (agentId !== "all") sp.set("agentId", agentId);
      if (status !== "all") sp.set("status", status);
      if (unsettledOnly) sp.set("unsettledDueOnly", "1");

      const [res, smartRes] = await Promise.all([
        fetch(`/api/travel/air-tickets?${sp}`, { cache: "no-store" }),
        fetch("/api/travel/air-tickets/smart", { cache: "no-store" }).catch(() => null),
      ]);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Failed to load air tickets.");
      setRows(json.rows || []);
      if (json.kpis) setKpis(json.kpis);
      if (json.filterOptions) setOptions(json.filterOptions);
      if (json.permissions) setPermissions(json.permissions);
      if (json.meta) setMeta(json.meta);

      if (smartRes && smartRes.ok) {
        const sj = await smartRes.json().catch(() => ({}));
        if (sj?.data) setSmartStats(sj.data);
      }
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Failed to load air tickets." });
    } finally {
      setLoading(false);
    }
  }, [page, limit, sortBy, sortDir, q, fromDate, toDate, airline, vendorId, agentId, status, unsettledOnly]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function runSmartAction(
    action: "seed_demo" | "clear_demo" | "quick_status" | "bulk_confirm_booked",
    extra: Record<string, unknown> = {},
  ) {
    setSmartBusy(true);
    try {
      const res = await fetch("/api/travel/air-tickets/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Operation failed.");
      if (action === "seed_demo") {
        setBanner({
          tone: "success",
          message: json.result?.alreadySeeded
            ? "Air Tickets demo data is already active."
            : `Loaded smart demo manifest (${json.result?.tickets || 0} tickets, ${json.result?.transactions || 0} ledger entries).`,
        });
      } else if (action === "clear_demo") {
        setBanner({
          tone: "success",
          message: "Cleared Air Tickets demo records cleanly (real tickets & accounts preserved).",
        });
      } else if (action === "bulk_confirm_booked") {
        setBanner({
          tone: "success",
          message: `Confirmed ${json.confirmed || 0} booked ticket(s).`,
        });
      } else if (action === "quick_status") {
        setBanner({
          tone: "success",
          message: `Ticket updated cleanly & synced with Passenger workflow.`,
        });
      }
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Action failed." });
    } finally {
      setSmartBusy(false);
    }
  }

  function resetFilters() {
    setQ("");
    setFromDate("");
    setToDate("");
    setAirline("all");
    setVendorId("all");
    setAgentId("all");
    setStatus("all");
    setUnsettledOnly(false);
    setPage(1);
  }

  function exportCsv() {
    const sp = new URLSearchParams({ sortBy, sortDir });
    if (q.trim()) sp.set("q", q.trim());
    if (fromDate) sp.set("from", fromDate);
    if (toDate) sp.set("to", toDate);
    if (airline !== "all") sp.set("airline", airline);
    if (vendorId !== "all") sp.set("vendorId", vendorId);
    if (agentId !== "all") sp.set("agentId", agentId);
    if (status !== "all") sp.set("status", status);
    if (unsettledOnly) sp.set("unsettledDueOnly", "1");
    window.open(`/api/travel/air-tickets/export?${sp}`, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="space-y-4">
      <TravelPrintLetterhead
        title="AIR TICKETS & MANIFEST REGISTRY"
        subtitle={`${meta.total} matching tickets · Total Receivable Due: ${moneyTk(kpis.totalDueReceivables)}`}
      />

      {/* Dynamic Colorful Ticketing Command Center Hero */}
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)] no-print"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #102847 52%, #0F354C 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }}
        />
        <div
          className="pointer-events-none absolute -bottom-24 left-1/3 h-52 w-52 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, #10B981 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#38BDF8]">
              <Sparkles className="h-3.5 w-3.5" /> TICKETING COMMAND CENTER · 5.1 GLOBAL MANIFEST
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight">Air Tickets &amp; Manifest</h1>
            <p className="mt-1 text-xs text-slate-300">
              Real-time GDS PNR tracking, pre-flight due alerts, BMET emigration sync, and automated ledger settlement.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {permissions?.canEdit ? (
              <button
                type="button"
                disabled={smartBusy}
                onClick={() => void runSmartAction("seed_demo")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/20 px-3 text-xs font-bold text-sky-100 hover:bg-sky-500/30 cursor-pointer"
              >
                <Database className="h-3.5 w-3.5" /> {smartBusy ? "Working..." : "Load Demo Data"}
              </button>
            ) : null}
            {permissions?.canEdit && kpis.hasDemoData ? (
              <button
                type="button"
                disabled={smartBusy}
                onClick={() => void runSmartAction("clear_demo")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/20 px-3 text-xs font-bold text-rose-100 hover:bg-rose-500/30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear Demo
              </button>
            ) : null}
            {permissions?.canExport ? (
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </button>
            ) : null}
            {permissions?.canCreate ? (
              <button
                type="button"
                onClick={() => setFormState({ open: true, mode: "create", row: null })}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-4 text-xs font-bold text-white shadow-lg shadow-sky-500/25 hover:brightness-110 cursor-pointer"
              >
                <Plus className="h-4 w-4" /> Issue New Ticket
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Interactive View Switcher & Smart Automation Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-sm no-print">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("registry")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition",
              activeTab === "registry"
                ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <Ticket className="h-3.5 w-3.5" /> Ticket Registry
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("upcoming")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition",
              activeTab === "upcoming"
                ? "bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <CalendarDays className="h-3.5 w-3.5" /> Flight Schedule &amp; Upcoming Due
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("reports")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer transition",
              activeTab === "reports"
                ? "bg-gradient-to-r from-violet-500 to-indigo-600 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <BarChart3 className="h-3.5 w-3.5" /> Vendor &amp; Profit Reports
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {smartStats.urgent72hDueCount > 0 ? (
            <button
              type="button"
              onClick={() => {
                setActiveTab("upcoming");
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-extrabold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <AlertTriangle className="h-3.5 w-3.5" /> {smartStats.urgent72hDueCount} Pre-Flight Due (&le;72h)
            </button>
          ) : null}
          {permissions?.canEdit && smartStats.bookedCount > 0 ? (
            <button
              type="button"
              disabled={smartBusy}
              onClick={() => void runSmartAction("bulk_confirm_booked")}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5" /> Confirm {smartStats.bookedCount} Booked PNR
            </button>
          ) : null}
        </div>
      </div>

      {banner ? (
        <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} />
      ) : null}

      {/* 4 Colorful Dynamic KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">
              TOTAL TICKETS ISSUED
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-sm">
              <Ticket className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-extrabold text-[#0F172A]">{kpis.totalIssued}</span>
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-700">
              {kpis.totalActive} active
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Profit: <b className="text-emerald-700">{moneyTk(kpis.totalGrossProfit)}</b> · Vendor Due:{" "}
            <b className="text-amber-700">{moneyTk(kpis.totalVendorPayable)}</b>
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
              TOTAL TICKET SALES
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-sm">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="gp-money text-2xl font-extrabold text-emerald-800">{moneyTk(kpis.totalSales)}</span>
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-800">
              Gross Total
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Avg ticket value <b className="text-slate-900">{moneyTk(kpis.avgTicketValue)}</b>
          </p>
        </div>

        <div
          onClick={() => {
            setActiveTab("registry");
            setUnsettledOnly((v) => !v);
            setPage(1);
          }}
          className="cursor-pointer rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4 shadow-sm transition hover:border-rose-300 hover:shadow-md"
          title="Click to filter unsettled due tickets"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">
              TOTAL DUE RECEIVABLES
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm">
              <AlertTriangle className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="gp-money text-2xl font-extrabold text-rose-700">
              {moneyTk(kpis.totalDueReceivables)}
            </span>
            {kpis.totalDueReceivables > 0 ? (
              <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                Action Req.
              </span>
            ) : null}
          </div>
          <p className="mt-2 text-xs text-rose-700/90">
            {kpis.unsettledPassengersCount} passengers · {kpis.unsettledAgentsCount} sub-agents unsettled
          </p>
        </div>

        <div
          onClick={() => setBottomModal("bmet")}
          className="cursor-pointer rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-4 shadow-sm transition hover:border-violet-300 hover:shadow-md"
          title="Click to inspect BMET Clearance Queue"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">
              TODAY&apos;S CONFIRMATIONS
            </span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-sm">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-3xl font-extrabold text-[#0F172A]">{kpis.todaysConfirmations}</span>
            <span className="rounded-full bg-violet-100 px-2.5 py-0.5 text-[11px] font-extrabold text-violet-700">
              Active Day
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            <b className="text-violet-700">{kpis.awaitingBmetCount}</b> awaiting BMET clearance →
          </p>
        </div>
      </div>

      {activeTab === "upcoming" ? (
        <TicketUpcomingView onSelectTicket={(id) => setDetailId(id)} />
      ) : activeTab === "reports" ? (
        <TicketReportsView onSelectTicket={(id) => setDetailId(id)} />
      ) : (
        <>
          {/* Quick Status Chips + Advanced Filters */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-2.5 no-print">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setStatus("all");
                    setPage(1);
                  }}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-bold cursor-pointer transition",
                    status === "all" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                  )}
                >
                  All Statuses
                </button>
                {AIR_TICKET_STATUS_VALUES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setStatus(st);
                      setPage(1);
                    }}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-bold cursor-pointer transition",
                      status === st
                        ? "bg-sky-600 text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                    )}
                  >
                    {AIR_TICKET_STATUS_META[st].label}
                  </button>
                ))}
              </div>

              <label className="flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700 cursor-pointer">
                <span>Unsettled Due Only</span>
                <input
                  type="checkbox"
                  checked={unsettledOnly}
                  onChange={(e) => {
                    setUnsettledOnly(e.target.checked);
                    setPage(1);
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
              <div className="relative md:col-span-3 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                <input
                  className="gp-input w-full pl-8"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Passenger, Passport, PNR..."
                />
              </div>
              <div className="flex items-center gap-1.5 md:col-span-4 min-w-0">
                <input
                  type="date"
                  className="gp-input min-w-0 flex-1 px-2 text-xs"
                  aria-label="Flight Date From"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(1);
                  }}
                />
                <span className="shrink-0 text-xs text-[#64748B]">to</span>
                <input
                  type="date"
                  className="gp-input min-w-0 flex-1 px-2 text-xs"
                  aria-label="Flight Date To"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <select
                className="gp-input md:col-span-2 min-w-0"
                value={airline}
                onChange={(e) => {
                  setAirline(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Airlines</option>
                {options.airlines.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <select
                className="gp-input md:col-span-3 min-w-0"
                value={vendorId}
                onChange={(e) => {
                  setVendorId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Vendors / Consolidators</option>
                {options.vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className="gp-input !w-44 text-xs"
                value={agentId}
                onChange={(e) => {
                  setAgentId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Sub-Agents</option>
                <option value="direct">Direct Client / Walk-In</option>
                {options.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                className="gp-input !w-44 text-xs"
                value={`${sortBy}:${sortDir}`}
                onChange={(e) => {
                  const [sb, sd] = e.target.value.split(":");
                  setSortBy(sb || "flightDate");
                  setSortDir(sd === "desc" ? "desc" : "asc");
                }}
              >
                <option value="flightDate:asc">Sort: Flight Date (Asc)</option>
                <option value="flightDate:desc">Sort: Flight Date (Desc)</option>
                <option value="customerDueAmount:desc">Sort: Highest Due</option>
                <option value="customerTotalAmount:desc">Sort: Highest Sale</option>
                <option value="grossProfit:desc">Sort: Highest Profit</option>
                <option value="createdAt:desc">Sort: Latest Issued</option>
              </select>
              <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={resetFilters}>
                <RotateCcw className="h-3.5 w-3.5" /> Reset Filters
              </button>
            </div>
          </div>

          {/* Complete 10-column Registry Table */}
          {loading ? (
            <TableSkeleton rows={6} />
          ) : rows.length === 0 ? (
            <EmptyState
              title="No air tickets found"
              message="Click 'Load Demo Data' in the top bar or issue a new air ticket."
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="gp-table w-full min-w-[920px] [&_th]:!px-2 [&_th]:!text-[10px] [&_td]:!px-2 [&_td]:!py-2.5 text-[11px]">
                  <thead>
                    <tr>
                      <th>Passenger &amp; Passport</th>
                      <th>Route &amp; Sector</th>
                      <th>Airline &amp; Class</th>
                      <th>Flight Schedule</th>
                      <th>PNR / Ticket No</th>
                      <th>Vendor Source</th>
                      <th className="text-right">Sale Price</th>
                      <th className="text-right">Due Amount</th>
                      <th>Status</th>
                      <th className="no-print text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const stMeta = AIR_TICKET_STATUS_META[r.status] || AIR_TICKET_STATUS_META.booked;
                      const cd = flightCountdownPill(r.flightDate);
                      const paidPct =
                        r.customerTotalAmount > 0
                          ? Math.min(100, Math.round((r.customerPaidAmount / r.customerTotalAmount) * 100))
                          : 100;
                      const waHref = buildWhatsAppUrl(
                        r.contactNumber,
                        `Assalamu Alaikum ${r.passengerName}, update for your ${r.airline} (${r.flightNumber}) ticket ${r.route} on ${fmtDate(r.flightDate)} (PNR: ${r.pnr}).${r.customerDueAmount > 0 ? ` Pending balance: ${moneyTk(r.customerDueAmount)}.` : " Payment status: Fully Paid."} Thank you — Shukran Air International.`,
                      );

                      return (
                        <tr key={r.id}>
                          <td>
                            <div className="flex items-center gap-2">
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-xs font-extrabold text-white shadow-xs">
                                {initialsOf(r.passengerName)}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    className="text-left font-bold text-[#0F172A] hover:text-[#0369A1] cursor-pointer"
                                    onClick={() => setDetailId(r.id)}
                                  >
                                    {r.passengerName}
                                  </button>
                                  {r.isDemoData ? (
                                    <span className="rounded bg-violet-50 px-1 py-0.5 text-[9px] font-bold text-violet-700">
                                      DEMO
                                    </span>
                                  ) : null}
                                </div>
                                <p className="font-mono text-[11px] text-[#64748B]">#{r.passportNumber}</p>
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="inline-block rounded-md bg-sky-50 border border-sky-200 px-2 py-0.5 font-mono text-xs font-extrabold text-sky-800">
                              {r.route}
                            </span>
                            <p className="mt-0.5 text-[11px] text-[#64748B]">
                              {r.tripType.replace("_", " ")} · {r.sectorNote || "Direct"}
                            </p>
                          </td>
                          <td>
                            <p className="font-bold text-[#0F172A]">{r.airline}</p>
                            <p className="font-mono text-xs font-semibold text-[#334155]">{r.flightNumber}</p>
                            <p className="text-[11px] text-[#64748B]">{r.travelClass}</p>
                          </td>
                          <td>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-[#0F172A]">{fmtDate(r.flightDate)}</span>
                              {cd ? (
                                <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold ${cd.cls}`}>
                                  {cd.label}
                                </span>
                              ) : null}
                            </div>
                            <p className="text-[11px] text-[#64748B]">
                              {r.departureTime || "—"} {r.terminal ? `· ${r.terminal}` : ""}
                            </p>
                          </td>
                          <td>
                            <p className="font-mono text-xs font-bold text-[#0F172A]">PNR: {r.pnr}</p>
                            {r.ticketNumber ? (
                              <p className="font-mono text-[11px] text-[#475569]">Tkt: {r.ticketNumber}</p>
                            ) : (
                              <p className="text-[11px] font-semibold italic text-amber-700">Pending Tkt Issue</p>
                            )}
                          </td>
                          <td>
                            <p className="font-semibold text-[#0F172A]">{r.vendorName}</p>
                            <p className="text-[11px] text-[#64748B]">Agent: {r.agentName}</p>
                          </td>
                          <td className="gp-money text-right">
                            {r.billingMode === "package_included" ? (
                              <>
                                <span className="inline-block rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 border border-sky-200">
                                  Pkg Included
                                </span>
                                {r.linkedInvoiceNo ? (
                                  <p className="font-mono text-[10px] text-[#64748B]">{r.linkedInvoiceNo}</p>
                                ) : null}
                              </>
                            ) : (
                              <>
                                <p className="font-bold text-[#0F172A]">{moneyTk(r.customerTotalAmount)}</p>
                                <p className={`text-[10px] font-semibold ${r.grossProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                                  Profit {moneyTk(r.grossProfit)}
                                </p>
                              </>
                            )}
                          </td>
                          <td className="gp-money text-right">
                            <p className={`font-extrabold ${r.customerDueAmount > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                              {moneyTk(r.customerDueAmount)}
                            </p>
                            {r.billingMode !== "package_included" && r.status !== "cancelled" && r.status !== "refunded" ? (
                              <div className="ml-auto mt-1 h-1 w-16 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full ${paidPct >= 100 ? "bg-emerald-500" : "bg-amber-500"}`}
                                  style={{ width: `${paidPct}%` }}
                                />
                              </div>
                            ) : null}
                            {r.vendorDueAmount > 0 ? (
                              <p className="text-[10px] text-amber-700">V.Due {moneyTk(r.vendorDueAmount)}</p>
                            ) : null}
                          </td>
                          <td>
                            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold ${stMeta.badgeClass}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${stMeta.dotClass}`} />
                              {stMeta.label}
                            </span>
                          </td>
                          <td className="no-print">
                            <div className="flex items-center justify-end gap-1">
                              {permissions?.canEdit && r.status === "booked" ? (
                                <button
                                  type="button"
                                  disabled={smartBusy}
                                  onClick={() => void runSmartAction("quick_status", { ticketId: r.id, status: "confirmed" })}
                                  className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1 text-[10px] font-extrabold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                  title="Quick Confirm PNR"
                                >
                                  Confirm
                                </button>
                              ) : null}
                              {permissions?.canEdit && r.status === "confirmed" ? (
                                <button
                                  type="button"
                                  disabled={smartBusy}
                                  onClick={() => void runSmartAction("quick_status", { ticketId: r.id, status: "issued" })}
                                  className="rounded-lg bg-sky-50 border border-sky-200 px-2 py-1 text-[10px] font-extrabold text-sky-700 hover:bg-sky-100 cursor-pointer"
                                  title="Mark Ticket Issued & Complete Passenger Ticket Task"
                                >
                                  Issue
                                </button>
                              ) : null}
                              {waHref ? (
                                <a
                                  href={waHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  title="WhatsApp Passenger Update"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                </a>
                              ) : null}
                              {permissions?.canReceivePayment &&
                              r.status !== "cancelled" &&
                              r.status !== "refunded" &&
                              (r.billingMode !== "package_included" || r.vendorDueAmount > 0) ? (
                                <button
                                  type="button"
                                  className="gp-btn gp-btn-primary !px-2 !py-1 text-[11px]"
                                  title={r.billingMode === "package_included" ? "Settle Vendor Payable" : "Customer / Vendor Payment"}
                                  onClick={() =>
                                    setPaymentModal({
                                      open: true,
                                      ticket: r,
                                      mode:
                                        r.billingMode === "package_included"
                                          ? "vendor_payment"
                                          : r.customerDueAmount > 0
                                            ? "customer_payment"
                                            : "vendor_payment",
                                    })
                                  }
                                >
                                  <CreditCard className="h-3 w-3" /> Pay
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="gp-btn gp-btn-ghost !p-1"
                                title="View Details / E-Ticket"
                                onClick={() => setDetailId(r.id)}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              {permissions?.canEdit ? (
                                <button
                                  type="button"
                                  className="gp-btn gp-btn-ghost !p-1"
                                  title="Edit Ticket"
                                  onClick={() => setFormState({ open: true, mode: "edit", row: r })}
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                              {permissions?.canPrint ? (
                                <button
                                  type="button"
                                  className="gp-btn gp-btn-ghost !p-1"
                                  title="Print / E-Pass"
                                  onClick={() => setDetailId(r.id)}
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Pagination + Configurable rows per page */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569] no-print">
            <div className="flex items-center gap-2">
              <span>
                Showing <b>{rows.length}</b> of <b>{meta.total}</b> tickets
              </span>
              <span>· Per page:</span>
              <select
                className="gp-input w-20 py-1 text-xs"
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
              >
                {[10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                className="gp-btn gp-btn-ghost p-1.5"
                disabled={meta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 font-bold text-[#0F172A]">
                Page {meta.page} of {meta.totalPages}
              </span>
              <button
                type="button"
                className="gp-btn gp-btn-ghost p-1.5"
                disabled={meta.page >= meta.totalPages}
                onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Bottom Dark Banner */}
      <div className="rounded-2xl bg-[#0B0F19] px-5 py-4 text-white shadow-sm no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-[#38BDF8]">
              <Plane className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-extrabold !text-white">Bulk Ticketing &amp; BMET Emigration Queue</p>
              <p className="text-xs !text-slate-300">
                {kpis.awaitingBmetCount} passengers on active ticketed schedules have open BMET Smart Card Clearance checks.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {permissions?.canCreate ? (
              <button
                type="button"
                className="rounded-lg bg-[#0284C7] px-3 py-2 text-xs font-bold text-white hover:bg-[#0EA5E9] cursor-pointer"
                onClick={() => setBottomModal("bulk")}
              >
                Bulk Ticketing
              </button>
            ) : null}
            <button
              type="button"
              className="rounded-lg bg-[#0D9488] px-3 py-2 text-xs font-bold text-white hover:bg-[#0F766E] cursor-pointer"
              onClick={() => setBottomModal("bmet")}
            >
              Review BMET Clearance
            </button>
            <button
              type="button"
              className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
              onClick={() => setBottomModal("agency")}
            >
              Agency Ledger Summary
            </button>
          </div>
        </div>
      </div>

      {/* Create / Edit / Re-issue Modal */}
      {formState.open ? (
        <TicketFormModal
          open={formState.open}
          mode={formState.mode}
          initial={formState.row}
          options={options}
          onClose={() => setFormState({ open: false, mode: "create", row: null })}
          onSaved={(msg) => {
            setFormState({ open: false, mode: "create", row: null });
            setBanner({ tone: "success", message: msg });
            void load();
          }}
        />
      ) : null}

      {/* Details Drawer / Modal */}
      <TicketDetailModal
        open={Boolean(detailId)}
        ticketId={detailId}
        permissions={permissions}
        onClose={() => setDetailId(null)}
        onEdit={(tk) => {
          setDetailId(null);
          setFormState({ open: true, mode: "edit", row: tk });
        }}
        onReissue={(tk) => {
          setDetailId(null);
          setFormState({ open: true, mode: "reissue", row: tk });
        }}
        onPayCustomer={(tk) => {
          setDetailId(null);
          setPaymentModal({ open: true, ticket: tk, mode: "customer_payment" });
        }}
        onPayVendor={(tk) => {
          setDetailId(null);
          setPaymentModal({ open: true, ticket: tk, mode: "vendor_payment" });
        }}
        onRefund={(tk) => {
          setDetailId(null);
          setPaymentModal({ open: true, ticket: tk, mode: "customer_refund" });
        }}
      />

      {/* Customer Payment / Vendor Settlement / Refund Modal */}
      {paymentModal.open && paymentModal.ticket ? (
        <TicketPaymentModal
          open={paymentModal.open}
          ticket={paymentModal.ticket}
          initialMode={paymentModal.mode}
          canVendorSettle={Boolean(permissions?.canEdit || permissions?.canManageVendorFinance)}
          onClose={() => setPaymentModal({ open: false, ticket: null, mode: "customer_payment" })}
          onCompleted={(msg) => {
            setPaymentModal({ open: false, ticket: null, mode: "customer_payment" });
            setBanner({ tone: "success", message: msg });
            void load();
          }}
        />
      ) : null}

      {/* Bottom Bulk Ticketing / BMET / Agency Summary Modals */}
      {bottomModal ? (
        <BulkAndBmetModals
          modalMode={bottomModal}
          options={options}
          onClose={() => setBottomModal(null)}
          onSaved={(msg) => {
            setBottomModal(null);
            setBanner({ tone: "success", message: msg });
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
