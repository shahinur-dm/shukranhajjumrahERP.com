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
  if (diffDays < 0) return { label: "Departed", cls: "bg-slate-100 text-slate-600" };
  if (diffDays === 0) return { label: "TODAY", cls: "bg-rose-100 text-rose-700 animate-pulse" };
  if (diffDays === 1) return { label: "TMRW", cls: "bg-amber-100 text-amber-800" };
  if (diffDays <= 7) return { label: `${diffDays}d`, cls: "bg-sky-100 text-sky-700" };
  return { label: `${diffDays}d`, cls: "bg-slate-100 text-slate-700" };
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
  const [meta, setMeta] = useState({ page: 1, limit: 6, total: 0, totalPages: 1 });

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
  const [limit, setLimit] = useState(6);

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
          message: "Cleared Air Tickets demo records cleanly.",
        });
      } else if (action === "bulk_confirm_booked") {
        setBanner({
          tone: "success",
          message: `Confirmed ${json.confirmed || 0} booked ticket(s).`,
        });
      } else if (action === "quick_status") {
        setBanner({
          tone: "success",
          message: "Ticket status updated & synced with Passenger workflow.",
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
    <div className="space-y-2">
      <TravelPrintLetterhead
        title="AIR TICKETS & MANIFEST REGISTRY"
        subtitle={`${meta.total} matching tickets · Total Receivable Due: ${moneyTk(kpis.totalDueReceivables)}`}
      />

      {/* Slim Single-Row Ticketing Command Center Hero */}
      <section
        className="relative shrink-0 overflow-hidden rounded-xl border border-[#1E293B] px-4 py-2.5 text-white shadow-sm no-print"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #102847 52%, #0F354C 100%)" }}
      >
        <div className="relative flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#38BDF8]">
              <Sparkles className="h-3 w-3" /> 5.1 MANIFEST
            </span>
            <h1 className="!text-lg !font-extrabold !leading-tight tracking-tight !text-white">
              Air Tickets &amp; Manifest
            </h1>
            <span className="hidden xl:inline text-[11px] text-slate-300">
              GDS PNR, pre-flight due alerts, BMET sync &amp; ledger settlement
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {permissions?.canEdit ? (
              <button
                type="button"
                disabled={smartBusy}
                onClick={() => void runSmartAction("seed_demo")}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/20 px-2.5 text-[11px] font-bold text-sky-100 hover:bg-sky-500/30 cursor-pointer"
              >
                <Database className="h-3 w-3" /> {smartBusy ? "Working..." : "Load Demo"}
              </button>
            ) : null}
            {permissions?.canEdit && kpis.hasDemoData ? (
              <button
                type="button"
                disabled={smartBusy}
                onClick={() => void runSmartAction("clear_demo")}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/20 px-2.5 text-[11px] font-bold text-rose-100 hover:bg-rose-500/30 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" /> Clear Demo
              </button>
            ) : null}
            {permissions?.canExport ? (
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 text-[11px] font-bold text-white hover:bg-white/20 cursor-pointer"
              >
                <Download className="h-3 w-3" /> CSV
              </button>
            ) : null}
            {permissions?.canCreate ? (
              <button
                type="button"
                onClick={() => setFormState({ open: true, mode: "create", row: null })}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-3 text-[11px] font-bold text-white shadow-sm hover:brightness-110 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Issue Ticket
              </button>
            ) : null}
          </div>
        </div>
      </section>

      {/* Compact Nav Tabs + Smart Alert Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-xs no-print">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setActiveTab("registry")}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition",
              activeTab === "registry"
                ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <Ticket className="h-3 w-3" /> Registry
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("upcoming")}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition",
              activeTab === "upcoming"
                ? "bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <CalendarDays className="h-3 w-3" /> Flight Schedule &amp; Due
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("reports")}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition",
              activeTab === "reports"
                ? "bg-gradient-to-r from-violet-500 to-indigo-600 text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100",
            )}
          >
            <BarChart3 className="h-3 w-3" /> Vendor &amp; Profit Reports
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {smartStats.urgent72hDueCount > 0 ? (
            <button
              type="button"
              onClick={() => setActiveTab("upcoming")}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-extrabold text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>{smartStats.urgent72hDueCount} Pre-Flight Due (&le;72h)</span>
            </button>
          ) : null}
          {permissions?.canEdit && smartStats.bookedCount > 0 ? (
            <button
              type="button"
              disabled={smartBusy}
              onClick={() => void runSmartAction("bulk_confirm_booked")}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
            >
              <Zap className="h-3 w-3" /> Confirm {smartStats.bookedCount} Booked PNR
            </button>
          ) : null}
        </div>
      </div>

      {banner ? (
        <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} />
      ) : null}

      {/* Compact 4 Colorful KPI Cards */}
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        <div className="rounded-xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white px-3 py-2 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-sky-700">TICKETS ISSUED</span>
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
              {kpis.totalActive} active
            </span>
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="text-xl font-extrabold text-[#0F172A]">{kpis.totalIssued}</span>
            <span className="text-[10px] text-slate-600">
              Profit <b className="text-emerald-700">{moneyTk(kpis.totalGrossProfit)}</b> · V.Due{" "}
              <b className="text-amber-700">{moneyTk(kpis.totalVendorPayable)}</b>
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white px-3 py-2 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">TICKET SALES</span>
            <Wallet className="h-3.5 w-3.5 text-emerald-600" />
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="gp-money text-lg font-extrabold text-emerald-800">{moneyTk(kpis.totalSales)}</span>
            <span className="text-[10px] text-slate-600">Avg <b>{moneyTk(kpis.avgTicketValue)}</b></span>
          </div>
        </div>

        <div
          onClick={() => {
            setActiveTab("registry");
            setUnsettledOnly((v) => !v);
            setPage(1);
          }}
          className="cursor-pointer rounded-xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white px-3 py-2 shadow-xs hover:border-rose-300"
          title="Click to filter unsettled due tickets"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700">DUE RECEIVABLES</span>
            <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="gp-money text-lg font-extrabold text-rose-700">{moneyTk(kpis.totalDueReceivables)}</span>
            <span className="text-[10px] text-rose-700">
              {kpis.unsettledPassengersCount} pax · {kpis.unsettledAgentsCount} agents
            </span>
          </div>
        </div>

        <div
          onClick={() => setBottomModal("bmet")}
          className="cursor-pointer rounded-xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white px-3 py-2 shadow-xs hover:border-violet-300"
          title="Click to inspect BMET Clearance Queue"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-violet-700">TODAY&apos;S CONFIRMS</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-violet-600" />
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="text-xl font-extrabold text-[#0F172A]">{kpis.todaysConfirmations}</span>
            <span className="text-[10px] font-semibold text-violet-700">
              {kpis.awaitingBmetCount} BMET pending →
            </span>
          </div>
        </div>
      </div>

      {activeTab === "upcoming" ? (
        <TicketUpcomingView onSelectTicket={(id) => setDetailId(id)} />
      ) : activeTab === "reports" ? (
        <TicketReportsView onSelectTicket={(id) => setDetailId(id)} />
      ) : (
        <>
          {/* Ultra-Compact Single-Cluster Filters */}
          <div className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 shadow-xs space-y-1.5 no-print">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setStatus("all");
                    setPage(1);
                  }}
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-[11px] font-bold cursor-pointer transition",
                    status === "all" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                  )}
                >
                  All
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
                      "rounded-full px-2.5 py-0.5 text-[11px] font-bold cursor-pointer transition",
                      status === st ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                    )}
                  >
                    {AIR_TICKET_STATUS_META[st].label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <label className="flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 cursor-pointer">
                  <span>Due Only</span>
                  <input
                    type="checkbox"
                    checked={unsettledOnly}
                    onChange={(e) => {
                      setUnsettledOnly(e.target.checked);
                      setPage(1);
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  onClick={resetFilters}
                >
                  <RotateCcw className="h-3 w-3" /> Reset
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-12">
              <div className="relative col-span-2 lg:col-span-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                <input
                  className="gp-input gp-input-icon-left !h-8 w-full !pl-8 !text-[11px]"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Passenger, Passport, PNR..."
                />
              </div>
              <input
                type="date"
                className="gp-input !h-8 lg:col-span-2 px-1.5 !text-[11px]"
                aria-label="From"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
              />
              <input
                type="date"
                className="gp-input !h-8 lg:col-span-2 px-1.5 !text-[11px]"
                aria-label="To"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setPage(1);
                }}
              />
              <select
                className="gp-input !h-8 lg:col-span-2 !text-[11px]"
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
                className="gp-input !h-8 lg:col-span-2 !text-[11px]"
                value={vendorId}
                onChange={(e) => {
                  setVendorId(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Vendors</option>
                {options.vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              <select
                className="gp-input !h-8 lg:col-span-1 !text-[11px]"
                value={`${sortBy}:${sortDir}`}
                onChange={(e) => {
                  const [sb, sd] = e.target.value.split(":");
                  setSortBy(sb || "flightDate");
                  setSortDir(sd === "desc" ? "desc" : "asc");
                }}
                title="Sort order"
              >
                <option value="flightDate:asc">Date ↑</option>
                <option value="flightDate:desc">Date ↓</option>
                <option value="customerDueAmount:desc">Due ↓</option>
                <option value="grossProfit:desc">Profit ↓</option>
              </select>
            </div>
          </div>

          {/* 100% Horizontal Scroll-Free Registry Table */}
          {loading ? (
            <TableSkeleton rows={5} />
          ) : rows.length === 0 ? (
            <EmptyState
              title="No air tickets found"
              message="Click 'Load Demo' in the top bar or issue a new air ticket."
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
              <div className="overflow-x-auto lg:overflow-x-visible">
                <table className="gp-table w-full lg:table-fixed [&_th]:!px-1.5 [&_th]:!py-1.5 [&_th]:!text-[9.5px] [&_td]:!px-1.5 [&_td]:!py-1.5 text-[10.5px] leading-tight">
                  <thead>
                    <tr>
                      <th className="w-[15%]">Passenger &amp; Passport</th>
                      <th className="w-[8%]">Route</th>
                      <th className="w-[11%]">Airline</th>
                      <th className="w-[10%]">Flight Date</th>
                      <th className="w-[11%]">PNR / Ticket</th>
                      <th className="w-[11%]">Vendor / Agent</th>
                      <th className="w-[7.5%] text-right">Sale</th>
                      <th className="w-[8.5%] text-right">Due</th>
                      <th className="w-[8%]">Status</th>
                      <th className="w-[10%] text-right no-print">Actions</th>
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
                          <td className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-blue-600 text-[9px] font-extrabold text-white">
                                {initialsOf(r.passengerName)}
                              </span>
                              <div className="min-w-0 flex-1">
                                <button
                                  type="button"
                                  title={r.passengerName}
                                  className="block w-full truncate text-left font-bold text-[#0F172A] hover:text-[#0369A1] cursor-pointer"
                                  onClick={() => setDetailId(r.id)}
                                >
                                  {r.passengerName}
                                </button>
                                <p className="truncate font-mono text-[9.5px] text-[#64748B]">#{r.passportNumber}</p>
                              </div>
                            </div>
                          </td>
                          <td className="min-w-0">
                            <span className="inline-block rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-sky-800">
                              {r.route.replace(" -> ", "→")}
                            </span>
                            <p className="truncate text-[9.5px] text-[#64748B]">{r.sectorNote || r.tripType.replace("_", " ")}</p>
                          </td>
                          <td className="min-w-0">
                            <p className="truncate font-bold text-[#0F172A]" title={r.airline}>{r.airline}</p>
                            <p className="truncate font-mono text-[9.5px] text-[#475569]">{r.flightNumber} · {r.travelClass}</p>
                          </td>
                          <td className="min-w-0">
                            <p className="font-bold text-[#0F172A] whitespace-nowrap">{fmtDate(r.flightDate)}</p>
                            <div className="mt-0.5 flex items-center gap-1 min-w-0">
                              <span className="truncate text-[9.5px] text-[#64748B]">{r.departureTime || "—"}</span>
                              {cd ? (
                                <span className={`shrink-0 rounded px-1 py-0.5 text-[8.5px] font-extrabold ${cd.cls}`}>
                                  {cd.label}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="min-w-0">
                            <p className="truncate font-mono font-bold text-[#0F172A]">{r.pnr}</p>
                            <p className={cn("truncate font-mono text-[9.5px]", r.ticketNumber ? "text-[#475569]" : "italic text-amber-700")}>
                              {r.ticketNumber || "Pending Tkt"}
                            </p>
                          </td>
                          <td className="min-w-0">
                            <p className="truncate font-semibold text-[#0F172A]" title={r.vendorName}>{r.vendorName}</p>
                            <p className="truncate text-[9.5px] text-[#64748B]" title={r.agentName}>{r.agentName}</p>
                          </td>
                          <td className="gp-money text-right">
                            {r.billingMode === "package_included" ? (
                              <span className="rounded bg-sky-50 px-1 py-0.5 text-[9px] font-bold text-sky-700">Pkg</span>
                            ) : (
                              <>
                                <p className="font-bold text-[#0F172A] whitespace-nowrap">{moneyTk(r.customerTotalAmount)}</p>
                                <p className={`text-[9px] font-semibold ${r.grossProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                                  +{moneyTk(r.grossProfit)}
                                </p>
                              </>
                            )}
                          </td>
                          <td className="gp-money text-right">
                            <p className={`font-extrabold whitespace-nowrap ${r.customerDueAmount > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                              {moneyTk(r.customerDueAmount)}
                            </p>
                            {r.billingMode !== "package_included" && r.status !== "cancelled" && r.status !== "refunded" ? (
                              <div className="ml-auto mt-0.5 h-1 w-10 overflow-hidden rounded-full bg-slate-200">
                                <div
                                  className={`h-full rounded-full ${paidPct >= 100 ? "bg-emerald-500" : "bg-amber-500"}`}
                                  style={{ width: `${paidPct}%` }}
                                />
                              </div>
                            ) : null}
                          </td>
                          <td className="min-w-0">
                            <span className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold whitespace-nowrap ${stMeta.badgeClass}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${stMeta.dotClass}`} />
                              {stMeta.label}
                            </span>
                            {permissions?.canEdit && r.status === "booked" ? (
                              <button
                                type="button"
                                disabled={smartBusy}
                                onClick={() => void runSmartAction("quick_status", { ticketId: r.id, status: "confirmed" })}
                                className="mt-0.5 block rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[8.5px] font-extrabold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                title="Confirm PNR"
                              >
                                → Confirm
                              </button>
                            ) : permissions?.canEdit && r.status === "confirmed" ? (
                              <button
                                type="button"
                                disabled={smartBusy}
                                onClick={() => void runSmartAction("quick_status", { ticketId: r.id, status: "issued" })}
                                className="mt-0.5 block rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[8.5px] font-extrabold text-sky-700 hover:bg-sky-100 cursor-pointer"
                                title="Mark Issued"
                              >
                                → Issue
                              </button>
                            ) : null}
                          </td>
                          <td className="no-print">
                            <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                              {waHref ? (
                                <a
                                  href={waHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  title="WhatsApp"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                </a>
                              ) : null}
                              {permissions?.canReceivePayment &&
                              r.status !== "cancelled" &&
                              r.status !== "refunded" &&
                              (r.billingMode !== "package_included" || r.vendorDueAmount > 0) ? (
                                <button
                                  type="button"
                                  className="inline-flex h-6 shrink-0 items-center gap-0.5 rounded bg-slate-900 px-1.5 text-[9.5px] font-bold text-white hover:bg-slate-800 cursor-pointer"
                                  title="Payment / Settlement"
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
                                  <CreditCard className="h-2.5 w-2.5" /> Pay
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                title="View / Print E-Pass"
                                onClick={() => setDetailId(r.id)}
                              >
                                <Eye className="h-3 w-3" />
                              </button>
                              {permissions?.canEdit ? (
                                <button
                                  type="button"
                                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  title="Edit"
                                  onClick={() => setFormState({ open: true, mode: "edit", row: r })}
                                >
                                  <Edit3 className="h-3 w-3" />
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

          {/* Slim Pagination + Inline Bulk/BMET Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#0B0F19] px-3.5 py-2 text-[11px] text-white no-print">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white/10 text-[#38BDF8]">
                <Plane className="h-3.5 w-3.5" />
              </span>
              <span className="font-bold">BMET Queue ({kpis.awaitingBmetCount})</span>
              {permissions?.canCreate ? (
                <button
                  type="button"
                  className="rounded-md bg-[#0284C7] px-2 py-1 text-[10.5px] font-bold text-white hover:bg-[#0EA5E9] cursor-pointer"
                  onClick={() => setBottomModal("bulk")}
                >
                  Bulk Ticketing
                </button>
              ) : null}
              <button
                type="button"
                className="rounded-md bg-[#0D9488] px-2 py-1 text-[10.5px] font-bold text-white hover:bg-[#0F766E] cursor-pointer"
                onClick={() => setBottomModal("bmet")}
              >
                BMET Clearance
              </button>
              <button
                type="button"
                className="rounded-md border border-white/20 bg-white/10 px-2 py-1 text-[10.5px] font-bold text-white hover:bg-white/20 cursor-pointer"
                onClick={() => setBottomModal("agency")}
              >
                Agency Ledger
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-300">
                {rows.length}/{meta.total}
              </span>
              <select
                className="h-6 rounded border border-white/20 bg-white/10 px-1.5 text-[10.5px] font-bold text-white"
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
              >
                {[6, 8, 12, 20, 50].map((n) => (
                  <option key={n} value={n} className="text-slate-900">
                    {n}/pg
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/20 bg-white/10 disabled:opacity-40 cursor-pointer"
                disabled={meta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="font-bold">
                {meta.page}/{meta.totalPages}
              </span>
              <button
                type="button"
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-white/20 bg-white/10 disabled:opacity-40 cursor-pointer"
                disabled={meta.page >= meta.totalPages}
                onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </>
      )}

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
