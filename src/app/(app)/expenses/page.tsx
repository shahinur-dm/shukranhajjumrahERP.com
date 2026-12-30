"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Database,
  Download,
  Pencil,
  Plane,
  Plus,
  Printer,
  Receipt,
  Repeat,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  Wallet,
  Zap,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import { DualBrandLogos } from "@/components/BrandLogo";
import { formatTk } from "@/lib/payroll";
import { cn, formatBDT, formatDateBD } from "@/lib/utils";

type ExpenseRow = {
  _id: string;
  category: string;
  title: string;
  description?: string;
  amount: number;
  paidAmount?: number;
  outstandingAmount?: number;
  paymentStatus?: "paid" | "partial" | "unpaid";
  paymentMethod?: string;
  expenseDate: string;
  costClass?: "operating" | "trip_direct";
  referenceNo?: string;
  packageRef?: string;
  passengerRef?: string;
  recurring?: string;
  note?: string;
  isDemoData?: boolean;
};

type Summary = {
  count: number;
  total: number;
  operatingTotal: number;
  tripDirectTotal: number;
  payrollTotal: number;
  unpaidTotal: number;
  paidSlipsCount: number;
  unsyncedSlipsCount: number;
  hasDemoData: boolean;
  categories: string[];
  byCategory: { name: string; amount: number }[];
};

const QUICK_CATEGORIES = [
  "Office Rent",
  "Staff Salary",
  "Electricity & Utilities",
  "Marketing & Ads",
  "Transportation",
  "Daily Expense",
  "IT & Software",
  "Office Supplies",
  "Food",
];

const PAYMENT_METHODS = ["cash", "bank", "bkash", "nagad", "rocket", "card", "cheque"] as const;

const emptyForm = {
  category: "Office Rent",
  title: "",
  description: "",
  amount: "",
  paidAmount: "",
  paymentMethod: "cash",
  costClass: "operating" as "operating" | "trip_direct",
  recurring: "none",
  expenseDate: new Date().toISOString().slice(0, 10),
  referenceNo: "",
  packageRef: "",
  note: "",
};

export default function ExpensesPage() {
  const [rows, setRows] = useState<ExpenseRow[]>([]);
  const [summary, setSummary] = useState<Summary>({
    count: 0,
    total: 0,
    operatingTotal: 0,
    tripDirectTotal: 0,
    payrollTotal: 0,
    unpaidTotal: 0,
    paidSlipsCount: 0,
    unsyncedSlipsCount: 0,
    hasDemoData: false,
    categories: [],
    byCategory: [],
  });

  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [costClass, setCostClass] = useState<"all" | "operating" | "trip_direct">("all");
  const [category, setCategory] = useState("all");
  const [paymentStatus, setPaymentStatus] = useState<"all" | "paid" | "partial" | "unpaid">("all");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (from) sp.set("from", from);
      if (to) sp.set("to", to);
      if (costClass !== "all") sp.set("costClass", costClass);
      if (category !== "all") sp.set("category", category);
      if (paymentStatus !== "all") sp.set("paymentStatus", paymentStatus);
      const res = await fetch(`/api/expenses?${sp}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load expenses.");
      setRows(json.data || []);
      if (json.summary) setSummary(json.summary);
    } catch {
      setMsg({ tone: "err", text: "Could not load expense records." });
    } finally {
      setLoading(false);
    }
  }, [q, from, to, costClass, category, paymentStatus]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), q ? 200 : 0);
    return () => window.clearTimeout(t);
  }, [load, q]);

  function openCreate() {
    setEditing(null);
    setForm({
      ...emptyForm,
      expenseDate: new Date().toISOString().slice(0, 10),
    });
    setOpen(true);
  }

  function openEdit(row: ExpenseRow) {
    setEditing(row);
    setForm({
      category: row.category || "Office Rent",
      title: row.title || "",
      description: row.description || "",
      amount: String(row.amount || ""),
      paidAmount: String(row.paidAmount ?? row.amount ?? ""),
      paymentMethod: row.paymentMethod || "cash",
      costClass: row.costClass === "trip_direct" ? "trip_direct" : "operating",
      recurring: row.recurring || "none",
      expenseDate: row.expenseDate ? String(row.expenseDate).slice(0, 10) : new Date().toISOString().slice(0, 10),
      referenceNo: row.referenceNo || "",
      packageRef: row.packageRef || "",
      note: row.note || "",
    });
    setOpen(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const url = editing ? `/api/expenses/${editing._id}` : "/api/expenses";
      const res = await fetch(url, {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          amount: Number(form.amount || 0),
          paidAmount: form.paidAmount === "" ? Number(form.amount || 0) : Number(form.paidAmount),
        }),
      });
      if (!res.ok) throw new Error("fail");
      setOpen(false);
      setMsg({ tone: "ok", text: editing ? "Expense record updated." : "New expense recorded cleanly." });
      await load();
    } catch {
      setMsg({ tone: "err", text: "Could not save expense record." });
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!window.confirm("Delete this expense record?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/expenses/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("fail");
      setMsg({ tone: "ok", text: "Expense deleted." });
      await load();
    } catch {
      setMsg({ tone: "err", text: "Could not delete expense." });
    } finally {
      setBusy(false);
    }
  }

  async function runSmartAction(action: "seed_demo" | "clear_demo" | "mark_paid" | "sync_paid_payslips", id?: string) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/expenses/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "fail");
      if (action === "seed_demo") {
        setMsg({
          tone: "ok",
          text: json.result?.alreadySeeded
            ? "Expense demo data is already active."
            : `Loaded ${json.result?.expenses || 0} smart expense demo records.`,
        });
      } else if (action === "clear_demo") {
        setMsg({ tone: "ok", text: "Cleared Expense demo records cleanly (real & payslip expenses preserved)." });
      } else if (action === "mark_paid") {
        setMsg({ tone: "ok", text: "Expense marked as fully Paid." });
      } else if (action === "sync_paid_payslips") {
        setMsg({ tone: "ok", text: `Synced ${json.synced || 0} paid payslip(s) into Expense Register.` });
      }
      await load();
    } catch {
      setMsg({ tone: "err", text: "Smart expense action failed." });
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    const header = ["Date", "Category", "Title", "Class", "Method", "Status", "Amount", "Paid", "Due", "Ref"];
    const lines = rows.map((r) =>
      [
        r.expenseDate ? String(r.expenseDate).slice(0, 10) : "",
        `"${(r.category || "").replace(/"/g, '""')}"`,
        `"${(r.title || "").replace(/"/g, '""')}"`,
        r.costClass || "operating",
        r.paymentMethod || "cash",
        r.paymentStatus || "paid",
        r.amount || 0,
        r.paidAmount ?? r.amount ?? 0,
        r.outstandingAmount ?? 0,
        `"${r.referenceNo || ""}"`,
      ].join(","),
    );
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shukran-expenses-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const maxCatAmt = Math.max(1, ...(summary.byCategory || []).map((c) => c.amount));

  return (
    <div className="gp-desk space-y-4">
      {/* Print Header */}
      <div className="hidden print:flex items-center justify-between border-b border-slate-300 pb-3">
        <DualBrandLogos size="invoice" className="h-12 w-48" />
        <div className="text-right">
          <h2 className="text-lg font-extrabold text-slate-900">EXPENSE REGISTER &amp; OVERHEAD STATEMENT</h2>
          <p className="text-xs text-slate-600">
            {summary.count} records · Total: {formatTk(summary.total)}
          </p>
        </div>
      </div>

      {/* Vibrant Hero Command Center */}
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)] no-print"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #2B1228 52%, #111D38 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #F43F5E 0%, transparent 70%)" }}
        />
        <div
          className="pointer-events-none absolute -bottom-24 left-1/3 h-52 w-52 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-rose-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN FINANCE · SMART EXPENSE COMMAND CENTER
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight !text-white">Expenses &amp; Overhead Register</h1>
            <p className="mt-1 text-xs text-slate-300">
              Operating office overhead, direct Hajj/Umrah trip costs, partial payables, and auto-synced Payroll salaries.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void runSmartAction("seed_demo")}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/20 px-3 text-xs font-bold text-sky-100 hover:bg-sky-500/30 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" /> {busy ? "Working..." : "Load Demo Data"}
            </button>
            {summary.hasDemoData ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void runSmartAction("clear_demo")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/20 px-3 text-xs font-bold text-rose-100 hover:bg-rose-500/30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear Demo
              </button>
            ) : null}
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
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 px-4 text-xs font-bold text-white shadow-lg shadow-rose-500/25 hover:brightness-110 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Add Expense
            </button>
          </div>
        </div>
      </section>

      {/* 4 Colorful Dynamic KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center justify-between rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">Total Filtered Expense</p>
            <p className="mt-1 gp-money text-2xl font-extrabold text-rose-700">{formatTk(summary.total)}</p>
            <p className="text-xs text-slate-500">{summary.count} expense entries</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-md">
            <TrendingDown className="h-5 w-5" />
          </span>
        </div>

        <div
          onClick={() => setCostClass(costClass === "operating" ? "all" : "operating")}
          className="flex cursor-pointer items-center justify-between rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm hover:border-sky-300"
        >
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Operating Overhead</p>
            <p className="mt-1 gp-money text-2xl font-extrabold text-slate-900">{formatTk(summary.operatingTotal)}</p>
            <p className="text-xs text-slate-500">Trip Direct: {formatTk(summary.tripDirectTotal)}</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-md">
            <Building2 className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">Payroll &amp; Salary Slips</p>
            <p className="mt-1 gp-money text-2xl font-extrabold text-violet-700">{formatTk(summary.payrollTotal)}</p>
            <Link href="/contacts/payslips" className="text-xs font-bold text-violet-600 hover:underline">
              {summary.paidSlipsCount} Paid Payslips →
            </Link>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-md">
            <Receipt className="h-5 w-5" />
          </span>
        </div>

        <div
          onClick={() => setPaymentStatus(paymentStatus === "unpaid" ? "all" : "unpaid")}
          className="flex cursor-pointer items-center justify-between rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm hover:border-amber-300"
        >
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Unpaid / Partial Payable</p>
            <p className="mt-1 gp-money text-2xl font-extrabold text-amber-700">{formatTk(summary.unpaidTotal)}</p>
            <p className="text-xs text-slate-500">Click to filter due bills</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md">
            <AlertTriangle className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* Automation & Category Distribution Bar */}
      <div className="grid gap-3 lg:grid-cols-3 no-print">
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All Classes" },
                  { id: "operating", label: "Operating" },
                  { id: "trip_direct", label: "Trip Direct" },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCostClass(c.id)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-bold cursor-pointer",
                    costClass === c.id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                  )}
                >
                  {c.label}
                </button>
              ))}
              {(["all", "paid", "partial", "unpaid"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setPaymentStatus(st)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-bold capitalize cursor-pointer",
                    paymentStatus === st ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                  )}
                >
                  {st === "all" ? "All Status" : st}
                </button>
              ))}
            </div>

            {summary.unsyncedSlipsCount > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void runSmartAction("sync_paid_payslips")}
                className="inline-flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-700 hover:bg-violet-100 cursor-pointer"
              >
                <Zap className="h-3.5 w-3.5" /> Sync {summary.unsyncedSlipsCount} Paid Payslip(s)
              </button>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                className="gp-input gp-input-icon-left"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search title, category, ref..."
              />
            </div>
            <select className="gp-input" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">All Categories</option>
              {summary.categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input type="date" className="gp-input" value={from} onChange={(e) => setFrom(e.target.value)} />
            <input type="date" className="gp-input" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>

        {/* Top Expense Categories Visual Breakdown */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <p className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
            Top Expense Categories
          </p>
          {summary.byCategory.length === 0 ? (
            <p className="text-xs text-slate-400">No expense categories recorded yet.</p>
          ) : (
            <div className="space-y-1.5">
              {summary.byCategory.slice(0, 4).map((c) => {
                const pct = Math.min(100, Math.round((c.amount / maxCatAmt) * 100));
                return (
                  <div key={c.name} className="text-xs">
                    <div className="flex justify-between font-bold text-slate-700">
                      <span className="truncate">{c.name}</span>
                      <span className="gp-money">{formatTk(c.amount)}</span>
                    </div>
                    <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {msg ? (
        <p
          className={cn(
            "flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold no-print",
            msg.tone === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-700",
          )}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg.text}
        </p>
      ) : null}

      {/* Rich Expense Table */}
      {loading ? (
        <EmptyState message="Loading expenses..." />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No expenses recorded"
          message="Click 'Load Demo Data' above or add your first office/trip expense."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="gp-table gp-table-compact min-w-[920px]">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category &amp; Class</th>
                  <th>Title &amp; Reference</th>
                  <th>Method</th>
                  <th className="text-right">Amount</th>
                  <th className="text-right">Paid / Due</th>
                  <th>Status</th>
                  <th className="text-right no-print">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const status = r.paymentStatus || "paid";
                  const paidAmt = r.paidAmount !== undefined ? Number(r.paidAmount) : Number(r.amount || 0);
                  const outAmt =
                    r.outstandingAmount !== undefined
                      ? Number(r.outstandingAmount)
                      : Math.max(0, Number(r.amount || 0) - paidAmt);
                  const isTrip = r.costClass === "trip_direct";
                  const isSalary = String(r.category || "").toLowerCase().includes("salary");

                  return (
                    <tr key={r._id}>
                      <td className="text-xs font-semibold text-slate-700">
                        {formatDateBD(r.expenseDate, "en")}
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-800">
                            {r.category}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold",
                              isTrip ? "bg-sky-50 text-sky-700" : "bg-violet-50 text-violet-700",
                            )}
                          >
                            {isTrip ? <Plane className="h-2.5 w-2.5" /> : <Building2 className="h-2.5 w-2.5" />}
                            {isTrip ? "Trip Direct" : "Operating"}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="flex items-center gap-1.5">
                          <p className="font-bold text-slate-900">{r.title}</p>
                          {r.recurring && r.recurring !== "none" ? (
                            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                              <Repeat className="h-2.5 w-2.5" /> {r.recurring}
                            </span>
                          ) : null}
                          {r.isDemoData ? (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-700">
                              DEMO
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {r.description ? `${r.description} · ` : ""}
                          {r.referenceNo ? `Ref: ${r.referenceNo} · ` : ""}
                          {r.packageRef ? `Pkg: ${r.packageRef} · ` : ""}
                          {r.note || ""}
                        </p>
                      </td>
                      <td className="text-xs font-bold uppercase text-slate-600">{r.paymentMethod || "cash"}</td>
                      <td className="gp-money text-right font-extrabold text-slate-900">
                        {formatBDT(r.amount, "en")}
                      </td>
                      <td className="gp-money text-right text-xs">
                        <p className="font-bold text-emerald-700">{formatTk(paidAmt)}</p>
                        {outAmt > 0 ? <p className="font-bold text-rose-600">Due {formatTk(outAmt)}</p> : null}
                      </td>
                      <td>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-extrabold capitalize",
                            status === "paid"
                              ? "bg-emerald-50 text-emerald-700"
                              : status === "partial"
                                ? "bg-amber-50 text-amber-700"
                                : "bg-rose-50 text-rose-700",
                          )}
                        >
                          {status}
                        </span>
                      </td>
                      <td className="no-print">
                        <div className="flex justify-end gap-1">
                          {isSalary ? (
                            <Link
                              href="/contacts/payslips"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2 text-[11px] font-bold text-violet-700 hover:bg-violet-100"
                              title="View Payslips"
                            >
                              <Receipt className="h-3 w-3" /> Payslips
                            </Link>
                          ) : null}
                          {status !== "paid" ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void runSmartAction("mark_paid", r._id)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Wallet className="h-3 w-3" /> Mark Paid
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => openEdit(r)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void onDelete(r._id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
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

      {/* Add / Edit Expense Modal */}
      <Modal open={open} title={editing ? "Edit Expense" : "Record New Expense"} onClose={() => setOpen(false)}>
        <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2 flex flex-wrap gap-1.5">
            {QUICK_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setForm((f) => ({ ...f, category: cat }))}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer",
                  form.category === cat
                    ? "border-rose-500 bg-rose-50 text-rose-700"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100",
                )}
              >
                {cat}
              </button>
            ))}
          </div>

          <Field label="Category *">
            <input required className="gp-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
          </Field>
          <Field label="Cost Class">
            <select
              className="gp-input"
              value={form.costClass}
              onChange={(e) => setForm({ ...form, costClass: e.target.value as "operating" | "trip_direct" })}
            >
              <option value="operating">Operating Overhead</option>
              <option value="trip_direct">Trip Direct Cost</option>
            </select>
          </Field>
          <Field label="Expense Title *" className="sm:col-span-2">
            <input required className="gp-input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Purana Paltan Office Rent" />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <textarea
              className="gp-input min-h-14"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Expense details or breakdown (optional)"
            />
          </Field>
          <Field label="Total Amount (BDT) *">
            <input
              type="number"
              min={0}
              step="0.01"
              required
              className="gp-input"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </Field>
          <Field label="Paid Amount (blank = full)">
            <input
              type="number"
              min={0}
              step="0.01"
              className="gp-input"
              value={form.paidAmount}
              placeholder={form.amount || "Full amount"}
              onChange={(e) => setForm({ ...form, paidAmount: e.target.value })}
            />
          </Field>
          <Field label="Payment Method">
            <select className="gp-input" value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m.toUpperCase()}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Expense Date">
            <input type="date" className="gp-input" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} />
          </Field>
          <Field label="Recurring">
            <select className="gp-input" value={form.recurring} onChange={(e) => setForm({ ...form, recurring: e.target.value })}>
              <option value="none">One-time</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </Field>
          <Field label="Reference No">
            <input className="gp-input" value={form.referenceNo} onChange={(e) => setForm({ ...form, referenceNo: e.target.value })} placeholder="Voucher / Bill ref" />
          </Field>
          <Field label="Package / Group Ref" className="sm:col-span-2">
            <input className="gp-input" value={form.packageRef} onChange={(e) => setForm({ ...form, packageRef: e.target.value })} placeholder="Optional Hajj/Umrah batch" />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea className="gp-input min-h-14" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">
              {busy ? "Saving..." : "Save Expense"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
