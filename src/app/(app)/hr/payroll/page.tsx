"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Banknote,
  CheckCircle2,
  Download,
  MessageCircle,
  Pencil,
  Receipt,
  Search,
  Settings2,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { HrNavRibbon } from "@/components/hr/HrNavRibbon";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { DEFAULT_HR_RULES, type HrRules } from "@/lib/hr-smart";
import {
  currentPeriodKey,
  formatTk,
  formatTkDeduction,
  PAYROLL_MONTHS,
  PAYROLL_PAYMENT_METHODS,
  periodLabelFromKey,
} from "@/lib/payroll";
import { cn } from "@/lib/utils";

type Row = {
  employee: {
    _id: string;
    name: string;
    nameBn?: string;
    mobile?: string;
    whatsapp?: string;
    designation?: string;
    department?: string;
    avatarUrl?: string;
    bankName?: string;
    bankAccount?: string;
    nid?: string;
  };
  basic: number;
  incentive: number;
  campaign: number;
  yearlyCollection: number;
  houseRent: number;
  medical: number;
  conveyance: number;
  overtime: number;
  bonus: number;
  otherAllowance: number;
  advanceDeduction: number;
  tax: number;
  otherDeduction: number;
  gross: number;
  deductions: number;
  net: number;
  paid: number;
  due: number;
  status: "paid" | "pending";
  attendance?: {
    presentDays: number;
    absentDays: number;
    leaveDaysCount: number;
    lateCount: number;
    overtimeHours: number;
    attendanceDeduction: number;
    suggestedOvertimePay: number;
    attendanceRate: number;
  };
  slip: { _id: string; slipNo: string; status: string; netPay: number; paymentMethod?: string } | null;
};

type Summary = {
  employees: number;
  generated: number;
  paid: number;
  pending: number;
  totalNet: number;
  paidAmount: number;
  dueAmount: number;
  totalOvertime?: number;
  totalDeductions?: number;
};

const YEARS = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - 2 + i);

function splitPeriod(periodKey: string) {
  const [year, month] = periodKey.split("-");
  return { year: year || String(new Date().getFullYear()), month: month || "01" };
}

export default function PayrollDeskPage() {
  const [periodKey, setPeriodKey] = useState(currentPeriodKey());
  const [q, setQ] = useState("");
  const [payMethod, setPayMethod] = useState("bank");
  const [syncAttendance, setSyncAttendance] = useState(true);
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<Summary>({
    employees: 0,
    generated: 0,
    paid: 0,
    pending: 0,
    totalNet: 0,
    paidAmount: 0,
    dueAmount: 0,
  });
  const [deductionPercent, setDeductionPercent] = useState(0);
  const [hrRules, setHrRules] = useState<HrRules>(DEFAULT_HR_RULES);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulesPercent, setRulesPercent] = useState("0");
  const [editRow, setEditRow] = useState<Row | null>(null);
  const [editForm, setEditForm] = useState({
    basicSalary: "0",
    houseRent: "0",
    medical: "0",
    conveyance: "0",
    incentive: "0",
    campaign: "0",
    yearlyCollection: "0",
    overtime: "0",
    bonus: "0",
    advanceDeduction: "0",
    tax: "0",
    otherDeduction: "0",
  });

  const { year, month } = splitPeriod(periodKey);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ periodKey });
      if (q.trim()) qs.set("q", q.trim());
      const res = await fetch(`/api/payroll?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      setRows(json.rows || []);
      setSummary(json.summary || {
        employees: 0,
        generated: 0,
        paid: 0,
        pending: 0,
        totalNet: 0,
        paidAmount: 0,
        dueAmount: 0,
      });
      setDeductionPercent(Number(json.deductionPercent || 0));
      if (json.hrRules) setHrRules(json.hrRules);
      setCanManage(Boolean(json.access?.canManage));
    } catch {
      setMsg("Could not load payroll data.");
    } finally {
      setLoading(false);
    }
  }, [periodKey, q]);

  useEffect(() => {
    const handle = window.setTimeout(() => void load(), q ? 220 : 0);
    return () => window.clearTimeout(handle);
  }, [load, q]);

  const periodTitle = useMemo(() => periodLabelFromKey(periodKey, "en"), [periodKey]);

  function setMonthYear(nextMonth: string, nextYear: string) {
    setPeriodKey(`${nextYear}-${nextMonth}`);
  }

  async function postPayroll(payload: Record<string, unknown>, success: string) {
    if (!canManage) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          periodKey,
          paymentMethod: payMethod,
          syncAttendance,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      await load();
      setMsg(success);
    } catch (err) {
      setMsg(err instanceof Error && err.message === "pay_blocked"
        ? "Some staff are flagged for missing field visits."
        : "Action failed. Please check payroll inputs.");
    } finally {
      setBusy(false);
    }
  }

  function openEdit(row: Row) {
    setEditRow(row);
    setEditForm({
      basicSalary: String(row.basic || 0),
      houseRent: String(row.houseRent || 0),
      medical: String(row.medical || 0),
      conveyance: String(row.conveyance || 0),
      incentive: String(row.incentive || 0),
      campaign: String(row.campaign || 0),
      yearlyCollection: String(row.yearlyCollection || 0),
      overtime: String(row.overtime || 0),
      bonus: String(row.bonus || 0),
      advanceDeduction: String(row.advanceDeduction || 0),
      tax: String(row.tax || 0),
      otherDeduction: String(row.otherDeduction || 0),
    });
  }

  async function saveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editRow) return;
    await postPayroll(
      {
        action: "upsert_row",
        employeeId: editRow.employee._id,
        basicSalary: Number(editForm.basicSalary || 0),
        houseRent: Number(editForm.houseRent || 0),
        medical: Number(editForm.medical || 0),
        conveyance: Number(editForm.conveyance || 0),
        incentive: Number(editForm.incentive || 0),
        campaign: Number(editForm.campaign || 0),
        yearlyCollection: Number(editForm.yearlyCollection || 0),
        overtime: Number(editForm.overtime || 0),
        bonus: Number(editForm.bonus || 0),
        advanceDeduction: Number(editForm.advanceDeduction || 0),
        tax: Number(editForm.tax || 0),
        otherDeduction: Number(editForm.otherDeduction || 0),
      },
      `Updated salary components for ${editRow.employee.name}.`,
    );
    setEditRow(null);
  }

  async function saveRules(e: FormEvent) {
    e.preventDefault();
    await postPayroll(
      {
        action: "rules",
        deductionPercent: Number(rulesPercent || 0),
        hrRules,
      },
      "Smart HR & Payroll automation rules saved.",
    );
    setRulesOpen(false);
  }

  function exportCsv() {
    const header = [
      "Employee",
      "Department",
      "Designation",
      "Basic",
      "Allowances",
      "Overtime",
      "Gross",
      "Deductions",
      "Net",
      "Paid",
      "Due",
      "Status",
      "SlipNo",
    ];
    const lines = rows.map((r) => [
      `"${r.employee.name.replace(/"/g, '""')}"`,
      `"${r.employee.department || ""}"`,
      `"${r.employee.designation || ""}"`,
      r.basic,
      r.gross - r.basic - r.overtime,
      r.overtime,
      r.gross,
      r.deductions,
      r.net,
      r.paid,
      r.due,
      r.status,
      r.slip?.slipNo || "",
    ].join(","));
    const csv = [header.join(","), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shukran-payroll-${periodKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const editPreviewNet = useMemo(() => {
    const gross =
      Number(editForm.basicSalary || 0) +
      Number(editForm.houseRent || 0) +
      Number(editForm.medical || 0) +
      Number(editForm.conveyance || 0) +
      Number(editForm.incentive || 0) +
      Number(editForm.campaign || 0) +
      Number(editForm.yearlyCollection || 0) +
      Number(editForm.overtime || 0) +
      Number(editForm.bonus || 0);
    const ded =
      Number(editForm.advanceDeduction || 0) +
      Number(editForm.tax || 0) +
      Number(editForm.otherDeduction || 0);
    return { gross, ded, net: gross - ded };
  }, [editForm]);

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #1B1840 50%, #11243E 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #8B5CF6 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-violet-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN SMART PAYROLL · {periodTitle.toUpperCase()}
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight">Automated Payroll & Disbursement</h1>
            <p className="mt-1 text-xs text-slate-300">
              Real-time salary calculation synced with Attendance, Overtime, Unpaid Leaves & Expense Accounting.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManage ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setRulesPercent(String(deductionPercent || 0));
                    setRulesOpen(true);
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
                >
                  <Settings2 className="h-4 w-4" /> Smart Rules
                </button>
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold text-white hover:bg-white/20 cursor-pointer"
                >
                  <Download className="h-4 w-4" /> CSV
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void postPayroll(
                      { action: "run" },
                      `Generated monthly payslips for ${periodTitle}.`,
                    )
                  }
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-600 px-3.5 text-xs font-bold text-white shadow-lg shadow-violet-500/25 hover:brightness-110 cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" /> Generate Slips
                </button>
                <button
                  type="button"
                  disabled={busy || summary.dueAmount <= 0}
                  onClick={() =>
                    void postPayroll(
                      { action: "pay_all" },
                      `All pending salaries paid via ${payMethod.toUpperCase()} and posted to Expenses.`,
                    )
                  }
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 text-xs font-bold text-white shadow-lg shadow-emerald-500/25 hover:brightness-110 disabled:opacity-45 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" /> Pay All Due
                </button>
              </>
            ) : null}
          </div>
        </div>
      </section>

      <HrNavRibbon
        hasDemoData={rows.length > 0}
        onDemoChanged={(m) => {
          setMsg(m);
          void load();
        }}
      />

      {/* 4 Colorful Dynamic KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center justify-between rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Total Net Payroll</p>
            <p className="mt-1 gp-money text-2xl font-extrabold text-slate-900">{formatTk(summary.totalNet)}</p>
            <p className="text-xs text-slate-500">{summary.generated} / {summary.employees} slips generated</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-md">
            <Wallet className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Disbursed (Paid)</p>
            <p className="mt-1 gp-money text-2xl font-extrabold text-emerald-700">{formatTk(summary.paidAmount)}</p>
            <p className="text-xs text-slate-500">{summary.paid} staff settled</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md">
            <CheckCircle2 className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">Remaining Payable</p>
            <p className="mt-1 gp-money text-2xl font-extrabold text-rose-600">{formatTk(summary.dueAmount)}</p>
            <p className="text-xs text-slate-500">{summary.pending} staff pending</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-md">
            <Banknote className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">OT & Deductions</p>
            <p className="mt-1 gp-money text-lg font-extrabold text-violet-700">
              +{formatTk(summary.totalOvertime || 0)} OT
            </p>
            <p className="text-xs font-semibold text-rose-600">
              -{formatTk(summary.totalDeductions || 0)} total deductions
            </p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 text-white shadow-md">
            <Users className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* Period, Payment Method, Sync Toggle, Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="gp-input !h-9 !w-36"
            value={month}
            onChange={(e) => setMonthYear(e.target.value, year)}
          >
            {PAYROLL_MONTHS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.en}
              </option>
            ))}
          </select>
          <select
            className="gp-input !h-9 !w-24"
            value={year}
            onChange={(e) => setMonthYear(month, e.target.value)}
          >
            {YEARS.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
          <select
            className="gp-input !h-9 !w-32"
            value={payMethod}
            onChange={(e) => setPayMethod(e.target.value)}
            title="Disbursement Payment Method"
          >
            {PAYROLL_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                Pay: {m.toUpperCase()}
              </option>
            ))}
          </select>
          <label className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={syncAttendance}
              onChange={(e) => setSyncAttendance(e.target.checked)}
            />
            Auto-sync Attendance & OT
          </label>
        </div>

        <label className="relative min-w-[210px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            className="gp-input !h-9 pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search employee or role..."
          />
        </label>
      </div>

      {msg ? (
        <p className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-bold text-sky-900">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-600" /> {msg}
        </p>
      ) : null}

      {loading ? (
        <EmptyState message="Calculating live payroll..." />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No employees on payroll"
          message="Click 'Load Demo Data' above or add employees on the Employees directory."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="gp-table gp-table-compact min-w-[1160px]">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Attendance Sync</th>
                  <th className="text-right">Basic</th>
                  <th className="text-right">Allowances</th>
                  <th className="text-right">OT / Bonus</th>
                  <th className="text-right">Gross</th>
                  <th className="text-right">Deductions</th>
                  <th className="text-right">Net Salary</th>
                  <th className="text-right">Paid / Due</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const paid = row.status === "paid";
                  const regularAllowances =
                    row.houseRent +
                    row.medical +
                    row.conveyance +
                    row.incentive +
                    row.campaign +
                    row.yearlyCollection +
                    row.otherAllowance;
                  const otAndBonus = row.overtime + row.bonus;
                  const waHref = buildWhatsAppUrl(
                    row.employee.whatsapp || row.employee.mobile,
                    `Assalamu Alaikum ${row.employee.name}, your salary summary for ${periodTitle}: Gross ${formatTk(row.gross)}, Deductions ${formatTk(row.deductions)}, Net Payable ${formatTk(row.net)} (${paid ? "PAID" : "PENDING"}).${row.slip ? ` Slip: ${row.slip.slipNo}` : ""}`,
                  );

                  return (
                    <tr key={row.employee._id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <ClientAvatar name={row.employee.name} avatarUrl={row.employee.avatarUrl} size="sm" />
                          <div>
                            <Link
                              href={`/contacts/employees/${row.employee._id}`}
                              className="block font-extrabold text-slate-900 hover:text-sky-600"
                            >
                              {row.employee.name}
                            </Link>
                            <p className="text-[11px] font-semibold text-slate-500">
                              {row.employee.designation || "—"}
                              {row.employee.department ? ` · ${row.employee.department}` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1 text-[10px] font-bold">
                          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                            {row.attendance?.presentDays || 0}P
                          </span>
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-700">
                            {row.attendance?.leaveDaysCount || 0}L
                          </span>
                          {(row.attendance?.absentDays || 0) > 0 ? (
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700">
                              {row.attendance?.absentDays}A
                            </span>
                          ) : null}
                          {(row.attendance?.overtimeHours || 0) > 0 ? (
                            <span className="rounded bg-violet-50 px-1.5 py-0.5 text-violet-700">
                              +{row.attendance?.overtimeHours}h OT
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="gp-money text-right font-semibold">{formatTk(row.basic)}</td>
                      <td className="gp-money text-right text-slate-600">{formatTk(regularAllowances, true)}</td>
                      <td className="gp-money text-right font-semibold text-violet-700">
                        {otAndBonus > 0 ? `+${formatTk(otAndBonus)}` : "—"}
                      </td>
                      <td className="gp-money text-right font-bold">{formatTk(row.gross)}</td>
                      <td className="gp-money text-right text-rose-600">{formatTkDeduction(row.deductions)}</td>
                      <td className="gp-money text-right font-extrabold text-slate-900">{formatTk(row.net)}</td>
                      <td className="gp-money text-right text-xs">
                        <p className="font-bold text-emerald-600">{formatTk(row.paid)}</p>
                        {row.due > 0 ? <p className="font-bold text-rose-600">Due {formatTk(row.due)}</p> : null}
                      </td>
                      <td>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-extrabold",
                            paid ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
                          )}
                        >
                          {paid ? "Paid" : "Pending"}
                        </span>
                      </td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="Edit Salary Row"
                            onClick={() => openEdit(row)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          {row.slip ? (
                            <Link
                              href={`/contacts/payslips/${row.slip._id}`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                              title="Open Smart Payslip"
                            >
                              <Receipt className="h-3.5 w-3.5" /> Slip
                            </Link>
                          ) : null}
                          {canManage && !paid ? (
                            <button
                              type="button"
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-40 cursor-pointer"
                              disabled={busy || row.net <= 0}
                              title={`Pay via ${payMethod.toUpperCase()}`}
                              onClick={() =>
                                void postPayroll(
                                  { action: "pay_one", employeeId: row.employee._id },
                                  `Paid ${row.employee.name} via ${payMethod.toUpperCase()} — Salary Expense posted.`,
                                )
                              }
                            >
                              <Wallet className="h-3.5 w-3.5" /> Pay
                            </button>
                          ) : null}
                          {waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                              title="Send Salary Summary on WhatsApp"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                          ) : null}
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

      {/* Smart Automation Rules Modal */}
      <Modal open={rulesOpen} title="Smart HR & Payroll Automation Rules" onClose={() => setRulesOpen(false)}>
        <form onSubmit={saveRules} className="grid gap-3 sm:grid-cols-2">
          <Field label="Office Start Time">
            <input
              type="time"
              className="gp-input"
              value={hrRules.officeStartTime}
              onChange={(e) => setHrRules((r) => ({ ...r, officeStartTime: e.target.value }))}
            />
          </Field>
          <Field label="Office End Time">
            <input
              type="time"
              className="gp-input"
              value={hrRules.officeEndTime}
              onChange={(e) => setHrRules((r) => ({ ...r, officeEndTime: e.target.value }))}
            />
          </Field>
          <Field label="Late Grace Period (minutes)">
            <input
              type="number"
              min={0}
              max={120}
              className="gp-input"
              value={hrRules.graceMinutes}
              onChange={(e) => setHrRules((r) => ({ ...r, graceMinutes: Number(e.target.value || 0) }))}
            />
          </Field>
          <Field label="Working Days / Month">
            <input
              type="number"
              min={15}
              max={31}
              className="gp-input"
              value={hrRules.workingDaysPerMonth}
              onChange={(e) => setHrRules((r) => ({ ...r, workingDaysPerMonth: Number(e.target.value || 26) }))}
            />
          </Field>
          <Field label="Default Tax / Deduction % of Gross">
            <input
              type="number"
              min={0}
              max={100}
              step="0.1"
              className="gp-input"
              value={rulesPercent}
              onChange={(e) => setRulesPercent(e.target.value)}
            />
          </Field>
          <Field label="Overtime Rate Multiplier">
            <input
              type="number"
              min={1}
              max={3}
              step="0.1"
              className="gp-input"
              value={hrRules.overtimeMultiplier}
              onChange={(e) => setHrRules((r) => ({ ...r, overtimeMultiplier: Number(e.target.value || 1.5) }))}
            />
          </Field>

          <div className="sm:col-span-2 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-bold text-slate-700">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={hrRules.deductAbsent}
                onChange={(e) => setHrRules((r) => ({ ...r, deductAbsent: e.target.checked }))}
              />
              Auto-deduct explicitly marked Absent & Half-Day entries
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={hrRules.deductUnpaidLeave}
                onChange={(e) => setHrRules((r) => ({ ...r, deductUnpaidLeave: e.target.checked }))}
              />
              Auto-deduct approved Unpaid Leaves
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={hrRules.payOvertime}
                onChange={(e) => setHrRules((r) => ({ ...r, payOvertime: e.target.checked }))}
              />
              Auto-calculate Overtime pay from Punch Out timestamps
            </label>
          </div>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setRulesOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>
              Save Automation Rules
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Salary Row Modal */}
      <Modal open={Boolean(editRow)} title={editRow ? `Edit Salary — ${editRow.employee.name}` : "Edit Salary"} onClose={() => setEditRow(null)}>
        {editRow ? (
          <form onSubmit={saveEdit} className="grid gap-2.5 sm:grid-cols-3">
            {(
              [
                ["basicSalary", "Basic Salary"],
                ["houseRent", "House Rent"],
                ["medical", "Medical"],
                ["conveyance", "Conveyance"],
                ["incentive", "Incentive"],
                ["campaign", "Campaign"],
                ["yearlyCollection", "Yearly Collection"],
                ["overtime", "Overtime"],
                ["bonus", "Bonus"],
                ["advanceDeduction", "Advance Deduction"],
                ["tax", "Tax / TDS"],
                ["otherDeduction", "Other Deduction"],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                <input
                  type="number"
                  min={0}
                  className="gp-input"
                  value={editForm[key]}
                  onChange={(e) => setEditForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              </Field>
            ))}
            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs text-white">
              <span>Gross: <strong>{formatTk(editPreviewNet.gross)}</strong></span>
              <span>Deductions: <strong className="text-rose-300">{formatTk(editPreviewNet.ded)}</strong></span>
              <span>Net Pay: <strong className="text-emerald-300">{formatTk(editPreviewNet.net)}</strong></span>
            </div>
            <div className="sm:col-span-3 flex justify-end gap-2 pt-1">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setEditRow(null)}>
                Cancel
              </button>
              <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>
                Save Salary Changes
              </button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
