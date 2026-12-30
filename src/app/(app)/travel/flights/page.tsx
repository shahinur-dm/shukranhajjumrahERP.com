"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Plane,
  Plus,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
  UserPlus,
  Users,
} from "lucide-react";
import { AlertBanner, EmptyState, TableSkeleton } from "@/components/ui";
import {
  FlightStatusBadge,
  PaymentBadge,
  RouteChip,
  SegmentBadge,
  ServiceBadge,
  fmtDateTime,
  fmtLocalSchedule,
  moneyTk,
  type FlightKpis,
  type FlightRow,
} from "@/components/travel/flight/FlightUI";
import FlightFormModal, {
  type GroupOption,
  type VendorLite,
} from "@/components/travel/flight/FlightFormModal";
import FlightAssignModal from "@/components/travel/flight/FlightAssignModal";
import FlightDetailModal from "@/components/travel/flight/FlightDetailModal";
import FlightSheetPanel from "@/components/travel/flight/FlightSheetPanel";
import { FLIGHT_AIRPORTS, FLIGHT_AIRPORT_COUNTRIES } from "@/lib/travel/flight-airports";
import { FLIGHT_SERVICE_TYPES, FLIGHT_STATUSES } from "@/lib/travel/flight-constants";

type Filters = {
  q: string;
  scope: string;
  from: string;
  to: string;
  segmentType: string;
  airlineVendorId: string;
  destinationCountry: string;
  departureAirport: string;
  arrivalAirport: string;
  serviceType: string;
  group: string;
  ticketVendorId: string;
  status: string;
  payment: string;
  docs: string;
  sortBy: string;
  sortDir: "asc" | "desc";
};

const EMPTY_FILTERS: Filters = {
  q: "",
  scope: "",
  from: "",
  to: "",
  segmentType: "",
  airlineVendorId: "",
  destinationCountry: "",
  departureAirport: "",
  arrivalAirport: "",
  serviceType: "",
  group: "",
  ticketVendorId: "",
  status: "",
  payment: "",
  docs: "",
  sortBy: "departure",
  sortDir: "desc",
};

const EMPTY_KPIS: FlightKpis = {
  totalFlights: 0,
  todaysDepartures: 0,
  upcomingFlights: 0,
  returnFlights: 0,
  assignedPassengers: 0,
  customerOutstanding: 0,
  documentPending: 0,
  arrivedFlights: 0,
};

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function dhakaDate(iso: unknown): string {
  if (!iso) return "";
  const d = new Date(String(iso));
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthLabel(dateStr: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${dateStr}T00:00:00Z`),
  );
}

function weekdayMon(dateStr: string): number {
  const d = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

export default function FlightListPage() {
  const [rows, setRows] = useState<FlightRow[]>([]);
  const [kpis, setKpis] = useState<FlightKpis>(EMPTY_KPIS);
  const [loading, setLoading] = useState(true);
  const [canManage, setCanManage] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [appliedQ, setAppliedQ] = useState("");
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [view, setView] = useState<"sheet" | "table" | "cards" | "calendar">("sheet");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [sheetSummary, setSheetSummary] = useState<{ totalRows: number; distinctPassengers: number } | null>(null);
  const [version, setVersion] = useState(0);

  const [vendors, setVendors] = useState<VendorLite[]>([]);
  const [umrahGroups, setUmrahGroups] = useState<GroupOption[]>([]);
  const [hajjSeasons, setHajjSeasons] = useState<GroupOption[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [formRow, setFormRow] = useState<FlightRow | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignFlight, setAssignFlight] = useState<FlightRow | null>(null);
  const [assignAlready, setAssignAlready] = useState<string[]>([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const [calendarRows, setCalendarRows] = useState<FlightRow[]>([]);
  const [calView, setCalView] = useState<"month" | "week" | "day">("month");
  const [calAnchor, setCalAnchor] = useState(() => dhakaDate(new Date().toISOString()));

  // Debounced search term
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setAppliedQ(filters.q.trim()), 350);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [filters.q]);

  const queryString = useCallback(
    (extra: Record<string, string> = {}) => {
      const qs = new URLSearchParams();
      const put = (k: string, v: string) => {
        if (v) qs.set(k, v);
      };
      put("q", appliedQ);
      put("scope", filters.scope);
      put("from", filters.from);
      put("to", filters.to);
      put("segmentType", filters.segmentType);
      put("airlineVendorId", filters.airlineVendorId);
      put("destinationCountry", filters.destinationCountry);
      put("departureAirport", filters.departureAirport);
      put("arrivalAirport", filters.arrivalAirport);
      put("serviceType", filters.serviceType);
      put("group", filters.group);
      put("ticketVendorId", filters.ticketVendorId);
      put("status", filters.status);
      put("payment", filters.payment);
      put("docs", filters.docs);
      put("sortBy", filters.sortBy);
      put("sortDir", filters.sortDir);
      for (const [k, v] of Object.entries(extra)) qs.set(k, v);
      return qs.toString();
    },
    [appliedQ, filters],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/travel/flights?${queryString({ page: String(page), limit: "15" })}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed to load flights");
      setRows(json.data || []);
      setKpis(json.kpis || EMPTY_KPIS);
      setCanManage(Boolean(json.canManage));
      setTotal(Number(json.pagination?.total || 0));
      setTotalPages(Number(json.pagination?.totalPages || 1));
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Load failed" });
    } finally {
      setLoading(false);
    }
  }, [page, queryString]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load, version]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetch("/api/travel/vendors")
        .then((r) => r.json())
        .then((j) => setVendors(j.data || []))
        .catch(() => undefined);
      fetch("/api/travel/umrah/groups")
        .then((r) => r.json())
        .then((j) =>
          setUmrahGroups(
            (j.data || []).map((g: { _id: string; groupCode?: string; groupName?: string }) => ({
              id: g._id,
              label: `${g.groupCode || ""} · ${g.groupName || ""}`.trim(),
            })),
          ),
        )
        .catch(() => undefined);
      fetch("/api/travel/hajj/seasons")
        .then((r) => r.json())
        .then((j) =>
          setHajjSeasons(
            (j.data || []).map((s: { _id: string; seasonCode?: string; title?: string }) => ({
              id: s._id,
              label: `${s.seasonCode || ""} · ${s.title || ""}`.trim(),
            })),
          ),
        )
        .catch(() => undefined);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Calendar uses the same filters; fetch up to 50 flights of the visible range.
  useEffect(() => {
    if (view !== "calendar") return;
    const t = setTimeout(() => {
      fetch(`/api/travel/flights?${queryString({ limit: "50", sortBy: "departure", sortDir: "asc" })}`)
        .then((r) => r.json())
        .then((j) => setCalendarRows(j.data || []))
        .catch(() => undefined);
    }, 0);
    return () => clearTimeout(t);
  }, [view, queryString, version]);

  function setFilter(patch: Partial<Filters>) {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  }

  function applyScope(scope: string) {
    setFilters((prev) => ({
      ...prev,
      scope,
      payment: scope === "outstanding" ? prev.payment : "",
      docs: scope === "documents" ? prev.docs : "",
    }));
    setPage(1);
  }

  function clearFilters() {
    setFilters(EMPTY_FILTERS);
    setAppliedQ("");
    setPage(1);
  }

  function refresh(message?: string) {
    if (message) setBanner({ tone: "success", message });
    setVersion((v) => v + 1);
  }

  function openDetail(row: FlightRow) {
    setDetailId(row._id);
    setDetailOpen(true);
  }

  function openAssign(row: FlightRow, already: string[]) {
    setAssignFlight(row);
    setAssignAlready(already);
    setAssignOpen(true);
  }

  const activeFilterCount = useMemo(
    () =>
      Object.entries(filters).filter(
        ([k, v]) => !["sortBy", "sortDir"].includes(k) && String(v).trim() !== "",
      ).length + (appliedQ ? 1 : 0),
    [filters, appliedQ],
  );

  const airlineOptions = useMemo(
    () => vendors.filter((v) => (v.category || "").toLowerCase() === "airlines"),
    [vendors],
  );

  const kpiCards = [
    {
      key: "total",
      label: "Total & Today",
      value: String(kpis.totalFlights),
      hint: `Today: ${kpis.todaysDepartures} · Arrived: ${kpis.arrivedFlights}`,
      icon: Plane,
      accent: "#0EA5E9",
      soft: "#F0F9FF",
      border: "#BAE6FD",
      active: !filters.scope && !filters.segmentType && !filters.payment && !filters.docs,
      onClick: () => setFilter({ scope: "", segmentType: "", payment: "", docs: "" }),
      chipLabel: "Today",
      chipActive: filters.scope === "today",
      onChipClick: () => applyScope(filters.scope === "today" ? "" : "today"),
    },
    {
      key: "upcoming",
      label: "Upcoming & Return",
      value: String(kpis.upcomingFlights),
      hint: `Return segments: ${kpis.returnFlights}`,
      icon: CalendarRange,
      accent: "#6D28D9",
      soft: "#F5F3FF",
      border: "#DDD6FE",
      active: filters.scope === "upcoming",
      onClick: () => applyScope(filters.scope === "upcoming" ? "" : "upcoming"),
      chipLabel: `Return (${kpis.returnFlights})`,
      chipActive: filters.segmentType === "return",
      onChipClick: () => setFilter({ segmentType: filters.segmentType === "return" ? "" : "return" }),
    },
    {
      key: "assigned",
      label: "Assigned & Docs",
      value: String(kpis.assignedPassengers),
      hint: `Docs pending: ${kpis.documentPending} · Arrived: ${kpis.arrivedFlights}`,
      icon: Users,
      accent: "#047857",
      soft: "#ECFDF5",
      border: "#A7F3D0",
      active: filters.scope === "assigned",
      onClick: () => applyScope(filters.scope === "assigned" ? "" : "assigned"),
      chipLabel: `Docs Pending (${kpis.documentPending})`,
      chipActive: filters.scope === "documents" || filters.docs === "pending",
      onChipClick: () => applyScope(filters.scope === "documents" ? "" : "documents"),
    },
    {
      key: "outstanding",
      label: "Customer Outstanding",
      value: moneyTk(kpis.customerOutstanding),
      hint: "Deduplicated by passenger across flights",
      icon: Banknote,
      accent: "#BE123C",
      soft: "#FFF1F2",
      border: "#FECDD3",
      active: filters.scope === "outstanding" || filters.payment === "outstanding",
      onClick: () => applyScope(filters.scope === "outstanding" ? "" : "outstanding"),
      chipLabel: "Arrived Only",
      chipActive: filters.scope === "arrived",
      onChipClick: () => applyScope(filters.scope === "arrived" ? "" : "arrived"),
    },
  ];

  function printList() {
    const bodyRows = rows
      .map(
        (r) => `<tr>
          <td>${escapeHtml(r.flightReference)}</td>
          <td>${escapeHtml(r.airlineName || "")}</td>
          <td>${escapeHtml(r.flightNumber || "")}</td>
          <td>${escapeHtml(`${r.departureAirport || ""} → ${r.arrivalAirport || ""}`)}</td>
          <td>${escapeHtml(fmtDateTime(r.departureAt))}</td>
          <td>${escapeHtml(r.segmentType === "return" ? "Return" : "Departure")}</td>
          <td>${escapeHtml(String(r.totalPax ?? 0))}</td>
          <td>${escapeHtml(String(r.status || ""))}</td>
          <td>${escapeHtml(moneyTk(r.outstanding || 0))}</td>
        </tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Flight List</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;margin:20px;color:#0f172a}
        h1{font-size:18px;margin:0 0 4px}
        .sub{font-size:12px;color:#475569;margin-bottom:12px}
        table{width:100%;border-collapse:collapse;font-size:11px}
        th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}
        thead{display:table-header-group} th{background:#f1f5f9}
        @page{size:A4 landscape;margin:12mm}
      </style></head><body>
      <h1>${escapeHtml("Shukran Air International — Flight List")}</h1>
      <div class="sub">${escapeHtml(new Date().toLocaleString())} · ${rows.length} flight(s) shown · Filters applied: ${activeFilterCount}</div>
      <table><thead><tr><th>Reference</th><th>Airline</th><th>Flight</th><th>Route</th><th>Departure</th><th>Segment</th><th>Pax</th><th>Status</th><th>Outstanding</th></tr></thead>
      <tbody>${bodyRows || '<tr><td colspan="9">No flights match the current filters.</td></tr>'}</tbody></table>
      </body></html>`;
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    if (!doc) {
      iframe.remove();
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 60_000);
    }, 400);
  }

  const calendarDays = useMemo(() => {
    const cells: string[] = [];
    if (calView === "day") return [calAnchor];
    if (calView === "week") {
      const start = addDaysToDateStr(calAnchor, -(weekdayMon(calAnchor) - 1));
      for (let i = 0; i < 7; i += 1) cells.push(addDaysToDateStr(start, i));
      return cells;
    }
    const first = `${calAnchor.slice(0, 7)}-01`;
    const start = addDaysToDateStr(first, -(weekdayMon(first) - 1));
    for (let i = 0; i < 42; i += 1) cells.push(addDaysToDateStr(start, i));
    return cells;
  }, [calAnchor, calView]);

  function shiftCalendar(direction: 1 | -1) {
    if (calView === "day") setCalAnchor((d) => addDaysToDateStr(d, direction));
    else if (calView === "week") setCalAnchor((d) => addDaysToDateStr(d, direction * 7));
    else {
      const d = new Date(`${calAnchor.slice(0, 7)}-01T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + direction);
      setCalAnchor(d.toISOString().slice(0, 10));
    }
  }

  const calendarByDay = useMemo(() => {
    const map = new Map<string, FlightRow[]>();
    for (const r of calendarRows) {
      const key = dhakaDate(r.departureAt);
      if (!key) continue;
      const list = map.get(key) || [];
      list.push(r);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => new Date(String(a.departureAt || 0)).getTime() - new Date(String(b.departureAt || 0)).getTime());
    }
    return map;
  }, [calendarRows]);

  return (
    <div className="gp-desk">
      <div className="no-print space-y-3">
        {/* Hero */}
        <section
          className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-4 py-4 text-white shadow-[0_16px_40px_rgba(11,17,32,0.28)] sm:px-5"
          style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 48%, #0B2B45 100%)" }}
        >
          <div
            className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-40 blur-3xl"
            style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }}
          />
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[0.7rem] font-bold uppercase tracking-[0.18em] text-[#38BDF8]">
                SHUKRAN AIR INTERNATIONAL · FLIGHT OPERATIONS
              </p>
              <h1 className="mt-1 flex items-center gap-2 text-xl font-extrabold tracking-tight !text-white sm:text-2xl">
                <Plane className="h-5 w-5 text-[#38BDF8]" /> Flight Operations
              </h1>
              <p className="mt-1 max-w-2xl text-xs font-medium text-[#CBD5E1] sm:text-sm">
                Automated passenger flight sheets, scheduled departures, manifests, and live due ledgers in one smart workspace.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-[#E2E8F0]">
                <Plane className="h-3.5 w-3.5 text-[#38BDF8]" />{" "}
                {view === "sheet" && sheetSummary ? `${sheetSummary.totalRows} Sheet Rows` : `${kpis.totalFlights} Flights`}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-[#E2E8F0]">
                <Users className="h-3.5 w-3.5 text-[#34D399]" />{" "}
                {view === "sheet" && sheetSummary ? `${sheetSummary.distinctPassengers} Pax` : `${kpis.assignedPassengers} Assigned`}
              </span>
              {canManage ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0EA5E9] px-3 py-2 text-xs font-extrabold text-[#04121F] shadow-[0_6px_18px_rgba(14,165,233,0.35)] transition hover:bg-[#38BDF8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                  onClick={() => {
                    setFormRow(null);
                    setFormOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" /> Add Flight
                </button>
              ) : null}
              <button
                type="button"
                className={`gp-btn gp-btn-ghost ${view === "calendar" ? "!border-[#38BDF8] !text-[#38BDF8]" : ""}`}
                onClick={() => setView(view === "calendar" ? "table" : "calendar")}
              >
                <CalendarDays className="h-4 w-4" /> Flight Calendar
              </button>
              <a className="gp-btn gp-btn-ghost" href={`/api/travel/flights/export?${queryString({ report: "flights" })}`}>
                <Download className="h-4 w-4" /> Export CSV
              </a>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={printList}>
                <Printer className="h-4 w-4" /> Print / PDF
              </button>
            </div>
          </div>
        </section>

        {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

        {/* KPI cards (4 compact cards for manual views; sheet view renders its own 4 live sheet KPI cards) */}
        {view !== "sheet" ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {kpiCards.map((k) => {
              const Icon = k.icon;
              return (
                <div
                  key={k.key}
                  className="relative overflow-hidden rounded-xl border bg-white p-3.5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                  style={{
                    borderColor: k.active ? k.accent : k.border,
                    boxShadow: k.active ? `0 0 0 2px ${k.accent}33` : undefined,
                  }}
                >
                  <div className="pointer-events-none absolute inset-y-0 left-0 w-1" style={{ backgroundColor: k.accent }} />
                  <button
                    type="button"
                    onClick={k.onClick}
                    aria-pressed={k.active}
                    className="flex w-full items-start justify-between gap-2 text-left focus-visible:outline-none"
                  >
                    <div className="min-w-0">
                      <p className="text-[0.66rem] font-extrabold uppercase tracking-wider" style={{ color: k.accent }}>
                        {k.label}
                      </p>
                      <p className="gp-money mt-1 truncate text-lg font-extrabold text-[#0F172A]">{k.value}</p>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-[#64748B]">{k.hint}</p>
                    </div>
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                      style={{ backgroundColor: k.soft, borderColor: k.border }}
                    >
                      <Icon className="h-4 w-4" style={{ color: k.accent }} />
                    </span>
                  </button>
                  <div className="mt-2 flex items-center gap-1.5 border-t border-[#F1F5F9] pt-2">
                    <button
                      type="button"
                      onClick={k.onChipClick}
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                        k.chipActive ? "bg-[#0F172A] text-white" : "bg-[#F8FAFC] text-[#475569] hover:bg-[#E2E8F0]"
                      }`}
                    >
                      {k.chipLabel}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* Smart Compact Control & View Bar */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-bold">
              {(["sheet", "table", "cards", "calendar"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={`rounded-md px-3 py-1.5 transition ${
                    view === v ? "bg-[#0B1120] text-white shadow-sm" : "text-[#475569] hover:bg-white"
                  }`}
                >
                  {v === "sheet" ? "Flight Sheet (Auto)" : v === "table" ? "Flights Table" : v === "cards" ? "Cards" : "Calendar"}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {view !== "sheet" ? (
                <button
                  type="button"
                  onClick={() => setShowMoreFilters((s) => !s)}
                  className={`gp-btn h-8 px-2.5 text-xs ${showMoreFilters ? "gp-btn-primary" : "gp-btn-ghost"}`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  More Filters
                  {activeFilterCount > 0 ? (
                    <span className="rounded-full bg-[#0EA5E9] px-1.5 py-0.2 text-[10px] font-extrabold text-white">
                      {activeFilterCount}
                    </span>
                  ) : null}
                </button>
              ) : null}
              <button
                type="button"
                className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs"
                onClick={() => setFilter({ sortDir: filters.sortDir === "asc" ? "desc" : "asc" })}
              >
                {filters.sortDir === "asc" ? "↑ Oldest" : "↓ Latest"}
              </button>
              {activeFilterCount > 0 ? (
                <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={clearFilters}>
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[230px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                className="gp-input gp-input-icon-left h-9 text-xs"
                value={filters.q}
                onChange={(e) => setFilter({ q: e.target.value })}
                placeholder="Search flight no, airline, PNR, ticket, passenger, passport, PAX, airport..."
                aria-label="Search flights"
              />
            </div>
            <input
              type="date"
              className="gp-input h-9 w-[142px] text-xs"
              value={filters.from}
              onChange={(e) => setFilter({ from: e.target.value })}
              aria-label="From date"
              title="From date"
            />
            <input
              type="date"
              className="gp-input h-9 w-[142px] text-xs"
              value={filters.to}
              onChange={(e) => setFilter({ to: e.target.value })}
              aria-label="To date"
              title="To date"
            />
            {view !== "sheet" ? (
              <select
                className="gp-input h-9 w-[160px] text-xs"
                value={filters.scope}
                onChange={(e) => setFilter({ scope: e.target.value })}
                aria-label="Date scope"
              >
                <option value="">All Flights</option>
                <option value="today">Today&apos;s Flights</option>
                <option value="tomorrow">Tomorrow&apos;s Flights</option>
                <option value="upcoming">Upcoming Flights</option>
                <option value="next7">Next 7 Days</option>
                <option value="next30">Next 30 Days</option>
                <option value="assigned">Assigned Passengers</option>
              </select>
            ) : null}
          </div>

          {view !== "sheet" && showMoreFilters ? (
            <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-[#F1F5F9] pt-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <select className="gp-input h-9 text-xs" value={filters.segmentType} onChange={(e) => setFilter({ segmentType: e.target.value })} aria-label="Segment type">
                <option value="">Departure + Return</option>
                <option value="outbound">Departure Flights</option>
                <option value="return">Return Flights</option>
              </select>
              <select className="gp-input h-9 text-xs" value={filters.airlineVendorId} onChange={(e) => setFilter({ airlineVendorId: e.target.value })} aria-label="Airline">
                <option value="">All Airlines</option>
                {airlineOptions.map((v) => (
                  <option key={v._id} value={v._id}>{v.name}</option>
                ))}
              </select>
              <select className="gp-input h-9 text-xs" value={filters.destinationCountry} onChange={(e) => setFilter({ destinationCountry: e.target.value })} aria-label="Destination country">
                <option value="">All Destination Countries</option>
                {FLIGHT_AIRPORT_COUNTRIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select className="gp-input h-9 text-xs" value={filters.departureAirport} onChange={(e) => setFilter({ departureAirport: e.target.value })} aria-label="Departure airport">
                <option value="">All Departure Airports</option>
                {FLIGHT_AIRPORTS.map((a) => (
                  <option key={a.code} value={a.code}>{a.code} — {a.city}</option>
                ))}
              </select>
              <select className="gp-input h-9 text-xs" value={filters.arrivalAirport} onChange={(e) => setFilter({ arrivalAirport: e.target.value })} aria-label="Arrival airport">
                <option value="">All Arrival Airports</option>
                {FLIGHT_AIRPORTS.map((a) => (
                  <option key={a.code} value={a.code}>{a.code} — {a.city}</option>
                ))}
              </select>
              <select className="gp-input h-9 text-xs" value={filters.serviceType} onChange={(e) => setFilter({ serviceType: e.target.value })} aria-label="Service type">
                <option value="">All Service Types</option>
                {FLIGHT_SERVICE_TYPES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
              <select className="gp-input h-9 text-xs" value={filters.group} onChange={(e) => setFilter({ group: e.target.value })} aria-label="Group">
                <option value="">All Umrah / Hajj Groups</option>
                {umrahGroups.map((g) => (
                  <option key={`umrah:${g.id}`} value={`umrah:${g.id}`}>Umrah · {g.label}</option>
                ))}
                {hajjSeasons.map((g) => (
                  <option key={`hajj:${g.id}`} value={`hajj:${g.id}`}>Hajj · {g.label}</option>
                ))}
              </select>
              <select className="gp-input h-9 text-xs" value={filters.ticketVendorId} onChange={(e) => setFilter({ ticketVendorId: e.target.value })} aria-label="Ticket vendor">
                <option value="">All Ticket Vendors</option>
                {vendors.map((v) => (
                  <option key={v._id} value={v._id}>{v.name}</option>
                ))}
              </select>
              <select className="gp-input h-9 text-xs" value={filters.status} onChange={(e) => setFilter({ status: e.target.value })} aria-label="Flight status">
                <option value="">All Flight Statuses</option>
                {FLIGHT_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
              <select className="gp-input h-9 text-xs" value={filters.payment} onChange={(e) => setFilter({ payment: e.target.value })} aria-label="Payment status">
                <option value="">All Payment Statuses</option>
                <option value="paid">Fully Paid</option>
                <option value="partial">Partial Payment</option>
                <option value="unpaid">Unpaid</option>
                <option value="outstanding">Payment Outstanding</option>
                <option value="none">No Linked Invoice</option>
              </select>
              <select className="gp-input h-9 text-xs" value={filters.docs} onChange={(e) => setFilter({ docs: e.target.value })} aria-label="Document readiness">
                <option value="">All Document States</option>
                <option value="pending">Documents Pending</option>
                <option value="ready">Documents Ready</option>
              </select>
              <select className="gp-input h-9 text-xs" value={filters.sortBy} onChange={(e) => setFilter({ sortBy: e.target.value })} aria-label="Sort by">
                <option value="departure">Sort: Departure</option>
                <option value="pax">Sort: Passenger Count</option>
                <option value="outstanding">Sort: Outstanding</option>
                <option value="updated">Sort: Last Updated</option>
                <option value="flight">Sort: Flight Number</option>
              </select>
            </div>
          ) : null}
        </div>

        {/* Content */}
        {view === "sheet" ? (
          <FlightSheetPanel
            q={appliedQ}
            from={filters.from}
            to={filters.to}
            sortDir={filters.sortDir}
            version={version}
            onSummaryChange={setSheetSummary}
            onPaidRefresh={(msg) => {
              setBanner({ tone: "success", message: msg });
              setVersion((v) => v + 1);
            }}
          />
        ) : view === "calendar" ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button type="button" className="gp-btn gp-btn-ghost" onClick={() => shiftCalendar(-1)} aria-label="Previous period">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setCalAnchor(dhakaDate(new Date().toISOString()))}>
                  Today
                </button>
                <button type="button" className="gp-btn gp-btn-ghost" onClick={() => shiftCalendar(1)} aria-label="Next period">
                  <ChevronRight className="h-4 w-4" />
                </button>
                <h2 className="ml-1 text-sm font-extrabold text-[#0F172A]">
                  {calView === "month" ? monthLabel(calAnchor) : calView === "week" ? "Week" : "Day"} · {calAnchor}
                </h2>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-bold">
                {(["month", "week", "day"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setCalView(v)}
                    className={`rounded-md px-2.5 py-1 capitalize transition ${calView === v ? "bg-[#0B1120] text-white" : "text-[#475569] hover:bg-white"}`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            {(() => {
              const dayCell = (day: string, tall: boolean) => {
                const dayFlights = calendarByDay.get(day) || [];
                const isToday = day === dhakaDate(new Date().toISOString());
                const inCurrentMonth = calView !== "month" || day.slice(0, 7) === calAnchor.slice(0, 7);
                return (
                  <div
                    key={day}
                    className={`min-h-[${tall ? "140px" : "92px"}] rounded-lg border p-1.5 ${
                      inCurrentMonth ? "border-[#E2E8F0] bg-white" : "border-[#F1F5F9] bg-[#F8FAFC]/60"
                    } ${isToday ? "ring-2 ring-[#0EA5E9]" : ""}`}
                  >
                    <div className="mb-1 flex items-center justify-between">
                      <span className={`text-[11px] font-extrabold ${inCurrentMonth ? "text-[#0F172A]" : "text-[#94A3B8]"}`}>
                        {day.slice(8)}
                      </span>
                      {dayFlights.length > 0 ? (
                        <span className="rounded bg-[#F0F9FF] px-1 text-[10px] font-bold text-[#0284C7]">{dayFlights.length}</span>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      {dayFlights.slice(0, tall ? 20 : 3).map((f) => (
                        <button
                          key={f._id}
                          type="button"
                          onClick={() => openDetail(f)}
                          className={`block w-full truncate rounded border px-1.5 py-1 text-left text-[10px] font-bold transition hover:brightness-95 ${
                            f.segmentType === "return"
                              ? "border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]"
                              : "border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]"
                          }`}
                          title={`${f.airlineName || ""} ${f.flightNumber || ""} · ${f.departureAirport} → ${f.arrivalAirport} · ${f.status}`}
                        >
                          <span className="font-mono">{String(f.departureLocal || "").slice(11, 16) || "--:--"}</span>{" "}
                          {f.flightNumber || f.flightReference} · {f.departureAirport}→{f.arrivalAirport}
                          <div className="mt-0.5 text-[9px] font-semibold opacity-80">
                            {f.totalPax ?? 0} pax · {String(f.status || "").toUpperCase()}
                          </div>
                        </button>
                      ))}
                      {!tall && dayFlights.length > 3 ? (
                        <button
                          type="button"
                          className="text-[10px] font-bold text-[#0284C7]"
                          onClick={() => {
                            setCalAnchor(day);
                            setCalView("day");
                          }}
                        >
                          +{dayFlights.length - 3} more
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              };

              if (calView === "day") {
                return <div className="grid gap-2">{dayCell(calAnchor, true)}</div>;
              }              return (
                <div>
                  <div className="mb-1 grid grid-cols-7 gap-1.5 text-center text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                      <span key={d}>{d}</span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {calendarDays.map((d) => dayCell(d, calView === "week"))}
                  </div>
                </div>
              );
            })()}
            <p className="mt-2 text-[11px] text-[#64748B]">
              Showing up to 50 flights matching the active filters. Click any flight to open its details.
            </p>
          </div>
        ) : loading ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
            <TableSkeleton rows={5} cols={8} />
          </div>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10">
            <EmptyState title="No flights found" message="Adjust the filters or add your first flight." />
            {canManage ? (
              <div className="mt-3 flex justify-center">
                <button
                  type="button"
                  className="gp-btn gp-btn-primary"
                  onClick={() => {
                    setFormRow(null);
                    setFormOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" /> Add Flight
                </button>
              </div>
            ) : null}
          </div>
        ) : view === "cards" ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((r) => (
              <button
                key={r._id}
                type="button"
                onClick={() => openDetail(r)}
                className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-[#0EA5E9] hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-extrabold text-[#0F172A]">{r.airlineName || "Airline"}</p>
                    <p className="font-mono text-lg font-extrabold text-[#0284C7]">{r.flightNumber || "—"}</p>
                    <p className="font-mono text-[10px] text-[#94A3B8]">{r.flightReference}</p>
                  </div>
                  <FlightStatusBadge status={r.status} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <RouteChip from={r.departureAirport} to={r.arrivalAirport} />
                  <SegmentBadge segmentType={r.segmentType} />
                  <ServiceBadge serviceType={r.serviceType || "other"} />
                </div>
                <div className="mt-2 space-y-1 text-[11px] text-[#475569]">
                  <p>Dep: {fmtLocalSchedule(r.departureLocal, r.departureTimezone)}</p>
                  <p>Arr: {fmtLocalSchedule(r.arrivalLocal, r.arrivalTimezone)}</p>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-[#F1F5F9] pt-2 text-[11px] font-bold">
                  <span className="text-[#0F172A]">{r.totalPax ?? 0} pax</span>
                  <span className={Number(r.outstanding || 0) > 0 ? "text-rose-700" : "text-[#64748B]"}>
                    {moneyTk(r.outstanding || 0)}
                  </span>
                  <PaymentBadge status={r.paymentStatus || "none"} />
                  {Number(r.docPendingCount || 0) > 0 ? (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <AlertTriangle className="h-3 w-3" /> {r.docPendingCount} doc pending
                    </span>
                  ) : null}
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="gp-table-wrap overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
            <table className="gp-table">
              <thead>
                <tr>
                  <th>Flight</th>
                  <th>Route</th>
                  <th>Departure</th>
                  <th>Arrival</th>
                  <th>Journey</th>
                  <th>Service</th>
                  <th>Group</th>
                  <th className="text-right">Pax</th>
                  <th className="text-right">Seats</th>
                  <th>Documents</th>
                  <th className="text-right">Outstanding</th>
                  <th>Status</th>
                  <th className="no-print">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {                  return (
                    <tr key={r._id} className="transition-colors hover:bg-[#F8FAFC]">
                      <td>
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[#0F172A]">{r.airlineName || "Airline"}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#0284C7]">{r.flightNumber || "—"}</span>
                          <span className="font-mono text-[10px] text-[#94A3B8]">{r.flightReference}</span>
                        </div>
                      </td>
                      <td>
                        <RouteChip from={r.departureAirport} to={r.arrivalAirport} />
                        <div className="mt-1 text-[10px] text-[#64748B]">{r.arrivalCountry || ""}</div>
                      </td>
                      <td className="text-xs">
                        <div className="font-semibold text-[#0F172A]">{fmtDateTime(r.departureAt)}</div>
                        <div className="text-[10px] text-[#64748B]">{r.departureTimezone || ""}</div>
                      </td>
                      <td className="text-xs">
                        <div className="font-semibold text-[#0F172A]">{fmtDateTime(r.arrivalAt)}</div>
                        <div className="text-[10px] text-[#64748B]">{r.arrivalTimezone || ""}</div>
                      </td>
                      <td>
                        <SegmentBadge segmentType={r.segmentType} />
                      </td>
                      <td>
                        <ServiceBadge serviceType={r.serviceType || "other"} />
                      </td>
                      <td className="max-w-[150px] truncate text-xs text-[#475569]" title={typeof r.umrahGroupId === "object" && r.umrahGroupId ? r.umrahGroupId.groupName : typeof r.hajjSeasonId === "object" && r.hajjSeasonId ? r.hajjSeasonId.title : ""}>
                        {typeof r.umrahGroupId === "object" && r.umrahGroupId
                          ? r.umrahGroupId.groupName || r.umrahGroupId.groupCode
                          : typeof r.hajjSeasonId === "object" && r.hajjSeasonId
                            ? r.hajjSeasonId.title || r.hajjSeasonId.seasonCode
                            : "—"}
                      </td>
                      <td className="gp-money text-right tabular-nums">{r.totalPax ?? 0}</td>
                      <td className="text-right text-xs">
                        {r.seatCapacity === null || r.seatCapacity === undefined ? (
                          <span className="text-[#94A3B8]">Not Set</span>
                        ) : (
                          <span className={Number(r.availableSeats || 0) === 0 ? "font-bold text-rose-700" : "font-semibold"}>
                            {r.seatsUsed ?? 0}/{r.seatCapacity} · {r.availableSeats ?? 0} free
                          </span>
                        )}
                      </td>
                      <td>
                        {Number(r.docPendingCount || 0) > 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            <AlertTriangle className="h-3 w-3" /> {r.docPendingCount} pending
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Ready
                          </span>
                        )}
                      </td>
                      <td className="text-right text-xs">
                        <span className={Number(r.outstanding || 0) > 0 ? "font-bold text-rose-700" : "text-[#64748B]"}>
                          {moneyTk(r.outstanding || 0)}
                        </span>
                        <div className="mt-0.5">
                          <PaymentBadge status={r.paymentStatus || "none"} />
                        </div>
                      </td>
                      <td>
                        <FlightStatusBadge status={r.status} />
                      </td>
                      <td className="no-print">
                        <div className="flex flex-wrap items-center gap-1">
                          <button type="button" className="gp-btn gp-btn-ghost" title="View flight" onClick={() => openDetail(r)}>
                            <CalendarRange className="h-3.5 w-3.5" />
                          </button>
                          {canManage ? (
                            <>
                              <button
                                type="button"
                                className="gp-btn gp-btn-ghost"
                                title="Assign passengers"
                                onClick={() => openAssign(r, [])}
                              >
                                <UserPlus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                className="gp-btn gp-btn-ghost"
                                title="Edit flight"
                                onClick={() => {
                                  setFormRow(r);
                                  setFormOpen(true);
                                }}
                              >
                                <Plane className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {view !== "calendar" && !loading && total > 0 ? (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs">
            <span className="text-[#64748B]">
              Showing {rows.length} of {total} flight(s) · page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-1">
              <button type="button" className="gp-btn gp-btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <FlightFormModal
        open={formOpen}
        initial={formRow}
        vendors={vendors}
        umrahGroups={umrahGroups}
        hajjSeasons={hajjSeasons}
        onClose={() => setFormOpen(false)}
        onSaved={(message) => {
          setFormOpen(false);
          refresh(message);
        }}
      />

      <FlightAssignModal
        open={assignOpen}
        flight={assignFlight}
        alreadyIds={assignAlready}
        seatsUsed={Number(assignFlight?.seatsUsed || 0)}
        umrahGroups={umrahGroups}
        hajjSeasons={hajjSeasons}
        onClose={() => setAssignOpen(false)}
        onDone={(message) => {
          setAssignOpen(false);
          refresh(message);
        }}
      />

      <FlightDetailModal
        open={detailOpen}
        flightId={detailId}
        version={version}
        onClose={() => setDetailOpen(false)}
        onChanged={(message) => refresh(message)}
        onEdit={(row) => {
          setDetailOpen(false);
          setFormRow(row);
          setFormOpen(true);
        }}
        onAssign={(row, already) => {
          setDetailOpen(false);
          openAssign(row, already);
        }}
      />
    </div>
  );
}
