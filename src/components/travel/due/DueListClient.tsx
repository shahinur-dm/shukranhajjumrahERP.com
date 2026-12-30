"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  HeartPulse,
  IdCard,
  Info,
  Layers,
  Landmark,
  Mail,
  MessageCircle,
  Plane,
  Printer,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Ticket,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, TableSkeleton } from "@/components/ui";
import { PaymentAccountFields } from "@/components/travel/PaymentAccountFields";
import { fmtDate, newIdempotencyKey } from "@/components/travel/TravelUI";
import { BRAND, DUAL_LOGO_PRINT_HTML } from "@/lib/brand";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { DUE_CATEGORIES, type DueCategoryKey } from "@/lib/travel/due-categories";
import type { DueKpis, DueRow } from "@/lib/travel/due-list";

type ApiPayload = {
  data: DueRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  kpis: DueKpis;
  filteredSummary: { rowCount: number; debtorCount: number; outstanding: number };
  groups: {
    agent?: Array<{
      key: string;
      label: string;
      code: string;
      invoiceCount: number;
      debtorCount: number;
      totalBilled: number;
      totalPaid: number;
      outstanding: number;
      rows: DueRow[];
    }>;
    service?: Array<{
      key: string;
      label: string;
      invoiceCount: number;
      debtorCount: number;
      totalBilled: number;
      totalPaid: number;
      outstanding: number;
      rows: DueRow[];
    }>;
  };
  reconciliation: {
    openInvoiceCount: number;
    openInvoiceOutstanding: number;
    hajjUnbilledCount: number;
    hajjUnbilledAmount: number;
    standaloneTicketDueCount?: number;
    standaloneTicketDueAmount?: number;
    asOf: string;
    businessDate: string;
    source: string;
  };
  options: {
    agents: Array<{ id: string; name: string; code: string }>;
    seasons: Array<{ id: string; label: string }>;
    groups: Array<{ id: string; label: string }>;
    categories: Array<{ key: string; label: string }>;
    aging: Array<{ key: string; label: string }>;
  };
  canRecordPayment: boolean;
};

const CATEGORY_ICONS: Record<string, typeof Wallet> = {
  visa_processing: IdCard,
  ticket: Ticket,
  hajj: Landmark,
  umrah: Compass,
  medical: HeartPulse,
  visit_visa: Globe,
  others: Layers,
};

const AVATAR_TONES = [
  "bg-emerald-600",
  "bg-sky-600",
  "bg-indigo-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-teal-600",
  "bg-violet-600",
];

function avatarTone(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function initialsOf(name: string) {
  const parts = String(name || "P").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
}

function money(value: unknown): string {
  const n = Number(value) || 0;
  return `৳${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function bdtLabel(value: unknown): string {
  const n = Number(value) || 0;
  return `BDT ${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function printHtml(html: string) {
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

function dueTableHtml(rows: DueRow[], title: string, subtitle: string) {
  const body = rows
    .map(
      (r) => `<tr>
      <td>${escapeHtml(r.invoiceNo)}</td>
      <td>${escapeHtml(r.categoryLabel)}</td>
      <td>${escapeHtml(r.debtorType === "agent" ? "Agent" : "Direct")}</td>
      <td>${escapeHtml(r.debtorName)}</td>
      <td>${escapeHtml(r.passengerName)}</td>
      <td>${escapeHtml(r.paxCode)}</td>
      <td>${escapeHtml(r.groupName)}</td>
      <td style="text-align:right">${escapeHtml(money(r.totalAmount))}</td>
      <td style="text-align:right">${escapeHtml(money(r.paidAmount))}</td>
      <td style="text-align:right;color:#be123c;font-weight:700">${escapeHtml(money(r.outstandingAmount))}</td>
      <td>${escapeHtml(r.dueDate ? fmtDate(r.dueDate) : "—")}</td>
      <td>${r.daysOverdue !== null && r.daysOverdue > 0 ? `${r.daysOverdue}d` : escapeHtml(r.agingLabel)}</td>
      <td>${escapeHtml(r.nextDepartureAt ? fmtDate(r.nextDepartureAt) : "—")}</td>
      <td>${escapeHtml(r.paymentStatus)}</td>
    </tr>`,
    )
    .join("");
  const totals = rows.reduce(
    (acc, r) => {
      acc.billed += r.totalAmount;
      acc.paid += r.paidAmount;
      acc.out += r.outstandingAmount;
      return acc;
    },
    { billed: 0, paid: 0, out: 0 },
  );
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>
      body{font-family:Arial,Helvetica,sans-serif;margin:18px;color:#0f172a}
      .head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0b1120;padding-bottom:10px;margin-bottom:10px}
      .head img{height:52px}
      h1{font-size:17px;margin:0}
      .sub{font-size:11px;color:#475569;margin:0 0 10px}
      table{width:100%;border-collapse:collapse;font-size:10px}
      th,td{border:1px solid #cbd5e1;padding:3px 5px;text-align:left}
      thead{display:table-header-group} th{background:#f1f5f9}
      tr{page-break-inside:avoid}
      .totals{margin-top:8px;font-size:12px;font-weight:700;text-align:right}
      @page{size:A4 landscape;margin:10mm}
    </style></head><body>
    <div class="head">${DUAL_LOGO_PRINT_HTML}<div style="text-align:right"><strong>${escapeHtml(BRAND.company)}</strong><br/><span>${escapeHtml(BRAND.documentTagline)}</span></div></div>
    <h1>${escapeHtml(title)}</h1>
    <p class="sub">${escapeHtml(subtitle)} · Printed ${escapeHtml(new Date().toLocaleString())}</p>
    <table><thead><tr><th>Ref / Inv</th><th>Category</th><th>Type</th><th>Debtor</th><th>Passenger</th><th>PAX</th><th>Group / Route</th><th>Billed</th><th>Received</th><th>Outstanding</th><th>Due</th><th>Aging</th><th>Departure</th><th>Status</th></tr></thead>
    <tbody>${body || '<tr><td colspan="14">No outstanding records.</td></tr>'}</tbody></table>
    <p class="totals">Billed ${escapeHtml(money(totals.billed))} · Received ${escapeHtml(money(totals.paid))} · Outstanding ${escapeHtml(money(totals.out))}</p>
    </body></html>`;
}

function rowIsUrgent(r: DueRow) {
  return r.daysToDeparture !== null && r.daysToDeparture >= 0 && r.daysToDeparture <= 7;
}

function DueRowsTable({
  data,
  onDetail,
  onPayment,
  canRecordPayment,
}: {
  data: DueRow[];
  onDetail: (row: DueRow) => void;
  onPayment: (row: DueRow) => void;
  canRecordPayment: boolean;
}) {
  const visibleTotals = useMemo(
    () =>
      data.reduce(
        (acc, r) => {
          acc.billed += r.totalAmount;
          acc.paid += r.paidAmount;
          acc.outstanding += r.outstandingAmount;
          return acc;
        },
        { billed: 0, paid: 0, outstanding: 0 },
      ),
    [data],
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto lg:overflow-x-visible">
        <table className="w-full lg:table-fixed text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              <th className="w-[24%] px-3 py-2.5 text-left">Party / Passenger &amp; Code</th>
              <th className="w-[8%] px-2 py-2.5 text-left">Type</th>
              <th className="w-[20%] px-2 py-2.5 text-left">Service / Ref &amp; Route</th>
              <th className="w-[12%] px-2 py-2.5 text-left">Travel / Schedule</th>
              <th className="w-[9%] px-2 py-2.5 text-right">Billed</th>
              <th className="w-[8%] px-2 py-2.5 text-right">Received</th>
              <th className="w-[10%] px-2 py-2.5 text-right text-rose-600">Outstanding</th>
              <th className="w-[9%] px-3 py-2.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-xs text-slate-500">
                  No outstanding receivables match the current filters.
                </td>
              </tr>
            ) : (
              data.map((r) => {
                const urgent = rowIsUrgent(r);
                const isTicket = r.entrySource === "air_ticket";
                const waHref = buildWhatsAppUrl(
                  r.mobile,
                  `Assalamu Alaikum ${r.debtorName}, friendly reminder from Shukran Air International ERP: ${r.purposeName} (${r.invoiceNo}) has an outstanding balance of ${money(r.outstandingAmount)}.${r.nextDepartureAt ? ` Scheduled travel: ${fmtDate(r.nextDepartureAt)}.` : ""}`,
                );

                return (
                  <tr
                    key={r.invoiceId}
                    className={
                      urgent
                        ? "bg-rose-50/40 transition-colors hover:bg-rose-50/80"
                        : "transition-colors hover:bg-slate-50/80"
                    }
                  >
                    {/* 1. Party / Passenger & Code with Colored Initials Circle */}
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white shadow-xs ${avatarTone(r.debtorName)}`}
                        >
                          {initialsOf(r.debtorName)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => onDetail(r)}
                              className="truncate text-left text-[13px] font-extrabold text-slate-900 hover:text-sky-700 cursor-pointer"
                              title={r.debtorName}
                            >
                              {r.debtorName}
                            </button>
                            <Link
                              href={
                                r.debtorType === "agent" && r.agentId
                                  ? `/travel/agents/${r.agentId}`
                                  : r.passengerId
                                    ? `/travel/passengers/${r.passengerId}`
                                    : "/travel/due-list"
                              }
                              className="shrink-0 text-[10px] font-bold text-sky-600 hover:underline"
                              title="Open ledger"
                            >
                              Ledger
                            </Link>
                          </div>
                          <p className="truncate text-[10.5px] font-medium text-slate-500">
                            ID: {r.debtorCode || r.paxCode || r.passportNumber || "N/A"}
                            {r.mobile ? ` · ${r.mobile}` : ""}
                            {r.debtorType === "agent" && r.passengerName ? ` · Pax: ${r.passengerName}` : ""}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* 2. Type */}
                    <td className="px-2 py-2.5">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                          r.debtorType === "agent"
                            ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                            : "bg-sky-50 text-sky-700 border border-sky-200"
                        }`}
                      >
                        {r.debtorType === "agent" ? "Agent" : "Passenger"}
                      </span>
                    </td>

                    {/* 3. Service / Ref & Route */}
                    <td className="px-2 py-2.5 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-bold text-slate-800">{r.purposeName || r.categoryLabel}</span>
                        {isTicket ? (
                          <Link
                            href={`/travel/air-tickets?q=${encodeURIComponent(r.pnrNumber || r.invoiceNo)}`}
                            className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold text-sky-800 hover:bg-sky-200"
                          >
                            {r.invoiceNo}
                          </Link>
                        ) : (
                          <Link
                            href={`/travel/invoices/${r.invoiceId}`}
                            className="shrink-0 font-mono text-[10.5px] font-bold text-sky-700 hover:underline"
                          >
                            {r.invoiceNo}
                          </Link>
                        )}
                      </div>
                      <p className="truncate text-[10.5px] text-slate-500" title={r.groupName || r.purposeName}>
                        {r.groupName || `${r.categoryLabel} · ${r.agingLabel}`}
                      </p>
                    </td>

                    {/* 4. Travel / Schedule */}
                    <td className="px-2 py-2.5">
                      {r.nextDepartureAt ? (
                        urgent ? (
                          <div className="inline-flex flex-col rounded-lg bg-rose-600 px-2 py-1 text-white shadow-xs">
                            <span className="text-[10px] font-bold leading-tight">{fmtDate(r.nextDepartureAt)}</span>
                            <span className="text-[9.5px] font-extrabold leading-tight">
                              {r.daysToDeparture === 0 ? "TODAY" : `In ${r.daysToDeparture} Day${r.daysToDeparture === 1 ? "" : "s"}`}
                            </span>
                          </div>
                        ) : (
                          <div>
                            <p className="font-bold text-slate-800 whitespace-nowrap">{fmtDate(r.nextDepartureAt)}</p>
                            <p className="text-[10px] text-slate-500">
                              {r.daysToDeparture !== null
                                ? r.daysToDeparture < 0
                                  ? "Departed"
                                  : `In ${r.daysToDeparture}d`
                                : ""}
                            </p>
                          </div>
                        )
                      ) : (
                        <div>
                          <p className="font-semibold text-slate-400">—</p>
                          <p className={`text-[10px] font-semibold ${r.overdue ? "text-rose-600" : "text-slate-400"}`}>
                            {r.daysOverdue !== null && r.daysOverdue > 0 ? `${r.daysOverdue}d overdue` : r.agingLabel}
                          </p>
                        </div>
                      )}
                    </td>

                    {/* 5. Billed */}
                    <td className="gp-money px-2 py-2.5 text-right font-semibold text-slate-700 whitespace-nowrap">
                      {bdtLabel(r.totalAmount)}
                    </td>

                    {/* 6. Received */}
                    <td className="gp-money px-2 py-2.5 text-right font-semibold text-emerald-700 whitespace-nowrap">
                      {bdtLabel(r.paidAmount)}
                    </td>

                    {/* 7. Outstanding */}
                    <td className="gp-money px-2 py-2.5 text-right whitespace-nowrap">
                      <span className="text-[13px] font-extrabold text-rose-600">{bdtLabel(r.outstandingAmount)}</span>
                    </td>

                    {/* 8. Action */}
                    <td className="px-3 py-2.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {waHref ? (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            title="Send WhatsApp Reminder"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                        {canRecordPayment ? (
                          <button
                            type="button"
                            onClick={() => onPayment(r)}
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 text-[11px] font-bold text-sky-700 hover:bg-sky-100 cursor-pointer"
                            title="Receive Payment"
                          >
                            <Banknote className="h-3 w-3" /> Entry
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onDetail(r)}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-amber-100 text-amber-800 hover:bg-amber-200 cursor-pointer"
                          title="View Details"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {data.length > 0 ? (
            <tfoot>
              <tr className="border-t-2 border-sky-200 bg-[#EFF6FF] text-xs font-extrabold text-slate-900">
                <td colSpan={4} className="px-3 py-2.5">
                  TOTAL VISIBLE SUMMARY ({data.length} {data.length === 1 ? "ITEM" : "ITEMS"})
                </td>
                <td className="gp-money px-2 py-2.5 text-right text-slate-700 whitespace-nowrap">
                  {bdtLabel(visibleTotals.billed)}
                </td>
                <td className="gp-money px-2 py-2.5 text-right text-emerald-700 whitespace-nowrap">
                  {bdtLabel(visibleTotals.paid)}
                </td>
                <td className="gp-money px-2 py-2.5 text-right text-sm font-extrabold text-rose-600 whitespace-nowrap">
                  {bdtLabel(visibleTotals.outstanding)}
                </td>
                <td className="px-3 py-2.5" />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </div>
  );
}

export default function DueListClient() {
  const [rows, setRows] = useState<DueRow[]>([]);
  const [kpis, setKpis] = useState<DueKpis | null>(null);
  const [options, setOptions] = useState<ApiPayload["options"]>({ agents: [], seasons: [], groups: [], categories: [], aging: [] });
  const [pagination, setPagination] = useState({ page: 1, limit: 8, total: 0, totalPages: 1 });
  const [filteredSummary, setFilteredSummary] = useState({ rowCount: 0, debtorCount: 0, outstanding: 0 });
  const [groups, setGroups] = useState<ApiPayload["groups"]>({});
  const [reconciliation, setReconciliation] = useState<ApiPayload["reconciliation"] | null>(null);
  const [canRecordPayment, setCanRecordPayment] = useState(false);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [filters, setFilters] = useState({
    q: "",
    category: "",
    debtorType: "",
    agentId: "",
    seasonId: "",
    groupId: "",
    paymentStatus: "",
    aging: "",
    upcoming: "",
    overdueOnly: false,
    minDue: "",
    maxDue: "",
    sort: "due",
    page: 1,
  });
  const [appliedQ, setAppliedQ] = useState("");
  const [groupBy, setGroupBy] = useState<"individual" | "agent" | "service">("individual");
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [detailRow, setDetailRow] = useState<DueRow | null>(null);
  const [detail, setDetail] = useState<{
    invoice: Record<string, unknown>;
    payments: Array<Record<string, unknown>>;
    installments: Array<Record<string, unknown>>;
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [payRow, setPayRow] = useState<DueRow | null>(null);
  const [payForm, setPayForm] = useState({
    amount: "",
    method: "cash" as "cash" | "bank" | "bkash" | "nagad" | "rocket",
    bankAccountId: "",
    transactionRef: "",
    note: "",
    paymentDate: "",
  });
  const [payBusy, setPayBusy] = useState(false);
  const [payKey, setPayKey] = useState("");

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
      put("category", filters.category);
      put("debtorType", filters.debtorType);
      put("agentId", filters.agentId);
      put("seasonId", filters.seasonId);
      put("groupId", filters.groupId);
      put("paymentStatus", filters.paymentStatus);
      put("aging", filters.aging);
      put("upcoming", filters.upcoming);
      if (filters.overdueOnly) qs.set("overdueOnly", "1");
      put("minDue", filters.minDue);
      put("maxDue", filters.maxDue);
      put("sort", filters.sort);
      put("page", String(filters.page));
      put("limit", "8");
      put("groupBy", groupBy);
      for (const [k, v] of Object.entries(extra)) qs.set(k, v);
      return qs.toString();
    },
    [appliedQ, filters, groupBy],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/travel/due-list?${queryString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed to load dues");
      setRows(json.data || []);
      setKpis(json.kpis || null);
      setOptions(json.options || { agents: [], seasons: [], groups: [], categories: [], aging: [] });
      setPagination(json.pagination || { page: 1, limit: 8, total: 0, totalPages: 1 });
      setFilteredSummary(json.filteredSummary || { rowCount: 0, debtorCount: 0, outstanding: 0 });
      setGroups(json.groups || {});
      setReconciliation(json.reconciliation || null);
      setCanRecordPayment(Boolean(json.canRecordPayment));
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Load failed" });
    } finally {
      setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  function setFilter(patch: Partial<typeof filters>) {
    setFilters((prev) => ({ ...prev, ...patch, ...(patch.page ? {} : { page: 1 }) }));
  }

  function clearFilters() {
    setFilters({
      q: "",
      category: "",
      debtorType: "",
      agentId: "",
      seasonId: "",
      groupId: "",
      paymentStatus: "",
      aging: "",
      upcoming: "",
      overdueOnly: false,
      minDue: "",
      maxDue: "",
      sort: "due",
      page: 1,
    });
    setAppliedQ("");
    setGroupBy("individual");
  }

  const activeFilterCount = useMemo(
    () =>
      Object.entries(filters).filter(([k, v]) => k !== "sort" && k !== "page" && v !== "" && v !== false).length +
      (appliedQ ? 1 : 0),
    [filters, appliedQ],
  );

  async function fetchAllRows(): Promise<{ rows: DueRow[]; payload: ApiPayload | null }> {
    const res = await fetch(`/api/travel/due-list?${queryString({ all: "1", limit: "200", groupBy: "individual" })}`);
    const json = await res.json().catch(() => ({}));
    return { rows: json.data || [], payload: res.ok ? json : null };
  }

  async function printCurrent() {
    const { rows: all } = await fetchAllRows();
    printHtml(
      dueTableHtml(
        all,
        "Master Due List — Outstanding Receivables",
        `As of ${reconciliation?.businessDate || ""} · ${all.length} item(s) · Filtered outstanding ${money(all.reduce((s, r) => s + r.outstandingAmount, 0))}`,
      ),
    );
  }

  async function downloadPdf() {
    const { rows: all } = await fetchAllRows();
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
      doc.setFontSize(13);
      doc.text(`${BRAND.company} — Master Due List`, 10, 12);
      doc.setFontSize(9);
      doc.text(
        `As of ${reconciliation?.businessDate || ""} · ${all.length} item(s) · Outstanding ${money(all.reduce((s, r) => s + r.outstandingAmount, 0))}`,
        10,
        17,
      );
      autoTable(doc, {
        startY: 21,
        head: [["Ref / Inv", "Category", "Debtor", "Passenger", "Group / Route", "Billed", "Received", "Outstanding", "Due", "Aging", "Status"]],
        body: all.map((r) => [
          r.invoiceNo,
          r.categoryLabel,
          r.debtorName,
          r.passengerName,
          r.groupName,
          money(r.totalAmount),
          money(r.paidAmount),
          money(r.outstandingAmount),
          r.dueDate ? fmtDate(r.dueDate) : "",
          r.daysOverdue !== null && r.daysOverdue > 0 ? `${r.daysOverdue}d` : r.agingLabel,
          r.paymentStatus,
        ]),
        styles: { fontSize: 7, cellPadding: 1.4 },
        headStyles: { fillColor: [11, 17, 32], textColor: 255 },
        margin: { left: 7, right: 7 },
      });
      doc.save(`master-due-list-${reconciliation?.businessDate || "report"}.pdf`);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "PDF failed" });
    }
  }

  async function openDetail(row: DueRow) {
    setDetailRow(row);
    setDetail(null);
    setDetailLoading(true);
    try {
      if (row.entrySource === "air_ticket" && row.airTicketId) {
        const res = await fetch(`/api/travel/air-tickets/${row.airTicketId}`);
        const json = await res.json().catch(() => ({}));
        setDetail({
          invoice: json?.ticket || json?.data || {},
          payments: json?.payments || [],
          installments: [],
        });
      } else {
        const res = await fetch(`/api/travel/invoices/${row.invoiceId}`);
        const json = await res.json().catch(() => ({}));
        let installments: Array<Record<string, unknown>> = [];
        if (row.hajjRegistrationId) {
          const regRes = await fetch(`/api/travel/hajj/registrations/${row.hajjRegistrationId}`);
          const regJson = await regRes.json().catch(() => ({}));
          installments = regJson?.data?.registration?.installments || [];
        }
        setDetail({ invoice: json?.data || {}, payments: json?.data?.payments || [], installments });
      }
    } catch {
      setDetail({ invoice: {}, payments: [], installments: [] });
    } finally {
      setDetailLoading(false);
    }
  }

  function openPayment(row: DueRow) {
    setPayRow(row);
    setPayForm({
      amount: String(row.outstandingAmount),
      method: "cash",
      bankAccountId: "",
      transactionRef: "",
      note: "",
      paymentDate: new Date().toISOString().slice(0, 10),
    });
    setPayKey(newIdempotencyKey("duelist"));
  }

  async function submitPayment() {
    if (!payRow || payBusy) return;
    const amount = Number(payForm.amount || 0);
    if (!(amount > 0)) {
      setBanner({ tone: "error", message: "Enter a payment amount greater than zero." });
      return;
    }
    if (amount > payRow.outstandingAmount + 0.005) {
      setBanner({ tone: "error", message: "Payment cannot exceed the outstanding amount." });
      return;
    }
    setPayBusy(true);
    try {
      const isTicket = payRow.entrySource === "air_ticket" && payRow.airTicketId;
      const endpoint = isTicket
        ? `/api/travel/air-tickets/${payRow.airTicketId}/payments`
        : `/api/travel/invoices/${payRow.invoiceId}`;
      const payload = isTicket
        ? {
            side: "customer",
            amount,
            method: payForm.method,
            bankAccountId: payForm.method !== "cash" ? payForm.bankAccountId : undefined,
            transactionRef: payForm.transactionRef,
            txDate: payForm.paymentDate,
            note: payForm.note || "Customer payment received from Master Due List",
            idempotencyKey: payKey,
          }
        : {
            amount,
            method: payForm.method,
            bankAccountId: payForm.method !== "cash" ? payForm.bankAccountId : undefined,
            transactionRef: payForm.transactionRef,
            paymentDate: payForm.paymentDate,
            note: payForm.note || "Payment received from Master Due List",
            idempotencyKey: payKey,
          };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Payment failed");
      const receipt = json?.data?.payment?.receiptNo || json?.data?.receiptNo || "";
      setPayRow(null);
      setBanner({
        tone: "success",
        message: `Payment of ${money(amount)} recorded${receipt ? ` (receipt ${receipt})` : ""}.`,
      });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Payment failed" });
    } finally {
      setPayBusy(false);
    }
  }

  async function printDebtorStatement(row: DueRow) {
    const res = await fetch(
      `/api/travel/due-list?all=1&limit=200&debtorKey=${encodeURIComponent(row.debtorKey)}&groupBy=individual`,
    );
    const json = await res.json().catch(() => ({}));
    const all: DueRow[] = json.data || [];
    printHtml(
      dueTableHtml(
        all,
        `Due Statement — ${row.debtorName}`,
        `${row.debtorType === "agent" ? "Agent" : "Direct passenger"}${row.debtorCode ? ` · ${row.debtorCode}` : ""} · ${all.length} item(s) · Outstanding ${money(all.reduce((s, r) => s + r.outstandingAmount, 0))}`,
      ),
    );
  }

  function printServiceSummary() {
    if (!kpis) return;
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Service-wise Due Summary</title>
      <style>body{font-family:Arial;margin:20px;color:#0f172a}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}h1{font-size:18px;margin:0 0 4px}.sub{font-size:11px;color:#475569;margin-bottom:14px}.num{text-align:right}</style></head><body>
      <h1>${escapeHtml(BRAND.company)} — Service-wise Due Summary</h1>
      <p class="sub">As of ${escapeHtml(reconciliation?.businessDate || "")} · Source: ${escapeHtml(reconciliation?.source || "")}</p>
      <table><thead><tr><th>Service Category</th><th>Debtors</th><th class="num">Outstanding</th><th class="num">Share</th></tr></thead><tbody>
      ${kpis.byCategory.map((c) => `<tr><td>${escapeHtml(c.label)}</td><td>${c.debtorCount}</td><td class="num">${escapeHtml(money(c.outstanding))}</td><td class="num">${c.percent}%</td></tr>`).join("")}
      <tr><td><strong>TOTAL</strong></td><td>${kpis.totalDebtors}</td><td class="num"><strong>${escapeHtml(money(kpis.totalOutstanding))}</strong></td><td class="num">100%</td></tr>
      </tbody></table></body></html>`;
    printHtml(html);
  }

  const categoryPills = useMemo(() => {
    if (!kpis) return [];
    return kpis.byCategory.map((c) => {
      const meta = DUE_CATEGORIES.find((d) => d.key === c.key) || DUE_CATEGORIES[DUE_CATEGORIES.length - 1];
      return {
        key: c.key as DueCategoryKey,
        label: c.label,
        value: c.outstanding,
        debtors: c.debtorCount,
        percent: c.percent,
        icon: CATEGORY_ICONS[c.key] || Layers,
        color: meta.color,
        soft: meta.soft,
        border: meta.border,
        active: filters.category === c.key,
      };
    });
  }, [kpis, filters.category]);

  const totalOut = kpis?.totalOutstanding || 0;
  const agentPct = totalOut > 0 ? Math.round(((kpis?.agentOutstanding || 0) / totalOut) * 1000) / 10 : 0;
  const directPct = totalOut > 0 ? Math.round(((kpis?.directOutstanding || 0) / totalOut) * 1000) / 10 : 0;

  // Next debtor with WhatsApp/mobile for quick broadcast reminder button
  const firstContactable = useMemo(() => rows.find((r) => Boolean(r.mobile)), [rows]);
  const reminderWaHref = firstContactable
    ? buildWhatsAppUrl(
        firstContactable.mobile,
        `Assalamu Alaikum ${firstContactable.debtorName}, reminder regarding your ${firstContactable.purposeName} (${firstContactable.invoiceNo}) outstanding balance of ${money(firstContactable.outstandingAmount)}. Thank you — Shukran Air International.`,
      )
    : "";

  return (
    <div className="gp-desk">
      <div className="no-print space-y-2.5">
        {/* 1. Pre-Departure Risk Alert Banner (exact Screenshot 2 top banner) */}
        {kpis && (kpis.upcoming7Count > 0 || kpis.overdueCount > 0) ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 shadow-xs">
            <div className="flex items-center gap-2.5 text-xs text-rose-900">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <div>
                <p className="font-extrabold text-rose-700">
                  Pre-Departure Risk Alert:
                  <span className="ml-1.5 font-semibold text-rose-900">
                    {kpis.upcoming7Count} passenger(s) departing within 7 days ({bdtLabel(kpis.upcoming7Amount)} due) · {kpis.overdueCount} overdue account(s).
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFilter({ upcoming: "7", category: "", overdueOnly: false })}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-extrabold text-white shadow-xs hover:bg-rose-700 cursor-pointer"
            >
              <CalendarClock className="h-3.5 w-3.5" /> View Urgent Departures
            </button>
          </div>
        ) : null}

        {/* 2. Clean White Executive Header (matching Screenshot 2) */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 border border-emerald-200">
                SHUKRAN AIR INTERNATIONAL · LIVE LEDGER
              </span>
              <span className="text-[11px] font-semibold text-slate-400">
                {reconciliation ? `Business Date: ${reconciliation.businessDate}` : "Real-time Receivables"}
              </span>
            </div>
            <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900">
              Due List: Who Owes How Much
            </h1>
            <p className="text-xs text-slate-500">
              Unified receivables across Umrah, Hajj, Visa, Invoices &amp; Standalone Air Tickets with pre-departure settlement alerts.
            </p>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={() => void load()}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={printServiceSummary}>
                <ClipboardList className="h-3.5 w-3.5" /> Service Summary
              </button>
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={() => void printCurrent()}>
                <Printer className="h-3.5 w-3.5" /> Print
              </button>
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={() => void downloadPdf()}>
                <FileText className="h-3.5 w-3.5" /> PDF
              </button>
              <a className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" href={`/api/travel/due-list/export?format=xlsx&report=list&${queryString({ all: "1", limit: "200" })}`}>
                <Download className="h-3.5 w-3.5" /> Excel
              </a>
              <a className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" href={`/api/travel/due-list/export?format=csv&report=list&${queryString({ all: "1", limit: "200" })}`}>
                <Download className="h-3.5 w-3.5" /> CSV
              </a>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {reminderWaHref ? (
                <a
                  href={reminderWaHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> Broadcast WhatsApp Due
                </a>
              ) : null}
              {canRecordPayment && rows[0] ? (
                <button
                  type="button"
                  onClick={() => openPayment(rows[0])}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0D9488] px-3.5 text-xs font-extrabold text-white shadow-xs hover:bg-[#0F766E] cursor-pointer"
                >
                  <Mail className="h-3.5 w-3.5" /> Receive Payment
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

        {/* 3. Four Colorful Accent KPI Cards (exact Screenshot 2 design) */}
        {kpis ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* Card 1: Total Amount Due */}
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-xl border border-rose-200 bg-gradient-to-br from-rose-50/70 via-white to-white p-3.5 text-left shadow-xs transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600">Total Amount Due</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
                  <Wallet className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="gp-money mt-1.5 text-xl font-extrabold text-rose-600">{bdtLabel(kpis.totalOutstanding)}</p>
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-rose-600">● {kpis.totalInvoices} Open · {kpis.totalDebtors} Debtors</span>
                <span className="inline-flex items-center gap-0.5 font-bold text-slate-600">
                  All <ArrowRight className="h-3 w-3" />
                </span>
              </div>
            </button>

            {/* Card 2: Agent Exposure */}
            <button
              type="button"
              onClick={() => setFilter({ debtorType: filters.debtorType === "agent" ? "" : "agent" })}
              className={`rounded-xl border bg-gradient-to-br from-sky-50/70 via-white to-white p-3.5 text-left shadow-xs transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${
                filters.debtorType === "agent" ? "border-sky-500 ring-2 ring-sky-200" : "border-sky-200"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600">Agent Exposure</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-100 text-sky-600">
                  <Building2 className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="gp-money mt-1.5 text-xl font-extrabold text-slate-900">{bdtLabel(kpis.agentOutstanding)}</p>
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-sky-700">{kpis.agentCount} Agent(s) · {agentPct}% share</span>
                <span className="inline-flex items-center gap-0.5 font-bold text-sky-700">
                  Filter <ArrowRight className="h-3 w-3" />
                </span>
              </div>
            </button>

            {/* Card 3: Direct Passenger Due */}
            <button
              type="button"
              onClick={() => setFilter({ debtorType: filters.debtorType === "direct" ? "" : "direct" })}
              className={`rounded-xl border bg-gradient-to-br from-teal-50/70 via-white to-white p-3.5 text-left shadow-xs transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${
                filters.debtorType === "direct" ? "border-teal-500 ring-2 ring-teal-200" : "border-teal-200"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600">Direct Passenger Due</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-100 text-teal-600">
                  <Users className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="gp-money mt-1.5 text-xl font-extrabold text-slate-900">{bdtLabel(kpis.directOutstanding)}</p>
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-teal-700">{kpis.directCount} Direct Pax · {directPct}% share</span>
                <span className="inline-flex items-center gap-0.5 font-bold text-teal-700">
                  Filter <ArrowRight className="h-3 w-3" />
                </span>
              </div>
            </button>

            {/* Card 4: Overdue & Urgent */}
            <button
              type="button"
              onClick={() => setFilter({ overdueOnly: !filters.overdueOnly })}
              className={`rounded-xl border bg-gradient-to-br from-amber-50/70 via-white to-white p-3.5 text-left shadow-xs transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${
                filters.overdueOnly ? "border-rose-500 ring-2 ring-rose-200" : "border-rose-200"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-slate-600">Overdue &amp; Urgent (≤7d)</span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-100 text-rose-600">
                  <CalendarClock className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="gp-money mt-1.5 text-xl font-extrabold text-rose-600">{bdtLabel(kpis.overdueAmount)}</p>
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-rose-600">● {kpis.overdueCount} Overdue · ≤7d: {kpis.upcoming7Count}</span>
                <span className="inline-flex items-center gap-0.5 font-bold text-rose-700">
                  Details <ArrowRight className="h-3 w-3" />
                </span>
              </div>
            </button>
          </div>
        ) : null}

        {/* 4. Sleek Filter Bar + Quick Alerts + Service Breakdown Strip (matching Screenshot 2) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs space-y-2.5">
          {/* Row 1: Search + Primary Selects */}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-12">
            <div className="relative col-span-2 lg:col-span-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                className="gp-input gp-input-icon-left h-8 w-full text-xs"
                value={filters.q}
                onChange={(e) => setFilter({ q: e.target.value })}
                placeholder="Search passenger, passport, PAX, agent, invoice, PNR..."
                aria-label="Search dues"
              />
            </div>

            <select
              className="gp-input h-8 lg:col-span-2 text-xs"
              value={filters.category}
              onChange={(e) => setFilter({ category: e.target.value })}
              aria-label="Service category"
            >
              <option value="">All Service Categories</option>
              {options.categories.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>

            <select
              className="gp-input h-8 lg:col-span-2 text-xs"
              value={filters.agentId}
              onChange={(e) => setFilter({ agentId: e.target.value })}
              aria-label="Agent"
            >
              <option value="">All Agents</option>
              {options.agents.map((a) => (
                <option key={a.id} value={a.id}>{a.name} ({a.code})</option>
              ))}
            </select>

            <select
              className="gp-input h-8 lg:col-span-2 text-xs"
              value={filters.aging}
              onChange={(e) => setFilter({ aging: e.target.value })}
              aria-label="Due aging"
            >
              <option value="">All Aging</option>
              {options.aging.map((a) => (
                <option key={a.key} value={a.key}>{a.label}</option>
              ))}
            </select>

            <div className="col-span-2 flex items-center gap-1.5 lg:col-span-2">
              <select
                className="gp-input h-8 flex-1 text-xs"
                value={filters.sort}
                onChange={(e) => setFilter({ sort: e.target.value })}
                aria-label="Sort"
              >
                <option value="due">Highest Due</option>
                <option value="oldest">Oldest Overdue</option>
                <option value="departure">Departure Date</option>
                <option value="name">Name</option>
              </select>
              <button
                type="button"
                onClick={() => setShowMoreFilters((s) => !s)}
                className={`gp-btn h-8 px-2.5 text-xs ${showMoreFilters ? "gp-btn-primary" : "gp-btn-ghost"}`}
                title="More Filters"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {activeFilterCount > 0 ? <span className="font-extrabold">{activeFilterCount}</span> : null}
              </button>
            </div>
          </div>

          {/* Row 2: Red Travel Within 7 Days Pill + Group Switch + Service Breakdown Pills */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFilter({ upcoming: filters.upcoming === "7" ? "" : "7" })}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold transition cursor-pointer ${
                  filters.upcoming === "7"
                    ? "bg-rose-700 text-white shadow-sm ring-2 ring-rose-300"
                    : "bg-rose-600 text-white hover:bg-rose-700"
                }`}
              >
                <AlertTriangle className="h-3 w-3" />
                Travel Within 7 Days ({kpis?.upcoming7Count || 0})
              </button>

              <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-bold">
                {(["individual", "agent", "service"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setGroupBy(v)}
                    className={`rounded-full px-2.5 py-0.5 transition cursor-pointer ${
                      groupBy === v ? "bg-[#0D9488] text-white" : "text-slate-600 hover:bg-white"
                    }`}
                  >
                    {v === "individual" ? "All Parties" : v === "agent" ? "Group by Agent" : "Group by Service"}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filters.overdueOnly}
                  onChange={(e) => setFilter({ overdueOnly: e.target.checked })}
                />
                Overdue Only
              </label>

              {activeFilterCount > 0 ? (
                <button type="button" onClick={clearFilters} className="text-[11px] font-bold text-sky-700 hover:underline cursor-pointer">
                  Reset All ({activeFilterCount})
                </button>
              ) : null}
            </div>

            {/* Service Breakdown Quick Chips */}
            <div className="flex flex-wrap items-center gap-1">
              {categoryPills
                .filter((c) => c.value > 0 || c.active)
                .map((c) => {
                  const Icon = c.icon;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setFilter({ category: c.active ? "" : c.key })}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold transition cursor-pointer"
                      style={{
                        borderColor: c.active ? c.color : c.border,
                        backgroundColor: c.active ? c.color : c.soft,
                        color: c.active ? "#FFFFFF" : "#0F172A",
                      }}
                    >
                      <Icon className="h-3 w-3" style={{ color: c.active ? "#FFFFFF" : c.color }} />
                      <span>{c.label}:</span>
                      <span className="gp-money font-extrabold">{money(c.value)}</span>
                    </button>
                  );
                })}
            </div>
          </div>

          {showMoreFilters ? (
            <div className="grid grid-cols-1 gap-2 border-t border-slate-100 pt-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <select className="gp-input h-8 text-xs" value={filters.debtorType} onChange={(e) => setFilter({ debtorType: e.target.value })}>
                <option value="">All Debtor Types</option>
                <option value="agent">Agent</option>
                <option value="direct">Direct Passenger</option>
              </select>
              <select className="gp-input h-8 text-xs" value={filters.seasonId} onChange={(e) => setFilter({ seasonId: e.target.value })}>
                <option value="">All Hajj Seasons</option>
                {options.seasons.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
              <select className="gp-input h-8 text-xs" value={filters.groupId} onChange={(e) => setFilter({ groupId: e.target.value })}>
                <option value="">All Umrah Groups</option>
                {options.groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
              <select className="gp-input h-8 text-xs" value={filters.paymentStatus} onChange={(e) => setFilter({ paymentStatus: e.target.value })}>
                <option value="">All Payment Statuses</option>
                <option value="unpaid">Unpaid</option>
                <option value="partial">Partial</option>
              </select>
              <input type="number" min={0} className="gp-input h-8 text-xs" value={filters.minDue} onChange={(e) => setFilter({ minDue: e.target.value })} placeholder="Min due (BDT)" />
              <input type="number" min={0} className="gp-input h-8 text-xs" value={filters.maxDue} onChange={(e) => setFilter({ maxDue: e.target.value })} placeholder="Max due (BDT)" />
            </div>
          ) : null}
        </div>

        {/* 5. Main Informative Table */}
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-3">
            <TableSkeleton rows={6} cols={8} />
          </div>
        ) : rows.length === 0 && groupBy === "individual" ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10">
            <EmptyState title="No outstanding dues" message="No receivables match the current filters." />
          </div>
        ) : groupBy === "individual" ? (
          <DueRowsTable data={rows} onDetail={(r) => void openDetail(r)} onPayment={openPayment} canRecordPayment={canRecordPayment} />
        ) : groupBy === "agent" ? (
          <div className="space-y-2">
            {(groups.agent || []).map((g) => (
              <div key={g.key} className="rounded-2xl border border-slate-200 bg-white shadow-xs">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(g.key)) next.delete(g.key);
                      else next.add(g.key);
                      return next;
                    })
                  }
                >
                  <div className="flex items-center gap-2">
                    {g.key === "direct" ? <UserRound className="h-4 w-4 text-sky-600" /> : <Building2 className="h-4 w-4 text-indigo-600" />}
                    <div>
                      <p className="text-sm font-extrabold text-slate-900">
                        {g.label} {g.code ? <span className="ml-1 font-mono text-[11px] text-slate-500">{g.code}</span> : null}
                      </p>
                      <p className="text-[11px] text-slate-500">{g.debtorCount} debtor(s) · {g.invoiceCount} item(s)</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <span className="text-slate-500">Billed <b className="text-slate-900">{bdtLabel(g.totalBilled)}</b></span>
                    <span className="text-slate-500">Received <b className="text-emerald-700">{bdtLabel(g.totalPaid)}</b></span>
                    <span className="text-slate-500">Outstanding <b className="text-rose-600">{bdtLabel(g.outstanding)}</b></span>
                    <ChevronDown className={`h-4 w-4 text-slate-500 transition-transform ${expanded.has(g.key) ? "rotate-180" : ""}`} />
                  </div>
                </button>
                {expanded.has(g.key) ? (
                  <div className="border-t border-slate-200 p-3">
                    <DueRowsTable data={g.rows} onDetail={(r) => void openDetail(r)} onPayment={openPayment} canRecordPayment={canRecordPayment} />
                  </div>
                ) : null}
              </div>
            ))}
            {(groups.agent || []).length === 0 ? <EmptyState title="No groups" message="No dues match the current filters." /> : null}
          </div>
        ) : (
          <div className="space-y-2">
            {(groups.service || []).map((g) => (
              <div key={g.key} className="rounded-2xl border border-slate-200 bg-white shadow-xs">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
                  onClick={() =>
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(g.key)) next.delete(g.key);
                      else next.add(g.key);
                      return next;
                    })
                  }
                >
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">{g.label}</p>
                    <p className="text-[11px] text-slate-500">{g.debtorCount} debtor(s) · {g.invoiceCount} item(s)</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <span className="text-slate-500">Billed <b className="text-slate-900">{bdtLabel(g.totalBilled)}</b></span>
                    <span className="text-slate-500">Received <b className="text-emerald-700">{bdtLabel(g.totalPaid)}</b></span>
                    <span className="text-slate-500">Outstanding <b className="text-rose-600">{bdtLabel(g.outstanding)}</b></span>
                    <ChevronDown className={`h-4 w-4 text-slate-500 transition-transform ${expanded.has(g.key) ? "rotate-180" : ""}`} />
                  </div>
                </button>
                {expanded.has(g.key) ? (
                  <div className="border-t border-slate-200 p-3">
                    <DueRowsTable data={g.rows} onDetail={(r) => void openDetail(r)} onPayment={openPayment} canRecordPayment={canRecordPayment} />
                  </div>
                ) : null}
              </div>
            ))}
            {(groups.service || []).length === 0 ? <EmptyState title="No services" message="No dues match the current filters." /> : null}
          </div>
        )}

        {/* 6. Info Bar + Numbered Pagination (exact Screenshot 2 style) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs shadow-xs">
          <div className="flex items-center gap-2 text-slate-600">
            <Info className="h-4 w-4 shrink-0 text-sky-600" />
            <span>
              {reconciliation
                ? `${reconciliation.openInvoiceCount} invoice(s) (${money(reconciliation.openInvoiceOutstanding)}) + ${reconciliation.standaloneTicketDueCount || 0} standalone air ticket(s) (${money(reconciliation.standaloneTicketDueAmount || 0)}) · ${filteredSummary.rowCount} filtered`
                : "Live ERP receivables"}
            </span>
          </div>

          {groupBy === "individual" && pagination.total > 0 ? (
            <div className="flex items-center gap-1.5">
              <span className="mr-2 text-[11px] font-semibold text-slate-500">
                Showing {rows.length} of {pagination.total} entries
              </span>
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => setFilter({ page: Math.max(1, pagination.page - 1) })}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {Array.from({ length: Math.min(5, pagination.totalPages) }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setFilter({ page: p })}
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-xs font-extrabold cursor-pointer ${
                    pagination.page === p
                      ? "bg-[#0D9488] text-white"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => setFilter({ page: Math.min(pagination.totalPages, pagination.page + 1) })}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
        </div>

        {/* 7. Bottom 3 Smart Operational Action Cards (exact Screenshot 2 footer cards) */}
        <div className="grid gap-2.5 md:grid-cols-3">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-3.5 shadow-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white">
                <Send className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900">WhatsApp Due Recovery</p>
                <p className="truncate text-[11px] text-slate-600">
                  {rows.filter((r) => Boolean(r.mobile)).length} contactable debtor(s) on current view
                </p>
              </div>
            </div>
            {reminderWaHref ? (
              <a
                href={reminderWaHref}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-sky-700"
              >
                Send Reminder
              </a>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5 shadow-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
                <Plane className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900">Pre-Departure &amp; Ticket Holds</p>
                <p className="truncate text-[11px] text-slate-600">
                  {reconciliation?.standaloneTicketDueCount || 0} ticket(s) · {kpis?.upcoming7Count || 0} departing ≤7d
                </p>
              </div>
            </div>
            <Link
              href="/travel/air-tickets?unsettledDueOnly=1"
              className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-rose-700"
            >
              Ticket Manifest
            </Link>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 shadow-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0D9488] text-white">
                <CheckCircle2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-slate-900">Ledger &amp; Bank Accounts</p>
                <p className="truncate text-[11px] text-slate-600">
                  IBBL, DBBL, City Bank, Cash &amp; Smart Invoices sync
                </p>
              </div>
            </div>
            <Link
              href="/travel/invoices"
              className="shrink-0 rounded-lg bg-[#0D9488] px-2.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#0F766E]"
            >
              Smart Invoices
            </Link>
          </div>
        </div>
      </div>

      {/* Details modal (supports both Invoice and Air Ticket rows) */}
      <Modal open={Boolean(detailRow)} title={detailRow ? `Due Details — ${detailRow.debtorName}` : "Due Details"} onClose={() => setDetailRow(null)} wide scrollBody>
        {detailRow ? (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
                <p className="mb-2 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]">
                  {detailRow.entrySource === "air_ticket" ? "Air Ticket Receivable" : "Invoice Receivable"}
                </p>
                <dl className="grid grid-cols-[120px_1fr] gap-x-2 gap-y-1.5">
                  <dt className="text-[#64748B]">Reference</dt><dd className="font-mono font-bold">{detailRow.invoiceNo}</dd>
                  <dt className="text-[#64748B]">Service</dt><dd>{detailRow.purposeName} ({detailRow.categoryLabel})</dd>
                  <dt className="text-[#64748B]">Debtor</dt><dd>{detailRow.debtorName} · {detailRow.debtorType === "agent" ? "Agent" : "Direct passenger"}</dd>
                  <dt className="text-[#64748B]">Passenger</dt><dd>{detailRow.passengerName} {detailRow.paxCode ? `· ${detailRow.paxCode}` : ""}</dd>
                  <dt className="text-[#64748B]">Group / Route</dt><dd>{detailRow.groupName || "—"}</dd>
                  <dt className="text-[#64748B]">Due Date</dt><dd>{detailRow.dueDate ? fmtDate(detailRow.dueDate) : "—"} {detailRow.daysOverdue !== null && detailRow.daysOverdue > 0 ? `(${detailRow.daysOverdue}d overdue)` : ""}</dd>
                  <dt className="text-[#64748B]">Travel Schedule</dt><dd>{detailRow.nextDepartureAt ? fmtDate(detailRow.nextDepartureAt) : "—"}</dd>
                </dl>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                <p className="mb-2 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Balance</p>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between"><span className="text-[#64748B]">Total Billed</span><b>{money(detailRow.totalAmount)}</b></div>
                  <div className="flex justify-between"><span className="text-[#64748B]">Total Received</span><b className="text-emerald-700">{money(detailRow.paidAmount)}</b></div>
                  <div className="flex justify-between border-t border-[#E2E8F0] pt-1.5"><span className="font-bold text-[#0F172A]">Outstanding</span><b className="text-lg text-rose-700">{money(detailRow.outstandingAmount)}</b></div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {detailRow.entrySource === "air_ticket" ? (
                    <Link href={`/travel/air-tickets?q=${encodeURIComponent(detailRow.pnrNumber || detailRow.invoiceNo)}`} className="gp-btn gp-btn-ghost text-xs">
                      <ExternalLink className="h-3.5 w-3.5" /> Open Air Ticket
                    </Link>
                  ) : (
                    <Link href={`/travel/invoices/${detailRow.invoiceId}`} className="gp-btn gp-btn-ghost text-xs">
                      <ExternalLink className="h-3.5 w-3.5" /> Open Invoice
                    </Link>
                  )}
                  {detailRow.passengerId ? (
                    <Link href={`/travel/passengers/${detailRow.passengerId}`} className="gp-btn gp-btn-ghost text-xs">
                      <ExternalLink className="h-3.5 w-3.5" /> Passenger
                    </Link>
                  ) : null}
                  <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void printDebtorStatement(detailRow)}>
                    <Printer className="h-3.5 w-3.5" /> Print Statement
                  </button>
                  {canRecordPayment ? (
                    <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => { openPayment(detailRow); setDetailRow(null); }}>
                      <CreditCard className="h-3.5 w-3.5" /> Receive Payment
                    </button>
                  ) : null}
                </div>
              </div>
            </div>

            {detailLoading ? (
              <p className="py-4 text-center text-xs text-[#64748B]">Loading payment history…</p>
            ) : (
              <div>
                <p className="mb-1.5 text-xs font-extrabold text-[#0F172A]">Payment History</p>
                <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                  <table className="gp-table w-full">
                    <thead><tr><th>Receipt / Side</th><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th></tr></thead>
                    <tbody>
                      {(detail?.payments || []).length === 0 ? (
                        <tr><td colSpan={5} className="px-3 py-4 text-center text-xs text-[#64748B]">No payments recorded yet.</td></tr>
                      ) : (
                        detail?.payments.map((p, i) => (
                          <tr key={String(p._id || i)}>
                            <td className="font-mono text-xs font-bold">{String(p.receiptNo || p.side || "PMT")}</td>
                            <td className="text-xs">{p.paymentDate || p.txDate ? fmtDate(p.paymentDate || p.txDate) : "—"}</td>
                            <td className="text-xs uppercase">{String(p.method || "")}</td>
                            <td className="text-xs">{String(p.transactionRef || "—")}</td>
                            <td className="gp-money text-right text-xs text-emerald-700">{money(p.amount)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Receive Payment modal (supports both Invoice and Air Ticket customer settlement) */}
      <Modal open={Boolean(payRow)} title={payRow ? `Receive Payment — ${payRow.invoiceNo}` : "Receive Payment"} onClose={() => setPayRow(null)} compact>
        {payRow ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitPayment();
            }}
            className="space-y-3"
          >
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-[#64748B]">Debtor</span><b className="text-[#0F172A]">{payRow.debtorName}</b>
              </div>
              <div className="mt-1 flex flex-wrap justify-between gap-2">
                <span className="text-[#64748B]">Service</span><b className="text-[#0F172A]">{payRow.purposeName} ({payRow.categoryLabel})</b>
              </div>
              <div className="mt-1 flex flex-wrap justify-between gap-2">
                <span className="text-[#64748B]">Current Outstanding</span><b className="text-rose-700">{money(payRow.outstandingAmount)}</b>
              </div>
            </div>
            <Field label="Payment Amount (BDT) *">
              <input type="number" min="0.01" step="0.01" required className="gp-input" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
            </Field>
            <PaymentAccountFields
              method={payForm.method}
              onMethodChange={(method) => setPayForm({ ...payForm, method, bankAccountId: "" })}
              bankAccountId={payForm.bankAccountId}
              onBankAccountId={(id) => setPayForm({ ...payForm, bankAccountId: id })}
              transactionRef={payForm.transactionRef}
              onTransactionRef={(v) => setPayForm({ ...payForm, transactionRef: v })}
              amount={Number(payForm.amount || 0)}
              direction="in"
              enabled={Boolean(payRow)}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Payment Date">
                <input type="date" className="gp-input" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} />
              </Field>
              <Field label="Projected Remaining">
                <input className="gp-input bg-[#F1F5F9]" readOnly value={money(Math.max(0, payRow.outstandingAmount - Number(payForm.amount || 0)))} />
              </Field>
            </div>
            <Field label="Notes">
              <input className="gp-input" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} placeholder="Optional note" />
            </Field>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setPayRow(null)}>Cancel</button>
              <button type="submit" disabled={payBusy} className="gp-btn gp-btn-primary">
                {payBusy ? "Posting..." : "Receive Payment"}
              </button>
            </div>
            <p className="text-[11px] text-[#64748B]">
              {payRow.entrySource === "air_ticket"
                ? "Posts atomically through the Air Ticket customer settlement service & account ledger."
                : "Posts atomically through the Invoice payment service & account ledger."}
            </p>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
