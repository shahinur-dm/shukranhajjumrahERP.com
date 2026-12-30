"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, ArrowRight, Banknote, CheckCircle2, Clock3, FileText, Filter, Landmark, RefreshCw, Smartphone, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { AlertBanner, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";

type MoneyRow = { code?: string; name?: string; amount?: number; closingBalance?: number; type?: string };
type ReportData = {
  range: { from: string; to: string };
  profitAndLoss: { totalIncome: number; totalExpenses: number; netProfit: number };
  trialBalance: { rows: MoneyRow[]; openingDifference: number; openingBalanced: boolean };
  cashBook: Array<{ closingBalance: number }>;
  bankBooks: Array<{ closingBalance: number }>;
  mobileBooks: Array<{ closingBalance: number }>;
  receivables: { total: number };
  payables: { total: number };
  serviceProfit: Array<{ service: string; serviceName: string; revenue: number; grossProfit: number }>;
  monthly: Array<{ month: string; income: number; expense: number; profit: number }>;
  monthlyCashFlow: Array<{ month: string; inflow: number; outflow: number; net: number }>;
  control: { unbalancedJournals: number; mappingEnabled: boolean; openingBalanced: boolean; walletGlBalanced: boolean; balanceSheetBalanced: boolean };
};

type MappingData = { config?: { accounts?: Record<string, string> } | null };
type PeriodRow = { periodKey: string; status: string };
type OpeningBatch = { status: string };
type LegacyIssue = { status: string };
type ReconciliationRecord = { status: string };
type CostEstimate = { status: string };
type RefOption = { _id: string; name?: string; fullName?: string; code?: string; purposeCode?: string };
type PendingInvoiceItem = {
  _id: string;
  invoiceNo: string;
  purposeName?: string;
  totalAmount: number;
  approvalStatus: string;
  invoiceDate?: string;
  passengerId?: { fullName?: string; paxCode?: string };
};
type PendingSettlementItem = {
  _id: string;
  settlementNo: string;
  settlementType: "agent" | "vendor";
  partyName: string;
  closingBalance?: number;
  outstandingBalance?: number;
  approvalStatus: string;
  periodType?: string;
};

function todayDhaka() {
  const d = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const y = parts.find((p) => p.type === "year")?.value || "";
  const m = parts.find((p) => p.type === "month")?.value || "";
  const day = parts.find((p) => p.type === "day")?.value || "";
  return { date: `${y}-${m}-${day}`, month: `${y}-${m}`, year: y };
}

function addDaysYmd(baseYmd: string, days: number) {
  const dt = new Date(`${baseYmd}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

async function getData<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return json.data as T;
  } catch {
    return null;
  }
}

function StatCard({ label, value, icon, tone = "slate", href, sub }: { label: string; value: string; icon: React.ReactNode; tone?: "slate" | "emerald" | "sky" | "amber" | "rose"; href?: string; sub?: string }) {
  const toneClass = {
    slate: "border-slate-200 bg-white text-slate-700",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
    sky: "border-sky-200 bg-sky-50 text-sky-800",
    amber: "border-amber-200 bg-amber-50 text-amber-800",
    rose: "border-rose-200 bg-rose-50 text-rose-800",
  }[tone];
  const content = (
    <div className={`rounded-2xl border p-4 shadow-sm transition hover:shadow-md ${toneClass}`}>
      <div className="flex items-center justify-between gap-2"><span className="text-[10px] font-bold uppercase tracking-wider opacity-80">{label}</span>{icon}</div>
      <div className="gp-money mt-2 text-xl font-extrabold">{value}</div>
      {sub ? <div className="mt-1 text-[10px] opacity-70">{sub}</div> : null}
    </div>
  );
  return href ? <Link href={href} className="block">{content}</Link> : content;
}

export default function AccountingDashboardPage() {
  const { date, month, year } = todayDhaka();
  const [rangePreset, setRangePreset] = useState<"today" | "week" | "month" | "year" | "custom">("month");
  const [fromDate, setFromDate] = useState(`${month}-01`);
  const [toDate, setToDate] = useState(date);
  const [agentFilter, setAgentFilter] = useState("");
  const [vendorFilter, setVendorFilter] = useState("");
  const [passengerFilter, setPassengerFilter] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");

  const [agents, setAgents] = useState<RefOption[]>([]);
  const [vendors, setVendors] = useState<RefOption[]>([]);
  const [passengers, setPassengers] = useState<RefOption[]>([]);
  const [purposes, setPurposes] = useState<RefOption[]>([]);

  const [report, setReport] = useState<ReportData | null>(null);
  const [mapping, setMapping] = useState<MappingData | null>(null);
  const [periods, setPeriods] = useState<PeriodRow[]>([]);
  const [pending, setPending] = useState({ openings: 0, legacy: 0, reconciliations: 0, costEstimates: 0, costEstimateAvailable: false });
  const [pendingInvoices, setPendingInvoices] = useState<PendingInvoiceItem[]>([]);
  const [pendingSettlements, setPendingSettlements] = useState<PendingSettlementItem[]>([]);
  const [invoiceApprovalCounts, setInvoiceApprovalCounts] = useState({ draft: 0, pending_approval: 0 });
  const [approvingId, setApprovingId] = useState("");
  const [loading, setLoading] = useState(true);
  const [enablingGl, setEnablingGl] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void Promise.all([
      fetch("/api/travel/agents?limit=200").then((r) => (r.ok ? r.json() : { data: [] })),
      fetch("/api/travel/vendors?limit=200").then((r) => (r.ok ? r.json() : { data: [] })),
      fetch("/api/travel/passengers?limit=200").then((r) => (r.ok ? r.json() : { data: [] })),
      fetch("/api/travel/purposes").then((r) => (r.ok ? r.json() : { data: [] })),
    ]).then(([ag, vn, px, pr]) => {
      setAgents(ag.data || []);
      setVendors(vn.data || []);
      setPassengers(px.data || []);
      setPurposes(pr.data || []);
    }).catch(() => {});
  }, []);

  function applyPreset(preset: "today" | "week" | "month" | "year" | "custom") {
    setRangePreset(preset);
    if (preset === "today") {
      setFromDate(date);
      setToDate(date);
    } else if (preset === "week") {
      setFromDate(addDaysYmd(date, -6));
      setToDate(date);
    } else if (preset === "month") {
      setFromDate(`${month}-01`);
      setToDate(date);
    } else if (preset === "year") {
      setFromDate(`${year}-01-01`);
      setToDate(date);
    }
  }

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const sp = new URLSearchParams({ from: fromDate, to: toDate });
      if (agentFilter) sp.set("agentId", agentFilter);
      if (vendorFilter) sp.set("vendorId", vendorFilter);
      if (passengerFilter) sp.set("passengerId", passengerFilter);
      if (serviceFilter) sp.set("purposeCode", serviceFilter);

      const [
        reportData,
        mappingData,
        periodData,
        openingData,
        legacyData,
        reconciliationData,
        costEstimateData,
        invPendingRes,
        stlPendingRes,
        stlDraftRes,
      ] = await Promise.all([
        getData<ReportData>(`/api/travel/financial-reports?${sp.toString()}`),
        getData<MappingData>("/api/travel/accounting/mapping"),
        getData<PeriodRow[]>("/api/travel/accounting/periods"),
        getData<OpeningBatch[]>("/api/travel/opening-balances?status=pending_approval"),
        getData<LegacyIssue[]>("/api/travel/legacy-reconciliation"),
        getData<{ records?: ReconciliationRecord[] }>(`/api/travel/reconciliation?from=${fromDate}&to=${toDate}`),
        getData<CostEstimate[]>("/api/travel/cost-estimates?status=pending_approval"),
        fetch("/api/travel/invoices?approvalStatus=pending_approval").then((r) => (r.ok ? r.json() : { data: [], approvalCounts: {} })),
        fetch("/api/travel/settlements?approvalStatus=pending_approval").then((r) => (r.ok ? r.json() : { data: [] })),
        fetch("/api/travel/settlements?approvalStatus=draft").then((r) => (r.ok ? r.json() : { data: [] })),
      ]);
      if (!reportData) throw new Error("Could not load the accounting report. Check access and the accounting database connection.");
      setReport(reportData);
      setMapping(mappingData);
      setPeriods(periodData || []);
      setPendingInvoices(invPendingRes.data || []);
      setInvoiceApprovalCounts({
        draft: Number(invPendingRes.approvalCounts?.draft || 0),
        pending_approval: Number(invPendingRes.approvalCounts?.pending_approval || 0),
      });
      setPendingSettlements([...(stlPendingRes.data || []), ...(stlDraftRes.data || [])]);
      setPending({
        openings: Array.isArray(openingData) ? openingData.filter((row) => row.status === "pending_approval").length : 0,
        legacy: Array.isArray(legacyData) ? legacyData.filter((row) => row.status === "pending_approval").length : 0,
        reconciliations: Array.isArray(reconciliationData?.records) ? reconciliationData!.records!.filter((row) => row.status === "pending_approval").length : 0,
        costEstimates: Array.isArray(costEstimateData) ? costEstimateData.filter((row) => row.status === "pending_approval").length : 0,
        costEstimateAvailable: Array.isArray(costEstimateData),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load accounting dashboard.");
    } finally {
      setLoading(false);
    }
  }, [agentFilter, fromDate, passengerFilter, serviceFilter, toDate, vendorFilter]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const metrics = useMemo(() => {
    if (!report) return null;
    const accounts = mapping?.config?.accounts || {};
    const trialRows = report.trialBalance.rows || [];
    const closingOf = (role: string) => {
      const id = accounts[role];
      if (!id) return 0;
      return Number(trialRows.find((row) => (row as MoneyRow & { accountId?: string }).accountId === id)?.closingBalance || 0);
    };
    const cash = report.cashBook.reduce((sum, row) => sum + Number(row.closingBalance || 0), 0);
    const bank = report.bankBooks.reduce((sum, row) => sum + Number(row.closingBalance || 0), 0);
    const mobile = report.mobileBooks.reduce((sum, row) => sum + Number(row.closingBalance || 0), 0);
    const advances = Math.abs(closingOf("advances"));
    const commissionPayable = Math.abs(closingOf("commissionPayable"));
    const currentPeriod = periods.find((row) => row.periodKey === month);
    return {
      cash, bank, mobile, advances, commissionPayable,
      outstandingDues: Number(report.receivables.total || 0) + Number(report.payables.total || 0),
      periodStatus: currentPeriod?.status || "open",
      pendingTotal: pending.openings + pending.legacy + pending.reconciliations + pending.costEstimates,
    };
  }, [report, mapping, periods, month, pending]);

  const maxMonthly = Math.max(1, ...(report?.monthly || []).flatMap((row) => [Math.abs(row.income), Math.abs(row.expense)]));
  const maxCashFlow = Math.max(1, ...(report?.monthlyCashFlow || []).flatMap((row) => [Math.abs(row.inflow), Math.abs(row.outflow)]));

  async function enableGlAutoPosting() {
    setEnablingGl(true);
    setError("");
    try {
      const res = await fetch("/api/travel/accounting/mapping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "auto_enable" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not enable GL auto-posting.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not enable GL auto-posting.");
    } finally {
      setEnablingGl(false);
    }
  }

  async function approveInvoiceQuick(invoiceId: string) {
    setApprovingId(invoiceId);
    setError("");
    try {
      const res = await fetch(`/api/travel/invoices/${invoiceId}/approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not approve invoice");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setApprovingId("");
    }
  }

  async function approveSettlementQuick(settlementId: string) {
    setApprovingId(settlementId);
    setError("");
    try {
      const res = await fetch(`/api/travel/settlements/${settlementId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not approve settlement");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Settlement approval failed");
    } finally {
      setApprovingId("");
    }
  }

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting"
        title="Accounting Dashboard"
        subtitle="Database-derived financial position, service profitability, reconciliation status and pending financial approvals."
        actions={<button type="button" className="gp-btn gp-btn-ghost text-xs" disabled={loading} onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>}
      />

      {/* Global Period & Entity Filters */}
      <div className="dash-panel mb-4 space-y-2.5 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
            <Filter className="h-3.5 w-3.5 text-[#0284C7]" />
            Financial Period &amp; Dimension Filters
          </div>
          <div className="flex flex-wrap gap-1">
            {([
              ["today", "Today"],
              ["week", "This Week"],
              ["month", "This Month"],
              ["year", "This Year"],
              ["custom", "Custom Range"],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  rangePreset === key
                    ? "bg-[#0F172A] text-white"
                    : "border border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <input
            type="date"
            className="gp-input text-xs"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setRangePreset("custom");
            }}
          />
          <input
            type="date"
            className="gp-input text-xs"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setRangePreset("custom");
            }}
          />
          <select className="gp-input text-xs" value={agentFilter} onChange={(e) => setAgentFilter(e.target.value)}>
            <option value="">All Agents</option>
            {agents.map((a) => <option key={a._id} value={a._id}>{a.name || a.code}</option>)}
          </select>
          <select className="gp-input text-xs" value={vendorFilter} onChange={(e) => setVendorFilter(e.target.value)}>
            <option value="">All Vendors</option>
            {vendors.map((v) => <option key={v._id} value={v._id}>{v.name}</option>)}
          </select>
          <select className="gp-input text-xs" value={passengerFilter} onChange={(e) => setPassengerFilter(e.target.value)}>
            <option value="">All Passengers</option>
            {passengers.map((p) => <option key={p._id} value={p._id}>{p.fullName}</option>)}
          </select>
          <select className="gp-input text-xs" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)}>
            <option value="">All Services</option>
            {purposes.map((p) => (
              <option key={p._id} value={p.code || p.purposeCode || ""}>
                {p.name || p.code}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error ? <AlertBanner tone="error" message={error} /> : null}
      {report && !report.control.mappingEnabled ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <b>GL Auto-Posting is disabled:</b> Invoices, payments, and tickets update Cash/Bank wallets &amp; operational P&amp;L, but double-entry Trial Balance journals are paused until GL role &amp; wallet mapping is enabled.
            </div>
          </div>
          <button
            type="button"
            className="gp-btn gp-btn-primary text-xs shrink-0"
            disabled={enablingGl}
            onClick={() => void enableGlAutoPosting()}
          >
            {enablingGl ? "Enabling..." : "Auto-Configure & Enable GL Posting"}
          </button>
        </div>
      ) : null}
      {loading && !report ? <p className="text-sm text-slate-500">Loading accounting dashboard…</p> : null}

      {report && metrics ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total Revenue (month)" value={moneyTk(report.profitAndLoss.totalIncome)} icon={<TrendingUp className="h-4 w-4" />} tone="emerald" href="/travel/financial-reports" sub={`Period ${report.range.from} to ${report.range.to}`} />
            <StatCard label="Total Expenses (month)" value={moneyTk(report.profitAndLoss.totalExpenses)} icon={<TrendingDown className="h-4 w-4" />} tone="rose" href="/travel/financial-reports" />
            <StatCard label="Net Profit (month)" value={moneyTk(report.profitAndLoss.netProfit)} icon={<Activity className="h-4 w-4" />} tone={report.profitAndLoss.netProfit >= 0 ? "emerald" : "rose"} href="/travel/financial-reports" />
            <StatCard label="Outstanding Dues" value={moneyTk(metrics.outstandingDues)} icon={<FileText className="h-4 w-4" />} tone="amber" href="/travel/financial-reports" sub={`AR ${moneyTk(report.receivables.total)} · AP ${moneyTk(report.payables.total)}`} />
            <StatCard label="Cash in Hand" value={moneyTk(metrics.cash)} icon={<Wallet className="h-4 w-4" />} href="/travel/financial-reports" sub="Verified wallet closing" />
            <StatCard label="Bank Balance" value={moneyTk(metrics.bank)} icon={<Landmark className="h-4 w-4" />} href="/travel/financial-reports" sub="Bank accounts only" />
            <StatCard label="Mobile Banking" value={moneyTk(metrics.mobile)} icon={<Smartphone className="h-4 w-4" />} href="/travel/financial-reports" sub="bKash · Nagad · Rocket" />
            <StatCard label="Customer / Agent Advances" value={moneyTk(metrics.advances)} icon={<Banknote className="h-4 w-4" />} href="/travel/financial-reports" />
            <StatCard label="Customer Receivables" value={moneyTk(report.receivables.total)} icon={<FileText className="h-4 w-4" />} href="/travel/financial-reports" />
            <StatCard label="Vendor Payables" value={moneyTk(report.payables.total)} icon={<FileText className="h-4 w-4" />} href="/travel/financial-reports" />
            <StatCard label="Agent Commission Payables" value={moneyTk(metrics.commissionPayable)} icon={<Banknote className="h-4 w-4" />} href="/travel/financial-reports" />
            <StatCard
              label="Pending Smart Invoices"
              value={String(invoiceApprovalCounts.pending_approval + invoiceApprovalCounts.draft)}
              icon={<FileText className="h-4 w-4" />}
              tone={invoiceApprovalCounts.pending_approval + invoiceApprovalCounts.draft > 0 ? "amber" : "emerald"}
              href="/travel/invoices"
              sub={`Pending Approval ${invoiceApprovalCounts.pending_approval} · Draft ${invoiceApprovalCounts.draft}`}
            />
            <StatCard
              label="Pending Settlements"
              value={String(pendingSettlements.length)}
              icon={<CheckCircle2 className="h-4 w-4" />}
              tone={pendingSettlements.length > 0 ? "amber" : "emerald"}
              sub="Agent & Vendor draft/pending statements"
            />
            <StatCard label="Pending Financial Controls" value={String(metrics.pendingTotal)} icon={<Clock3 className="h-4 w-4" />} tone={metrics.pendingTotal ? "amber" : "emerald"} href="/travel/accounting-controls" sub={`Opening ${pending.openings} · Legacy ${pending.legacy} · Recon ${pending.reconciliations}${pending.costEstimateAvailable ? ` · Cost ${pending.costEstimates}` : ""}`} />
          </div>

          {pendingInvoices.length > 0 || pendingSettlements.length > 0 ? (
            <div className="mt-4 grid gap-4 xl:grid-cols-2">
              {pendingInvoices.length > 0 ? (
                <section className="dash-panel p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-extrabold text-[#0F172A]">
                      Smart Invoices Awaiting Approval ({pendingInvoices.length})
                    </h2>
                    <Link href="/travel/invoices" className="text-xs font-bold text-[#0284C7] hover:underline">
                      View All
                    </Link>
                  </div>
                  <div className="mt-2.5 space-y-2">
                    {pendingInvoices.slice(0, 6).map((inv) => (
                      <div key={inv._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-xs">
                        <div>
                          <Link href={`/travel/invoices/${inv._id}`} className="font-mono font-bold text-[#0284C7] hover:underline">
                            {inv.invoiceNo}
                          </Link>
                          <span className="ml-2 font-semibold text-[#0F172A]">{inv.passengerId?.fullName || "Passenger"}</span>
                          <span className="ml-2 text-[#64748B]">{inv.purposeName} · {inv.invoiceDate ? fmtDate(inv.invoiceDate) : ""}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="gp-money font-bold">{moneyTk(inv.totalAmount)}</span>
                          <button
                            type="button"
                            disabled={approvingId === inv._id}
                            className="gp-btn gp-btn-primary px-2.5 py-1 text-[11px]"
                            onClick={() => void approveInvoiceQuick(inv._id)}
                          >
                            {approvingId === inv._id ? "Posting..." : "Approve & Post"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {pendingSettlements.length > 0 ? (
                <section className="dash-panel p-4">
                  <h2 className="text-sm font-extrabold text-[#0F172A]">
                    Draft &amp; Pending Agent / Vendor Settlements ({pendingSettlements.length})
                  </h2>
                  <div className="mt-2.5 space-y-2">
                    {pendingSettlements.slice(0, 6).map((stl) => (
                      <div key={stl._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/50 px-3 py-2 text-xs">
                        <div>
                          <span className="font-mono font-bold text-[#0F172A]">{stl.settlementNo}</span>
                          <span className="ml-1.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#475569]">
                            {stl.settlementType}
                          </span>
                          <span className="ml-2 font-semibold">{stl.partyName}</span>
                          <span className="ml-2 text-[#64748B] capitalize">({(stl.periodType || "custom").replace(/_/g, " ")})</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="gp-money font-bold">{moneyTk(stl.closingBalance ?? stl.outstandingBalance ?? 0)}</span>
                          <button
                            type="button"
                            disabled={approvingId === stl._id}
                            className="gp-btn gp-btn-primary px-2.5 py-1 text-[11px]"
                            onClick={() => void approveSettlementQuick(stl._id)}
                          >
                            {approvingId === stl._id ? "Approving..." : "Approve"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          <div className="mt-4 grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
            <section className="dash-panel p-4">
              <h2 className="text-sm font-extrabold text-[#0F172A]">Monthly Revenue vs Expense</h2>
              <div className="mt-3 space-y-3">
                {report.monthly.length === 0 ? <p className="text-xs text-slate-500">No posted income/expense in this range.</p> : report.monthly.map((row) => (
                  <div key={row.month}>
                    <div className="flex items-center justify-between text-xs"><span className="font-semibold">{row.month}</span><span className="font-bold text-emerald-700">Net {moneyTk(row.profit)}</span></div>
                    <div className="mt-1 space-y-1">
                      <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-emerald-500" style={{ width: `${Math.min(100, Math.abs(row.income) / maxMonthly * 100)}%` }} /></div>
                      <div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-rose-400" style={{ width: `${Math.min(100, Math.abs(row.expense) / maxMonthly * 100)}%` }} /></div>
                    </div>
                    <div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>Income {moneyTk(row.income)}</span><span>Expense {moneyTk(row.expense)}</span></div>
                  </div>
                ))}
              </div>
            </section>
            <section className="dash-panel p-4">
              <h2 className="text-sm font-extrabold text-[#0F172A]">Cash Flow Trend & Reconciliation Status</h2>
              <div className="mt-3 space-y-2">
                {report.monthlyCashFlow.length === 0 ? <p className="text-xs text-slate-500">No wallet movement in this range.</p> : report.monthlyCashFlow.map((row) => (
                  <div key={row.month} className="text-xs">
                    <div className="flex justify-between"><span className="font-semibold">{row.month}</span><span>Net {moneyTk(row.net)}</span></div>
                    <div className="mt-1 flex gap-1">
                      <div className="h-2 flex-1 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-sky-500" style={{ width: `${Math.min(100, Math.abs(row.inflow) / maxCashFlow * 100)}%` }} /></div>
                      <div className="h-2 flex-1 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-amber-400" style={{ width: `${Math.min(100, Math.abs(row.outflow) / maxCashFlow * 100)}%` }} /></div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 grid gap-2 text-[11px]">
                <div className={`flex items-center justify-between rounded-lg border px-3 py-2 ${report.control.openingBalanced ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}><span>Opening trial balance</span><b>{report.control.openingBalanced ? "Balanced" : `Difference ${moneyTk(report.trialBalance.openingDifference)}`}</b></div>
                <div className={`flex items-center justify-between rounded-lg border px-3 py-2 ${report.control.walletGlBalanced ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}><span>Wallet vs journal GL</span><b>{report.control.walletGlBalanced ? "Balanced" : "Difference requires reconciliation"}</b></div>
                <div className={`flex items-center justify-between rounded-lg border px-3 py-2 ${report.control.balanceSheetBalanced ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}><span>Balance Sheet</span><b>{report.control.balanceSheetBalanced ? "Balanced" : "Unbalanced — unresolved opening/retained item"}</b></div>
                <div className={`flex items-center justify-between rounded-lg border px-3 py-2 ${report.control.unbalancedJournals === 0 ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}><span>Posted journals</span><b>{report.control.unbalancedJournals === 0 ? "All balanced" : `${report.control.unbalancedJournals} unbalanced`}</b></div>
              </div>
            </section>
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_1fr]">
            <section className="dash-panel p-4">
              <h2 className="text-sm font-extrabold text-[#0F172A]">Service-wise Profit</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="gp-table min-w-[500px]">
                  <thead><tr><th>Service</th><th className="text-right">Revenue</th><th className="text-right">Gross Profit</th><th className="text-right">Margin</th></tr></thead>
                  <tbody>{report.serviceProfit.length ? report.serviceProfit.map((row) => <tr key={row.service}><td>{row.serviceName || row.service}</td><td className="text-right">{moneyTk(row.revenue)}</td><td className="text-right">{moneyTk(row.grossProfit)}</td><td className="text-right">{row.revenue > 0 ? `${((row.grossProfit / row.revenue) * 100).toFixed(1)}%` : "—"}</td></tr>) : <tr><td colSpan={4} className="text-center text-xs text-slate-500">No service profit data.</td></tr>}</tbody>
                </table>
              </div>
            </section>
            <section className="dash-panel p-4">
              <h2 className="text-sm font-extrabold text-[#0F172A]">Financial Period & Quick Actions</h2>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className={`rounded-lg border px-3 py-2 font-semibold ${metrics.periodStatus === "locked" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>Current period {month}: {metrics.periodStatus}</span>
                <Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost text-xs">Period locks & controls</Link>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Link href="/travel/financial-reports" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Financial Reports <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/opening-balances" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Opening Balances <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/reconciliation" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Wallet / GL Reconciliation <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/legacy-reconciliation" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Legacy Reconciliation <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/sales-bridge" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Sales Bridge <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/cost-estimates" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Estimated vs Actual <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/chart-of-accounts" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Chart of Accounts <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/accounting-controls" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Payroll, Office & Recovery <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/accounting-readiness" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Accounting Readiness Center <ArrowRight className="h-3.5 w-3.5" /></Link>
                <Link href="/travel/accounting-settings" className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:border-sky-300">Accounting Settings &amp; Policies <ArrowRight className="h-3.5 w-3.5" /></Link>
              </div>
            </section>
          </div>

          {pending.openings + pending.legacy + pending.reconciliations + pending.costEstimates > 0 ? (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div><b>Pending approvals:</b> Opening balances {pending.openings} · Legacy issues {pending.legacy} · Reconciliation snapshots {pending.reconciliations}{pending.costEstimateAvailable ? ` · Cost estimates ${pending.costEstimates}` : ""}. Approved financial corrections remain inactive until independent approval.</div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
