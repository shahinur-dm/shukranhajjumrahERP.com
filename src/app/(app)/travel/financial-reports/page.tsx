"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, Printer, RefreshCw } from "lucide-react";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { TravelPrintLetterhead, moneyTk } from "@/components/travel/TravelUI";

type MoneyRow = { code?: string; name?: string; accountName?: string; amount?: number; debit?: number; credit?: number; openingBalance?: number; closingBalance?: number; type?: string };
type ReportData = {
  range: { from: string; to: string; timezone: string; currency: string };
  control: { journalCount: number; unbalancedJournals: number; mappingEnabled: boolean; ledgerAccounts: number; cashAccounts: number; openingBalanced: boolean; walletGlBalanced: boolean; cachedWalletGlBalanced?: boolean; balanceSheetBalanced: boolean };
  trialBalance: { rows: MoneyRow[]; totalDebit: number; totalCredit: number; balanced: boolean; openingDebit: number; openingCredit: number; openingDifference: number; openingBalanced: boolean };
  profitAndLoss: { income: MoneyRow[]; expenses: MoneyRow[]; totalIncome: number; totalExpenses: number; netProfit: number };
  balanceSheet: { assets: MoneyRow[]; liabilities: MoneyRow[]; equity: MoneyRow[]; currentEarnings: number; totalAssets: number; totalLiabilities: number; totalEquity: number; totalLiabilitiesAndEquity: number; balanced: boolean };
  cashFlow: { openingBalance: number; inflow: number; outflow: number; netChange: number; closingBalance: number; bySource: Array<{ sourceType: string; inflow: number; outflow: number; net: number }> };
  monthlyCashFlow: Array<{ month: string; inflow: number; outflow: number; net: number }>;
  cashBook: Array<{ accountId: string; name: string; openingBalance: number; inflow: number; outflow: number; closingBalance: number; entries: Array<{ date: string; direction: string; amount: number; sourceType: string }> }>;
  bankBooks: Array<{ accountId: string; name: string; type: string; openingBalance: number; inflow: number; outflow: number; closingBalance: number; entries: Array<{ date: string; direction: string; amount: number; sourceType: string }> }>;
  mobileBooks: Array<{ accountId: string; name: string; type: string; openingBalance: number; inflow: number; outflow: number; closingBalance: number; entries: Array<{ date: string; direction: string; amount: number; sourceType: string }> }>;
  walletGlReconciliation: { walletTotal: number; glTotal: number; difference: number; balanced: boolean; cachedGlTotal?: number; cachedDifference?: number; cachedVsDerivedDifference?: number; note?: string; walletAccounts: Array<{ accountId: string; name: string; type: string; closingBalance: number; mappedLedgerCode: string | null; mappedLedgerName: string | null }>; ledgerAccounts: Array<{ ledgerId: string; code: string; name: string; glBalance: number }>; cachedGlRows?: Array<{ ledgerId: string; code: string; name: string; cachedBalance: number }> };
  receivables: { total: number; aging: Array<{ bucket: string; amount: number; count: number }>; invoices: Array<Record<string, unknown>> };
  payables: { total: number; aging: Array<{ bucket: string; amount: number; count: number }>; bills: Array<Record<string, unknown>> };
  agentLedger: Array<Record<string, unknown>>;
  passengerLedger: Array<Record<string, unknown>>;
  vendorLedger: Array<Record<string, unknown>>;
  serviceProfit: Array<{ service: string; serviceName: string; revenue: number; directCost: number; commissionExpense: number; grossProfit: number }>;
  packageProfit: Array<{ service: string; serviceName: string; revenue: number; directCost: number; commissionExpense: number; grossProfit: number }>;
  monthly: Array<{ month: string; income: number; expense: number; profit: number }>;
  yearly: Array<{ year: string; income: number; expense: number; profit: number }>;
  generalLedger: Array<{ id: string; entryNo: string; date: string; memo: string; sourceType: string; sourceNo: string; isReversal: boolean; totalDebit: number; totalCredit: number; lines: Array<{ accountName: string; debit: number; credit: number; memo: string }> }>;
};

const TABS = [
  ["pnl", "Profit & Loss"],
  ["balance", "Balance Sheet"],
  ["trial", "Trial Balance"],
  ["cashflow", "Cash Flow"],
  ["books", "Cash / Bank / Mobile Books"],
  ["due", "Receivables / Payables"],
  ["ledgers", "Agent / Vendor / Passenger"],
  ["service", "Service & Package Profit"],
  ["periodic", "Monthly / Yearly"],
  ["gl", "General Ledger"],
] as const;

const BUCKET_LABEL: Record<string, string> = { current: "Current", "1_30": "1-30 days", "31_60": "31-60 days", "61_90": "61-90 days", "90_plus": "90+ days" };

function htmlEscape(value: unknown) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function csvEscape(value: unknown) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function Table({ columns, rows }: { columns: string[]; rows: Array<Array<React.ReactNode>> }) {
  return (
    <div className="overflow-x-auto">
      <table className="gp-table min-w-[760px]">
        <thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 ? <tr><td colSpan={columns.length} className="text-center text-xs text-slate-500">No data for this period.</td></tr> : rows.map((row, index) => (
            <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TravelFinancialReportsPage() {
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [agentId, setAgentId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [passengerId, setPassengerId] = useState("");
  const [purposeCode, setPurposeCode] = useState("");
  const [agents, setAgents] = useState<Array<{ _id: string; name: string }>>([]);
  const [vendors, setVendors] = useState<Array<{ _id: string; name: string }>>([]);
  const [passengers, setPassengers] = useState<Array<{ _id: string; fullName: string; paxCode?: string }>>([]);
  const [purposes, setPurposes] = useState<Array<{ _id: string; code: string; name: string }>>([]);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("pnl");
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ from, to });
      if (agentId) qs.set("agentId", agentId);
      if (vendorId) qs.set("vendorId", vendorId);
      if (passengerId) qs.set("passengerId", passengerId);
      if (purposeCode) qs.set("purposeCode", purposeCode);
      const res = await fetch(`/api/travel/financial-reports?${qs}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not load financial reports.");
      setData(json.data || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load financial reports.");
    } finally {
      setLoading(false);
    }
  }, [from, to, agentId, vendorId, passengerId, purposeCode]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const [agRes, vnRes, pxRes, purRes] = await Promise.all([
        fetch("/api/travel/agents", { cache: "no-store" }),
        fetch("/api/travel/vendors", { cache: "no-store" }),
        fetch("/api/travel/passengers?limit=200", { cache: "no-store" }),
        fetch("/api/travel/purposes?activeOnly=1", { cache: "no-store" }),
      ]);
      if (agRes.ok) setAgents((await agRes.json()).data || []);
      if (vnRes.ok) setVendors((await vnRes.json()).data || []);
      if (pxRes.ok) setPassengers((await pxRes.json()).data || []);
      if (purRes.ok) setPurposes((await purRes.json()).data || []);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function exportReport(format: "csv" | "xls") {
    if (!data) return;
    const rows: Array<Array<unknown>> = [];
    if (tab === "trial") {
      rows.push(["Code", "Account", "Type", "Opening", "Debit", "Credit", "Closing"]);
      for (const row of data.trialBalance.rows) rows.push([row.code, row.name, row.type, row.openingBalance, row.debit, row.credit, row.closingBalance]);
    } else if (tab === "pnl") {
      rows.push(["Section", "Account", "Amount"]);
      for (const row of data.profitAndLoss.income) rows.push(["Income", row.name, row.amount]);
      for (const row of data.profitAndLoss.expenses) rows.push(["Expense", row.name, row.amount]);
    } else if (tab === "service") {
      rows.push(["Service", "Service Name", "Revenue", "Direct Cost", "Commission Expense", "Gross Profit"]);
      for (const row of data.serviceProfit) rows.push([row.service, row.serviceName, row.revenue, row.directCost, row.commissionExpense, row.grossProfit]);
    } else if (tab === "due") {
      rows.push(["Type", "Reference", "Party", "Outstanding", "Bucket"]);
      for (const row of data.receivables.invoices) rows.push(["AR", row.invoiceNo, row.passengerName || row.agentName, row.outstandingAmount, row.bucket]);
      for (const row of data.payables.bills) rows.push(["AP", row.billNo, row.vendorName, row.outstandingAmount, row.bucket]);
    } else if (tab === "periodic") {
      rows.push(["Period", "Income", "Expense", "Profit"]);
      for (const row of data.monthly) rows.push([row.month, row.income, row.expense, row.profit]);
      for (const row of data.yearly) rows.push([row.year, row.income, row.expense, row.profit]);
    } else {
      rows.push(["Report", "Generated from", data.range.from, data.range.to]);
      rows.push(["Net Profit", data.profitAndLoss.netProfit]);
      rows.push(["Cash Closing", data.cashFlow.closingBalance]);
      rows.push(["Receivables", data.receivables.total]);
      rows.push(["Payables", data.payables.total]);
    }
    let blob: Blob;
    let extension = "csv";
    if (format === "xls") {
      const table = rows.map((row) => `<tr>${row.map((cell) => `<td>${htmlEscape(cell)}</td>`).join("")}</tr>`).join("");
      const html = `<html><head><meta charset="utf-8" /></head><body><table border="1">${table}</table></body></html>`;
      blob = new Blob(["\ufeff", html], { type: "application/vnd.ms-excel;charset=utf-8" });
      extension = "xls";
    } else {
      const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
      blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `shukranhajj-${tab}-${data.range.from}-to-${data.range.to}.${extension}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title="Travel Financial Reports" subtitle={`${from} to ${to} · BDT · Asia/Dhaka`} />
      <div className="no-print">
        <PageHeader
          kicker="Shukran Air International · Accounting"
          title="Financial Reports"
          subtitle="GL-derived Trial Balance, P&L, Balance Sheet, Cash Flow and Books; source-document receivables, payables and ledgers."
          actions={
            <>
              <Link href="/travel/cost-estimates" className="gp-btn gp-btn-ghost">Estimated vs Actual</Link>
              <Link href="/travel/accounting-dashboard" className="gp-btn gp-btn-ghost">Dashboard</Link>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => void load()}><RefreshCw className="h-4 w-4" /> Refresh</button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => exportReport("csv")}><Download className="h-4 w-4" /> Export CSV</button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => exportReport("xls")}><Download className="h-4 w-4" /> Export Excel</button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print / PDF</button>
            </>
          }
        />
      </div>

      {error ? <AlertBanner tone="error" message={error} /> : null}

      <div className="dash-panel no-print grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-6">
        <Field label="From"><input type="date" className="gp-input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="gp-input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Agent">
          <select className="gp-input" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">All agents</option>
            {agents.map((agent) => <option key={agent._id} value={agent._id}>{agent.name}</option>)}
          </select>
        </Field>
        <Field label="Vendor">
          <select className="gp-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            <option value="">All vendors</option>
            {vendors.map((vendor) => <option key={vendor._id} value={vendor._id}>{vendor.name}</option>)}
          </select>
        </Field>
        <Field label="Passenger">
          <select className="gp-input" value={passengerId} onChange={(e) => setPassengerId(e.target.value)}>
            <option value="">All passengers</option>
            {passengers.map((passenger) => <option key={passenger._id} value={passenger._id}>{passenger.fullName} {passenger.paxCode ? `(${passenger.paxCode})` : ""}</option>)}
          </select>
        </Field>
        <Field label="Service">
          <select className="gp-input" value={purposeCode} onChange={(e) => setPurposeCode(e.target.value)}>
            <option value="">All services</option>
            {purposes.map((purpose) => <option key={purpose._id} value={purpose.code}>{purpose.name}</option>)}
          </select>
        </Field>
      </div>

      {loading || !data ? (
        <div className="dash-panel p-4 text-sm text-[#64748B]">Loading financial reports...</div>
      ) : (
        <>
          <div className="no-print flex flex-wrap gap-1.5">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" className={`gp-btn text-xs ${tab === key ? "gp-btn-primary" : "gp-btn-ghost"}`} onClick={() => setTab(key)}>{label}</button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="dash-panel p-3"><p className="text-[11px] font-bold uppercase text-[#64748B]">Net Profit</p><p className="mt-1 text-lg font-extrabold text-[#0F172A]">{moneyTk(data.profitAndLoss.netProfit)}</p></div>
            <div className="dash-panel p-3"><p className="text-[11px] font-bold uppercase text-[#64748B]">Trial Balance</p><p className={`mt-1 text-lg font-extrabold ${data.trialBalance.balanced ? "text-emerald-700" : "text-rose-700"}`}>{data.trialBalance.balanced ? "Balanced" : "Unbalanced"}</p></div>
            <div className="dash-panel p-3"><p className="text-[11px] font-bold uppercase text-[#64748B]">Cash & Bank</p><p className="mt-1 text-lg font-extrabold text-[#0F172A]">{moneyTk(data.cashFlow.closingBalance)}</p></div>
            <div className="dash-panel p-3"><p className="text-[11px] font-bold uppercase text-[#64748B]">Receivables</p><p className="mt-1 text-lg font-extrabold text-[#0F172A]">{moneyTk(data.receivables.total)}</p></div>
            <div className="dash-panel p-3"><p className="text-[11px] font-bold uppercase text-[#64748B]">Payables</p><p className="mt-1 text-lg font-extrabold text-[#0F172A]">{moneyTk(data.payables.total)}</p></div>
          </div>

          <div className="dash-panel p-4">
            <div className="grid gap-2 text-xs sm:grid-cols-3">
              <p className={`rounded-lg border px-3 py-2 font-semibold ${data.control.openingBalanced ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
                Opening Trial Balance: {data.control.openingBalanced ? "Balanced" : `Difference ${moneyTk(data.trialBalance.openingDifference)} (opening debit ${moneyTk(data.trialBalance.openingDebit)} / credit ${moneyTk(data.trialBalance.openingCredit)})`}
              </p>
              <p className={`rounded-lg border px-3 py-2 font-semibold ${data.control.walletGlBalanced ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                Wallet vs journal-derived GL: {data.control.walletGlBalanced ? "Balanced" : `Difference ${moneyTk(data.walletGlReconciliation.difference)} (wallet ${moneyTk(data.walletGlReconciliation.walletTotal)} / GL ${moneyTk(data.walletGlReconciliation.glTotal)})`}
                {data.walletGlReconciliation.cachedGlTotal !== undefined ? <span className="block text-[10px] font-medium">Cached ledger balances differ by {moneyTk(data.walletGlReconciliation.cachedVsDerivedDifference || 0)} (cached-vs-journal). Cached-basis wallet difference {moneyTk(data.walletGlReconciliation.cachedDifference || 0)}.</span> : null}
              </p>
              <p className={`rounded-lg border px-3 py-2 font-semibold ${data.control.balanceSheetBalanced ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
                Balance Sheet: {data.control.balanceSheetBalanced ? "Balanced" : "Unbalanced — resolve opening/reconciliation differences"}
              </p>
            </div>
          </div>

          <div className="dash-panel p-4">
            {tab === "pnl" ? (
              <div className="space-y-5">
                <div>
                  <h2 className="mb-2 text-sm font-extrabold text-[#0F172A]">Profit & Loss ({data.range.from} to {data.range.to})</h2>
                  <Table columns={["Income Account", "Amount"]} rows={data.profitAndLoss.income.map((row) => [row.name, moneyTk(row.amount || 0)])} />
                  <p className="mt-2 text-right text-sm font-extrabold">Total Income: {moneyTk(data.profitAndLoss.totalIncome)}</p>
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-extrabold text-[#0F172A]">Expenses</h3>
                  <Table columns={["Expense Account", "Amount"]} rows={data.profitAndLoss.expenses.map((row) => [row.name, moneyTk(row.amount || 0)])} />
                  <p className="mt-2 text-right text-sm font-extrabold">Total Expenses: {moneyTk(data.profitAndLoss.totalExpenses)}</p>
                </div>
                <p className="rounded-xl bg-[#F0F9FF] p-3 text-right text-base font-extrabold">Net Profit: {moneyTk(data.profitAndLoss.netProfit)}</p>
              </div>
            ) : null}

            {tab === "balance" ? (
              <div className="space-y-5">
                <h2 className="text-sm font-extrabold text-[#0F172A]">Balance Sheet as of {data.range.to}</h2>
                <div>
                  <h3 className="mb-2 text-xs font-extrabold uppercase text-[#0369A1]">Assets</h3>
                  <Table columns={["Account", "Balance"]} rows={data.balanceSheet.assets.map((row) => [row.name, moneyTk(row.amount || 0)])} />
                  <p className="mt-2 text-right text-sm font-extrabold">Total Assets: {moneyTk(data.balanceSheet.totalAssets)}</p>
                </div>
                <div>
                  <h3 className="mb-2 text-xs font-extrabold uppercase text-[#0369A1]">Liabilities</h3>
                  <Table columns={["Account", "Balance"]} rows={data.balanceSheet.liabilities.map((row) => [row.name, moneyTk(row.amount || 0)])} />
                  <p className="mt-2 text-right text-sm font-extrabold">Total Liabilities: {moneyTk(data.balanceSheet.totalLiabilities)}</p>
                </div>
                <div>
                  <h3 className="mb-2 text-xs font-extrabold uppercase text-[#0369A1]">Equity</h3>
                  <Table columns={["Account", "Balance"]} rows={[...data.balanceSheet.equity.map((row) => [row.name, moneyTk(row.amount || 0)]), ["Cumulative Earnings", moneyTk(data.balanceSheet.currentEarnings)]]} />
                  <p className="mt-2 text-right text-sm font-extrabold">Total Liabilities + Equity: {moneyTk(data.balanceSheet.totalLiabilitiesAndEquity)}</p>
                  <p className={`text-right text-xs font-bold ${data.balanceSheet.balanced ? "text-emerald-700" : "text-rose-700"}`}>{data.balanceSheet.balanced ? "Balance sheet balances" : "Balance sheet does not balance"}</p>
                </div>
              </div>
            ) : null}

            {tab === "trial" ? (
              <>
                <h2 className="mb-2 text-sm font-extrabold text-[#0F172A]">Trial Balance ({data.range.from} to {data.range.to})</h2>
                <Table columns={["Code", "Account", "Type", "Opening", "Debit", "Credit", "Closing"]} rows={data.trialBalance.rows.map((row) => [row.code, row.name, row.type, moneyTk(row.openingBalance || 0), moneyTk(row.debit || 0), moneyTk(row.credit || 0), moneyTk(row.closingBalance || 0)])} />
                <p className="mt-2 text-right text-sm font-extrabold">Debit {moneyTk(data.trialBalance.totalDebit)} · Credit {moneyTk(data.trialBalance.totalCredit)} · {data.trialBalance.balanced ? "Balanced" : "Unbalanced"}</p>
                <p className={`mt-1 text-right text-xs font-semibold ${data.trialBalance.openingBalanced ? "text-emerald-700" : "text-rose-700"}`}>Opening balances: debit {moneyTk(data.trialBalance.openingDebit)} · credit {moneyTk(data.trialBalance.openingCredit)} · difference {moneyTk(data.trialBalance.openingDifference)}</p>
              </>
            ) : null}

            {tab === "cashflow" ? (
              <div className="space-y-4">
                <h2 className="text-sm font-extrabold text-[#0F172A]">Cash Flow ({data.range.from} to {data.range.to})</h2>
                <div className="grid gap-3 sm:grid-cols-5">
                  <div><p className="text-[11px] uppercase text-[#64748B]">Opening</p><p className="font-extrabold">{moneyTk(data.cashFlow.openingBalance)}</p></div>
                  <div><p className="text-[11px] uppercase text-[#64748B]">Inflow</p><p className="font-extrabold text-emerald-700">{moneyTk(data.cashFlow.inflow)}</p></div>
                  <div><p className="text-[11px] uppercase text-[#64748B]">Outflow</p><p className="font-extrabold text-rose-700">{moneyTk(data.cashFlow.outflow)}</p></div>
                  <div><p className="text-[11px] uppercase text-[#64748B]">Net Change</p><p className="font-extrabold">{moneyTk(data.cashFlow.netChange)}</p></div>
                  <div><p className="text-[11px] uppercase text-[#64748B]">Closing</p><p className="font-extrabold">{moneyTk(data.cashFlow.closingBalance)}</p></div>
                </div>
                <Table columns={["Source", "Inflow", "Outflow", "Net"]} rows={data.cashFlow.bySource.map((row) => [row.sourceType, moneyTk(row.inflow), moneyTk(row.outflow), moneyTk(row.net)])} />
                <h3 className="text-xs font-extrabold uppercase text-[#0369A1]">Monthly Cash Flow</h3>
                <Table columns={["Month", "Inflow", "Outflow", "Net"]} rows={data.monthlyCashFlow.map((row) => [row.month, moneyTk(row.inflow), moneyTk(row.outflow), moneyTk(row.net)])} />
              </div>
            ) : null}

            {tab === "books" ? (
              <div className="space-y-6">
                {[...data.cashBook, ...data.bankBooks, ...data.mobileBooks].map((book) => (
                  <div key={book.accountId}>
                    <h3 className="text-sm font-extrabold text-[#0F172A]">{book.name} <span className="text-xs font-semibold text-[#64748B]">Opening {moneyTk(book.openingBalance)} · In {moneyTk(book.inflow)} · Out {moneyTk(book.outflow)} · Closing {moneyTk(book.closingBalance)}</span></h3>
                    <Table columns={["Date", "Source", "Direction", "Amount"]} rows={book.entries.map((entry) => [new Date(entry.date).toLocaleDateString("en-GB"), entry.sourceType, entry.direction, moneyTk(entry.amount)])} />
                  </div>
                ))}
              </div>
            ) : null}

            {tab === "due" ? (
              <div className="space-y-6">
                <div>
                  <h2 className="mb-2 text-sm font-extrabold text-[#0F172A]">Accounts Receivable Aging</h2>
                  <Table columns={["Bucket", "Invoices", "Amount"]} rows={data.receivables.aging.map((row) => [BUCKET_LABEL[row.bucket] || row.bucket, row.count, moneyTk(row.amount)])} />
                  <Table columns={["Invoice", "Passenger", "Agent", "Total", "Paid", "Outstanding", "Due / Aging"]} rows={data.receivables.invoices.map((row) => [String(row.invoiceNo || ""), String(row.passengerName || ""), String(row.agentName || "—"), moneyTk(Number(row.totalAmount || 0)), moneyTk(Number(row.paidAmount || 0)), moneyTk(Number(row.outstandingAmount || 0)), `${row.dueDate ? new Date(String(row.dueDate)).toLocaleDateString("en-GB") : "—"} / ${BUCKET_LABEL[String(row.bucket)] || String(row.bucket)}`])} />
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-extrabold text-[#0F172A]">Accounts Payable Aging</h3>
                  <Table columns={["Bucket", "Bills", "Amount"]} rows={data.payables.aging.map((row) => [BUCKET_LABEL[row.bucket] || row.bucket, row.count, moneyTk(row.amount)])} />
                  <Table columns={["Bill", "Vendor", "Total", "Paid", "Outstanding", "Due / Aging"]} rows={data.payables.bills.map((row) => [String(row.billNo || ""), String(row.vendorName || ""), moneyTk(Number(row.totalCost || 0)), moneyTk(Number(row.paidAmount || 0)), moneyTk(Number(row.outstandingAmount || 0)), `${row.dueDate ? new Date(String(row.dueDate)).toLocaleDateString("en-GB") : "—"} / ${BUCKET_LABEL[String(row.bucket)] || String(row.bucket)}`])} />
                </div>
              </div>
            ) : null}

            {tab === "ledgers" ? (
              <div className="space-y-6">
                <div>
                  <h2 className="mb-2 text-sm font-extrabold text-[#0F172A]">Agent Ledger</h2>
                  <Table columns={["Date", "Agent", "Passenger", "Type", "Reference", "Debit", "Credit"]} rows={data.agentLedger.map((row) => [new Date(String(row.date)).toLocaleDateString("en-GB"), String(row.agentName || ""), String(row.passengerName || ""), String(row.type || ""), String(row.referenceNo || ""), moneyTk(Number(row.debit || 0)), moneyTk(Number(row.credit || 0))])} />
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-extrabold text-[#0F172A]">Passenger Ledger</h3>
                  <Table columns={["Date", "Passenger", "Agent", "Type", "Reference", "Debit", "Credit"]} rows={data.passengerLedger.map((row) => [new Date(String(row.date)).toLocaleDateString("en-GB"), String(row.passengerName || ""), String(row.agentName || ""), String(row.type || ""), String(row.referenceNo || ""), moneyTk(Number(row.debit || 0)), moneyTk(Number(row.credit || 0))])} />
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-extrabold text-[#0F172A]">Vendor Ledger</h3>
                  <Table columns={["Vendor", "Bills", "Billed", "Paid", "Outstanding"]} rows={data.vendorLedger.map((row) => [String(row.vendorName || ""), String(row.billCount ?? ""), moneyTk(Number(row.totalBilled || 0)), moneyTk(Number(row.paid || 0)), moneyTk(Number(row.outstanding || 0))])} />
                </div>
              </div>
            ) : null}

            {tab === "service" ? (
              <div className="space-y-5">
                <h2 className="text-sm font-extrabold text-[#0F172A]">Service-wise Profit (posted GL revenue − direct cost − commission expense)</h2>
                <Table columns={["Service", "Service Name", "Revenue", "Direct Cost", "Commission", "Gross Profit"]} rows={data.serviceProfit.map((row) => [row.service, row.serviceName, moneyTk(row.revenue), moneyTk(row.directCost), moneyTk(row.commissionExpense), moneyTk(row.grossProfit)])} />
                <h3 className="text-xs font-extrabold uppercase text-[#0369A1]">Hajj & Umrah Package Profit</h3>
                <Table columns={["Package", "Revenue", "Direct Cost", "Commission", "Gross Profit"]} rows={data.packageProfit.map((row) => [row.serviceName, moneyTk(row.revenue), moneyTk(row.directCost), moneyTk(row.commissionExpense), moneyTk(row.grossProfit)])} />
              </div>
            ) : null}

            {tab === "periodic" ? (
              <div className="space-y-5">
                <h2 className="text-sm font-extrabold text-[#0F172A]">Monthly Financial Summary</h2>
                <Table columns={["Month", "Income", "Expense", "Profit"]} rows={data.monthly.map((row) => [row.month, moneyTk(row.income), moneyTk(row.expense), moneyTk(row.profit)])} />
                <h3 className="text-xs font-extrabold uppercase text-[#0369A1]">Yearly Financial Summary</h3>
                <Table columns={["Year", "Income", "Expense", "Profit"]} rows={data.yearly.map((row) => [row.year, moneyTk(row.income), moneyTk(row.expense), moneyTk(row.profit)])} />
              </div>
            ) : null}

            {tab === "gl" ? (
              <>
                <h2 className="mb-2 text-sm font-extrabold text-[#0F172A]">General Ledger — Posted Journals</h2>
                <Table columns={["Entry", "Date", "Source", "Memo", "Debit", "Credit"]} rows={data.generalLedger.map((journal) => [`${journal.entryNo}${journal.isReversal ? " (reversal)" : ""}`, new Date(String(journal.date)).toLocaleDateString("en-GB"), `${journal.sourceType} ${journal.sourceNo}`, journal.memo, moneyTk(journal.totalDebit), moneyTk(journal.totalCredit)])} />
              </>
            ) : null}
          </div>

          <p className="text-[11px] text-[#64748B]">
            GL sections use posted double-entry journals. Receivables/payables/ledgers use source documents. Journal control: {data.control.journalCount} posted journals, {data.control.unbalancedJournals} unbalanced. All figures in BDT (Asia/Dhaka).
          </p>
        </>
      )}
    </div>
  );
}
