"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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

type ExpenseItem = {
  sourceType: "expense" | "travel_expense" | "payroll";
  sourceId: string;
  sourceRef: string;
  date: string;
  dhakaDate: string;
  category: string;
  categoryGroup: string;
  title: string;
  amount: number;
  costClass: "operating" | "trip_direct";
  included: boolean;
  duplicateOf?: string;
  employeeName?: string;
  note?: string;
};

type ProfitReport = {
  period: { from: string; to: string; timezone?: string };
  ruleStatus: string;
  rule: Record<string, string>;
  scopeNote?: string;
  glPolicy?: Record<string, string>;
  summary: {
    eligibleInvoices: number;
    revenue: number;
    directCost: number;
    commissionExpense: number;
    margin: number;
    serviceMargin?: number;
    sharedGroupCost?: number;
    operatingExpenses?: number;
    tripDirectExpenses?: number;
    payrollExpenses?: number;
    nonPayrollOperatingExpenses?: number;
    operatingProfit?: number;
    monthlyOperatingProfitLoss?: number;
    duplicateSuppressedCount?: number;
    duplicateSuppressedAmount?: number;
    periodCollections?: number;
    periodInvoicePaymentCollections?: number;
    periodAgentReceiptCollections?: number;
    accountsReceivable?: number;
    unallocatedAdvance?: number;
    vendorPayable?: number;
    commissionPayable?: number;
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
  missingData: Array<{ invoiceId: string; invoiceNo: string; flags: string[]; linkedBills: number; sharedAllocations?: number; commissionRecords: number }>;
  expenses?: {
    operatingExpenses: number;
    tripDirectExpenses: number;
    payrollExpenses: number;
    nonPayrollOperatingExpenses: number;
    byCategory: Record<string, number>;
    duplicateSuppressedCount: number;
    duplicateSuppressedAmount: number;
    items: ExpenseItem[];
  };
  balances?: {
    asOf?: string;
    accountsReceivable?: number;
    unallocatedAdvance?: number;
    vendorPayable?: number;
    commissionPayable?: number;
  };
};

type AgentOption = { _id: string; name: string; agentCode: string };

const fmt = (d: string | null | undefined) => (d ? fmtDate(d) : "—");

function dhakaCurrentMonthRange() {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const month = today.slice(0, 7);
  const [year, monthNum] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, "0")}` };
}

export default function ManagementProfitPage() {
  const initialRange = dhakaCurrentMonthRange();
  const [from, setFrom] = useState(initialRange.from);
  const [to, setTo] = useState(initialRange.to);
  const [agentId, setAgentId] = useState("");
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [report, setReport] = useState<ProfitReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const sp = new URLSearchParams(window.location.search);
      const f = sp.get("from");
      const t = sp.get("to");
      const ag = sp.get("agentId");
      if (f && /^\d{4}-\d{2}-\d{2}$/.test(f)) setFrom(f);
      if (t && /^\d{4}-\d{2}-\d{2}$/.test(t)) setTo(t);
      if (ag) setAgentId(ag);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    fetch("/api/travel/agents")
      .then((res) => res.json())
      .then((json) => setAgents(Array.isArray(json.data) ? json.data : []))
      .catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ from, to });
      if (agentId) qs.set("agentId", agentId);
      const res = await fetch(`/api/travel/management-profit?${qs.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not load Management Profit.");
      // Ignore responses from superseded period/agent selections.
      if (requestId !== requestRef.current) return;
      setReport(json.data);
    } catch (err) {
      if (requestId !== requestRef.current) return;
      setError(err instanceof Error ? err.message : "Could not load Management Profit.");
      setReport(null);
    } finally {
      if (requestId === requestRef.current) setLoading(false);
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
          subtitle="Asia/Dhaka month, later of package completion/delivery and full settlement. Eligible service margin comes from posted journals; recorded office expenses, trip-direct costs and paid payroll are shown separately."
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
            <strong>{report.ruleStatus}.</strong> {report.rule?.eligibility} {report.rule?.packageCompletion} {report.rule?.ticket} {report.rule?.overhead} {report.rule?.missingData}
          </div>
          {report.scopeNote ? <p className="text-xs font-medium text-[#475569]">{report.scopeNote}</p> : null}

          <div className="gp-kpi-grid">
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Eligible Tickets</span><p className="gp-money mt-1 text-xl">{report.summary.ticketCount}</p><p className="text-[0.68rem] text-[#64748B]">Margin {moneyTk(report.summary.ticketMargin)}</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Eligible Packages</span><p className="gp-money mt-1 text-xl">{report.summary.packageCount}</p><p className="text-[0.68rem] text-[#64748B]">Margin {moneyTk(report.summary.packageMargin)}</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-emerald-700">Revenue (Eligible)</span><p className="gp-money mt-1 text-xl text-emerald-700">{moneyTk(report.summary.revenue)}</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-rose-700">Direct Cost + Commission</span><p className="gp-money mt-1 text-xl text-rose-700">{moneyTk(report.summary.directCost + report.summary.commissionExpense)}</p><p className="text-[0.68rem] text-[#64748B]">Includes shared group cost {moneyTk(report.summary.sharedGroupCost || 0)}</p></div>
            <div className="gp-card p-3.5 border-l-4 border-l-violet-600"><span className="text-xs font-bold uppercase text-violet-700">Eligible Service Margin</span><p className="gp-money mt-1 text-2xl text-violet-700">{moneyTk(report.summary.margin)}</p><p className="text-[0.68rem] text-[#64748B]">Eligible revenue − direct costs − commission</p></div>
            <div className="gp-card p-3.5 border-l-4 border-l-amber-500"><span className="text-xs font-bold uppercase text-amber-700">Operating Expenses</span><p className="gp-money mt-1 text-xl text-amber-700">{moneyTk(report.summary.operatingExpenses || 0)}</p><p className="text-[0.68rem] text-[#64748B]">Includes payroll {moneyTk(report.summary.payrollExpenses || 0)}; trip direct {moneyTk(report.summary.tripDirectExpenses || 0)}</p></div>
            <div className={`gp-card p-3.5 border-l-4 ${(report.summary.operatingProfit || 0) >= 0 ? "border-l-emerald-600" : "border-l-rose-600"}`}><span className="text-xs font-bold uppercase text-[#0F172A]">Operating Profit / Loss</span><p className={`gp-money mt-1 text-2xl ${(report.summary.operatingProfit || 0) >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{moneyTk(report.summary.operatingProfit || 0)}</p><p className="text-[0.68rem] text-[#64748B]">Eligible service margin less office/payroll and trip-direct expenses</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#64748B]">Eligible Invoices</span><p className="gp-money mt-1 text-xl">{report.summary.eligibleInvoices}</p></div>
            <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-amber-700">Missing Cost / Commission</span><p className="gp-money mt-1 text-xl text-amber-700">{report.summary.missingCost} / {report.summary.missingCommission}</p><p className="text-[0.68rem] text-[#64748B]">Flagged, not silently treated as zero</p></div>
          </div>

          <div className="dash-panel space-y-2">
            <h2 className="font-bold text-[#0F172A]">Collections &amp; Balances (separate from profit)</h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="text-[0.68rem] font-bold uppercase text-emerald-700">Period Collections</div>
                <div className="gp-money mt-1 text-lg font-bold text-emerald-700">{moneyTk(report.summary.periodCollections || 0)}</div>
                <div className="text-[0.66rem] text-[#64748B]">Invoice payments {moneyTk(report.summary.periodInvoicePaymentCollections || 0)} · agent receipts {moneyTk(report.summary.periodAgentReceiptCollections || 0)}</div>
                <Link href="/travel/finance" className="mt-1 inline-block text-[0.68rem] font-bold text-emerald-700 hover:underline">Open vendor-finance module</Link>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                <div className="text-[0.68rem] font-bold uppercase text-rose-700">Accounts Receivable (current)</div>
                <div className="gp-money mt-1 text-lg font-bold text-rose-700">{moneyTk(report.balances?.accountsReceivable ?? report.summary.accountsReceivable ?? 0)}</div>
                <Link href="/travel/due-list" className="mt-1 inline-block text-[0.68rem] font-bold text-rose-700 hover:underline">Open Master Due List</Link>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
                <div className="text-[0.68rem] font-bold uppercase text-sky-700">Unallocated Advances (current)</div>
                <div className="gp-money mt-1 text-lg font-bold text-sky-700">{moneyTk(report.balances?.unallocatedAdvance ?? report.summary.unallocatedAdvance ?? 0)}</div>
                <Link href="/travel/agents" className="mt-1 inline-block text-[0.68rem] font-bold text-sky-700 hover:underline">Open Agents</Link>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="text-[0.68rem] font-bold uppercase text-amber-700">Vendor Payable (current)</div>
                <div className="gp-money mt-1 text-lg font-bold text-amber-700">{moneyTk(report.balances?.vendorPayable ?? report.summary.vendorPayable ?? 0)}</div>
                <Link href="/travel/vendors" className="mt-1 inline-block text-[0.68rem] font-bold text-amber-700 hover:underline">Open Vendors</Link>
              </div>
              <div className="rounded-xl border border-violet-200 bg-violet-50 p-3">
                <div className="text-[0.68rem] font-bold uppercase text-violet-700">Commission Payable (current)</div>
                <div className="gp-money mt-1 text-lg font-bold text-violet-700">{moneyTk(report.balances?.commissionPayable ?? report.summary.commissionPayable ?? 0)}</div>
                <Link href="/travel/agents" className="mt-1 inline-block text-[0.68rem] font-bold text-violet-700 hover:underline">Open Agents</Link>
              </div>
            </div>
            {report.glPolicy ? (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-[0.7rem] text-[#475569]">
                <strong className="text-[#0F172A]">GL policy / timing:</strong> {report.glPolicy.serviceMargin} {report.glPolicy.overhead} {report.glPolicy.timingDifference}
              </div>
            ) : null}
          </div>

          <div className="dash-panel space-y-2">
            <h2 className="font-bold text-[#0F172A]">Office Expenses, Payroll &amp; Trip Direct Costs</h2>
            <div className="flex flex-wrap gap-2">
              {Object.entries(report.expenses?.byCategory || {}).map(([category, amount]) => (
                <span key={category} className="rounded-full border border-[#E2E8F0] bg-white px-2.5 py-1 text-[0.7rem] font-semibold text-[#334155]">
                  {category}: {moneyTk(amount)}
                </span>
              ))}
              {report.expenses?.duplicateSuppressedCount ? (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[0.7rem] font-semibold text-amber-800">
                  Duplicate source rows suppressed: {report.expenses.duplicateSuppressedCount} ({moneyTk(report.expenses.duplicateSuppressedAmount)})
                </span>
              ) : null}
            </div>
            <div className="gp-table-wrap">
              <table className="gp-table">
                <thead><tr><th>Date</th><th>Source</th><th>Category</th><th>Title</th><th>Cost Class</th><th>Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {(report.expenses?.items || []).length === 0 ? (
                    <tr><td colSpan={7} className="p-4 text-center text-xs text-[#64748B]">No office expense or payroll rows in this period.</td></tr>
                  ) : (report.expenses?.items || []).map((item) => (
                    <tr key={`${item.sourceType}-${item.sourceId}-${item.title}`} className={item.included ? "" : "opacity-50"}>
                      <td>{fmt(item.dhakaDate)}</td>
                      <td>
                        <Link
                          href={item.sourceType === "travel_expense" ? "/travel/finance" : item.sourceType === "payroll" ? "/hr/payroll" : "/expenses"}
                          className="text-xs font-bold text-[#0284C7] hover:underline"
                          title={item.sourceRef || item.sourceId}
                        >
                          {item.sourceType === "travel_expense" ? "Travel Expense" : item.sourceType === "payroll" ? "Payroll" : "Office Expense"}
                        </Link>
                        <div className="text-[0.62rem] text-[#64748B]">{item.sourceRef || item.sourceId.slice(-8)}</div>
                      </td>
                      <td>{item.categoryGroup}<div className="text-[0.62rem] text-[#64748B]">{item.category}</div></td>
                      <td className="text-xs">{item.title}</td>
                      <td className="text-xs">{item.costClass === "trip_direct" ? "Trip Direct" : "Operating"}</td>
                      <td className="gp-money">{moneyTk(item.amount)}</td>
                      <td className="text-[0.65rem] font-semibold">{item.included ? "Included once" : "Duplicate suppressed"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
                      <td className="font-mono text-xs"><Link href={`/travel/invoices/${item.invoiceId}`} className="font-bold text-[#0284C7] hover:underline">{item.invoiceNo}</Link></td>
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
