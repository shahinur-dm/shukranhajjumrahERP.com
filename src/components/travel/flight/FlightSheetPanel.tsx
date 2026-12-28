"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Banknote,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  Printer,
  RefreshCw,
  Ticket,
  UserRound,
  Users,
  Wallet,
} from "lucide-react";
import { EmptyState, TableSkeleton } from "@/components/ui";
import RecordPaymentModal, { type PayInvoiceLike } from "@/components/travel/RecordPaymentModal";
import { BRAND } from "@/lib/brand";
import { moneyTk } from "@/components/travel/TravelUI";
import type { FlightSheetMonthTab, FlightSheetRow, FlightSheetSummary } from "@/lib/travel/flight-sheet";

type SheetApiResponse = {
  rows: FlightSheetRow[];
  months: FlightSheetMonthTab[];
  summary: FlightSheetSummary;
  agents: Array<{ id: string; name: string; code: string }>;
  permissions?: {
    canRecordPayment?: boolean;
    canApplyDiscount?: boolean;
  };
};

function fmtSheetDate(dateKey: string, iso: string | null): string {
  if (!dateKey && !iso) return "Unscheduled";
  const dt = iso ? new Date(iso) : new Date(`${dateKey}T06:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateKey || "Unscheduled";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Dhaka",
  }).format(dt);
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export default function FlightSheetPanel({
  q,
  from,
  to,
  sortDir,
  version,
  onPaidRefresh,
  onSummaryChange,
}: {
  q: string;
  from: string;
  to: string;
  sortDir: "asc" | "desc";
  version: number;
  onPaidRefresh: (message: string) => void;
  onSummaryChange?: (summary: { totalRows: number; distinctPassengers: number } | null) => void;
}) {
  const [data, setData] = useState<SheetApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [month, setMonth] = useState("");
  const [agentId, setAgentId] = useState("");
  const [dueState, setDueState] = useState("");

  const [payInv, setPayInv] = useState<PayInvoiceLike | null>(null);
  const [payPaxId, setPayPaxId] = useState<string | undefined>(undefined);
  const [payAgents, setPayAgents] = useState<Array<{ _id: string; name: string; agentCode?: string }>>([]);
  const [payBusyId, setPayBusyId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set("q", q.trim());
      if (month) qs.set("month", month);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      if (agentId) qs.set("agentId", agentId);
      if (dueState) qs.set("dueState", dueState);
      qs.set("sortDir", sortDir);

      const res = await fetch(`/api/travel/flights/sheet?${qs.toString()}`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as SheetApiResponse & { message?: string; error?: string };
      if (!res.ok) throw new Error(json.message || json.error || "Could not load automated flight sheet.");
      setData(json);
      if (onSummaryChange && json.summary) {
        onSummaryChange({
          totalRows: json.summary.totalRows,
          distinctPassengers: json.summary.distinctPassengers,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load automated flight sheet.");
    } finally {
      setLoading(false);
    }
  }, [q, month, from, to, agentId, dueState, sortDir, onSummaryChange]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load, version]);

  async function openQuickPay(row: FlightSheetRow) {
    if (!row.primaryInvoiceId || payBusyId) return;
    setPayBusyId(row.id);
    try {
      const [invRes, agRes] = await Promise.all([
        fetch(`/api/travel/invoices/${row.primaryInvoiceId}`, { cache: "no-store" }),
        payAgents.length ? Promise.resolve(null) : fetch("/api/travel/agents", { cache: "no-store" }),
      ]);
      const invJson = await invRes.json().catch(() => ({}));
      if (!invRes.ok || !invJson.data) throw new Error(invJson.message || invJson.error || "Could not open invoice.");
      if (agRes && agRes.ok) {
        const agJson = await agRes.json().catch(() => ({}));
        if (Array.isArray(agJson.data)) setPayAgents(agJson.data);
      }
      setPayPaxId(row.passengerId);
      setPayInv(invJson.data as PayInvoiceLike);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open payment modal.");
    } finally {
      setPayBusyId("");
    }
  }

  function exportCsv() {
    if (!data?.rows.length) return;
    const header = [
      "FLIGHT DATE",
      "NAME",
      "PASSPORT",
      "PAX CODE",
      "ROUTE",
      "GDS PNR",
      "AIRLINES PNR",
      "TICKET NO",
      "AGENT",
      "STATUS / PASSENGER DUE (BDT)",
      "AGENT DUE (BDT)",
      "ISSUED BY",
    ];
    const body = data.rows.map((r) => [
      fmtSheetDate(r.dateKey, r.flightDate),
      r.passengerName,
      r.passportNumber,
      r.paxCode,
      r.route,
      r.gdsPnr,
      r.airlinesPnr,
      r.ticketNumber,
      r.agentName,
      r.passengerDue > 0.004 ? r.passengerDue : r.paymentStatus === "none" ? "NO INVOICE" : "PAID",
      r.agentId && r.agentDue !== null ? r.agentDue : "",
      r.issuedBy,
    ]);
    const csv = "\uFEFF" + [header, ...body].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `flight-sheet-${month || "all"}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function printSheet() {
    if (!data) return;
    const rowsHtml = data.rows
      .map(
        (r) => `<tr>
          <td>${escapeHtml(fmtSheetDate(r.dateKey, r.flightDate))}</td>
          <td><b>${escapeHtml(r.passengerName)}</b></td>
          <td>${escapeHtml(r.passportNumber)}</td>
          <td>${escapeHtml(r.route)}</td>
          <td>${escapeHtml(r.gdsPnr || "—")}</td>
          <td>${escapeHtml(r.airlinesPnr || "—")}</td>
          <td>${escapeHtml(r.agentName)}</td>
          <td style="background:#fef08a;font-weight:700;text-align:right">${escapeHtml(
            r.passengerDue > 0.004 ? moneyTk(r.passengerDue) : r.paymentStatus === "none" ? "No Inv" : "PAID",
          )}</td>
          <td style="text-align:right;font-weight:700">${escapeHtml(
            r.agentId && r.agentDue !== null ? moneyTk(r.agentDue) : "—",
          )}</td>
          <td>${escapeHtml(r.issuedBy || "—")}</td>
        </tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Automated Flight List Sheet</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;margin:16px;color:#0f172a}
        .head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0b1120;padding-bottom:8px;margin-bottom:10px}
        .logos{display:flex;align-items:center;gap:8px}
        .logos img{height:38px;object-fit:contain}
        .div{width:1px;height:28px;background:#cbd5e1}
        h1{font-size:16px;margin:0 0 4px}
        .sub{font-size:11px;color:#475569;margin:0 0 10px}
        table{width:100%;border-collapse:collapse;font-size:10px}
        th,td{border:1px solid #cbd5e1;padding:4px 5px;text-align:left}
        th{background:#0f172a;color:#fff}
        thead{display:table-header-group} tr{page-break-inside:avoid}
        @page{size:A4 landscape;margin:9mm}
      </style></head><body>
      <div class="head">
        <div class="logos"><img src="/shukran-air-logo.png" alt="Shukran"/><span class="div"></span><img src="/separa-overseas-logo.png" alt="Separa"/></div>
        <div style="text-align:right"><strong>${escapeHtml(BRAND.company)}</strong><br/><span style="font-size:11px">${escapeHtml(BRAND.documentTagline)}</span></div>
      </div>
      <h1>Automated Flight List Sheet ${month ? `(${escapeHtml(month)})` : ""}</h1>
      <p class="sub">Passengers: ${data.summary.distinctPassengers} · Customer Due (Direct ${escapeHtml(moneyTk(data.summary.directDue))} + Agent-Billed ${escapeHtml(moneyTk(data.summary.agentBilledDue))}) = ${escapeHtml(moneyTk(data.summary.totalPassengerDue))} · Linked Agents Total Due: ${escapeHtml(moneyTk(data.summary.linkedAgentsTotalDue))}</p>
      <table><thead><tr><th>Flight Date</th><th>Name</th><th>Passport</th><th>Route</th><th>GDS PNR</th><th>Airlines PNR</th><th>Agent</th><th>Status / Due</th><th>Agent Due</th><th>Issued By</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="10">No passenger flight rows found.</td></tr>'}</tbody></table>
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

  const rows = data?.rows || [];
  const summary = data?.summary;

  // Compute date-group subtotals so each date block shows its count & passenger due
  const dateGroupTotals = new Map<string, { count: number; paxIds: Set<string>; due: number }>();
  for (const r of rows) {
    const k = r.dateKey || "unscheduled";
    const g = dateGroupTotals.get(k) || { count: 0, paxIds: new Set<string>(), due: 0 };
    g.count += 1;
    if (!g.paxIds.has(r.passengerId)) {
      g.paxIds.add(r.passengerId);
      g.due = Math.round((g.due + r.passengerDue) * 100) / 100;
    }
    dateGroupTotals.set(k, g);
  }

  return (
    <div className="space-y-3">
      {/* Real-time 4-Card Summary */}
      {summary ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => setDueState("")}
            className="relative overflow-hidden rounded-xl border border-[#BAE6FD] bg-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            style={{ boxShadow: dueState === "" ? "0 0 0 2px #0EA5E933" : undefined }}
          >
            <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#0EA5E9]" />
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[0.66rem] font-extrabold uppercase tracking-wider text-[#0369A1]">Sheet Passengers (Auto)</p>
                <p className="mt-1 text-lg font-extrabold text-[#0F172A]">
                  {summary.distinctPassengers}{" "}
                  <span className="text-xs font-semibold text-[#64748B]">({summary.totalRows} row{summary.totalRows === 1 ? "" : "s"})</span>
                </p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-[#64748B]">
                  {summary.holdCount} with due · {summary.paidCount} paid
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#BAE6FD] bg-[#F0F9FF]">
                <Users className="h-4 w-4 text-[#0284C7]" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setDueState((d) => (d === "paid" ? "" : "paid"))}
            className="relative overflow-hidden rounded-xl border border-[#A7F3D0] bg-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            style={{ boxShadow: dueState === "paid" ? "0 0 0 2px #10B98144" : undefined }}
          >
            <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#10B981]" />
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[0.66rem] font-extrabold uppercase tracking-wider text-[#047857]">Billed vs Collected</p>
                <p className="gp-money mt-1 truncate text-lg font-extrabold text-[#0F172A]">{moneyTk(summary.totalBilled)}</p>
                <p className="mt-0.5 truncate text-[11px] font-semibold text-[#059669]">
                  Collected: {moneyTk(summary.totalCollected)}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#A7F3D0] bg-[#ECFDF5]">
                <CheckCircle2 className="h-4 w-4 text-[#059669]" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setDueState((d) => (d === "hold" ? "" : "hold"))}
            className="relative overflow-hidden rounded-xl border border-[#FECDD3] bg-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            style={{ boxShadow: dueState === "hold" ? "0 0 0 2px #E11D4844" : undefined }}
          >
            <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#E11D48]" />
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[0.66rem] font-extrabold uppercase tracking-wider text-[#BE123C]">Total Customer Due (Hold)</p>
                <p className="gp-money mt-1 truncate text-lg font-extrabold text-[#E11D48]">{moneyTk(summary.totalPassengerDue)}</p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-[#64748B]">
                  Direct {moneyTk(summary.directDue)} + Agent {moneyTk(summary.agentBilledDue)}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#FECDD3] bg-[#FFF1F2]">
                <Banknote className="h-4 w-4 text-[#E11D48]" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setDueState((d) => (d === "due" ? "" : "due"))}
            className="relative overflow-hidden rounded-xl border border-[#DDD6FE] bg-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
            style={{ boxShadow: dueState === "due" ? "0 0 0 2px #7C3AED44" : undefined }}
          >
            <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-[#7C3AED]" />
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[0.66rem] font-extrabold uppercase tracking-wider text-[#6D28D9]">Linked Agents Total Due</p>
                <p className="gp-money mt-1 truncate text-lg font-extrabold text-[#6D28D9]">{moneyTk(summary.linkedAgentsTotalDue)}</p>
                <p className="mt-0.5 truncate text-[11px] font-medium text-[#64748B]">
                  Across {summary.linkedAgentsCount} linked agent(s) · Ledger + Tickets
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DDD6FE] bg-[#F5F3FF]">
                <Wallet className="h-4 w-4 text-[#6D28D9]" />
              </span>
            </div>
          </button>
        </div>
      ) : null}

      {/* Compact Month Tabs + Sheet Controls */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMonth("")}
              className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                month === ""
                  ? "border-[#0B1120] bg-[#0B1120] text-white"
                  : "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:bg-white"
              }`}
            >
              All Months
            </button>
            {(data?.months || []).map((m) => (
              <button
                key={m.monthKey}
                type="button"
                onClick={() => setMonth(month === m.monthKey ? "" : m.monthKey)}
                className={`rounded-full border px-3 py-1 text-xs font-bold transition ${
                  month === m.monthKey
                    ? "border-[#0284C7] bg-[#0284C7] text-white"
                    : "border-[#CBD5E1] bg-[#F8FAFC] text-[#334155] hover:bg-white"
                }`}
              >
                {m.label} ({m.passengerCount})
                {m.passengerDue > 0 ? ` · ${moneyTk(m.passengerDue)}` : ""}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              className="gp-input h-8 w-auto min-w-[165px] text-xs"
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              aria-label="Filter sheet by agent"
            >
              <option value="">All Agents &amp; Direct</option>
              <option value="direct">Direct Clients Only</option>
              {(data?.agents || []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}{a.code ? ` (${a.code})` : ""}
                </option>
              ))}
            </select>
            <select
              className="gp-input h-8 w-auto min-w-[145px] text-xs"
              value={dueState}
              onChange={(e) => setDueState(e.target.value)}
              aria-label="Filter sheet by due state"
            >
              <option value="">All Status / Dues</option>
              <option value="due">Due &gt; 0 (Unsettled)</option>
              <option value="hold">Hold (Due or Docs Pending)</option>
              <option value="paid">Paid Only</option>
            </select>
            <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={() => void load()}>
              <RefreshCw className="h-3.5 w-3.5" /> Sync
            </button>
            <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={exportCsv} disabled={!rows.length}>
              <Download className="h-3.5 w-3.5" /> Export Sheet
            </button>
            <button type="button" className="gp-btn gp-btn-ghost h-8 px-2.5 text-xs" onClick={printSheet} disabled={!rows.length}>
              <Printer className="h-3.5 w-3.5" /> Print Sheet
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          <AlertTriangle className="mr-1 inline h-3.5 w-3.5" /> {error}
        </div>
      ) : null}

      {/* Automated Sheet Table */}
      {loading && !data ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
          <TableSkeleton rows={6} cols={10} />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10">
          <EmptyState
            title="No flight schedule entries found"
            message="Flights added via Flight Operations, issued Air Tickets, or Passport Ticket Processing appear here automatically."
          />
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
          <table className="gp-table w-full text-xs">
            <thead className="sticky top-0 z-10">
              <tr className="bg-[#0F172A] text-white">
                <th className="whitespace-nowrap !bg-[#0F172A] !px-2.5 !py-2.5 !text-white">Flight Date</th>
                <th className="!bg-[#0F172A] !px-2.5 !py-2.5 !text-white">Passenger</th>
                <th className="whitespace-nowrap !bg-[#0F172A] !px-2 !py-2.5 !text-white">Passport</th>
                <th className="whitespace-nowrap !bg-[#0F172A] !px-2 !py-2.5 !text-white">Route</th>
                <th className="whitespace-nowrap !bg-[#0F172A] !px-2 !py-2.5 !text-white">PNR / Ticket</th>
                <th className="!bg-[#0F172A] !px-2 !py-2.5 !text-white">Agent</th>
                <th className="whitespace-nowrap !bg-[#FEF08A] !px-2 !py-2.5 !text-[#0F172A] text-right">Status / Due</th>
                <th className="whitespace-nowrap !bg-[#0F172A] !px-2 !py-2.5 !text-white text-right">Agent Due</th>
                <th className="whitespace-nowrap !bg-[#0F172A] !px-2 !py-2.5 !text-white">Issued By</th>
                <th className="whitespace-nowrap !bg-[#0F172A] !px-2.5 !py-2.5 !text-white text-right">Ledger &amp; Pay</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => {
                const prevKey = idx > 0 ? rows[idx - 1].dateKey || "unscheduled" : null;
                const curKey = r.dateKey || "unscheduled";
                const showDateHeader = curKey !== prevKey;
                const dateStats = dateGroupTotals.get(curKey);
                return (
                  <FragmentRow
                    key={r.id}
                    row={r}
                    showDateHeader={showDateHeader}
                    dateLabel={fmtSheetDate(r.dateKey, r.flightDate)}
                    dateStats={dateStats}
                    canRecordPayment={Boolean(data?.permissions?.canRecordPayment)}
                    payBusy={payBusyId === r.id}
                    onPay={() => void openQuickPay(r)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <RecordPaymentModal
        open={Boolean(payInv)}
        invoice={payInv}
        defaultPassengerId={payPaxId}
        canApplyDiscount={Boolean(data?.permissions?.canApplyDiscount)}
        agents={payAgents}
        onClose={() => setPayInv(null)}
        onCommitted={(msg) => {
          void load();
          onPaidRefresh(msg);
        }}
        onPaid={(msg) => {
          setPayInv(null);
          void load();
          onPaidRefresh(msg);
        }}
      />
    </div>
  );
}

function FragmentRow({
  row: r,
  showDateHeader,
  dateLabel,
  dateStats,
  canRecordPayment,
  payBusy,
  onPay,
}: {
  row: FlightSheetRow;
  showDateHeader: boolean;
  dateLabel: string;
  dateStats?: { count: number; paxIds: Set<string>; due: number };
  canRecordPayment: boolean;
  payBusy: boolean;
  onPay: () => void;
}) {
  return (
    <>
      {showDateHeader ? (
        <tr className="bg-[#F1F5F9]">
          <td colSpan={10} className="px-3 py-1.5 text-[11px] font-extrabold text-[#0F172A]">
            <span>{dateLabel}</span>
            {dateStats ? (
              <span className="ml-3 font-semibold text-[#475569]">
                {dateStats.paxIds.size} Passenger{dateStats.paxIds.size === 1 ? "" : "s"}
                {" · "}
                Date Due: <b className={dateStats.due > 0 ? "text-rose-700" : "text-emerald-700"}>{moneyTk(dateStats.due)}</b>
              </span>
            ) : null}
          </td>
        </tr>
      ) : null}
      <tr className="hover:bg-[#F8FAFC]">
        <td className="whitespace-nowrap !px-2.5 !py-2 text-xs font-semibold text-[#334155]">
          <div>{fmtSheetDate(r.dateKey, r.flightDate)}</div>
          <div className="max-w-[130px] truncate text-[10px] text-[#64748B]" title={`${r.airline || ""} ${r.flightNumber || ""}`}>
            {r.airline ? `${r.airline} ` : ""}{r.flightNumber || ""}
          </div>
        </td>
        <td className="max-w-[175px] !px-2.5 !py-2">
          <Link href={`/travel/passengers/${r.passengerId}`} className="block truncate font-bold text-[#0F172A] hover:text-[#0284C7] hover:underline" title={r.passengerName}>
            {r.passengerName}
          </Link>
          <div className="truncate text-[10px] text-[#64748B]">
            {r.paxCode || "PAX"}{r.mobile ? ` · ${r.mobile}` : ""}
            {r.flightStatus ? ` · ${r.flightStatus}` : ""}
          </div>
        </td>
        <td className="whitespace-nowrap !px-2 !py-2 font-mono text-xs font-semibold text-[#0F172A]">{r.passportNumber || "—"}</td>
        <td className="whitespace-nowrap !px-2 !py-2 font-mono text-xs font-bold text-[#0369A1]">
          <span className="inline-flex items-center rounded-md bg-[#F0F9FF] px-1.5 py-0.5 text-[11px]">{r.route}</span>
        </td>
        <td className="whitespace-nowrap !px-2 !py-2 font-mono text-xs">
          <div className="font-bold text-[#0F172A]">{r.airlinesPnr || r.gdsPnr || "—"}</div>
          {r.gdsPnr && r.airlinesPnr && r.gdsPnr !== r.airlinesPnr ? (
            <div className="text-[10px] text-[#64748B]">GDS: {r.gdsPnr}</div>
          ) : null}
          {r.ticketNumber ? <div className="text-[10px] text-[#64748B]">{r.ticketNumber}</div> : null}
        </td>
        <td className="max-w-[140px] !px-2 !py-2 text-xs">
          {r.agentId ? (
            <Link href={`/travel/agents/${r.agentId}`} className="inline-flex max-w-full items-center gap-1 font-semibold text-[#6D28D9] hover:underline" title={r.agentName}>
              <Building2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{r.agentName}</span>
            </Link>
          ) : (
            <span className="inline-flex items-center gap-1 text-[#475569]">
              <UserRound className="h-3 w-3 shrink-0" /> Direct
            </span>
          )}
        </td>
        <td className="whitespace-nowrap bg-[#FEF9C3]/75 !px-2 !py-2 text-right">
          {r.passengerDue > 0.004 ? (
            <div>
              <span className="gp-money inline-block rounded bg-[#FDE047] px-2 py-0.5 text-xs font-extrabold text-[#0F172A]">
                {moneyTk(r.passengerDue)}
              </span>
              <div className="mt-0.5 text-[10px] font-semibold text-amber-900">
                {r.passengerInvoiceDue > 0 && r.passengerAirTicketDue > 0
                  ? `Inv ${moneyTk(r.passengerInvoiceDue)} + Tkt ${moneyTk(r.passengerAirTicketDue)}`
                  : r.processingPending
                    ? "Hold · Docs Pending"
                    : "Due"}
              </div>
            </div>
          ) : r.paymentStatus === "none" ? (
            <span className="inline-flex rounded-full border border-slate-300 bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600">
              NO INVOICE
            </span>
          ) : (
            <span className="inline-flex rounded-full border border-emerald-300 bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
              PAID
            </span>
          )}
        </td>
        <td className="whitespace-nowrap !px-2 !py-2 text-right">
          {r.agentId && r.agentDue !== null ? (
            <Link
              href={`/travel/agents/${r.agentId}`}
              title={`Agent ledger receivable: Invoices ${moneyTk(r.agentInvoiceDue)} + Air Tickets ${moneyTk(r.agentAirTicketDue)}`}
              className={`gp-money inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-extrabold hover:underline ${
                r.agentDue > 0.004 ? "bg-violet-50 text-[#6D28D9]" : "text-emerald-700"
              }`}
            >
              {moneyTk(r.agentDue)}
              <ExternalLink className="h-3 w-3" />
            </Link>
          ) : (
            <span className="text-xs text-[#94A3B8]">—</span>
          )}
        </td>
        <td className="max-w-[125px] truncate !px-2 !py-2 text-xs text-[#334155]" title={r.issuedBy || "—"}>
          {r.issuedBy || "—"}
        </td>
        <td className="whitespace-nowrap !px-2.5 !py-2 text-right">
          <div className="flex items-center justify-end gap-1">
            <Link
              href={`/travel/passengers/${r.passengerId}`}
              className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
              title="Open passenger ledger & profile"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Ledger
            </Link>
            {r.primaryInvoiceId ? (
              <Link
                href={`/travel/invoices/${r.primaryInvoiceId}`}
                className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                title={`Open invoice ${r.primaryInvoiceNo}`}
              >
                <FileText className="h-3.5 w-3.5" />
              </Link>
            ) : null}
            {canRecordPayment && r.primaryInvoiceId && r.openInvoiceOutstanding > 0.004 ? (
              <button
                type="button"
                className="gp-btn gp-btn-primary px-2 py-1 text-[11px]"
                disabled={payBusy}
                onClick={onPay}
                title="Record payment on linked invoice"
              >
                <CreditCard className="h-3.5 w-3.5" /> {payBusy ? "..." : "Pay"}
              </button>
            ) : r.airTicketId && r.passengerAirTicketDue > 0.004 ? (
              <Link
                href={`/travel/air-tickets?q=${encodeURIComponent(r.ticketCode || r.passportNumber)}`}
                className="gp-btn gp-btn-primary px-2 py-1 text-[11px]"
                title="Settle standalone air ticket in Air Tickets & Manifest"
              >
                <Ticket className="h-3.5 w-3.5" /> Pay
              </Link>
            ) : null}
          </div>
        </td>
      </tr>
    </>
  );
}
