"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CalendarCheck2,
  CheckCircle2,
  MessageCircle,
  Printer,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { EmptyState, Field } from "@/components/ui";
import { DualBrandLogos } from "@/components/BrandLogo";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { BRAND } from "@/lib/brand";
import {
  componentsFromBody,
  computePayrollTotals,
  EMPTY_COMPONENTS,
  formatTk,
  PAYROLL_PAYMENT_METHODS,
  snapshotFromEmployee,
} from "@/lib/payroll";
import { amountInWords, cn, formatBDT, formatDateBD } from "@/lib/utils";

type Slip = {
  _id: string;
  slipNo: string;
  employeeName?: string;
  periodKey?: string;
  periodLabel?: string;
  periodFrom?: string;
  periodTo?: string;
  basicSalary: number;
  houseRent?: number;
  medical?: number;
  conveyance?: number;
  overtime?: number;
  bonus?: number;
  incentive?: number;
  campaign?: number;
  yearlyCollection?: number;
  otherAllowance?: number;
  advanceDeduction?: number;
  tax?: number;
  otherDeduction?: number;
  allowances: number;
  deductions: number;
  netPay: number;
  presentDays?: number;
  absentDays?: number;
  leaveDaysCount?: number;
  lateCount?: number;
  overtimeHours?: number;
  attendanceDeduction?: number;
  status: string;
  paymentMethod?: string;
  note?: string;
  paidAt?: string;
};

type Employee = {
  _id: string;
  name: string;
  nameBn?: string;
  mobile?: string;
  whatsapp?: string;
  email?: string;
  designation?: string;
  department?: string;
  nid?: string;
  bankName?: string;
  bankAccount?: string;
  joinDate?: string;
  workType?: string;
};

type AttendanceStat = {
  presentDays?: number;
  absentDays?: number;
  leaveDaysCount?: number;
  lateCount?: number;
  overtimeHours?: number;
} | null;

export default function PayslipPrintPage() {
  const { id } = useParams<{ id: string }>();
  const [slip, setSlip] = useState<Slip | null>(null);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [attendance, setAttendance] = useState<AttendanceStat>(null);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [edit, setEdit] = useState(EMPTY_COMPONENTS);
  const [payMethod, setPayMethod] = useState("bank");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/payslips/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      setSlip(json.data);
      setEmployee(json.employee);
      setAttendance(json.attendance || null);
      setCanManage(Boolean(json.access?.canManage));
      setEdit({
        ...snapshotFromEmployee(json.data),
        overtime: Number(json.data?.overtime || 0),
        bonus: Number(json.data?.bonus || 0),
        otherAllowance: Number(json.data?.otherAllowance || 0),
        advanceDeduction: Number(json.data?.advanceDeduction || 0),
        tax: Number(json.data?.tax || 0),
        otherDeduction: Number(json.data?.otherDeduction || 0),
      });
      setPayMethod(json.data?.paymentMethod || "bank");
    } catch {
      setMsg("Could not load payslip.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const live = useMemo(() => computePayrollTotals(edit), [edit]);

  async function saveDraft(e: FormEvent) {
    e.preventDefault();
    if (!slip || slip.status === "paid") return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/payslips/${slip._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(edit),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      setSlip(json.data);
      setMsg("Payslip draft updated.");
    } catch {
      setMsg("Could not update draft.");
    } finally {
      setBusy(false);
    }
  }

  async function pay() {
    if (!slip) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/payslips/${slip._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pay", paymentMethod: payMethod }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      setSlip(json.data);
      setMsg(`Payslip paid via ${payMethod.toUpperCase()} — Salary expense posted to Accounting.`);
    } catch {
      setMsg("Payment failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <EmptyState message="Loading smart payslip..." />;
  if (!slip) return <EmptyState message="Payslip not found." />;

  const empName = employee?.name || slip.employeeName || "Employee";
  const presentDays = slip.presentDays || attendance?.presentDays || 0;
  const leaveDays = slip.leaveDaysCount || attendance?.leaveDaysCount || 0;
  const absentDays = slip.absentDays || attendance?.absentDays || 0;
  const lateCount = slip.lateCount || attendance?.lateCount || 0;
  const overtimeHours = slip.overtimeHours || attendance?.overtimeHours || 0;

  const earnings = [
    { label: "Basic Salary", value: edit.basicSalary },
    { label: "House Rent Allowance", value: edit.houseRent },
    { label: "Medical Allowance", value: edit.medical },
    { label: "Conveyance Allowance", value: edit.conveyance },
    { label: "Performance Incentive", value: edit.incentive },
    { label: "Campaign Bonus", value: edit.campaign },
    { label: "Yearly Collection", value: edit.yearlyCollection },
    { label: "Overtime Pay", value: edit.overtime },
    { label: "Special Bonus", value: edit.bonus },
    { label: "Other Allowance", value: edit.otherAllowance },
  ].filter((r) => r.value > 0 || r.label === "Basic Salary");

  const deductions = [
    { label: "Advance Recovery", value: edit.advanceDeduction },
    { label: "Income Tax / TDS", value: edit.tax },
    { label: "Attendance / Other Deduction", value: edit.otherDeduction },
  ].filter((r) => r.value > 0);

  const earnPct = live.grossPay > 0 ? Math.min(100, Math.round((live.netPay / live.grossPay) * 100)) : 100;
  const dedPct = 100 - earnPct;

  const waHref = buildWhatsAppUrl(
    employee?.whatsapp || employee?.mobile,
    `Assalamu Alaikum ${empName}, here is your official Salary Payslip (${slip.slipNo}) for ${slip.periodLabel || slip.periodKey}:
- Gross Pay: ${formatTk(live.grossPay)}
- Deductions: ${formatTk(live.deductions)}
- Net Payable: ${formatTk(live.netPay)}
- Status: ${slip.status === "paid" ? `PAID (${(slip.paymentMethod || payMethod).toUpperCase()})` : "DRAFT / PENDING"}
Thank you — Shukran Air International / Separa Overseas`,
  );

  return (
    <div className="gp-desk space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm print:hidden">
        <div className="flex items-center gap-2">
          <Link href="/hr/payroll" className="gp-btn gp-btn-ghost">
            <ArrowLeft className="h-4 w-4" /> Payroll
          </Link>
          <Link href="/contacts/payslips" className="gp-btn gp-btn-ghost">
            All Slips
          </Link>
          {employee?._id ? (
            <Link href={`/contacts/employees/${employee._id}`} className="gp-btn gp-btn-ghost">
              Employee Profile
            </Link>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {waHref ? (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
            >
              <MessageCircle className="h-4 w-4" /> Send WhatsApp
            </a>
          ) : null}
          {canManage && slip.status === "draft" ? (
            <>
              <select className="gp-input !h-10 !w-28" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                {PAYROLL_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m.toUpperCase()}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={() => void pay()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <Wallet className="h-4 w-4" /> Pay Now
              </button>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="h-4 w-4" /> Print / Save A4 PDF
          </button>
        </div>
      </div>

      {msg ? (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800 print:hidden">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
        </p>
      ) : null}

      {/* Official Dual-Branded Smart Payslip Document */}
      <article className="mx-auto max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {/* Top Brand & Slip Header */}
        <div className="border-b border-slate-200 bg-gradient-to-r from-slate-50 via-white to-sky-50/60 px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <DualBrandLogos size="invoice" className="h-12 w-48 rounded-xl border border-slate-200 px-2 py-1 shadow-xs" />
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-sky-700">
                  {BRAND.company} · OFFICIAL SALARY STATEMENT
                </p>
                <h1 className="text-xl font-extrabold text-slate-900">Employee Salary Payslip</h1>
                <p className="text-xs font-semibold text-slate-500">
                  Pay Period: <span className="text-slate-800">{slip.periodLabel || slip.periodKey}</span>
                </p>
              </div>
            </div>

            <div className="text-right">
              <span className="inline-block rounded-xl border border-slate-200 bg-white px-3 py-1 font-mono text-sm font-extrabold text-slate-900">
                {slip.slipNo}
              </span>
              <div className="mt-1.5 flex items-center justify-end gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-extrabold uppercase",
                    slip.status === "paid"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800",
                  )}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {slip.status === "paid" ? "PAID & VERIFIED" : "DRAFT"}
                </span>
              </div>
              {slip.paidAt ? (
                <p className="mt-1 text-[11px] font-semibold text-slate-500">
                  Paid: {formatDateBD(slip.paidAt, "en")} via {(slip.paymentMethod || "bank").toUpperCase()}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <div className="space-y-5 p-6">
          {/* Employee & Bank Card + Attendance Snapshot */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2 grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Employee Name</p>
                <p className="mt-0.5 text-sm font-extrabold text-slate-900">{empName}</p>
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Designation / Dept</p>
                <p className="mt-0.5 font-bold text-slate-800">
                  {employee?.designation || "—"} {employee?.department ? `· ${employee.department}` : ""}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">NID & Mobile</p>
                <p className="mt-0.5 font-mono font-bold text-slate-700">
                  {employee?.nid || "—"} · {employee?.mobile || "—"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Bank / Disbursement</p>
                <p className="mt-0.5 font-bold text-slate-800">
                  {employee?.bankName ? `${employee.bankName} (${employee.bankAccount || "A/C"})` : (slip.paymentMethod || "Bank").toUpperCase()}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-xs">
              <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-sky-800">
                <CalendarCheck2 className="h-3.5 w-3.5" /> Monthly Attendance
              </p>
              <div className="mt-2 grid grid-cols-2 gap-y-1.5 font-bold text-slate-700">
                <span>Present: <strong className="text-emerald-700">{presentDays}d</strong></span>
                <span>Leaves: <strong className="text-sky-700">{leaveDays}d</strong></span>
                <span>Absent: <strong className="text-rose-600">{absentDays}d</strong></span>
                <span>Late: <strong className="text-amber-700">{lateCount}x</strong></span>
                <span className="col-span-2">Overtime Worked: <strong className="text-violet-700">{overtimeHours} hrs</strong></span>
              </div>
            </div>
          </div>

          {/* Visual Earnings vs Deductions Ratio Bar */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
              <span className="text-emerald-700">Take-Home Ratio: {earnPct}% ({formatTk(live.netPay)})</span>
              <span className="text-rose-600">Deductions: {dedPct}% ({formatTk(live.deductions)})</span>
            </div>
            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div className="bg-gradient-to-r from-emerald-500 to-teal-500" style={{ width: `${earnPct}%` }} />
              <div className="bg-rose-500" style={{ width: `${dedPct}%` }} />
            </div>
          </div>

          {/* Earnings & Deductions Itemized Tables */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="overflow-hidden rounded-xl border border-emerald-200">
              <div className="bg-emerald-50 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                Earnings & Allowances
              </div>
              <table className="gp-table gp-table-compact">
                <tbody>
                  {earnings.map((r) => (
                    <tr key={r.label}>
                      <td className="font-medium text-slate-700">{r.label}</td>
                      <td className="gp-money text-right font-bold text-slate-900">{formatBDT(r.value, "en")}</td>
                    </tr>
                  ))}
                  <tr className="bg-emerald-50/50">
                    <td className="font-extrabold text-emerald-900">Total Gross Earnings</td>
                    <td className="gp-money text-right font-extrabold text-emerald-800">{formatBDT(live.grossPay, "en")}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="overflow-hidden rounded-xl border border-rose-200">
              <div className="bg-rose-50 px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-rose-800">
                Deductions & Recoveries
              </div>
              <table className="gp-table gp-table-compact">
                <tbody>
                  {deductions.length === 0 ? (
                    <tr>
                      <td className="text-slate-500">No deductions for this period</td>
                      <td className="gp-money text-right text-slate-500">৳0.00</td>
                    </tr>
                  ) : (
                    deductions.map((r) => (
                      <tr key={r.label}>
                        <td className="font-medium text-slate-700">{r.label}</td>
                        <td className="gp-money text-right font-bold text-rose-600">{formatBDT(r.value, "en")}</td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-rose-50/50">
                    <td className="font-extrabold text-rose-900">Total Deductions</td>
                    <td className="gp-money text-right font-extrabold text-rose-700">{formatBDT(live.deductions, "en")}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Highlighted Net Payable Box */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#0B1120] via-[#122645] to-[#0E3854] px-6 py-4 text-white">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#38BDF8]">NET SALARY PAYABLE</p>
              <p className="mt-0.5 text-xs text-slate-300">{amountInWords(live.netPay, "en")}</p>
              {slip.note ? <p className="mt-1 text-[11px] text-sky-200">Note: {slip.note}</p> : null}
            </div>
            <div className="text-right">
              <p className="gp-money text-3xl font-extrabold text-emerald-300">{formatTk(live.netPay)}</p>
              <p className="font-mono text-[10px] text-slate-400">REF: SHU-{slip.periodKey || "PAY"}-{slip.slipNo}</p>
            </div>
          </div>

          {/* Signatures */}
          <div className="grid grid-cols-3 gap-6 pt-8 text-center text-xs text-slate-600">
            <div>
              <div className="mx-auto mb-1.5 w-36 border-t border-slate-300" />
              <p className="font-bold text-slate-800">Prepared By (HR)</p>
            </div>
            <div>
              <div className="mx-auto mb-1.5 w-36 border-t border-slate-300" />
              <p className="font-bold text-slate-800">Authorized Signatory</p>
            </div>
            <div>
              <div className="mx-auto mb-1.5 w-36 border-t border-slate-300" />
              <p className="font-bold text-slate-800">Employee Signature</p>
            </div>
          </div>
        </div>
      </article>

      {/* Draft Inline Editor */}
      {canManage && slip.status === "draft" ? (
        <form onSubmit={saveDraft} className="mx-auto max-w-4xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm print:hidden">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-extrabold text-slate-900">Adjust Draft Payslip Components</h2>
            <span className="text-xs font-bold text-slate-500">Live Net Preview: {formatTk(live.netPay)}</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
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
                ["otherAllowance", "Other Allowance"],
                ["advanceDeduction", "Advance"],
                ["tax", "Tax / TDS"],
                ["otherDeduction", "Other Deduction"],
              ] as const
            ).map(([key, label]) => (
              <Field key={key} label={label}>
                <input
                  type="number"
                  min={0}
                  className="gp-input"
                  value={edit[key]}
                  onChange={(e) => setEdit((f) => componentsFromBody({ ...f, [key]: e.target.value }, f))}
                />
              </Field>
            ))}
          </div>
          <div className="mt-4 flex justify-end">
            <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}>
              {busy ? "Saving..." : "Save Draft Adjustments"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
