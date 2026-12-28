"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Plus,
  Printer,
  Receipt,
  Sparkles,
  Trash2,
  Wallet,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import { HrNavRibbon } from "@/components/hr/HrNavRibbon";
import {
  computePayrollTotals,
  currentPeriodKey,
  formatTk,
  PAYROLL_PAYMENT_METHODS,
  periodLabelFromKey,
  snapshotFromEmployee,
} from "@/lib/payroll";
import { cn, formatBDT } from "@/lib/utils";

type Employee = {
  _id: string;
  name: string;
  nameBn?: string;
  basicSalary?: number;
  houseRent?: number;
  medical?: number;
  conveyance?: number;
  incentive?: number;
};

type Slip = {
  _id: string;
  slipNo: string;
  employeeId?: string;
  employeeName?: string;
  periodKey?: string;
  periodLabel?: string;
  basicSalary: number;
  allowances?: number;
  deductions?: number;
  netPay: number;
  status: string;
  paymentMethod?: string;
  isHrDemo?: boolean;
};

export default function PayslipsPage() {
  const [rows, setRows] = useState<Slip[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [summary, setSummary] = useState({ count: 0, draft: 0, paid: 0, net: 0, paidAmount: 0, unpaidAmount: 0 });
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [canManage, setCanManage] = useState(false);
  const [periodKey, setPeriodKey] = useState(currentPeriodKey());
  const [status, setStatus] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [payMethod, setPayMethod] = useState("bank");
  const [form, setForm] = useState({
    employeeId: "",
    periodKey: currentPeriodKey(),
    overtime: "0",
    bonus: "0",
    otherAllowance: "0",
    advanceDeduction: "0",
    tax: "0",
    otherDeduction: "0",
    note: "",
    paid: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "200" });
      if (periodKey) qs.set("periodKey", periodKey);
      if (status) qs.set("status", status);
      if (employeeId) qs.set("employeeId", employeeId);
      const [p, e] = await Promise.all([
        fetch(`/api/payslips?${qs}`).then((r) => r.json()),
        fetch("/api/contacts?type=employee&limit=200").then((r) => r.json()),
      ]);
      setRows(p.data || []);
      if (p.summary) setSummary(p.summary);
      setCanManage(Boolean(p.access?.canManage));
      setEmployees(e.data || []);
    } catch {
      setMsg("Could not load payslips.");
    } finally {
      setLoading(false);
    }
  }, [periodKey, status, employeeId]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const picked = employees.find((x) => x._id === form.employeeId);
  const preview = computePayrollTotals({
    ...snapshotFromEmployee(picked),
    overtime: Number(form.overtime || 0),
    bonus: Number(form.bonus || 0),
    otherAllowance: Number(form.otherAllowance || 0),
    advanceDeduction: Number(form.advanceDeduction || 0),
    tax: Number(form.tax || 0),
    otherDeduction: Number(form.otherDeduction || 0),
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/payslips", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: form.employeeId,
          periodKey: form.periodKey,
          periodLabel: periodLabelFromKey(form.periodKey, "en"),
          overtime: Number(form.overtime || 0),
          bonus: Number(form.bonus || 0),
          otherAllowance: Number(form.otherAllowance || 0),
          advanceDeduction: Number(form.advanceDeduction || 0),
          tax: Number(form.tax || 0),
          otherDeduction: Number(form.otherDeduction || 0),
          note: form.note,
          paid: form.paid,
          paymentMethod: payMethod,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409) throw new Error("Payslip already exists for this employee and month.");
      if (!res.ok) throw new Error(json.error || "fail");
      setOpen(false);
      await load();
      setMsg("Payslip created cleanly.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Could not create payslip.");
    } finally {
      setBusy(false);
    }
  }

  async function pay(id: string) {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/payslips/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pay", paymentMethod: payMethod }),
      });
      if (!res.ok) throw new Error("fail");
      await load();
      setMsg(`Paid via ${payMethod.toUpperCase()} — Salary expense posted.`);
    } catch {
      setMsg("Could not mark payslip paid.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this payslip?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/payslips/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("fail");
      setMsg("Payslip deleted.");
      await load();
    } catch {
      setMsg("Could not delete payslip.");
    } finally {
      setBusy(false);
    }
  }

  const hasDemoData = rows.some((r) => r.isHrDemo) || employees.length > 0;

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #2D1635 50%, #111D38 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #EC4899 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-pink-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN SMART PAYROLL · DIGITAL PAYSLIP REGISTER
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight !text-white">Payslip Register</h1>
            <p className="mt-1 text-xs text-slate-300">
              Issue, inspect, WhatsApp share, pay, and print dual-branded A4 salary slips.
            </p>
          </div>
          {canManage ? (
            <button
              type="button"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-pink-500 to-rose-600 px-4 text-xs font-bold text-white shadow-lg shadow-pink-500/25 cursor-pointer"
              onClick={() => setOpen(true)}
            >
              <Plus className="h-4 w-4" /> Create Payslip
            </button>
          ) : null}
        </div>
      </section>

      <HrNavRibbon
        hasDemoData={hasDemoData}
        onDemoChanged={(m) => {
          setMsg(m);
          void load();
        }}
      />

      {/* 4 Dynamic KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-pink-200 bg-gradient-to-br from-pink-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-pink-700">Payslips</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{summary.count}</p>
          <p className="text-xs text-slate-500">{periodKey || "All periods"}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Paid Total</p>
          <p className="mt-1 gp-money text-2xl font-extrabold text-emerald-700">{formatTk(summary.paidAmount)}</p>
          <p className="text-xs text-slate-500">{summary.paid} paid slips</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Draft / Pending</p>
          <p className="mt-1 gp-money text-2xl font-extrabold text-amber-700">{formatTk(summary.unpaidAmount)}</p>
          <p className="text-xs text-slate-500">{summary.draft} draft slips</p>
        </div>
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Total Net Value</p>
          <p className="mt-1 gp-money text-2xl font-extrabold text-sky-700">{formatTk(summary.net)}</p>
          <p className="text-xs text-slate-500">Monthly disbursement register</p>
        </div>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:grid-cols-4">
        <Field label="Month">
          <input type="month" className="gp-input" value={periodKey} onChange={(e) => setPeriodKey(e.target.value)} />
        </Field>
        <Field label="Employee">
          <select className="gp-input" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
            <option value="">All Employees</option>
            {employees.map((e) => (
              <option key={e._id} value={e._id}>
                {e.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select className="gp-input" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="paid">Paid</option>
          </select>
        </Field>
        <Field label="Payment Method">
          <select className="gp-input" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
            {PAYROLL_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m.toUpperCase()}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {msg ? (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
        </p>
      ) : null}

      {loading ? (
        <EmptyState message="Loading payslip register..." />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No payslips found"
          message="Change the month filter or generate slips from Payroll."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="gp-table gp-table-compact min-w-[820px]">
              <thead>
                <tr>
                  <th>Slip No</th>
                  <th>Employee</th>
                  <th>Period</th>
                  <th className="text-right">Basic</th>
                  <th className="text-right">Net Pay</th>
                  <th>Method</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r._id}>
                    <td className="font-mono font-bold">
                      <Link href={`/contacts/payslips/${r._id}`} className="inline-flex items-center gap-1 text-sky-600 hover:underline">
                        <Receipt className="h-3.5 w-3.5" /> {r.slipNo}
                      </Link>
                    </td>
                    <td>
                      {r.employeeId ? (
                        <Link href={`/contacts/employees/${r.employeeId}`} className="font-bold text-slate-900 hover:text-sky-600">
                          {r.employeeName || "Employee"}
                        </Link>
                      ) : (
                        r.employeeName || "—"
                      )}
                    </td>
                    <td>{r.periodLabel || r.periodKey || "—"}</td>
                    <td className="gp-money text-right">{formatBDT(r.basicSalary, "en")}</td>
                    <td className="gp-money text-right font-extrabold text-slate-900">{formatBDT(r.netPay, "en")}</td>
                    <td className="text-xs font-bold uppercase text-slate-500">{r.paymentMethod || "bank"}</td>
                    <td>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 text-[11px] font-extrabold",
                          r.status === "paid" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
                        )}
                      >
                        {r.status === "paid" ? "Paid" : "Draft"}
                      </span>
                    </td>
                    <td>
                      <div className="flex justify-end gap-1.5">
                        <Link
                          href={`/contacts/payslips/${r._id}`}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                        >
                          <Printer className="h-3 w-3" /> Smart Slip
                        </Link>
                        {canManage && r.status === "draft" ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void pay(r._id)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                          >
                            <Wallet className="h-3 w-3" /> Pay
                          </button>
                        ) : null}
                        {canManage ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void remove(r._id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={open} title="Create Individual Payslip" onClose={() => setOpen(false)}>
        <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Employee *">
            <select
              required
              className="gp-input"
              value={form.employeeId}
              onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
            >
              <option value="">Select Employee...</option>
              {employees.map((e) => (
                <option key={e._id} value={e._id}>
                  {e.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Month *">
            <input
              type="month"
              required
              className="gp-input"
              value={form.periodKey}
              onChange={(e) => setForm({ ...form, periodKey: e.target.value })}
            />
          </Field>
          <Field label="Overtime">
            <input type="number" min={0} className="gp-input" value={form.overtime} onChange={(e) => setForm({ ...form, overtime: e.target.value })} />
          </Field>
          <Field label="Bonus">
            <input type="number" min={0} className="gp-input" value={form.bonus} onChange={(e) => setForm({ ...form, bonus: e.target.value })} />
          </Field>
          <Field label="Other Allowance">
            <input type="number" min={0} className="gp-input" value={form.otherAllowance} onChange={(e) => setForm({ ...form, otherAllowance: e.target.value })} />
          </Field>
          <Field label="Advance Deduction">
            <input type="number" min={0} className="gp-input" value={form.advanceDeduction} onChange={(e) => setForm({ ...form, advanceDeduction: e.target.value })} />
          </Field>
          <Field label="Tax / TDS">
            <input type="number" min={0} className="gp-input" value={form.tax} onChange={(e) => setForm({ ...form, tax: e.target.value })} />
          </Field>
          <Field label="Other Deduction">
            <input type="number" min={0} className="gp-input" value={form.otherDeduction} onChange={(e) => setForm({ ...form, otherDeduction: e.target.value })} />
          </Field>
          <Field label="Note" className="sm:col-span-2">
            <input className="gp-input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Optional remarks on payslip" />
          </Field>
          <label className="sm:col-span-2 flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
            <input type="checkbox" checked={form.paid} onChange={(e) => setForm({ ...form, paid: e.target.checked })} />
            Mark as Paid immediately & post Salary Expense
          </label>
          <div className="sm:col-span-2 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs text-white flex justify-between">
            <span>Gross: <strong>{formatTk(preview.grossPay)}</strong></span>
            <span>Net Pay: <strong className="text-emerald-300">{formatTk(preview.netPay)}</strong></span>
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">
              {busy ? "Creating..." : "Create Payslip"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
