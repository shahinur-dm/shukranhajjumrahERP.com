"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Lock, RefreshCw, WalletCards } from "lucide-react";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { BankCashAccountsPanel } from "@/components/travel/BankCashAccountsPanel";
import { usePaymentAccounts } from "@/components/travel/PaymentAccountFields";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";
import { TRAVEL_PAYMENT_METHODS, TRAVEL_PAYMENT_METHOD_LABELS, type TravelPaymentMethod } from "@/lib/travel/payment-methods";

type PeriodRow = { periodKey: string; status: string; lockedAt?: string | null; note?: string; updatedAt?: string };
type RecoveryRow = {
  _id: string;
  recoveryNo: string;
  agentId?: { name?: string; agentCode?: string } | string;
  invoiceId?: { invoiceNo?: string } | string;
  commissionId?: { commissionNo?: string; amount?: number } | string;
  amount: number;
  outstandingAmount: number;
  status: string;
  reason?: string;
  createdAt?: string;
};

function currentDhakaMonth() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit" }).format(new Date());
}

function recoveryIdempotencyKey(recoveryId: string, amount: number) {
  return `recovery-${recoveryId}-${amount}-${Date.now()}`;
}

function todayDhaka() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export default function AccountingControlsPage() {
  const [periods, setPeriods] = useState<PeriodRow[]>([]);
  const [recoveries, setRecoveries] = useState<RecoveryRow[]>([]);
  const [periodForm, setPeriodForm] = useState({ periodKey: currentDhakaMonth(), note: "" });
  const [periodMessage, setPeriodMessage] = useState("");
  const [periodError, setPeriodError] = useState("");
  const [periodBusy, setPeriodBusy] = useState(false);
  const [payrollForm, setPayrollForm] = useState({ periodKey: currentDhakaMonth(), method: "bank" as TravelPaymentMethod, bankAccountId: "", approvalReference: "" });
  const [payrollMessage, setPayrollMessage] = useState("");
  const [payrollError, setPayrollError] = useState("");
  const [payrollBusy, setPayrollBusy] = useState(false);
  const [officeForm, setOfficeForm] = useState({ sourceModel: "both", fromDate: `${currentDhakaMonth()}-01`, toDate: todayDhaka(), method: "cash" as TravelPaymentMethod, bankAccountId: "", approvalReference: "" });
  const [officeMessage, setOfficeMessage] = useState("");
  const [officeError, setOfficeError] = useState("");
  const [officeBusy, setOfficeBusy] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [recoveryError, setRecoveryError] = useState("");
  const [recoveryForm, setRecoveryForm] = useState({ method: "cash" as TravelPaymentMethod, bankAccountId: "", amounts: {} as Record<string, string> });
  const [recoveryBusy, setRecoveryBusy] = useState("");
  const { banks, loading: accountsLoading } = usePaymentAccounts(true);

  const load = useCallback(async () => {
    const [periodRes, recoveryRes] = await Promise.all([
      fetch("/api/travel/accounting/periods", { cache: "no-store" }),
      fetch("/api/travel/commission-recoveries", { cache: "no-store" }),
    ]);
    if (periodRes.ok) setPeriods((await periodRes.json()).data || []);
    if (recoveryRes.ok) setRecoveries((await recoveryRes.json()).data || []);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const methodAccounts = useMemo(
    () => (officeForm.method === "cash" ? [] : banks.filter((account) => account.type === officeForm.method)),
    [banks, officeForm.method],
  );

  async function updatePeriod(action: "lock" | "unlock", periodKey = periodForm.periodKey) {
    setPeriodBusy(true);
    setPeriodError("");
    setPeriodMessage("");
    try {
      const res = await fetch("/api/travel/accounting/periods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodKey, action, note: action === "lock" ? periodForm.note : "Reopened by authorized administrator" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Period update failed.");
      setPeriodMessage(`Period ${periodKey} ${action === "lock" ? "locked" : "reopened"}.`);
      await load();
    } catch (err) {
      setPeriodError(err instanceof Error ? err.message : "Period update failed.");
    } finally {
      setPeriodBusy(false);
    }
  }

  async function postPayroll(e: FormEvent) {
    e.preventDefault();
    setPayrollBusy(true);
    setPayrollError("");
    setPayrollMessage("");
    try {
      const res = await fetch("/api/travel/payroll-postings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodKey: payrollForm.periodKey,
          method: payrollForm.method,
          bankAccountId: payrollForm.method !== "cash" ? payrollForm.bankAccountId : undefined,
          approvalReference: payrollForm.approvalReference,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Payroll posting failed.");
      setPayrollMessage(`Posted ${json.data?.posted?.length || 0} payslip(s); ${json.data?.skipped?.length || 0} skipped.`);
    } catch (err) {
      setPayrollError(err instanceof Error ? err.message : "Payroll posting failed.");
    } finally {
      setPayrollBusy(false);
    }
  }

  async function postOfficeExpenses(e: FormEvent) {
    e.preventDefault();
    setOfficeBusy(true);
    setOfficeError("");
    setOfficeMessage("");
    try {
      const res = await fetch("/api/travel/expense-postings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceModel: officeForm.sourceModel,
          fromDate: officeForm.fromDate,
          toDate: officeForm.toDate,
          method: officeForm.method,
          bankAccountId: officeForm.method !== "cash" ? officeForm.bankAccountId : undefined,
          approvalReference: officeForm.approvalReference,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Expense posting failed.");
      setOfficeMessage(`Posted ${json.data?.posted?.length || 0} expense(s); skipped ${json.data?.skipped?.length || 0}${json.data?.skippedPayrollLinked ? ` (${json.data.skippedPayrollLinked} payroll-linked)` : ""}.`);
    } catch (err) {
      setOfficeError(err instanceof Error ? err.message : "Expense posting failed.");
    } finally {
      setOfficeBusy(false);
    }
  }

  async function recover(row: RecoveryRow) {
    setRecoveryBusy(row._id);
    setRecoveryError("");
    setRecoveryMessage("");
    try {
      const amount = Number(recoveryForm.amounts[row._id] || row.outstandingAmount);
      const res = await fetch(`/api/travel/commission-recoveries/${row._id}/recover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          method: recoveryForm.method,
          bankAccountId: recoveryForm.method !== "cash" ? recoveryForm.bankAccountId : undefined,
          transactionRef: row.recoveryNo,
          note: `Recovery receipt for ${row.recoveryNo}`,
          idempotencyKey: recoveryIdempotencyKey(row._id, amount),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Recovery failed.");
      setRecoveryMessage(`${moneyTk(amount)} recovered for ${row.recoveryNo}.`);
      await load();
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : "Recovery failed.");
    } finally {
      setRecoveryBusy("");
    }
  }

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting Controls"
        title="Accounting Controls"
        subtitle="Financial period locking, read-only payroll/office-expense posting and paid-commission recovery."
        actions={<div className="flex flex-wrap gap-2"><Link href="/travel/accounting-dashboard" className="gp-btn gp-btn-ghost">Dashboard</Link><a href="#payment-accounts" className="gp-btn gp-btn-ghost">Payment Accounts</a><Link href="/travel/opening-balances" className="gp-btn gp-btn-ghost">Opening Balances</Link><Link href="/travel/reconciliation" className="gp-btn gp-btn-ghost">Reconciliation</Link><Link href="/travel/legacy-reconciliation" className="gp-btn gp-btn-ghost">Legacy Center</Link><Link href="/travel/chart-of-accounts" className="gp-btn gp-btn-ghost">Chart of Accounts</Link><Link href="/travel/cost-estimates" className="gp-btn gp-btn-ghost">Estimated vs Actual</Link><Link href="/travel/sales-bridge" className="gp-btn gp-btn-ghost">Sales Bridge</Link><Link href="/travel/accounting-readiness" className="gp-btn gp-btn-ghost">Readiness Center</Link><Link href="/travel/accounting-settings" className="gp-btn gp-btn-ghost">Accounting Settings</Link><Link href="/travel/finance" className="gp-btn gp-btn-ghost"><ArrowLeft className="h-4 w-4" /> Finance</Link></div>}
      />

      {periodError ? <AlertBanner tone="error" message={periodError} /> : null}
      {periodMessage ? <AlertBanner tone="success" message={periodMessage} /> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="dash-panel space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-[#0F172A]">Financial Period Locking</h2>
              <p className="text-xs text-[#64748B]">Locked months reject new journals and cash/bank movements.</p>
            </div>
            <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Period (YYYY-MM)"><input className="gp-input" value={periodForm.periodKey} onChange={(e) => setPeriodForm({ ...periodForm, periodKey: e.target.value })} placeholder="2027-01" /></Field>
            <Field label="Lock note"><input className="gp-input" value={periodForm.note} onChange={(e) => setPeriodForm({ ...periodForm, note: e.target.value })} /></Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="gp-btn gp-btn-primary" disabled={periodBusy} onClick={() => void updatePeriod("lock")}><Lock className="h-4 w-4" /> Lock Period</button>
            <button type="button" className="gp-btn gp-btn-ghost" disabled={periodBusy} onClick={() => void updatePeriod("unlock")}>Reopen Period</button>
          </div>
          <div className="overflow-x-auto">
            <table className="gp-table min-w-[500px]">
              <thead><tr><th>Period</th><th>Status</th><th>Locked</th><th>Note</th><th /></tr></thead>
              <tbody>
                {periods.length === 0 ? <tr><td colSpan={5} className="text-center text-xs text-slate-500">No lock records yet (all periods open).</td></tr> : periods.map((period) => (
                  <tr key={period.periodKey}>
                    <td className="font-mono font-bold">{period.periodKey}</td>
                    <td>{period.status}</td>
                    <td>{period.lockedAt ? fmtDate(period.lockedAt) : "—"}</td>
                    <td>{period.note || "—"}</td>
                    <td className="text-right">
                      <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]" disabled={periodBusy} onClick={() => void updatePeriod(period.status === "locked" ? "unlock" : "lock", period.periodKey)}>
                        {period.status === "locked" ? "Reopen" : "Lock"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="dash-panel space-y-3 p-4">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Payroll Accounting Posting</h2>
            <p className="text-xs text-[#64748B]">Reads paid payslips only. HR data is never modified; each payslip posts once.</p>
          </div>
          <form onSubmit={postPayroll} className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Period (YYYY-MM)"><input required className="gp-input" value={payrollForm.periodKey} onChange={(e) => setPayrollForm({ ...payrollForm, periodKey: e.target.value })} /></Field>
              <Field label="Payment Method">
                <select className="gp-input" value={payrollForm.method} onChange={(e) => setPayrollForm({ ...payrollForm, method: e.target.value as TravelPaymentMethod, bankAccountId: "" })}>
                  {TRAVEL_PAYMENT_METHODS.map((method) => <option key={method} value={method}>{TRAVEL_PAYMENT_METHOD_LABELS[method]}</option>)}
                </select>
              </Field>
              {payrollForm.method !== "cash" ? (
                <Field label="Payment Account">
                  <select required className="gp-input" value={payrollForm.bankAccountId} onChange={(e) => setPayrollForm({ ...payrollForm, bankAccountId: e.target.value })}>
                    <option value="">Select account</option>
                    {banks.filter((account) => account.type === payrollForm.method).map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
                  </select>
                </Field>
              ) : null}
              <Field label="Approval Reference *"><input required className="gp-input" value={payrollForm.approvalReference} onChange={(e) => setPayrollForm({ ...payrollForm, approvalReference: e.target.value })} placeholder="Board/management approval reference" /></Field>
            </div>
            {payrollError ? <p className="text-xs font-semibold text-rose-700">{payrollError}</p> : null}
            {payrollMessage ? <p className="text-xs font-semibold text-emerald-700">{payrollMessage}</p> : null}
            <button type="submit" className="gp-btn gp-btn-primary" disabled={payrollBusy || accountsLoading}>{payrollBusy ? "Posting..." : "Post Paid Payslips"}</button>
          </form>
        </section>

        <section className="dash-panel space-y-3 p-4">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Office / Trip Expense Accounting Posting</h2>
            <p className="text-xs text-[#64748B]">Posts approved Expense and TravelExpense records once; payroll-linked Expense records are skipped.</p>
          </div>
          <form onSubmit={postOfficeExpenses} className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Source">
                <select className="gp-input" value={officeForm.sourceModel} onChange={(e) => setOfficeForm({ ...officeForm, sourceModel: e.target.value })}>
                  <option value="both">Both (Expense + TravelExpense)</option>
                  <option value="Expense">Office Expense module only</option>
                  <option value="TravelExpense">Travel Expense only</option>
                </select>
              </Field>
              <Field label="From"><input type="date" className="gp-input" value={officeForm.fromDate} onChange={(e) => setOfficeForm({ ...officeForm, fromDate: e.target.value })} /></Field>
              <Field label="To"><input type="date" className="gp-input" value={officeForm.toDate} onChange={(e) => setOfficeForm({ ...officeForm, toDate: e.target.value })} /></Field>
              <Field label="Payment Method">
                <select className="gp-input" value={officeForm.method} onChange={(e) => setOfficeForm({ ...officeForm, method: e.target.value as TravelPaymentMethod, bankAccountId: "" })}>
                  {TRAVEL_PAYMENT_METHODS.map((method) => <option key={method} value={method}>{TRAVEL_PAYMENT_METHOD_LABELS[method]}</option>)}
                </select>
              </Field>
              {officeForm.method !== "cash" ? (
                <Field label="Payment Account">
                  <select required className="gp-input" value={officeForm.bankAccountId} onChange={(e) => setOfficeForm({ ...officeForm, bankAccountId: e.target.value })}>
                    <option value="">Select account</option>
                    {methodAccounts.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
                  </select>
                </Field>
              ) : null}
              <Field label="Approval Reference *"><input required className="gp-input" value={officeForm.approvalReference} onChange={(e) => setOfficeForm({ ...officeForm, approvalReference: e.target.value })} /></Field>
            </div>
            {officeError ? <p className="text-xs font-semibold text-rose-700">{officeError}</p> : null}
            {officeMessage ? <p className="text-xs font-semibold text-emerald-700">{officeMessage}</p> : null}
            <button type="submit" className="gp-btn gp-btn-primary" disabled={officeBusy || accountsLoading}>{officeBusy ? "Posting..." : "Post Office Expenses"}</button>
          </form>
        </section>

        <section className="dash-panel space-y-3 p-4">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Paid Commission Recovery</h2>
            <p className="text-xs text-[#64748B]">Amounts paid to agents are never silently reversed; recovery receipts clear the recoverable balance.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Recovery Method">
              <select className="gp-input" value={recoveryForm.method} onChange={(e) => setRecoveryForm({ ...recoveryForm, method: e.target.value as TravelPaymentMethod, bankAccountId: "" })}>
                {TRAVEL_PAYMENT_METHODS.map((method) => <option key={method} value={method}>{TRAVEL_PAYMENT_METHOD_LABELS[method]}</option>)}
              </select>
            </Field>
            {recoveryForm.method !== "cash" ? (
              <Field label="Recovery Account">
                <select required className="gp-input" value={recoveryForm.bankAccountId} onChange={(e) => setRecoveryForm({ ...recoveryForm, bankAccountId: e.target.value })}>
                  <option value="">Select account</option>
                  {banks.filter((account) => account.type === recoveryForm.method).map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
                </select>
              </Field>
            ) : null}
          </div>
          {recoveryError ? <p className="text-xs font-semibold text-rose-700">{recoveryError}</p> : null}
          {recoveryMessage ? <p className="text-xs font-semibold text-emerald-700">{recoveryMessage}</p> : null}
          <div className="overflow-x-auto">
            <table className="gp-table min-w-[700px]">
              <thead><tr><th>Recovery</th><th>Agent / Invoice</th><th>Amount</th><th>Outstanding</th><th>Status</th><th>Recover</th></tr></thead>
              <tbody>
                {recoveries.filter((row) => ["pending", "partially_recovered"].includes(row.status)).length === 0 ? <tr><td colSpan={6} className="text-center text-xs text-slate-500">No open commission recoveries.</td></tr> : recoveries.filter((row) => ["pending", "partially_recovered"].includes(row.status)).map((row) => (
                  <tr key={row._id}>
                    <td className="font-mono text-xs font-bold">{row.recoveryNo}</td>
                    <td>{typeof row.agentId === "object" ? row.agentId?.name : ""} / {typeof row.invoiceId === "object" ? row.invoiceId?.invoiceNo : ""}</td>
                    <td className="gp-money text-right">{moneyTk(row.amount)}</td>
                    <td className="gp-money text-right font-bold">{moneyTk(row.outstandingAmount)}</td>
                    <td>{row.status}</td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                        <input type="number" min="0.01" step="0.01" max={row.outstandingAmount} className="gp-input w-28 text-xs" value={recoveryForm.amounts[row._id] ?? String(row.outstandingAmount)} onChange={(e) => setRecoveryForm((prev) => ({ ...prev, amounts: { ...prev.amounts, [row._id]: e.target.value } }))} />
                        <button type="button" className="gp-btn gp-btn-primary px-2 py-1 text-[11px]" disabled={recoveryBusy === row._id || (recoveryForm.method !== "cash" && !recoveryForm.bankAccountId)} onClick={() => void recover(row)}>
                          <WalletCards className="h-3.5 w-3.5" /> {recoveryBusy === row._id ? "..." : "Receive"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div id="payment-accounts" className="mt-4">
        <BankCashAccountsPanel />
      </div>
    </div>
  );
}
