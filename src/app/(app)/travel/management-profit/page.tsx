"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk, TravelPrintLetterhead } from "@/components/travel/TravelUI";

type ProfitItem = {
  invoiceId: string;
  invoiceNo: string;
  passenger?: { fullName?: string; paxCode?: string } | null;
  purposeCode: string;
  clientType: string;
  agentId?: string | null;
  eligibilityDate?: string | null;
  settlementDate?: string | null;
  completionDate?: string | null;
  completionSource?: string;
  revenue: number;
  directCost: number;
  commissionExpense: number;
  margin: number;
  flags: string[];
};

type ProfitReport = {
  period: { from: string; to: string };
  ruleStatus: string;
  rule: Record<string, string>;
  summary: {
    eligibleInvoices: number;
    revenue: number;
    directCost: number;
    commissionExpense: number;
    margin: number;
    ticketRevenue: number;
    ticketCost: number;
    ticketMargin: number;
    ticketCount: number;
    packageRevenue: number;
    packageCost: number;
    packageCommission: number;
    packageMargin: number;
    packageCount: number;
    missingCost: number;
    missingCommission: number;
    itemsWithFlags: number;
    excludedByReason?: Record<string, number>;
  };
  items: ProfitItem[];
  missingData: Array<{ invoiceId: string; invoiceNo: string; flags: string[]; linkedBills: number; commissionRecords: number }>;
};

type AgentOption = { _id: string; name: string; agentCode: string };

const fmt = (d: string | null | undefined) => (d ? fmtDate(d) : "—");

export default function ManagementProfitPage() {
  const now = new Date();
  const [from, setFrom] = useState(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10));
  const [agentId, setAgentId] = useState("");
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [report, setReport] = useState<ProfitReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/travel/agents")
      .then((res) => res.json())
      .then((json) => setAgents(Array.isArray(json.data) ? json.data : []))
      .catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ from, to });
      if (agentId) qs.set("agentId", agentId);
      const res = await fetch(`/api/travel/management-profit?${qs.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not load Management Profit.");
      setReport(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load Management Profit.");
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [from, to, agentId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title="Management Profit (Provisional)" subtitle={`${from} to ${to}`} />
      <div className="no-print">
        <PageHeader
          kicker="Travel Finance · Posted Journals"
          title="Management Profit (Provisional)"
          subtitle="Later of package completion/delivery and full settlement. Revenue, direct costs and commission are read from posted controlled ledger lines; receipts, advances and payouts are excluded from margin."
          actions={
            <div className="flex flex-wrap gap-2">
              <Link href="/travel/finance" className="gp-btn gp-btn-ghost">Back to Finance</Link>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>Print</button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => void load()} disabled={loading}>
                {loading ? "Loading..." : "Refresh"}
              </button>
            </div>
          }
        />
      </div>

      {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}

      <div className="dash-panel grid gap-3 p-3 sm:grid-cols-4 no-print">
        <Field label="From Date"><input type="date" className="gp-input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To Date"><input type="date" className="gp-input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Agent (optional)">
          <select className="gp-input" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">All agents</option>
            {agents.map((a) => <option key={a._id} value={a._id}>{a.name} ({a.agentCode})</option>)}
          </select>
        </Field>
        <div className="flex items-end">
          <button type="button" className="gp-btn gp-btn-primary w-full" onClick={() => void load()} disabled={loading}>{loading ? "Loading..." : "Apply"}</button>
        </div>
      </div>

      {report ? (
        <>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <strong>{report.ruleStatus}.</strong> {report.rule?.eligibility} {report.rule?.packageCompletion} {report.rule?.ticket} {report.rule?.missingData}
          </div>

          <div className="gp-kpi-grid">
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Eligible Tickets</span><p className="gp-money mt-1 text-xl">{report.summary.ticketCount}</p><p className="text-[0.68rem] text-[#64748B]">Margin {moneyTk(report.summary.ticketMargin)}</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Eligible Packages</span><p className="gp-money mt-1 text-xl">{report.summary.packageCount}</p><p className="text-[0.68rem] text-[#64748B]">Margin {moneyTk(report.summary.packageMargin)}</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-emerald-700">Revenue (Eligible)</span><p className="gp-money mt-1 text-xl text-emerald-700">{moneyTk(report.summary.revenue)}</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-rose-700">Direct Cost + Commission</span><p className="gp-money mt-1 text-xl text-rose-700">{moneyTk(report.summary.directCost + report.summary.commissionExpense)}</p></div>
            <div className="gp-card p-3.5 border-l-4 border-l-violet-600"><span className="text-xs font-bold uppercase text-violet-700">Management Profit</span><p className="gp-money mt-1 text-2xl text-violet-700">{moneyTk(report.summary.margin)}</p><p className="text-[0.68rem] text-[#64748B]">From posted journals, eligibility-filtered</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Eligible Invoices</span><p className="gp-money mt-1 text-xl">{report.summary.eligibleInvoices}</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-amber-700">Missing Cost / Commission</span><p className="gp-money mt-1 text-xl text-amber-700">{report.summary.missingCost} / {report.summary.missingCommission}</p><p className="text-[0.68rem] text-[#64748B]">Flagged, not silently treated as zero</p></div>
          </div>

          <div className="dash-panel space-y-2">
            <h2 className="font-bold text-[#0F172A]">Eligible Ticket &amp; Package Margin</h2>
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead>
                  <tr><th>Invoice</th><th>Passenger</th><th>Type</th><th>Eligibility Date</th><th>Completion / Delivery Source</th><th>Revenue</th><th>Direct Cost</th><th>Commission</th><th>Margin</th><th>Flags</th></tr>
                </thead>
                <tbody>
                  {report.items.length === 0 ? (
                    <tr><td colSpan={10} className="p-4 text-center text-xs text-[#64748B]">No eligible ticket or package invoices in this period.</td></tr>
                  ) : report.items.map((item) => (
                    <tr key={item.invoiceId}>
                      <td className="font-mono text-xs">{item.invoiceNo}</td>
                      <td>{item.passenger?.fullName || "—"}</td>
                      <td className="uppercase text-xs">{item.purposeCode}</td>
                      <td>{fmt(item.eligibilityDate)}</td>
                      <td className="text-xs">{item.completionSource === "ticket_delivery" ? "Ticket delivery" : item.completionSource === "umrah_group_completed" ? "Umrah group completed" : item.completionSource || "—"}</td>
                      <td className="gp-money">{moneyTk(item.revenue)}</td>
                      <td className="gp-money">{moneyTk(item.directCost)}</td>
                      <td className="gp-money">{moneyTk(item.commissionExpense)}</td>
                      <td className="gp-money font-bold">{moneyTk(item.margin)}</td>
                      <td className="text-[0.68rem] text-amber-700">{item.flags.length ? item.flags.join(", ") : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {report.missingData.length > 0 ? (
            <div className="dash-panel space-y-2">
              <h2 className="font-bold text-[#0F172A]">Reconciliation Flags</h2>
              <div className="gp-table-wrap">
                <table className="gp-table">
                  <thead><tr><th>Invoice</th><th>Linked Vendor Bills</th><th>Commission Records</th><th>Flags</th></tr></thead>
                  <tbody>
                    {report.missingData.map((m) => (
                      <tr key={m.invoiceId}>
                        <td className="font-mono text-xs">{m.invoiceNo}</td>
                        <td>{m.linkedBills}</td>
                        <td>{m.commissionRecords}</td>
                        <td className="text-xs text-amber-700">{m.flags.join(", ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {report.summary.excludedByReason && Object.keys(report.summary.excludedByReason).length ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#475569]">
              <strong>Not recognized in this period:</strong>{" "}
              {Object.entries(report.summary.excludedByReason).map(([reason, count]) => `${reason} (${count})`).join(" · ")}
            </div>
          ) : null}
        </>
      ) : !loading && !error ? (
        <div className="gp-card p-6 text-sm text-[#64748B]">No Management Profit data for the selected period.</div>
      ) : null}
    </div>
  );
}
