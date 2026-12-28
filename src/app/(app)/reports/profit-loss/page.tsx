"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BarChart3,
  Briefcase,
  CheckCircle2,
  Database,
  Download,
  Plane,
  Printer,
  Receipt,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { EmptyState } from "@/components/ui";
import { DualBrandLogos } from "@/components/BrandLogo";
import { formatTk } from "@/lib/payroll";
import { cn, formatBDT } from "@/lib/utils";

type PnLAnalytics = {
  revenue: {
    total: number;
    collected: number;
    receivable: number;
    travelInvoices: { count: number; total: number; paid: number; due: number };
    airTickets: { count: number; total: number; paid: number; due: number };
    posSales: { count: number; total: number };
  };
  directCosts: {
    total: number;
    vendorBills: { count: number; total: number; due: number };
    airTicketCosts: { total: number; paid: number; due: number };
    commissions: { count: number; total: number };
    purchases: { count: number; total: number };
    tripDirectExpenses: number;
  };
  expenses: {
    totalAll: number;
    operatingOverhead: number;
    payrollExpenses: number;
    nonPayrollOperating: number;
    tripDirectExpenses: number;
    byCategory: Array<{ name: string; amount: number }>;
  };
  payroll: {
    totalSlips: number;
    paidCount: number;
    draftCount: number;
    paidAmount: number;
    draftAmount: number;
    slips: Array<{
      _id: string;
      slipNo: string;
      employeeName: string;
      periodLabel: string;
      netPay: number;
      status: string;
      paymentMethod?: string;
    }>;
  };
  profit: {
    grossProfit: number;
    netProfit: number;
    grossMarginPct: number;
    netMarginPct: number;
  };
  accounts: Array<{ _id: string; name: string; type: string; balance: number }>;
  monthlyTrend: Array<{
    key: string;
    label: string;
    revenue: number;
    directCost: number;
    expense: number;
    netProfit: number;
  }>;
};

export default function SmartProfitLossPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [preset, setPreset] = useState<"all" | "month" | "30d" | "year">("all");
  const [analytics, setAnalytics] = useState<PnLAnalytics | null>(null);
  const [summaryRows, setSummaryRows] = useState<Array<{ label: string; value: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (from) sp.set("from", from);
      if (to) sp.set("to", to);
      const res = await fetch(`/api/reports/profit-loss?${sp}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error("fail");
      setSummaryRows(json.rows || []);
      if (json.analytics) setAnalytics(json.analytics);
    } catch {
      setMsg("Could not load Profit & Loss analytics.");
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  function applyPreset(next: "all" | "month" | "30d" | "year") {
    setPreset(next);
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if (next === "all") {
      setFrom("");
      setTo("");
    } else if (next === "month") {
      setFrom(`${todayStr.slice(0, 7)}-01`);
      setTo(todayStr);
    } else if (next === "30d") {
      const d = new Date(now.getTime() - 29 * 86_400_000);
      setFrom(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
      setTo(todayStr);
    } else if (next === "year") {
      setFrom(`${now.getFullYear()}-01-01`);
      setTo(todayStr);
    }
  }

  async function seedExpensesDemo() {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/expenses/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "seed_demo" }),
      });
      const json = await res.json();
      if (res.ok) {
        setMsg(
          json.result?.alreadySeeded
            ? "Expense demo data is already active."
            : `Loaded ${json.result?.expenses || 0} smart expense entries into P&L.`,
        );
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const header = ["Section", "Item", "Amount (BDT)"];
    const lines = [
      ...summaryRows.map((r) => `"Summary","${r.label.replace(/"/g, '""')}",${r.value}`),
      ...(analytics?.expenses.byCategory || []).map((c) => `"Expense Category","${c.name.replace(/"/g, '""')}",${c.amount}`),
    ];
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shukran-profit-loss-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const maxTrendVal = Math.max(
    1,
    ...(analytics?.monthlyTrend || []).flatMap((m) => [m.revenue, m.directCost + m.expense]),
  );
  const maxExpCat = Math.max(1, ...(analytics?.expenses.byCategory || []).map((c) => c.amount));
  const netProfitPositive = (analytics?.profit.netProfit || 0) >= 0;

  return (
    <div className="gp-desk space-y-4">
      {/* Dual-Branded A4 Print Header */}
      <div className="hidden print:flex items-center justify-between border-b border-slate-300 pb-3">
        <DualBrandLogos size="invoice" className="h-12 w-48" />
        <div className="text-right">
          <h2 className="text-lg font-extrabold text-slate-900">CONSOLIDATED PROFIT &amp; LOSS STATEMENT</h2>
          <p className="text-xs text-slate-600">
            {from || to ? `${from || "Start"} to ${to || "Present"}` : "All Periods"} · Net Profit:{" "}
            {formatTk(analytics?.profit.netProfit || 0)}
          </p>
        </div>
      </div>

      {/* Vibrant Financial Analytics Hero */}
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)] no-print"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #102A43 50%, #1D264F 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #10B981 0%, transparent 70%)" }}
        />
        <div
          className="pointer-events-none absolute -bottom-24 left-1/3 h-52 w-52 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, #8B5CF6 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN FINANCIAL INTELLIGENCE · CONSOLIDATED P&amp;L
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight !text-white">Smart Profit &amp; Loss Report</h1>
            <p className="mt-1 text-xs text-slate-300">
              Live consolidation across Umrah &amp; Hajj Invoices, Air Tickets, Vendor Bills, Expenses &amp; Payroll Payslips.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void seedExpensesDemo()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/20 px-3 text-xs font-bold text-sky-100 hover:bg-sky-500/30 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" /> {busy ? "Seeding..." : "Load Expense Demo"}
            </button>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 text-xs font-bold text-white shadow-lg shadow-emerald-500/25 hover:brightness-110 cursor-pointer"
            >
              <Printer className="h-4 w-4" /> Print A4 Statement
            </button>
          </div>
        </div>
      </section>

      {/* Date Presets & Custom Range Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm no-print">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: "All Time" },
              { id: "month", label: "This Month" },
              { id: "30d", label: "Last 30 Days" },
              { id: "year", label: "This Year" },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-bold cursor-pointer transition",
                preset === p.id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            className="gp-input !h-9 !w-36 text-xs"
            value={from}
            onChange={(e) => {
              setPreset("all");
              setFrom(e.target.value);
            }}
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            className="gp-input !h-9 !w-36 text-xs"
            value={to}
            onChange={(e) => {
              setPreset("all");
              setTo(e.target.value);
            }}
          />
          <Link href="/reports" className="gp-btn gp-btn-ghost text-xs">
            All Reports
          </Link>
        </div>
      </div>

      {msg ? (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800 no-print">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
        </p>
      ) : null}

      {loading || !analytics ? (
        <EmptyState message="Computing live ERP Profit & Loss..." />
      ) : (
        <>
          {/* 4 Colorful KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Total Revenue</p>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm">
                  <TrendingUp className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-1 gp-money text-2xl font-extrabold text-slate-900">{formatTk(analytics.revenue.total)}</p>
              <p className="mt-1 text-xs text-slate-600">
                Collected <b className="text-emerald-700">{formatTk(analytics.revenue.collected)}</b> · Due{" "}
                <b className="text-rose-600">{formatTk(analytics.revenue.receivable)}</b>
              </p>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Direct Costs &amp; COGS</p>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm">
                  <Plane className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-1 gp-money text-2xl font-extrabold text-amber-800">{formatTk(analytics.directCosts.total)}</p>
              <p className="mt-1 text-xs text-slate-600">
                Tickets {formatTk(analytics.directCosts.airTicketCosts.total)} · Bills {formatTk(analytics.directCosts.vendorBills.total)}
              </p>
            </div>

            <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">Operating &amp; Payroll</p>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm">
                  <TrendingDown className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-1 gp-money text-2xl font-extrabold text-rose-700">{formatTk(analytics.expenses.operatingOverhead)}</p>
              <p className="mt-1 text-xs text-slate-600">
                Payroll <b className="text-violet-700">{formatTk(analytics.expenses.payrollExpenses)}</b> · Office{" "}
                <b>{formatTk(analytics.expenses.nonPayrollOperating)}</b>
              </p>
            </div>

            <div
              className={cn(
                "rounded-2xl border p-4 shadow-sm",
                netProfitPositive
                  ? "border-emerald-200 bg-gradient-to-br from-emerald-50 to-white"
                  : "border-rose-300 bg-gradient-to-br from-rose-50 to-white",
              )}
            >
              <div className="flex items-center justify-between">
                <p
                  className={cn(
                    "text-[11px] font-extrabold uppercase tracking-wider",
                    netProfitPositive ? "text-emerald-700" : "text-rose-700",
                  )}
                >
                  Net Profit / (Loss)
                </p>
                <span
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-sm",
                    netProfitPositive
                      ? "bg-gradient-to-br from-emerald-500 to-teal-600"
                      : "bg-gradient-to-br from-rose-500 to-red-600",
                  )}
                >
                  <Wallet className="h-4 w-4" />
                </span>
              </div>
              <p
                className={cn(
                  "mt-1 gp-money text-2xl font-extrabold",
                  netProfitPositive ? "text-emerald-700" : "text-rose-700",
                )}
              >
                {formatTk(analytics.profit.netProfit)}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Gross Margin <b>{analytics.profit.grossMarginPct}%</b> · Net Margin <b>{analytics.profit.netMarginPct}%</b>
              </p>
            </div>
          </div>

          {/* 3 Visual Analytics Panels: Revenue Mix, Expense Breakdown, 6-Month Cash Trend */}
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Revenue Stream Mix */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-slate-900">Revenue Streams</h2>
                <Link href="/travel/invoices" className="inline-flex items-center gap-0.5 text-xs font-bold text-sky-600 hover:underline">
                  Invoices <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
              {[
                {
                  label: `Umrah / Hajj Invoices (${analytics.revenue.travelInvoices.count})`,
                  val: analytics.revenue.travelInvoices.total,
                  sub: `Due ${formatTk(analytics.revenue.travelInvoices.due)}`,
                  bar: "from-sky-500 to-blue-600",
                },
                {
                  label: `Air Tickets (${analytics.revenue.airTickets.count})`,
                  val: analytics.revenue.airTickets.total,
                  sub: `Due ${formatTk(analytics.revenue.airTickets.due)}`,
                  bar: "from-emerald-500 to-teal-500",
                },
                {
                  label: `POS / Other Sales (${analytics.revenue.posSales.count})`,
                  val: analytics.revenue.posSales.total,
                  sub: "Finalized",
                  bar: "from-violet-500 to-indigo-500",
                },
              ].map((stream) => {
                const pct = analytics.revenue.total > 0 ? Math.min(100, Math.round((stream.val / analytics.revenue.total) * 100)) : 0;
                return (
                  <div key={stream.label} className="space-y-1 text-xs">
                    <div className="flex justify-between font-bold text-slate-800">
                      <span>{stream.label}</span>
                      <span className="gp-money">{formatTk(stream.val)}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full bg-gradient-to-r ${stream.bar}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>{pct}% share</span>
                      <span>{stream.sub}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Expense Breakdown by Category */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-slate-900">Operating &amp; Payroll Breakdown</h2>
                <Link href="/expenses" className="inline-flex items-center gap-0.5 text-xs font-bold text-rose-600 hover:underline">
                  Manage <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
              {analytics.expenses.byCategory.length === 0 ? (
                <p className="text-xs text-slate-400 py-4">No operating or payroll expenses recorded in this period.</p>
              ) : (
                <div className="space-y-2">
                  {analytics.expenses.byCategory.slice(0, 6).map((cat) => {
                    const pct = Math.min(100, Math.round((cat.amount / maxExpCat) * 100));
                    return (
                      <div key={cat.name} className="text-xs">
                        <div className="flex justify-between font-bold text-slate-700">
                          <span className="truncate">{cat.name}</span>
                          <span className="gp-money">{formatTk(cat.amount)}</span>
                        </div>
                        <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 6-Month Visual Bar Comparison */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <BarChart3 className="h-4 w-4 text-sky-600" /> 6-Month Revenue vs Cost
                </h2>
                <span className="text-[10px] font-bold text-slate-400">Live Trend</span>
              </div>
              <div className="grid grid-cols-6 gap-2 pt-2 h-36 items-end">
                {analytics.monthlyTrend.map((m) => {
                  const revH = Math.max(4, Math.round((m.revenue / maxTrendVal) * 100));
                  const costH = Math.max(4, Math.round(((m.directCost + m.expense) / maxTrendVal) * 100));
                  return (
                    <div key={m.key} className="flex flex-col items-center gap-1 h-full justify-end">
                      <div className="flex items-end gap-1 h-24 w-full justify-center">
                        <div
                          className="w-2.5 rounded-t bg-gradient-to-t from-sky-500 to-cyan-400"
                          style={{ height: `${revH}%` }}
                          title={`Revenue: ${formatTk(m.revenue)}`}
                        />
                        <div
                          className="w-2.5 rounded-t bg-gradient-to-t from-rose-500 to-amber-400"
                          style={{ height: `${costH}%` }}
                          title={`Cost & Expense: ${formatTk(m.directCost + m.expense)}`}
                        />
                      </div>
                      <span className="text-[10px] font-bold text-slate-500">{m.label}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-center gap-4 text-[10px] font-bold text-slate-500">
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-sky-500" /> Revenue
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-rose-500" /> Costs &amp; Expense
                </span>
              </div>
            </div>
          </div>

          {/* Consolidated P&L Statement Table + Live Payslip & Wallet Snapshot */}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h2 className="text-sm font-extrabold text-slate-900">Consolidated Income &amp; Expenditure Statement</h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                  Zero Double-Counting
                </span>
              </div>
              <table className="gp-table gp-table-compact">
                <thead>
                  <tr>
                    <th>Line Item / Account Head</th>
                    <th>Source Module</th>
                    <th className="text-right">Amount (BDT)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="font-bold text-slate-900">Umrah, Hajj &amp; Visa Invoices</td>
                    <td><Link href="/travel/invoices" className="text-xs font-bold text-sky-600 hover:underline">Smart Invoices</Link></td>
                    <td className="gp-money text-right font-bold text-slate-900">{formatBDT(analytics.revenue.travelInvoices.total, "en")}</td>
                  </tr>
                  <tr>
                    <td className="font-bold text-slate-900">Standalone Air Ticket Sales</td>
                    <td><Link href="/travel/air-tickets" className="text-xs font-bold text-sky-600 hover:underline">Air Tickets &amp; Manifest</Link></td>
                    <td className="gp-money text-right font-bold text-slate-900">{formatBDT(analytics.revenue.airTickets.total, "en")}</td>
                  </tr>
                  {analytics.revenue.posSales.total > 0 ? (
                    <tr>
                      <td className="font-bold text-slate-900">Sales &amp; POS Orders</td>
                      <td className="text-xs text-slate-500">Sales Ledger</td>
                      <td className="gp-money text-right font-bold text-slate-900">{formatBDT(analytics.revenue.posSales.total, "en")}</td>
                    </tr>
                  ) : null}
                  <tr className="bg-sky-50/70">
                    <td className="font-extrabold text-sky-900">Total Consolidated Revenue</td>
                    <td className="text-xs font-bold text-sky-700">All Income Streams</td>
                    <td className="gp-money text-right font-extrabold text-sky-900">{formatBDT(analytics.revenue.total, "en")}</td>
                  </tr>
                  <tr>
                    <td className="text-slate-700">Less: Vendor Bills &amp; Direct Cost</td>
                    <td><Link href="/travel/vendors" className="text-xs font-bold text-amber-700 hover:underline">Vendor Pay &amp; P&amp;L</Link></td>
                    <td className="gp-money text-right font-semibold text-rose-600">-{formatBDT(analytics.directCosts.vendorBills.total, "en")}</td>
                  </tr>
                  <tr>
                    <td className="text-slate-700">Less: Air Ticket Airline/Consolidator Cost</td>
                    <td><Link href="/travel/air-tickets" className="text-xs font-bold text-amber-700 hover:underline">Ticket Payable</Link></td>
                    <td className="gp-money text-right font-semibold text-rose-600">-{formatBDT(analytics.directCosts.airTicketCosts.total, "en")}</td>
                  </tr>
                  <tr>
                    <td className="text-slate-700">Less: Agent Commissions &amp; Trip Direct Costs</td>
                    <td><Link href="/travel/agents" className="text-xs font-bold text-amber-700 hover:underline">Agents &amp; Trips</Link></td>
                    <td className="gp-money text-right font-semibold text-rose-600">
                      -{formatBDT(analytics.directCosts.commissions.total + analytics.directCosts.tripDirectExpenses + analytics.directCosts.purchases.total, "en")}
                    </td>
                  </tr>
                  <tr className="bg-slate-50">
                    <td className="font-extrabold text-slate-900">Gross Profit</td>
                    <td className="text-xs font-bold text-slate-500">Margin {analytics.profit.grossMarginPct}%</td>
                    <td className="gp-money text-right font-extrabold text-slate-900">{formatBDT(analytics.profit.grossProfit, "en")}</td>
                  </tr>
                  <tr>
                    <td className="text-slate-700">Less: Staff Payroll &amp; Paid Payslips ({analytics.payroll.paidCount} slips)</td>
                    <td><Link href="/contacts/payslips" className="text-xs font-bold text-violet-700 hover:underline">HR &amp; Payslips</Link></td>
                    <td className="gp-money text-right font-semibold text-rose-600">-{formatBDT(analytics.expenses.payrollExpenses, "en")}</td>
                  </tr>
                  <tr>
                    <td className="text-slate-700">Less: Office &amp; Operating Expenses</td>
                    <td><Link href="/expenses" className="text-xs font-bold text-rose-700 hover:underline">Expense List</Link></td>
                    <td className="gp-money text-right font-semibold text-rose-600">-{formatBDT(analytics.expenses.nonPayrollOperating, "en")}</td>
                  </tr>
                  <tr className={netProfitPositive ? "bg-emerald-50" : "bg-rose-50"}>
                    <td className={cn("text-sm font-extrabold", netProfitPositive ? "text-emerald-900" : "text-rose-900")}>
                      Net Profit / (Loss)
                    </td>
                    <td className={cn("text-xs font-bold", netProfitPositive ? "text-emerald-700" : "text-rose-700")}>
                      Net Margin {analytics.profit.netMarginPct}%
                    </td>
                    <td className={cn("gp-money text-right text-base font-extrabold", netProfitPositive ? "text-emerald-800" : "text-rose-800")}>
                      {formatBDT(analytics.profit.netProfit, "en")}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Live Payroll & Payslip Summary + Treasury Snapshot */}
            <div className="space-y-4">
              <div className="rounded-2xl border border-violet-200 bg-white p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                    <Briefcase className="h-4 w-4 text-violet-600" /> Payslip &amp; Payroll Impact
                  </h3>
                  <Link href="/hr/payroll" className="text-xs font-bold text-violet-600 hover:underline">
                    Payroll →
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-emerald-50 p-2.5">
                    <p className="font-bold text-emerald-700">Paid ({analytics.payroll.paidCount})</p>
                    <p className="gp-money text-sm font-extrabold text-emerald-900">{formatTk(analytics.payroll.paidAmount)}</p>
                  </div>
                  <div className="rounded-xl bg-amber-50 p-2.5">
                    <p className="font-bold text-amber-700">Pending Draft ({analytics.payroll.draftCount})</p>
                    <p className="gp-money text-sm font-extrabold text-amber-900">{formatTk(analytics.payroll.draftAmount)}</p>
                  </div>
                </div>
                {analytics.payroll.slips.length > 0 ? (
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                    {analytics.payroll.slips.slice(0, 6).map((s) => (
                      <Link
                        key={s._id}
                        href={`/contacts/payslips/${s._id}`}
                        className="flex items-center justify-between py-1.5 hover:bg-slate-50 rounded px-1"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-800">{s.employeeName}</p>
                          <p className="text-[10px] text-slate-500">{s.slipNo} · {s.periodLabel}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="gp-money font-bold text-slate-900">{formatTk(s.netPay)}</p>
                          <span className={cn("text-[10px] font-bold uppercase", s.status === "paid" ? "text-emerald-600" : "text-amber-600")}>
                            {s.status}
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">No payslips in this period.</p>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                    <Receipt className="h-4 w-4 text-sky-600" /> Live Cash &amp; Bank Balances
                  </h3>
                  <Link href="/travel/finance" className="text-xs font-bold text-sky-600 hover:underline">
                    Accounts →
                  </Link>
                </div>
                {analytics.accounts.length === 0 ? (
                  <p className="text-xs text-slate-400">No cash/bank accounts configured.</p>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {analytics.accounts.map((a) => (
                      <div key={a._id} className="flex items-center justify-between py-1.5">
                        <div>
                          <p className="font-bold text-slate-800">{a.name}</p>
                          <p className="text-[10px] uppercase text-slate-400">{a.type}</p>
                        </div>
                        <span className="gp-money font-extrabold text-slate-900">{formatTk(a.balance)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
