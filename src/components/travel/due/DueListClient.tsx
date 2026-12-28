"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Banknote,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  HeartPulse,
  IdCard,
  Layers,
  Landmark,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Ticket,
  UserRound,
  Wallet,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, TableSkeleton } from "@/components/ui";
import { PaymentAccountFields } from "@/components/travel/PaymentAccountFields";
import { fmtDate, newIdempotencyKey } from "@/components/travel/TravelUI";
import { BRAND } from "@/lib/brand";
import { DUE_CATEGORIES, type DueCategoryKey } from "@/lib/travel/due-categories";
import type { DueKpis, DueRow } from "@/lib/travel/due-list";

type ApiPayload = {
  data: DueRow[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  kpis: DueKpis;
  filteredSummary: { rowCount: number; debtorCount: number; outstanding: number };
  groups: {
    agent?: Array<{ key: string; label: string; code: string; invoiceCount: number; debtorCount: number; totalBilled: number; totalPaid: number; outstanding: number; rows: DueRow[] }>;
    service?: Array<{ key: string; label: string; invoiceCount: number; debtorCount: number; totalBilled: number; totalPaid: number; outstanding: number; rows: DueRow[] }>;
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

function money(value: unknown): string {
  const n = Number(value) || 0;
  return `৳${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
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
    <div class="head"><img src="${escapeHtml(BRAND.logoPath)}" alt="logo"/><div style="text-align:right"><strong>${escapeHtml(BRAND.company)}</strong><br/><span>${escapeHtml(BRAND.documentTagline)}</span></div></div>
    <h1>${escapeHtml(title)}</h1>
    <p class="sub">${escapeHtml(subtitle)} · Printed ${escapeHtml(new Date().toLocaleString())}</p>
    <table><thead><tr><th>Invoice</th><th>Category</th><th>Type</th><th>Debtor</th><th>Passenger</th><th>PAX</th><th>Group / Season</th><th>Billed</th><th>Received</th><th>Outstanding</th><th>Due</th><th>Aging</th><th>Departure</th><th>Status</th></tr></thead>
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
  return (
    <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
      <table className="gp-table w-full text-xs">
        <thead className="sticky top-0 z-10">
          <tr>
            <th className="!px-2.5 !py-2">Debtor / Passenger</th>
            <th className="whitespace-nowrap !px-2 !py-2">Type</th>
            <th className="!px-2 !py-2">Service</th>
            <th className="!px-2 !py-2">Invoice &amp; Group</th>
            <th className="whitespace-nowrap !px-2 !py-2 text-right">Billed</th>
            <th className="whitespace-nowrap !px-2 !py-2 text-right">Received</th>
            <th className="whitespace-nowrap !px-2 !py-2 text-right">Outstanding</th>
            <th className="whitespace-nowrap !px-2 !py-2">Due / Aging</th>
            <th className="whitespace-nowrap !px-2 !py-2">Departure</th>
            <th className="whitespace-nowrap !px-2.5 !py-2 text-right">Status &amp; Actions</th>
          </tr>
        </thead>
        <tbody>
          {data.length === 0 ? (
            <tr><td colSpan={10} className="px-3 py-6 text-center text-xs text-[#64748B]">No dues match the current filters.</td></tr>
          ) : (
            data.map((r) => (
              <tr key={r.invoiceId} className={rowIsUrgent(r) ? "bg-[#FEF2F2] hover:bg-[#FEE2E2]" : "hover:bg-[#F8FAFC]"}>
                <td className="max-w-[195px] !px-2.5 !py-2">
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => onDetail(r)} className="truncate text-left font-bold text-[#0F172A] hover:text-[#0284C7]" title={r.debtorName}>
                      {r.debtorName}
                    </button>
                    {r.debtorType === "agent" && r.agentId ? (
                      <Link href={`/travel/agents/${r.agentId}`} className="shrink-0 text-[10px] font-bold text-[#6D28D9] hover:underline" title="Open agent ledger">
                        Ledger
                      </Link>
                    ) : (
                      <Link href={`/travel/passengers/${r.passengerId}`} className="shrink-0 text-[10px] font-bold text-[#0284C7] hover:underline" title="Open passenger ledger">
                        Ledger
                      </Link>
                    )}
                  </div>
                  <div className="truncate text-[10px] text-[#64748B]">
                    {r.debtorType === "agent" ? (
                      <>
                        Agent {r.agentCode} ·{" "}
                        <Link href={`/travel/passengers/${r.passengerId}`} className="hover:text-[#0284C7] hover:underline">
                          {r.passengerName}
                        </Link>
                      </>
                    ) : (
                      `${r.passengerName}${r.paxCode ? ` · ${r.paxCode}` : ""}`
                    )}
                    {r.agentName && r.debtorType !== "agent" ? ` · ${r.agentName}` : ""}
                  </div>
                </td>
                <td className="whitespace-nowrap !px-2 !py-2">
                  <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.65rem] font-extrabold uppercase ${r.debtorType === "agent" ? "border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9]" : "border-[#BAE6FD] bg-[#F0F9FF] text-[#0369A1]"}`}>
                    {r.debtorType === "agent" ? "Agent" : "Direct"}
                  </span>
                </td>
                <td className="max-w-[120px] !px-2 !py-2">
                  <span className="block truncate text-xs font-bold text-[#0F172A]">{r.categoryLabel}</span>
                  <div className="truncate text-[10px] text-[#64748B]">{r.purposeName}</div>
                </td>
                <td className="max-w-[165px] !px-2 !py-2">
                  <Link href={`/travel/invoices/${r.invoiceId}`} className="font-mono text-xs font-bold text-[#0284C7] hover:underline" title="Open invoice">
                    {r.invoiceNo}
                  </Link>
                  <div className="truncate text-[10px] text-[#64748B]" title={r.groupName}>{r.groupName || "—"}</div>
                </td>
                <td className="gp-money whitespace-nowrap !px-2 !py-2 text-right text-xs">{money(r.totalAmount)}</td>
                <td className="gp-money whitespace-nowrap !px-2 !py-2 text-right text-xs text-emerald-700">{money(r.paidAmount)}</td>
                <td className="gp-money whitespace-nowrap !px-2 !py-2 text-right text-xs font-extrabold text-rose-700">{money(r.outstandingAmount)}</td>
                <td className="whitespace-nowrap !px-2 !py-2 text-xs">
                  <div>{r.dueDate ? fmtDate(r.dueDate) : "—"}</div>
                  <div className={`text-[10px] font-bold ${r.overdue ? "text-rose-700" : "text-[#64748B]"}`}>
                    {r.daysOverdue !== null && r.daysOverdue > 0 ? `${r.daysOverdue}d overdue` : r.agingLabel}
                  </div>
                </td>
                <td className="whitespace-nowrap !px-2 !py-2 text-xs">
                  {r.nextDepartureAt ? (
                    <>
                      <div>{fmtDate(r.nextDepartureAt)}</div>
                      <div className={`text-[10px] font-bold ${rowIsUrgent(r) ? "text-rose-700" : "text-[#64748B]"}`}>
                        {r.daysToDeparture !== null ? (r.daysToDeparture === 0 ? "Today" : `in ${r.daysToDeparture}d`) : ""}
                      </div>
                    </>
                  ) : (
                    <span className="text-[#94A3B8]">—</span>
                  )}
                </td>
                <td className="whitespace-nowrap !px-2.5 !py-2 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.65rem] font-extrabold uppercase ${r.paymentStatus === "partial" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>
                      {r.paymentStatus}
                    </span>
                    <Link href={r.debtorType === "agent" && r.agentId ? `/travel/agents/${r.agentId}` : `/travel/passengers/${r.passengerId}`} className="gp-btn gp-btn-ghost px-1.5 py-1" title="Open ledger">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                    <button type="button" className="gp-btn gp-btn-ghost px-1.5 py-1" title="View due details" onClick={() => onDetail(r)}>
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    {canRecordPayment ? (
                      <button type="button" className="gp-btn gp-btn-primary px-2 py-1 text-[11px]" title="Receive payment" onClick={() => onPayment(r)}>
                        <Banknote className="h-3.5 w-3.5" /> Pay
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

export default function DueListClient() {
  const [rows, setRows] = useState<DueRow[]>([]);
  const [kpis, setKpis] = useState<DueKpis | null>(null);
  const [options, setOptions] = useState<ApiPayload["options"]>({ agents: [], seasons: [], groups: [], categories: [], aging: [] });
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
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
  const [detail, setDetail] = useState<{ invoice: Record<string, unknown>; payments: Array<Record<string, unknown>>; installments: Array<Record<string, unknown>> } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [payRow, setPayRow] = useState<DueRow | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", method: "cash" as "cash" | "bank" | "bkash" | "nagad" | "rocket", bankAccountId: "", transactionRef: "", note: "", paymentDate: "" });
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
      setPagination(json.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 });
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
    setFilters({ q: "", category: "", debtorType: "", agentId: "", seasonId: "", groupId: "", paymentStatus: "", aging: "", upcoming: "", overdueOnly: false, minDue: "", maxDue: "", sort: "due", page: 1 });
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
    printHtml(dueTableHtml(all, "Master Due List — Outstanding Receivables", `As of ${reconciliation?.businessDate || ""} · ${all.length} invoice(s) · Filtered outstanding ${money(all.reduce((s, r) => s + r.outstandingAmount, 0))}`));
  }

  async function downloadPdf() {
    const { rows: all } = await fetchAllRows();
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
      doc.setFontSize(13);
      doc.text(`${BRAND.company} — Master Due List`, 10, 12);
      doc.setFontSize(9);
      doc.text(`As of ${reconciliation?.businessDate || ""} · ${all.length} invoice(s) · Outstanding ${money(all.reduce((s, r) => s + r.outstandingAmount, 0))}`, 10, 17);
      autoTable(doc, {
        startY: 21,
        head: [["Invoice", "Category", "Debtor", "Passenger", "Group / Season", "Billed", "Received", "Outstanding", "Due", "Aging", "Status"]],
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
      const res = await fetch(`/api/travel/invoices/${row.invoiceId}`);
      const json = await res.json().catch(() => ({}));
      let installments: Array<Record<string, unknown>> = [];
      if (row.hajjRegistrationId) {
        const regRes = await fetch(`/api/travel/hajj/registrations/${row.hajjRegistrationId}`);
        const regJson = await regRes.json().catch(() => ({}));
        installments = regJson?.data?.registration?.installments || [];
      }
      setDetail({ invoice: json?.data || {}, payments: json?.data?.payments || [], installments });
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
      const res = await fetch(`/api/travel/invoices/${payRow.invoiceId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          method: payForm.method,
          bankAccountId: payForm.method !== "cash" ? payForm.bankAccountId : undefined,
          transactionRef: payForm.transactionRef,
          paymentDate: payForm.paymentDate,
          note: payForm.note || "Payment received from Master Due List",
          idempotencyKey: payKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Payment failed");
      const receipt = json?.data?.payment?.receiptNo || "";
      setPayRow(null);
      setBanner({ tone: "success", message: `Payment of ${money(amount)} recorded${receipt ? ` (receipt ${receipt})` : ""}.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Payment failed" });
    } finally {
      setPayBusy(false);
    }
  }

  async function printDebtorStatement(row: DueRow) {
    const res = await fetch(`/api/travel/due-list?all=1&limit=200&debtorKey=${encodeURIComponent(row.debtorKey)}&groupBy=individual`);
    const json = await res.json().catch(() => ({}));
    const all: DueRow[] = json.data || [];
    printHtml(
      dueTableHtml(
        all,
        `Due Statement — ${row.debtorName}`,
        `${row.debtorType === "agent" ? "Agent" : "Direct passenger"}${row.debtorCode ? ` · ${row.debtorCode}` : ""} · ${all.length} invoice(s) · Outstanding ${money(all.reduce((s, r) => s + r.outstandingAmount, 0))}`,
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

  return (
    <div className="gp-desk">
      <div className="no-print space-y-2.5">
        <section
          className="relative overflow-hidden rounded-2xl border border-[#1E293B] px-4 py-3 text-white shadow-[0_14px_34px_rgba(11,17,32,0.24)] sm:px-5"
          style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 48%, #0B2B45 100%)" }}
        >
          <div className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full opacity-40 blur-3xl" style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }} />
          <div className="relative flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[0.65rem] font-bold uppercase tracking-[0.18em] text-[#38BDF8]">SHUKRAN HAJJ UMRAH · FINANCE</p>
              <h1 className="mt-0.5 flex items-center gap-2 text-lg font-extrabold tracking-tight !text-white sm:text-xl">
                <Wallet className="h-5 w-5 text-[#38BDF8]" /> Master Due List
              </h1>
              <p className="mt-0.5 text-xs font-medium text-[#CBD5E1]">
                Service-wise receivables, agent balances &amp; passenger collections in one compact view.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={printServiceSummary}><ClipboardList className="h-3.5 w-3.5" /> Service Summary</button>
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={() => void printCurrent()}><Printer className="h-3.5 w-3.5" /> Print</button>
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={() => void downloadPdf()}><FileText className="h-3.5 w-3.5" /> PDF</button>
              <a className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" href={`/api/travel/due-list/export?format=xlsx&report=list&${queryString({ all: "1", limit: "200" })}`}><Download className="h-3.5 w-3.5" /> Excel</a>
              <a className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" href={`/api/travel/due-list/export?format=csv&report=list&${queryString({ all: "1", limit: "200" })}`}><Download className="h-3.5 w-3.5" /> CSV</a>
            </div>
          </div>
        </section>

        {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

        {/* 4 Unified Colorful KPI Cards (replacing 14 stacked cards without losing any metric) */}
        {kpis ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setFilter({ category: "", debtorType: "", overdueOnly: false, upcoming: "" })}
              className="relative overflow-hidden rounded-xl border border-[#BAE6FD] bg-white px-3.5 py-2.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#0EA5E9]" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#0369A1]">Total Invoice Due</p>
                  <p className="gp-money mt-0.5 truncate text-lg font-extrabold text-[#0F172A]">{money(kpis.totalOutstanding)}</p>
                  <p className="truncate text-[11px] font-medium text-[#64748B]">
                    {kpis.totalInvoices} invoice(s) · {kpis.totalDebtors} debtor(s)
                  </p>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#BAE6FD] bg-[#F0F9FF]">
                  <Wallet className="h-4 w-4 text-[#0284C7]" />
                </span>
              </div>
            </button>

            <div className="relative overflow-hidden rounded-xl border border-[#DDD6FE] bg-white px-3.5 py-2.5 shadow-sm">
              <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#7C3AED]" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#6D28D9]">Agent vs Direct Split</p>
                  <p className="gp-money mt-0.5 truncate text-lg font-extrabold text-[#0F172A]">
                    {money(kpis.agentOutstanding)} <span className="text-xs font-semibold text-[#64748B]">Agent</span>
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setFilter({ debtorType: filters.debtorType === "agent" ? "" : "agent" })}
                      className={`rounded-full px-1.5 py-0.5 ${filters.debtorType === "agent" ? "bg-[#6D28D9] text-white" : "bg-[#F5F3FF] text-[#6D28D9] hover:bg-[#EDE9FE]"}`}
                    >
                      Agents ({kpis.agentCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilter({ debtorType: filters.debtorType === "direct" ? "" : "direct" })}
                      className={`rounded-full px-1.5 py-0.5 ${filters.debtorType === "direct" ? "bg-[#0F766E] text-white" : "bg-[#F0FDFA] text-[#0F766E] hover:bg-[#CCFBF1]"}`}
                    >
                      Direct: {money(kpis.directOutstanding)} ({kpis.directCount})
                    </button>
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DDD6FE] bg-[#F5F3FF]">
                  <Building2 className="h-4 w-4 text-[#6D28D9]" />
                </span>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-[#FECDD3] bg-white px-3.5 py-2.5 shadow-sm">
              <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#E11D48]" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#BE123C]">Overdue &amp; Urgent (≤7d)</p>
                  <p className="gp-money mt-0.5 truncate text-lg font-extrabold text-[#E11D48]">{money(kpis.overdueAmount)}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setFilter({ overdueOnly: !filters.overdueOnly })}
                      className={`rounded-full px-1.5 py-0.5 ${filters.overdueOnly ? "bg-[#BE123C] text-white" : "bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6]"}`}
                    >
                      Overdue ({kpis.overdueCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilter({ upcoming: filters.upcoming === "7" ? "" : "7" })}
                      className={`rounded-full px-1.5 py-0.5 ${filters.upcoming === "7" ? "bg-[#B45309] text-white" : "bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]"}`}
                    >
                      ≤7d: {money(kpis.upcoming7Amount)} ({kpis.upcoming7Count})
                    </button>
                  </div>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2]">
                  <CalendarClock className="h-4 w-4 text-[#E11D48]" />
                </span>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-[#A7F3D0] bg-white px-3.5 py-2.5 shadow-sm">
              <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#059669]" />
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-[#047857]">Filtered &amp; Combined</p>
                  <p className="gp-money mt-0.5 truncate text-lg font-extrabold text-[#0F172A]">{money(filteredSummary.outstanding)}</p>
                  <p className="truncate text-[10px] font-semibold text-[#475569]">
                    {filteredSummary.rowCount} open · {reconciliation?.standaloneTicketDueAmount ? (
                      <Link href="/travel/air-tickets?unsettledDueOnly=1" className="text-[#0369A1] underline">
                        + {money(reconciliation.standaloneTicketDueAmount)} Air Tickets
                      </Link>
                    ) : `${filteredSummary.debtorCount} debtor(s)`}
                  </p>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]">
                  <Banknote className="h-4 w-4 text-[#059669]" />
                </span>
              </div>
            </div>
          </div>
        ) : null}

        {/* Interactive Service Breakdown Pill Strip + Alerts */}
        {categoryPills.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 shadow-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilter({ category: "" })}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                  filters.category === ""
                    ? "border-[#0B1120] bg-[#0B1120] text-white"
                    : "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:bg-white"
                }`}
              >
                All Services · {money(kpis?.totalOutstanding || 0)}
              </button>
              {categoryPills.map((c) => {
                const Icon = c.icon;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setFilter({ category: c.active ? "" : c.key })}
                    className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition"
                    style={{
                      borderColor: c.active ? c.color : c.border,
                      backgroundColor: c.active ? c.color : c.soft,
                      color: c.active ? "#FFFFFF" : "#0F172A",
                    }}
                    title={`${c.label}: ${c.debtors} debtor(s) · ${c.percent}%`}
                  >
                    <Icon className="h-3 w-3" style={{ color: c.active ? "#FFFFFF" : c.color }} />
                    <span>{c.label}:</span>
                    <span className="gp-money font-extrabold">{money(c.value)}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              {reconciliation && (reconciliation.standaloneTicketDueAmount || 0) > 0 ? (
                <Link
                  href="/travel/air-tickets?unsettledDueOnly=1"
                  className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-sky-800 hover:bg-sky-100"
                  title="Standalone air tickets due (not yet invoiced)"
                >
                  <Ticket className="h-3 w-3" />
                  Air Tickets: {money(reconciliation.standaloneTicketDueAmount)} ({reconciliation.standaloneTicketDueCount || 0})
                </Link>
              ) : null}
              {reconciliation && (reconciliation.hajjUnbilledCount > 0 || reconciliation.hajjUnbilledAmount > 0) ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800">
                  <AlertTriangle className="h-3 w-3" />
                  {reconciliation.hajjUnbilledCount} unbilled Hajj ({money(reconciliation.hajjUnbilledAmount)})
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Sleek Single-Row Search & View Switcher + Collapsible Filters */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-2.5 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[210px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
              <input
                className="gp-input gp-input-icon-left h-8 text-xs"
                value={filters.q}
                onChange={(e) => setFilter({ q: e.target.value })}
                placeholder="Search passenger, passport, PAX, agent, invoice, PNR..."
                aria-label="Search dues"
              />
            </div>

            <select className="gp-input h-8 w-auto min-w-[145px] text-xs" value={filters.sort} onChange={(e) => setFilter({ sort: e.target.value })} aria-label="Sort">
              <option value="due">Sort: Highest Due</option>
              <option value="oldest">Sort: Oldest Overdue</option>
              <option value="departure">Sort: Upcoming Departure</option>
              <option value="name">Sort: Debtor Name</option>
            </select>

            <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[11px] font-bold">
              {(["individual", "agent", "service"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setGroupBy(v)}
                  className={`rounded-md px-2.5 py-1 transition ${groupBy === v ? "bg-[#0B1120] text-white" : "text-[#475569] hover:bg-white"}`}
                >
                  {v === "individual" ? "Individual Debtors" : v === "agent" ? "By Agent" : "By Service"}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowMoreFilters((s) => !s)}
              className={`gp-btn h-8 px-2.5 text-xs ${showMoreFilters ? "gp-btn-primary" : "gp-btn-ghost"}`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filters
              {activeFilterCount > 0 ? (
                <span className="rounded-full bg-[#0EA5E9] px-1.5 py-0.2 text-[10px] font-extrabold text-white">{activeFilterCount}</span>
              ) : null}
            </button>

            {activeFilterCount > 0 ? (
              <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={clearFilters}>
                <RefreshCw className="h-3.5 w-3.5" /> Reset
              </button>
            ) : null}
          </div>

          {showMoreFilters ? (
            <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-[#F1F5F9] pt-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <select className="gp-input h-8 text-xs" value={filters.category} onChange={(e) => setFilter({ category: e.target.value })} aria-label="Service category">
                <option value="">All Service Categories</option>
                {options.categories.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <select className="gp-input h-8 text-xs" value={filters.debtorType} onChange={(e) => setFilter({ debtorType: e.target.value })} aria-label="Debtor type">
                <option value="">All Debtor Types</option>
                <option value="agent">Agent</option>
                <option value="direct">Direct Passenger</option>
              </select>
              <select className="gp-input h-8 text-xs" value={filters.agentId} onChange={(e) => setFilter({ agentId: e.target.value })} aria-label="Agent">
                <option value="">All Agents</option>
                {options.agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.code})</option>)}
              </select>
              <select className="gp-input h-8 text-xs" value={filters.seasonId} onChange={(e) => setFilter({ seasonId: e.target.value })} aria-label="Hajj season">
                <option value="">All Hajj Seasons</option>
                {options.seasons.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
              <select className="gp-input h-8 text-xs" value={filters.groupId} onChange={(e) => setFilter({ groupId: e.target.value })} aria-label="Umrah group">
                <option value="">All Umrah Groups</option>
                {options.groups.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
              <select className="gp-input h-8 text-xs" value={filters.paymentStatus} onChange={(e) => setFilter({ paymentStatus: e.target.value })} aria-label="Payment status">
                <option value="">All Payment Statuses</option>
                <option value="unpaid">Unpaid</option>
                <option value="partial">Partial</option>
              </select>
              <select className="gp-input h-8 text-xs" value={filters.aging} onChange={(e) => setFilter({ aging: e.target.value })} aria-label="Due aging">
                <option value="">All Aging</option>
                {options.aging.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
              </select>
              <select className="gp-input h-8 text-xs" value={filters.upcoming} onChange={(e) => setFilter({ upcoming: e.target.value })} aria-label="Upcoming departure">
                <option value="">Any Departure Date</option>
                <option value="today">Departing Today</option>
                <option value="3">Next 3 Days</option>
                <option value="7">Next 7 Days</option>
                <option value="30">Next 30 Days</option>
              </select>
              <input type="number" min={0} className="gp-input h-8 text-xs" value={filters.minDue} onChange={(e) => setFilter({ minDue: e.target.value })} placeholder="Min outstanding (BDT)" aria-label="Minimum outstanding" />
              <input type="number" min={0} className="gp-input h-8 text-xs" value={filters.maxDue} onChange={(e) => setFilter({ maxDue: e.target.value })} placeholder="Max outstanding (BDT)" aria-label="Maximum outstanding" />
              <label className="inline-flex h-8 items-center gap-2 rounded-lg border border-[#E2E8F0] px-3 text-xs font-bold text-[#475569]">
                <input type="checkbox" checked={filters.overdueOnly} onChange={(e) => setFilter({ overdueOnly: e.target.checked })} /> Overdue only
              </label>
            </div>
          ) : null}
        </div>

        {/* Content */}
        {loading ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-3"><TableSkeleton rows={6} cols={8} /></div>
        ) : rows.length === 0 && groupBy === "individual" ? (
          <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10">
            <EmptyState title="No outstanding dues" message="No receivables match the current filters." />
          </div>
        ) : groupBy === "individual" ? (
          <DueRowsTable data={rows} onDetail={(r) => void openDetail(r)} onPayment={openPayment} canRecordPayment={canRecordPayment} />
        ) : groupBy === "agent" ? (
          <div className="space-y-2">
            {(groups.agent || []).map((g) => (
              <div key={g.key} className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left"
                  onClick={() => setExpanded((prev) => {
                    const next = new Set(prev);
                    if (next.has(g.key)) next.delete(g.key);
                    else next.add(g.key);
                    return next;
                  })}
                >
                  <div className="flex items-center gap-2">
                    {g.key === "direct" ? <UserRound className="h-4 w-4 text-[#0369A1]" /> : <Building2 className="h-4 w-4 text-[#6D28D9]" />}
                    <div>
                      <p className="text-sm font-extrabold text-[#0F172A]">{g.label} {g.code ? <span className="ml-1 font-mono text-[11px] text-[#64748B]">{g.code}</span> : null}</p>
                      <p className="text-[11px] text-[#64748B]">{g.debtorCount} debtor(s) · {g.invoiceCount} invoice(s)</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <span className="text-[#64748B]">Billed <b className="text-[#0F172A]">{money(g.totalBilled)}</b></span>
                    <span className="text-[#64748B]">Received <b className="text-emerald-700">{money(g.totalPaid)}</b></span>
                    <span className="text-[#64748B]">Outstanding <b className="text-rose-700">{money(g.outstanding)}</b></span>
                    <ChevronDown className={`h-4 w-4 text-[#64748B] transition-transform ${expanded.has(g.key) ? "rotate-180" : ""}`} />
                  </div>
                </button>
                {expanded.has(g.key) ? <div className="border-t border-[#E2E8F0] p-3"><DueRowsTable data={g.rows} onDetail={(r) => void openDetail(r)} onPayment={openPayment} canRecordPayment={canRecordPayment} /></div> : null}
              </div>
            ))}
            {(groups.agent || []).length === 0 ? <EmptyState title="No groups" message="No dues match the current filters." /> : null}
          </div>
        ) : (
          <div className="space-y-2">
            {(groups.service || []).map((g) => (
              <div key={g.key} className="rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
                <button
                  type="button"
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left"
                  onClick={() => setExpanded((prev) => {
                    const next = new Set(prev);
                    if (next.has(g.key)) next.delete(g.key);
                    else next.add(g.key);
                    return next;
                  })}
                >
                  <div>
                    <p className="text-sm font-extrabold text-[#0F172A]">{g.label}</p>
                    <p className="text-[11px] text-[#64748B]">{g.debtorCount} debtor(s) · {g.invoiceCount} invoice(s)</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <span className="text-[#64748B]">Billed <b className="text-[#0F172A]">{money(g.totalBilled)}</b></span>
                    <span className="text-[#64748B]">Received <b className="text-emerald-700">{money(g.totalPaid)}</b></span>
                    <span className="text-[#64748B]">Outstanding <b className="text-rose-700">{money(g.outstanding)}</b></span>
                    <ChevronDown className={`h-4 w-4 text-[#64748B] transition-transform ${expanded.has(g.key) ? "rotate-180" : ""}`} />
                  </div>
                </button>
                {expanded.has(g.key) ? <div className="border-t border-[#E2E8F0] p-3"><DueRowsTable data={g.rows} onDetail={(r) => void openDetail(r)} onPayment={openPayment} canRecordPayment={canRecordPayment} /></div> : null}
              </div>
            ))}
            {(groups.service || []).length === 0 ? <EmptyState title="No services" message="No dues match the current filters." /> : null}
          </div>
        )}

        {/* Pagination */}
        {groupBy === "individual" && !loading && pagination.total > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs">
            <span className="text-[#64748B]">Showing {rows.length} of {pagination.total} invoice(s)</span>
            <div className="flex items-center gap-1">
              <button type="button" className="gp-btn gp-btn-ghost" disabled={pagination.page <= 1} onClick={() => setFilter({ page: Math.max(1, pagination.page - 1) })}>
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <span className="px-2 font-bold text-[#475569]">Page {pagination.page} / {pagination.totalPages}</span>
              <button type="button" className="gp-btn gp-btn-ghost" disabled={pagination.page >= pagination.totalPages} onClick={() => setFilter({ page: Math.min(pagination.totalPages, pagination.page + 1) })}>
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : null}
        {reconciliation ? (
          <p className="pb-2 text-[11px] text-[#94A3B8]">
            Source: {reconciliation.source} · Business date {reconciliation.businessDate} (Asia/Dhaka) · {reconciliation.openInvoiceCount} open invoice(s) · {money(reconciliation.openInvoiceOutstanding)} total
          </p>
        ) : null}
      </div>

      {/* Details modal */}
      <Modal open={Boolean(detailRow)} title={detailRow ? `Due Details — ${detailRow.debtorName}` : "Due Details"} onClose={() => setDetailRow(null)} wide scrollBody>
        {detailRow ? (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
                <p className="mb-2 text-[0.65rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Invoice</p>
                <dl className="grid grid-cols-[120px_1fr] gap-x-2 gap-y-1.5">
                  <dt className="text-[#64748B]">Invoice No</dt><dd className="font-mono font-bold">{detailRow.invoiceNo}</dd>
                  <dt className="text-[#64748B]">Service</dt><dd>{detailRow.purposeName} ({detailRow.categoryLabel})</dd>
                  <dt className="text-[#64748B]">Debtor</dt><dd>{detailRow.debtorName} · {detailRow.debtorType === "agent" ? "Agent" : "Direct passenger"}</dd>
                  <dt className="text-[#64748B]">Passenger</dt><dd>{detailRow.passengerName} {detailRow.paxCode ? `· ${detailRow.paxCode}` : ""}</dd>
                  <dt className="text-[#64748B]">Group / Season</dt><dd>{detailRow.groupName || "—"}</dd>
                  <dt className="text-[#64748B]">Due Date</dt><dd>{detailRow.dueDate ? fmtDate(detailRow.dueDate) : "—"} {detailRow.daysOverdue !== null && detailRow.daysOverdue > 0 ? `(${detailRow.daysOverdue}d overdue)` : ""}</dd>
                  <dt className="text-[#64748B]">Next Departure</dt><dd>{detailRow.nextDepartureAt ? fmtDate(detailRow.nextDepartureAt) : "—"}</dd>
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
                  <Link href={`/travel/invoices/${detailRow.invoiceId}`} className="gp-btn gp-btn-ghost text-xs"><ExternalLink className="h-3.5 w-3.5" /> Open Invoice</Link>
                  <Link href={`/travel/passengers/${detailRow.passengerId}`} className="gp-btn gp-btn-ghost text-xs"><ExternalLink className="h-3.5 w-3.5" /> Passenger</Link>
                  <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void printDebtorStatement(detailRow)}><Printer className="h-3.5 w-3.5" /> Print Statement</button>
                  {canRecordPayment ? (
                    <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => { openPayment(detailRow); setDetailRow(null); }}><Banknote className="h-3.5 w-3.5" /> Receive Payment</button>
                  ) : null}
                </div>
              </div>
            </div>

            {detailLoading ? (
              <p className="py-4 text-center text-xs text-[#64748B]">Loading payment history…</p>
            ) : (
              <>
                {detailRow.hajjRegistrationId ? (
                  <div>
                    <p className="mb-1.5 text-xs font-extrabold text-[#0F172A]">Installment Schedule</p>
                    <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                      <table className="gp-table w-full">
                        <thead><tr><th>#</th><th>Installment</th><th>Due Date</th><th className="text-right">Due</th><th className="text-right">Paid</th><th>Status</th></tr></thead>
                        <tbody>
                          {(detail?.installments || []).length === 0 ? (
                            <tr><td colSpan={6} className="px-3 py-4 text-center text-xs text-[#64748B]">No installment schedule available.</td></tr>
                          ) : (
                            detail?.installments.map((inst, i) => (
                              <tr key={i}>
                                <td className="text-xs">{String(inst.installmentNo || i + 1)}</td>
                                <td className="text-xs">{String(inst.title || "")}</td>
                                <td className="text-xs">{inst.dueDate ? fmtDate(inst.dueDate) : "—"}</td>
                                <td className="gp-money text-right text-xs">{money(inst.amountDue)}</td>
                                <td className="gp-money text-right text-xs text-emerald-700">{money(inst.amountPaid)}</td>
                                <td className="text-xs uppercase">{String(inst.status || "")}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
                <div>
                  <p className="mb-1.5 text-xs font-extrabold text-[#0F172A]">Payment History</p>
                  <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                    <table className="gp-table w-full">
                      <thead><tr><th>Receipt</th><th>Date</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th></tr></thead>
                      <tbody>
                        {(detail?.payments || []).length === 0 ? (
                          <tr><td colSpan={5} className="px-3 py-4 text-center text-xs text-[#64748B]">No payments recorded yet.</td></tr>
                        ) : (
                          detail?.payments.map((p, i) => (
                            <tr key={String(p._id || i)}>
                              <td className="font-mono text-xs font-bold">{String(p.receiptNo || "")}</td>
                              <td className="text-xs">{p.paymentDate ? fmtDate(p.paymentDate) : "—"}</td>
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
              </>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Receive Payment modal */}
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
              Uses the existing invoice payment service — invoice balance, payment receipt and (for Hajj) installment schedule update together.
            </p>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
