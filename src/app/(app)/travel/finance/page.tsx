"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { CreditCard, Plus, Printer } from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader } from "@/components/ui";
import { BankCashAccountsPanel } from "@/components/travel/BankCashAccountsPanel";
import { PaymentAccountFields } from "@/components/travel/PaymentAccountFields";
import { fmtDate, moneyTk, newIdempotencyKey, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type FinanceSummary = {
  period: { mode: string; label: string };
  accountingBasis: string;
  accrual: {
    invoicedSales: number;
    totalDiscounts: number;
    customerRefunds: number;
    recognizedRevenue: number;
    vendorCostIncurred: number;
    vendorRefunds: number;
    netVendorCost: number;
    grossProfit: number;
    commissionExpense?: number;
    contributionAfterCommission?: number;
    operatingExpenses: number;
    netProfitLoss: number;
    profitLabel?: string;
  };
  cashFlow: {
    cashCollections: number;
    vendorPayments: number;
    commissionPayouts?: number;
    operatingExpenses: number;
    customerRefunds: number;
    vendorRefunds: number;
    netCashFlow: number;
  };
  balances: { accountsReceivable: number; accountsPayable: number; vendorAdvancesHeld?: number; commissionPayable?: number };
  auditLogs: { _id: string; module: string; action: string; summary: string; actorName: string; createdAt: string }[];
};

type VendorBillRow = {
  _id: string;
  billNo: string;
  vendorId?: { _id: string; name: string; category: string; advanceBalance?: number };
  passengerId?: { _id: string; fullName: string; passportNumber: string };
  serviceType: string;
  description: string;
  totalCost: number;
  paidAmount: number;
  outstandingAmount: number;
  status: string;
  billDate: string;
  groupCost?: { _id?: string; groupId?: string; totalCost?: number; allocations?: Array<{ passengerId?: string; invoiceId?: string; amount?: number }> } | null;
};

type ExpenseRow = { _id: string; expenseNo: string; category: string; title: string; amount: number; method: string; expenseDate: string };
type RefundRow = { _id: string; refundNo: string; refundType: string; amount: number; method: string; reason: string; refundDate: string; status?: string; passengerId?: { fullName: string } };
type VendorOption = { _id: string; name: string; category: string; advanceBalance?: number };
type CreditNoteRow = {
  _id: string;
  creditNoteNo: string;
  creditType: string;
  amount: number;
  reason?: string;
  issueDate: string;
  approvalStatus: string;
  invoiceId?: { _id?: string; invoiceNo?: string } | null;
  vendorBillId?: { _id?: string; billNo?: string } | null;
};
type PaxOption = { _id: string; fullName: string; passportNumber: string };

export default function TravelFinancePage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [mode, setMode] = useState<"daily" | "monthly" | "yearly">("monthly");
  const [refDate, setRefDate] = useState(new Date().toISOString().slice(0, 10));
  const [tab, setTab] = useState<"bills" | "expenses" | "refunds" | "credits" | "audit">("bills");

  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [bills, setBills] = useState<VendorBillRow[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNoteRow[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [passengers, setPassengers] = useState<PaxOption[]>([]);

  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [billModal, setBillModal] = useState(false);
  const [billForm, setBillForm] = useState({ vendorId: "", passengerId: "", serviceType: "air_ticket", totalCost: "", description: "" });

  const [payBill, setPayBill] = useState<VendorBillRow | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", method: "cash" as "cash" | "bank" | "bkash" | "nagad" | "rocket", bankAccountId: "", transactionRef: "", note: "", useAdvance: false });
  const [payKey, setPayKey] = useState("");
  const [payError, setPayError] = useState("");
  const [advModal, setAdvModal] = useState(false);
  const [advForm, setAdvForm] = useState({ vendorId: "", amount: "", method: "cash" as "cash" | "bank" | "bkash" | "nagad" | "rocket", bankAccountId: "", transactionRef: "", note: "" });
  const [advKey, setAdvKey] = useState("");
  const [advError, setAdvError] = useState("");
  const [accountsRefreshKey, setAccountsRefreshKey] = useState(0);

  const [expModal, setExpModal] = useState(false);
  const [expForm, setExpForm] = useState({ title: "", category: "Office Rent", amount: "", method: "cash", note: "", costClass: "operating" });
  const [expKey, setExpKey] = useState("");

  const [refModal, setRefModal] = useState(false);
  const [refForm, setRefForm] = useState({
    refundType: "customer_refund" as "customer_refund" | "vendor_refund",
    passengerId: "",
    invoiceId: "",
    vendorBillId: "",
    amount: "",
    method: "cash" as "cash" | "bank" | "bkash" | "nagad" | "rocket",
    bankAccountId: "",
    transactionRef: "",
    reason: "",
  });
  const [refInvoices, setRefInvoices] = useState<Array<{
    _id: string;
    invoiceNo: string;
    purposeName?: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
  }>>([]);
  const [refKey, setRefKey] = useState("");
  const [refShares, setRefShares] = useState<Array<{ _id?: string; passengerId?: string; passengerName?: string; totalAmount: number; paidAmount: number; outstandingAmount: number }>>([]);
  const [refShareAmounts, setRefShareAmounts] = useState<Record<string, string>>({});
  const [refError, setRefError] = useState("");

  const [vndCreditOpen, setVndCreditOpen] = useState(false);
  const [vndCreditBusy, setVndCreditBusy] = useState(false);
  const [vndCreditForm, setVndCreditForm] = useState({ vendorBillId: "", amount: "", issueDate: new Date().toISOString().slice(0, 10), reason: "", allocationMethod: "proportional" as "manual" | "proportional" | "equal" | "original_share" });
  const [vndCreditAllocations, setVndCreditAllocations] = useState<Record<string, string>>({});
  const [vndCreditKey, setVndCreditKey] = useState("");

  const load = useCallback(async () => {
    const [sumRes, billRes, expRes, rfdRes, vndRes, paxRes, creditRes] = await Promise.all([
      fetch(`/api/travel/finance/summary?mode=${mode}&date=${refDate}`),
      fetch("/api/travel/vendor-bills"),
      fetch("/api/travel/expenses"),
      fetch("/api/travel/refunds"),
      fetch("/api/travel/vendors"),
      fetch("/api/travel/passengers?limit=100"),
      fetch("/api/travel/credit-notes"),
    ]);
    if (sumRes.ok) setSummary((await sumRes.json()).data);
    if (billRes.ok) setBills((await billRes.json()).data || []);
    if (expRes.ok) setExpenses((await expRes.json()).data || []);
    if (rfdRes.ok) setRefunds((await rfdRes.json()).data || []);
    if (vndRes.ok) setVendors((await vndRes.json()).data || []);
    if (paxRes.ok) setPassengers((await paxRes.json()).data || []);
    if (creditRes.ok) setCreditNotes((await creditRes.json()).data || []);
  }, [mode, refDate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!refModal || !refForm.passengerId) {
        setRefInvoices([]);
        return;
      }
      fetch(`/api/travel/passengers/${refForm.passengerId}`)
        .then((res) => res.json())
        .then((json) => {
          if (!cancelled) setRefInvoices(Array.isArray(json.data?.invoices) ? json.data.invoices : []);
        })
        .catch(() => {
          if (!cancelled) setRefInvoices([]);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refModal, refForm.passengerId]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!refModal || refForm.refundType !== "customer_refund" || !refForm.invoiceId) {
        setRefShares([]);
        setRefShareAmounts({});
        return;
      }
      fetch(`/api/travel/invoices/${refForm.invoiceId}`, { cache: "no-store" })
        .then((res) => res.json())
        .then((json) => {
          if (cancelled) return;
          setRefShares(Array.isArray(json.data?.passengerShares) ? json.data.passengerShares : []);
          setRefShareAmounts({});
        })
        .catch(() => {
          if (!cancelled) setRefShares([]);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refModal, refForm.refundType, refForm.invoiceId]);

  async function createBill(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/travel/vendor-bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...billForm, totalCost: Number(billForm.totalCost) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setBillModal(false);
      setBanner({ tone: "success", message: "Vendor bill recorded." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  }

  async function submitVendorPayment(e: FormEvent) {
    e.preventDefault();
    if (!payBill) return;
    if (!payForm.useAdvance && payForm.method !== "cash" && !payForm.bankAccountId) {
      setPayError("Select a payment account.");
      return;
    }
    setBusy(true);
    setPayError("");
    try {
      const res = await fetch("/api/travel/vendor-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorBillId: payBill._id,
          amount: Number(payForm.amount),
          useAdvance: payForm.useAdvance,
          method: payForm.useAdvance ? "advance" : payForm.method,
          bankAccountId: !payForm.useAdvance && payForm.method !== "cash" ? payForm.bankAccountId : undefined,
          transactionRef: payForm.transactionRef,
          note: payForm.note,
          idempotencyKey: payKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      const excess = Number(json.data?.payment?.advanceAmount || 0);
      setPayBill(null);
      setBanner({
        tone: "success",
        message: payForm.useAdvance
          ? "Bill settled using vendor advance deposit balance."
          : excess > 0
            ? `Bill settled & ${moneyTk(excess)} saved to vendor advance deposit balance.`
            : "Vendor payment recorded cleanly.",
      });
      setAccountsRefreshKey((n) => n + 1);
      await load();
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Payment could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function submitVendorAdvance(e: FormEvent) {
    e.preventDefault();
    if (!advForm.vendorId) {
      setAdvError("Select a vendor.");
      return;
    }
    if (advForm.method !== "cash" && !advForm.bankAccountId) {
      setAdvError("Select a payment account.");
      return;
    }
    setBusy(true);
    setAdvError("");
    try {
      const res = await fetch("/api/travel/vendor-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId: advForm.vendorId,
          amount: Number(advForm.amount),
          method: advForm.method,
          bankAccountId: advForm.method !== "cash" ? advForm.bankAccountId : undefined,
          transactionRef: advForm.transactionRef,
          note: advForm.note,
          idempotencyKey: advKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setAdvModal(false);
      setBanner({ tone: "success", message: `Vendor advance deposit of ${moneyTk(Number(advForm.amount || 0))} recorded.` });
      setAccountsRefreshKey((n) => n + 1);
      await load();
    } catch (err) {
      setAdvError(err instanceof Error ? err.message : "Advance deposit could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function createExpense(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await fetch("/api/travel/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...expForm, amount: Number(expForm.amount), idempotencyKey: expKey }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setExpModal(false);
      setBanner({ tone: "success", message: "Operating expense recorded." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  }

  async function createRefund(e: FormEvent) {
    e.preventDefault();
    setRefError("");
    const refundAmount = Number(refForm.amount || 0);
    const manualRefundAllocations = refForm.refundType === "customer_refund" && refShares.length > 0 && Object.values(refShareAmounts).some((value) => Number(value || 0) > 0);
    if (manualRefundAllocations) {
      const allocated = Object.values(refShareAmounts).reduce((sum, value) => sum + Number(value || 0), 0);
      if (Math.abs(allocated - refundAmount) > 0.01) {
        setRefError("Passenger refund allocations must add up to the refund amount.");
        return;
      }
      for (const share of refShares) {
        const amount = Number(refShareAmounts[String(share._id || "")] || 0);
        if (amount > Number(share.paidAmount || 0) + 0.005) {
          setRefError(`${share.passengerName || "Passenger"} refund allocation exceeds their paid amount.`);
          return;
        }
      }
    }
    setBusy(true);
    try {
      const res = await fetch("/api/travel/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...refForm,
          amount: refundAmount,
          passengerAllocations: manualRefundAllocations
            ? refShares
                .filter((share) => Number(refShareAmounts[String(share._id || "")] || 0) > 0)
                .map((share) => ({
                  shareId: String(share._id || ""),
                  passengerId: share.passengerId,
                  amount: Number(refShareAmounts[String(share._id || "")] || 0),
                }))
            : undefined,
          idempotencyKey: refKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setRefModal(false);
      setBanner({ tone: "success", message: "Refund recorded." });
      await load();
    } catch (err) {
      setRefError(err instanceof Error ? err.message : "Error");
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setBusy(false);
    }
  }

  function fillRefShareAllocations() {
    let remaining = Number(refForm.amount || 0);
    const next: Record<string, string> = {};
    for (const share of refShares) {
      if (remaining <= 0.005) break;
      const take = Math.min(Math.max(0, Number(share.paidAmount || 0)), remaining);
      if (take > 0) next[String(share._id || "")] = String(Math.round((take + Number.EPSILON) * 100) / 100);
      remaining = Math.round((remaining - take + Number.EPSILON) * 100) / 100;
    }
    setRefShareAmounts(next);
  }

  async function reverseRefund(refundId: string, refundNo: string) {
    const reason = window.prompt(`Reason for reversing refund ${refundNo}?`, "Reversed by authorized user");
    if (reason === null) return;
    try {
      const res = await fetch(`/api/travel/refunds/${refundId}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setBanner({ tone: "success", message: "Refund reversed; invoice/bill and cash-bank restored." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    }
  }

  async function reverseCreditNote(noteId: string, noteNo: string) {
    const reason = window.prompt(`Reason for reversing credit note ${noteNo}?`, "Reversed by authorized user");
    if (reason === null) return;
    try {
      const res = await fetch(`/api/travel/credit-notes/${noteId}/reverse`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setBanner({ tone: "success", message: "Credit note reversed; invoice/bill value and receivable/payable restored." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    }
  }

  async function createVendorCredit(e: FormEvent) {
    e.preventDefault();
    setVndCreditBusy(true);
    try {
      const res = await fetch("/api/travel/credit-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creditType: "vendor",
          vendorBillId: vndCreditForm.vendorBillId,
          amount: Number(vndCreditForm.amount),
          issueDate: vndCreditForm.issueDate,
          reason: vndCreditForm.reason,
          allocationMethod: vndCreditForm.allocationMethod,
          ...(vndCreditForm.allocationMethod === "manual"
            ? {
                vendorAllocations: (bills.find((bill) => bill._id === vndCreditForm.vendorBillId)?.groupCost?.allocations || [])
                  .map((allocation) => ({
                    passengerId: String(allocation.passengerId || ""),
                    invoiceId: String(allocation.invoiceId || ""),
                    amount: Number(vndCreditAllocations[`${String(allocation.passengerId || "")}:${String(allocation.invoiceId || "")}`] || 0),
                  }))
                  .filter((allocation) => allocation.amount > 0),
              }
            : {}),
          idempotencyKey: vndCreditKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setVndCreditOpen(false);
      setBanner({ tone: "success", message: "Vendor credit note recorded; vendor bill cost and payable reduced." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setVndCreditBusy(false);
    }
  }

  const selectedVendorCreditBill = bills.find((bill) => bill._id === vndCreditForm.vendorBillId);
  const manualVendorCreditAllocated = (selectedVendorCreditBill?.groupCost?.allocations || []).reduce((sum, allocation) => sum + Number(vndCreditAllocations[`${String(allocation.passengerId || "")}:${String(allocation.invoiceId || "")}`] || 0), 0);

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead
        title={`Financial & Profit-Loss Report (${summary?.period.mode.toUpperCase() || ""})`}
        subtitle={`Period: ${summary?.period.label || ""}`}
      />

      <div className="no-print space-y-2.5">
        <PageHeader
          kicker={bn ? "শুকরান এয়ার ইন্টারন্যাশনাল · মডিউল ৭" : "Shukran Air International · Module 7"}
          title={bn ? "ভেন্ডর পেমেন্ট ও লাভ-ক্ষতি ব্যবস্থাপনা" : "Vendor Payment & Profit-Loss"}
          subtitle="Accrual P&L (Recognized Revenue vs Vendor Cost Incurred & Operating Expenses) + separate Cash Collections & Payables."
          actions={
            <>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print P&amp;L
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => { setExpKey(newIdempotencyKey("exp")); setExpModal(true); }}>
                <Plus className="h-4 w-4" /> Add Expense
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => {
                setRefKey(newIdempotencyKey("rfd"));
                setRefForm({
                  refundType: "customer_refund",
                  passengerId: "",
                  invoiceId: "",
                  vendorBillId: "",
                  amount: "",
                  method: "cash",
                  bankAccountId: "",
                  transactionRef: "",
                  reason: "",
                });
                setRefError("");
                setRefShares([]);
                setRefShareAmounts({});
                setRefModal(true);
              }}>
                <Plus className="h-4 w-4" /> Record Refund
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => {
                setVndCreditKey(newIdempotencyKey("vcn"));
                setVndCreditForm({ vendorBillId: "", amount: "", issueDate: new Date().toISOString().slice(0, 10), reason: "", allocationMethod: "proportional" });
                setVndCreditAllocations({});
                setVndCreditOpen(true);
              }}>
                <Plus className="h-4 w-4" /> Vendor Credit
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => {
                setAdvKey(newIdempotencyKey("vadv"));
                setAdvForm({ vendorId: "", amount: "", method: "cash", bankAccountId: "", transactionRef: "", note: "" });
                setAdvError("");
                setAdvModal(true);
              }}>
                <Plus className="h-4 w-4" /> Vendor Advance
              </button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => setBillModal(true)}>
                <Plus className="h-4 w-4" /> Add Vendor Bill
              </button>
            </>
          }
        />

        <div className="dash-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Accounting &amp; GL Workspace
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Link href="/travel/accounting-dashboard" className="gp-btn gp-btn-ghost !min-h-[30px] !px-2.5 text-xs">
              Accounting Dashboard
            </Link>
            <Link href="/travel/management-profit" className="gp-btn gp-btn-ghost !min-h-[30px] !px-2.5 text-xs">
              Management Profit (Provisional)
            </Link>
            <Link href="/travel/financial-reports" className="gp-btn gp-btn-ghost !min-h-[30px] !px-2.5 text-xs">
              Financial Reports
            </Link>
            <Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost !min-h-[30px] !px-2.5 text-xs">
              Accounting Controls
            </Link>
            <Link href="/travel/sales-bridge" className="gp-btn gp-btn-ghost !min-h-[30px] !px-2.5 text-xs">
              Sales Bridge
            </Link>
          </div>
        </div>
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      <div className="dash-panel flex flex-wrap items-center justify-between gap-3 p-3 no-print">
        <div className="flex items-center gap-2">
          <button type="button" className={`gp-btn text-xs ${mode === "daily" ? "gp-btn-primary" : "gp-btn-ghost"}`} onClick={() => setMode("daily")}>Daily P&L</button>
          <button type="button" className={`gp-btn text-xs ${mode === "monthly" ? "gp-btn-primary" : "gp-btn-ghost"}`} onClick={() => setMode("monthly")}>Monthly P&L</button>
          <button type="button" className={`gp-btn text-xs ${mode === "yearly" ? "gp-btn-primary" : "gp-btn-ghost"}`} onClick={() => setMode("yearly")}>Yearly P&L</button>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-[#64748B]">Reference Date:</span>
          <input type="date" className="gp-input w-44" value={refDate} onChange={(e) => setRefDate(e.target.value)} />
        </div>
      </div>

      {summary ? (
        <div className="grid gap-3 lg:grid-cols-3">
          <div className="dash-panel space-y-2 border-l-4 border-l-[#0EA5E9]">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">
              Accrual Profit & Loss ({summary.period.label})
            </h2>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between"><span>Invoiced Sales</span><b className="gp-money">{moneyTk(summary.accrual.invoicedSales)}</b></div>
              <div className="flex justify-between text-rose-700"><span>Less: Customer Refunds</span><b className="gp-money">-{moneyTk(summary.accrual.customerRefunds)}</b></div>
              <div className="flex justify-between font-bold border-t border-[#E2E8F0] pt-1"><Link href="/travel/management-profit" className="hover:underline">Recognized Revenue</Link><b className="gp-money">{moneyTk(summary.accrual.recognizedRevenue)}</b></div>
              <div className="flex justify-between text-[#334155]"><Link href="/travel/finance" className="hover:underline">Vendor Cost Incurred (Net)</Link><b className="gp-money">-{moneyTk(summary.accrual.netVendorCost)}</b></div>
              <div className="flex justify-between text-[#334155]"><span>Gross Contribution Before Commission</span><b className="gp-money">{moneyTk(summary.accrual.grossProfit)}</b></div>
              <div className="flex justify-between text-[#334155]"><Link href="/travel/agents" className="hover:underline">Agent Commission Expense</Link><b className="gp-money">-{moneyTk(summary.accrual.commissionExpense || 0)}</b></div>
              <div className="flex justify-between text-[#334155]"><Link href="/expenses" className="hover:underline">Operating Expenses</Link><b className="gp-money">-{moneyTk(summary.accrual.operatingExpenses)}</b></div>
              <div className={`flex justify-between border-t border-[#CBD5E1] pt-1.5 text-base font-extrabold ${summary.accrual.netProfitLoss >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                <span>{summary.accrual.profitLabel || "Net Operating Profit"}</span>
                <b className="gp-money">{moneyTk(summary.accrual.netProfitLoss)}</b>
              </div>
            </div>
          </div>

          <div className="dash-panel space-y-2 border-l-4 border-l-[#0F172A]">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
              Cash Flow Statement ({summary.period.label})
            </h2>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between text-emerald-700"><span>Cash Collections</span><b className="gp-money">{moneyTk(summary.cashFlow.cashCollections)}</b></div>
              <div className="flex justify-between"><span>Vendor Refunds Received</span><b className="gp-money">{moneyTk(summary.cashFlow.vendorRefunds)}</b></div>
              <div className="flex justify-between text-rose-700"><span>Vendor Payments Out</span><b className="gp-money">-{moneyTk(summary.cashFlow.vendorPayments)}</b></div>
              <div className="flex justify-between text-rose-700"><span>Agent Commission Payouts Out</span><b className="gp-money">-{moneyTk(summary.cashFlow.commissionPayouts || 0)}</b></div>
              <div className="flex justify-between text-rose-700"><span>Operating Expenses Out</span><b className="gp-money">-{moneyTk(summary.cashFlow.operatingExpenses)}</b></div>
              <div className="flex justify-between text-rose-700"><span>Customer Refunds Out</span><b className="gp-money">-{moneyTk(summary.cashFlow.customerRefunds)}</b></div>
              <div className="flex justify-between border-t border-[#CBD5E1] pt-1.5 text-base font-extrabold text-[#0F172A]">
                <span>Net Cash Flow</span>
                <b className="gp-money">{moneyTk(summary.cashFlow.netCashFlow)}</b>
              </div>
            </div>
          </div>

          <div className="dash-panel space-y-3 border-l-4 border-l-[#334155]">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#334155]">Live Open Balances</h2>
            <div className="rounded-xl bg-[#F0F9FF] p-3">
              <span className="text-xs font-bold uppercase text-[#64748B]">Accounts Receivable (Customer/Agent Due)</span>
              <p className="gp-money mt-1 text-xl text-[#0F172A]">{moneyTk(summary.balances.accountsReceivable)}</p>
            </div>
            <div className="rounded-xl bg-rose-50 p-3">
              <span className="text-xs font-bold uppercase text-rose-700">Accounts Payable (Vendor Due)</span>
              <p className="gp-money mt-1 text-xl text-rose-700">{moneyTk(summary.balances.accountsPayable)}</p>
              {Number(summary.balances.vendorAdvancesHeld || 0) > 0 ? (
                <Link href="/travel/vendors" className="mt-1 inline-block text-xs font-bold text-emerald-700 hover:underline">
                  Vendor Advance Deposits Held: {moneyTk(Number(summary.balances.vendorAdvancesHeld || 0))}
                </Link>
              ) : null}
            </div>
            <div className="rounded-xl bg-violet-50 p-3">
              <span className="text-xs font-bold uppercase text-violet-700">Commission Payable</span>
              <p className="gp-money mt-1 text-xl text-violet-700">{moneyTk(summary.balances.commissionPayable || 0)}</p>
            </div>
          </div>
        </div>
      ) : null}

      <BankCashAccountsPanel refreshKey={accountsRefreshKey} />

      <div className="flex flex-wrap gap-2 no-print">
        {(["bills", "expenses", "refunds", "credits", "audit"] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={`gp-btn text-xs ${tab === t ? "gp-btn-primary" : "gp-btn-ghost"}`}
            onClick={() => setTab(t)}
          >
            {t === "bills"
              ? `Passenger Vendor Bills (${bills.length})`
              : t === "expenses"
                ? `Operating Expenses (${expenses.length})`
                : t === "refunds"
                  ? `Refunds (${refunds.length})`
                  : t === "credits"
                    ? `Credit Notes (${creditNotes.length})`
                    : "Audit Trail"}
          </button>
        ))}
      </div>

      {tab === "bills" ? (
        bills.length === 0 ? (
          <EmptyState title="No vendor bills" message="Add a passenger-wise vendor bill or link vendor cost inside Dynamic Invoices." />
        ) : (
          <div className="gp-table-wrap">
            <table className="gp-table">
              <thead>
                <tr><th>Bill No</th><th>Vendor</th><th>Passenger</th><th>Service</th><th>Total Cost</th><th>Paid</th><th>Outstanding</th><th>Status</th><th className="no-print">Pay</th></tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b._id}>
                    <td className="font-mono font-bold">{b.billNo}</td>
                    <td>
                      {b.vendorId ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Link href={`/travel/vendors/${b.vendorId._id}`} className="font-bold text-[#0284C7] hover:underline">
                            {b.vendorId.name}
                          </Link>
                          {Number(b.vendorId.advanceBalance || 0) > 0 ? (
                            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                              Adv {moneyTk(Number(b.vendorId.advanceBalance || 0))}
                            </span>
                          ) : null}
                        </div>
                      ) : "—"}
                    </td>
                    <td>{b.passengerId?.fullName || "General"}</td>
                    <td className="capitalize">{b.serviceType.replace("_", " ")}</td>
                    <td className="gp-money">{moneyTk(b.totalCost)}</td>
                    <td className="gp-money text-emerald-700">{moneyTk(b.paidAmount)}</td>
                    <td className="gp-money text-rose-700">{moneyTk(b.outstandingAmount)}</td>
                    <td><TravelStatusBadge status={b.status} /></td>
                    <td className="no-print">
                      {b.outstandingAmount > 0 ? (
                        <button
                          type="button"
                          className="gp-btn gp-btn-primary text-xs"
                          onClick={() => {
                            setPayBill(b);
                            setPayKey(newIdempotencyKey("vp"));
                            setPayError("");
                            setPayForm({ amount: String(b.outstandingAmount), method: "cash", bankAccountId: "", transactionRef: "", note: "", useAdvance: false });
                          }}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Pay
                        </button>
                      ) : <span className="text-xs font-bold text-emerald-700">Paid</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}

      {tab === "expenses" ? (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead><tr><th>No</th><th>Date</th><th>Category</th><th>Title</th><th>Method</th><th>Amount</th></tr></thead>
            <tbody>
              {expenses.map((ex) => (
                <tr key={ex._id}>
                  <td className="font-mono font-bold">{ex.expenseNo}</td>
                  <td>{fmtDate(ex.expenseDate)}</td>
                  <td>{ex.category}</td>
                  <td>{ex.title}</td>
                  <td className="uppercase">{ex.method}</td>
                  <td className="gp-money text-rose-700">{moneyTk(ex.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === "refunds" ? (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead><tr><th>No</th><th>Date</th><th>Type</th><th>Passenger</th><th>Reason</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {refunds.map((rf) => (
                <tr key={rf._id}>
                  <td className="font-mono font-bold">{rf.refundNo}</td>
                  <td>{fmtDate(rf.refundDate)}</td>
                  <td className="capitalize">{rf.refundType.replace("_", " ")}</td>
                  <td>{rf.passengerId?.fullName || "—"}</td>
                  <td>{rf.reason || "—"}</td>
                  <td className="gp-money">{moneyTk(rf.amount)}</td>
                  <td className="text-xs uppercase">{rf.status || "posted"}</td>
                  <td className="text-right">
                    {(!rf.status || rf.status === "posted") ? (
                      <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]" onClick={() => void reverseRefund(rf._id, rf.refundNo)}>
                        Reverse
                      </button>
                    ) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === "credits" ? (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead><tr><th>Credit Note</th><th>Date</th><th>Type</th><th>Invoice / Bill</th><th>Reason</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {creditNotes.length === 0 ? (
                <tr><td colSpan={8} className="px-3 py-4 text-center text-xs text-[#64748B]">No credit notes recorded.</td></tr>
              ) : creditNotes.map((cn) => (
                <tr key={cn._id}>
                  <td className="font-mono font-bold">{cn.creditNoteNo}</td>
                  <td>{fmtDate(cn.issueDate)}</td>
                  <td className="capitalize">{cn.creditType}</td>
                  <td className="font-mono text-xs">{cn.invoiceId?.invoiceNo || cn.vendorBillId?.billNo || "-"}</td>
                  <td>{cn.reason || "-"}</td>
                  <td className="gp-money">{moneyTk(cn.amount)}</td>
                  <td className="text-xs uppercase">{cn.approvalStatus}</td>
                  <td className="text-right">
                    {cn.approvalStatus === "approved" ? (
                      <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]" onClick={() => void reverseCreditNote(cn._id, cn.creditNoteNo)}>
                        Reverse
                      </button>
                    ) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === "audit" ? (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead><tr><th>Time</th><th>Module</th><th>Action</th><th>Summary</th><th>Actor</th></tr></thead>
            <tbody>
              {(summary?.auditLogs || []).map((a) => (
                <tr key={a._id}>
                  <td className="text-xs">{fmtDate(a.createdAt)}</td>
                  <td className="uppercase text-xs font-bold">{a.module}</td>
                  <td className="uppercase text-xs">{a.action}</td>
                  <td>{a.summary}</td>
                  <td>{a.actorName || "System"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* Add Vendor Bill Modal */}
      <Modal open={billModal} title="Add Passenger / Vendor Cost Bill" onClose={() => setBillModal(false)} compact>
        <form onSubmit={createBill} className="space-y-3">
          <Field label="Vendor *">
            <select className="gp-input" required value={billForm.vendorId} onChange={(e) => setBillForm({ ...billForm, vendorId: e.target.value })}>
              <option value="">-- Select Vendor --</option>
              {vendors.map((v) => <option key={v._id} value={v._id}>{v.name} ({v.category})</option>)}
            </select>
          </Field>
          <Field label="Passenger (Optional)">
            <select className="gp-input" value={billForm.passengerId} onChange={(e) => setBillForm({ ...billForm, passengerId: e.target.value })}>
              <option value="">-- General / No Passenger --</option>
              {passengers.map((p) => <option key={p._id} value={p._id}>{p.fullName} ({p.passportNumber})</option>)}
            </select>
          </Field>
          <Field label="Service Type">
            <select className="gp-input" value={billForm.serviceType} onChange={(e) => setBillForm({ ...billForm, serviceType: e.target.value })}>
              <option value="air_ticket">Air Ticket</option>
              <option value="umrah">Umrah</option>
              <option value="hajj">Hajj</option>
              <option value="visa">Visa</option>
              <option value="hotel">Hotel</option>
              <option value="medical">Medical</option>
              <option value="stamping">Stamping</option>
              <option value="transport">Transport</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Total Cost (BDT) *"><input type="number" step="0.01" min="0.01" required className="gp-input" value={billForm.totalCost} onChange={(e) => setBillForm({ ...billForm, totalCost: e.target.value })} /></Field>
          <Field label="Description"><input className="gp-input" value={billForm.description} onChange={(e) => setBillForm({ ...billForm, description: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setBillModal(false)}>Cancel</button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">{busy ? "Saving..." : "Save Bill"}</button>
          </div>
        </form>
      </Modal>

      {/* Pay Vendor Bill Modal */}
      <Modal open={Boolean(payBill)} title={payBill ? `Pay Vendor Bill ${payBill.billNo}` : ""} onClose={() => !busy && setPayBill(null)} compact>
        {payBill ? (() => {
          const vendorAdv = Number(
            payBill.vendorId?.advanceBalance ??
            vendors.find((v) => v._id === payBill.vendorId?._id)?.advanceBalance ??
            0,
          );
          const enteredAmount = Number(payForm.amount) || 0;
          const excessDeposit = !payForm.useAdvance && enteredAmount > payBill.outstandingAmount
            ? Number((enteredAmount - payBill.outstandingAmount).toFixed(2))
            : 0;
          return (
          <form onSubmit={submitVendorPayment} className="space-y-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm">
              <p className="font-bold text-[#0F172A]">{payBill.billNo}</p>
              <p className="text-xs text-slate-600">
                {payBill.vendorId?.name || "Vendor"}
                {payBill.passengerId?.fullName ? ` · ${payBill.passengerId.fullName}` : ""}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>Outstanding <b className="text-[#0F172A]">{moneyTk(payBill.outstandingAmount)}</b></span>
                {vendorAdv > 0 ? (
                  <span className="font-semibold text-emerald-700">Advance Deposit: {moneyTk(vendorAdv)}</span>
                ) : null}
              </div>
            </div>
            {vendorAdv > 0 ? (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <input
                  type="checkbox"
                  checked={payForm.useAdvance}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPayForm((prev) => ({
                      ...prev,
                      useAdvance: checked,
                      amount: checked ? String(Math.min(payBill.outstandingAmount, vendorAdv)) : String(payBill.outstandingAmount),
                    }));
                  }}
                />
                <span>Use Vendor Advance Deposit Balance ({moneyTk(vendorAdv)} available)</span>
              </label>
            ) : null}
            <Field label={payForm.useAdvance ? "Amount from Advance Deposit (BDT) *" : "Amount (BDT) *"}>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={payForm.useAdvance ? Math.min(payBill.outstandingAmount, vendorAdv) : undefined}
                required
                className="gp-input"
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
              />
            </Field>
            {excessDeposit > 0 ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                <p>Bill Settlement: <b>{moneyTk(payBill.outstandingAmount)}</b> (Bill marked Paid)</p>
                <p className="mt-0.5 font-bold text-emerald-700">
                  Extra Saved as Vendor Advance / Deposit: {moneyTk(excessDeposit)}
                </p>
              </div>
            ) : null}
            {!payForm.useAdvance ? (
              <PaymentAccountFields
                enabled={Boolean(payBill) && !payForm.useAdvance}
                method={payForm.method}
                onMethodChange={(method) => setPayForm((prev) => ({ ...prev, method, bankAccountId: "" }))}
                bankAccountId={payForm.bankAccountId}
                onBankAccountId={(bankAccountId) => setPayForm((prev) => ({ ...prev, bankAccountId }))}
                transactionRef={payForm.transactionRef}
                onTransactionRef={(transactionRef) => setPayForm((prev) => ({ ...prev, transactionRef }))}
                amount={enteredAmount}
                direction="out"
              />
            ) : (
              <Field label="Note / Reference">
                <input className="gp-input" placeholder="Advance adjustment note" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} />
              </Field>
            )}
            {payError ? <p className="text-xs font-semibold text-rose-700">{payError}</p> : null}
            <div className="flex justify-end gap-2">
              <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => setPayBill(null)}>Cancel</button>
              <button
                type="submit"
                disabled={busy || (!payForm.useAdvance && payForm.method !== "cash" && !payForm.bankAccountId)}
                className="gp-btn gp-btn-primary"
              >
                {busy ? "Processing..." : payForm.useAdvance ? "Apply Advance" : "Pay Vendor"}
              </button>
            </div>
          </form>
          );
        })() : null}
      </Modal>

      {/* Standalone Vendor Advance Deposit Modal */}
      <Modal open={advModal} title="Pay Vendor Advance / Deposit" onClose={() => !busy && setAdvModal(false)} compact>
        <form onSubmit={submitVendorAdvance} className="space-y-3">
          <Field label="Vendor *">
            <select className="gp-input" required value={advForm.vendorId} onChange={(e) => setAdvForm({ ...advForm, vendorId: e.target.value })}>
              <option value="">Select vendor...</option>
              {vendors.map((v) => (
                <option key={v._id} value={v._id}>
                  {v.name}{Number(v.advanceBalance || 0) > 0 ? ` (Advance: ${moneyTk(Number(v.advanceBalance || 0))})` : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Advance Deposit Amount (BDT) *">
            <input type="number" step="0.01" min="0.01" required className="gp-input" placeholder="e.g. 100000" value={advForm.amount} onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })} />
          </Field>
          <PaymentAccountFields
            enabled={advModal}
            method={advForm.method}
            onMethodChange={(method) => setAdvForm((prev) => ({ ...prev, method, bankAccountId: "" }))}
            bankAccountId={advForm.bankAccountId}
            onBankAccountId={(bankAccountId) => setAdvForm((prev) => ({ ...prev, bankAccountId }))}
            transactionRef={advForm.transactionRef}
            onTransactionRef={(transactionRef) => setAdvForm((prev) => ({ ...prev, transactionRef }))}
            amount={Number(advForm.amount) || 0}
            direction="out"
          />
          <Field label="Note"><input className="gp-input" placeholder="Advance deposit note" value={advForm.note} onChange={(e) => setAdvForm({ ...advForm, note: e.target.value })} /></Field>
          {advError ? <p className="text-xs font-semibold text-rose-700">{advError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => setAdvModal(false)}>Cancel</button>
            <button type="submit" disabled={busy || (advForm.method !== "cash" && !advForm.bankAccountId)} className="gp-btn gp-btn-primary">
              {busy ? "Saving..." : "Deposit Advance"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Operating Expense Modal */}
      <Modal open={expModal} title="Record Operating Expense" onClose={() => setExpModal(false)} compact>
        <form onSubmit={createExpense} className="space-y-3">
          <Field label="Expense Title *"><input className="gp-input" required value={expForm.title} onChange={(e) => setExpForm({ ...expForm, title: e.target.value })} /></Field>
          <Field label="Category"><input className="gp-input" value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} /></Field>
          <Field label="Cost Class">
            <select className="gp-input" value={expForm.costClass} onChange={(e) => setExpForm({ ...expForm, costClass: e.target.value })}>
              <option value="operating">Office / Operating Expense</option>
              <option value="trip_direct">Trip Direct Cost</option>
            </select>
          </Field>
          <Field label="Amount (BDT) *"><input type="number" step="0.01" min="0.01" required className="gp-input" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} /></Field>
          <Field label="Method">
            <select className="gp-input" value={expForm.method} onChange={(e) => setExpForm({ ...expForm, method: e.target.value })}>
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setExpModal(false)}>Cancel</button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">{busy ? "Saving..." : "Save Expense"}</button>
          </div>
        </form>
      </Modal>

      {/* Record Refund Modal */}
      <Modal open={refModal} title="Record Refund" onClose={() => setRefModal(false)} wide>
        <form onSubmit={createRefund} className="space-y-3">
          <Field label="Refund Type">
            <select
              className="gp-input"
              value={refForm.refundType}
              onChange={(e) => setRefForm({
                ...refForm,
                refundType: e.target.value === "vendor_refund" ? "vendor_refund" : "customer_refund",
                invoiceId: "",
                vendorBillId: "",
              })}
            >
              <option value="customer_refund">Customer Refund (refund of recorded payment)</option>
              <option value="vendor_refund">Vendor Refund (refund of recorded vendor payment)</option>
            </select>
          </Field>
          {refForm.refundType === "customer_refund" ? (
            <>
              <Field label="Passenger (required to find the invoice)">
                <select
                  className="gp-input"
                  value={refForm.passengerId}
                  onChange={(e) => setRefForm({ ...refForm, passengerId: e.target.value, invoiceId: "" })}
                >
                  <option value="">-- Select Passenger --</option>
                  {passengers.map((p) => <option key={p._id} value={p._id}>{p.fullName} ({p.passportNumber})</option>)}
                </select>
              </Field>
              <Field label="Paid Invoice *">
                <select
                  className="gp-input"
                  required
                  value={refForm.invoiceId}
                  onChange={(e) => setRefForm({ ...refForm, invoiceId: e.target.value })}
                >
                  <option value="">{refForm.passengerId ? "-- Select paid invoice --" : "Select passenger first"}</option>
                  {refInvoices.filter((i) => Number(i.paidAmount || 0) > 0).map((inv) => (
                    <option key={inv._id} value={inv._id}>
                      {inv.invoiceNo} — {inv.purposeName || "Service"} — paid {moneyTk(inv.paidAmount)}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          ) : (
            <Field label="Paid Vendor Bill *">
              <select
                className="gp-input"
                required
                value={refForm.vendorBillId}
                onChange={(e) => setRefForm({ ...refForm, vendorBillId: e.target.value })}
              >
                <option value="">-- Select paid vendor bill --</option>
                {bills.filter((b) => Number(b.paidAmount || 0) > 0).map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.billNo} — {b.vendorId?.name || "Vendor"} — paid {moneyTk(b.paidAmount)}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {refForm.refundType === "customer_refund" && refShares.length > 0 ? (
            <div className="rounded-2xl border border-[#BAE6FD] bg-[#F0F9FF] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#0369A1]">Passenger Refund Allocation</p>
                  <p className="text-[11px] text-[#475569]">Leave blank to refund in passenger order, or enter each passenger&apos;s refund.</p>
                </div>
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={fillRefShareAllocations}>Auto Allocate (FIFO)</button>
              </div>
              <div className="mt-2 space-y-2">
                {refShares.map((share) => (
                  <div key={String(share._id || share.passengerId || share.passengerName)} className="grid grid-cols-1 gap-2 rounded-xl border border-[#BAE6FD] bg-white p-2.5 sm:grid-cols-12 sm:items-end">
                    <div className="sm:col-span-7">
                      <p className="text-xs font-bold text-[#0F172A]">{share.passengerName || "Passenger"}</p>
                      <p className="text-[11px] text-[#64748B]">Paid {moneyTk(share.paidAmount)} · Outstanding {moneyTk(share.outstandingAmount)}</p>
                    </div>
                    <div className="sm:col-span-5">
                      <Field label="Refund From This Passenger (BDT)">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          max={share.paidAmount}
                          className="gp-input"
                          value={refShareAmounts[String(share._id || "")] || ""}
                          onChange={(e) => setRefShareAmounts((prev) => ({ ...prev, [String(share._id || "")]: e.target.value }))}
                          placeholder="Auto"
                        />
                      </Field>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <Field label="Amount (BDT) *"><input type="number" step="0.01" min="0.01" required className="gp-input" value={refForm.amount} onChange={(e) => setRefForm({ ...refForm, amount: e.target.value })} /></Field>
          <Field label="Reason"><input className="gp-input" value={refForm.reason} onChange={(e) => setRefForm({ ...refForm, reason: e.target.value })} /></Field>
          <PaymentAccountFields
            enabled={refModal}
            method={refForm.method}
            onMethodChange={(method) => setRefForm((prev) => ({ ...prev, method, bankAccountId: "" }))}
            bankAccountId={refForm.bankAccountId}
            onBankAccountId={(bankAccountId) => setRefForm((prev) => ({ ...prev, bankAccountId }))}
            transactionRef={refForm.transactionRef}
            onTransactionRef={(transactionRef) => setRefForm((prev) => ({ ...prev, transactionRef }))}
            amount={Number(refForm.amount || 0)}
            direction={refForm.refundType === "vendor_refund" ? "in" : "out"}
          />
          <p className="text-[0.68rem] text-[#64748B]">
            Customer refund reduces the invoice paid amount and reopens its due (Dr AR / Cr Cash-Bank). Vendor refund reduces the paid amount on the selected vendor bill (Dr Cash-Bank / Cr AP). No cost or revenue is posted twice. Credit notes that reduce invoice or vendor-bill value are recorded separately through the approved credit-note workflow.
          </p>
          {refError ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{refError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setRefModal(false)}>Cancel</button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">{busy ? "Saving..." : "Record Refund"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={vndCreditOpen} title="Record Vendor Credit Note" onClose={() => { if (!vndCreditBusy) setVndCreditOpen(false); }} wide>
        <form onSubmit={createVendorCredit} className="space-y-3">
          <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
            A vendor credit reduces the selected bill&apos;s cost and payable (Dr AP / Cr Direct Cost) without a cash movement. For a fully paid bill, record a vendor payment refund first to reopen the payable, then issue the credit note.
          </p>
          <Field label="Vendor Bill *">
            <select required className="gp-input" value={vndCreditForm.vendorBillId} onChange={(e) => setVndCreditForm({ ...vndCreditForm, vendorBillId: e.target.value })}>
              <option value="">-- Select bill with outstanding --</option>
              {bills.filter((b) => Number(b.outstandingAmount || 0) > 0).map((b) => (
                <option key={b._id} value={b._id}>
                  {b.billNo} — {b.vendorId?.name || "Vendor"} — outstanding {moneyTk(b.outstandingAmount)}
                </option>
              ))}
            </select>
          </Field>
          {selectedVendorCreditBill?.groupCost?.allocations?.length ? (
            <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-3">
              <div className="text-xs font-bold text-sky-900">Shared Group Cost Allocation</div>
              <Field label="Allocation Method">
                <select className="gp-input" value={vndCreditForm.allocationMethod} onChange={(e) => setVndCreditForm({ ...vndCreditForm, allocationMethod: e.target.value as "manual" | "proportional" | "equal" | "original_share" })}>
                  <option value="proportional">Proportional to current passenger cost</option>
                  <option value="equal">Equal per passenger cost allocation</option>
                  <option value="original_share">Original cost-contribution allocation</option>
                  <option value="manual">Manual passenger/cost allocation</option>
                </select>
              </Field>
              {vndCreditForm.allocationMethod === "manual" ? (
                <div className="space-y-1">
                  {selectedVendorCreditBill.groupCost.allocations.map((allocation) => {
                    const key = `${String(allocation.passengerId || "")}:${String(allocation.invoiceId || "")}`;
                    return (
                      <div key={key} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1.5 text-xs">
                        <div className="min-w-0"><div className="truncate font-semibold">{allocation.passengerId || "Passenger"}</div><div className="text-[10px] text-slate-500">Allocated cost {moneyTk(Number(allocation.amount || 0))}</div></div>
                        <input type="number" min="0" max={Number(allocation.amount || 0)} step="0.01" className="gp-input w-28 text-right text-xs" value={vndCreditAllocations[key] || ""} onChange={(e) => setVndCreditAllocations((current) => ({ ...current, [key]: e.target.value }))} placeholder="0" />
                      </div>
                    );
                  })}
                  <div className={`text-right text-[11px] font-semibold ${Math.abs(manualVendorCreditAllocated - Number(vndCreditForm.amount || 0)) <= 0.01 ? "text-emerald-700" : "text-amber-700"}`}>Allocated {moneyTk(manualVendorCreditAllocated)} of {moneyTk(Number(vndCreditForm.amount || 0))}</div>
                </div>
              ) : <p className="text-[11px] text-sky-800">The server reduces the group cost allocations exactly by the credit amount and validates passenger/cost caps.</p>}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Credit Amount (BDT) *">
              <input type="number" required min="0.01" step="0.01" className="gp-input" value={vndCreditForm.amount} onChange={(e) => setVndCreditForm({ ...vndCreditForm, amount: e.target.value })} />
            </Field>
            <Field label="Issue Date">
              <input type="date" className="gp-input" value={vndCreditForm.issueDate} onChange={(e) => setVndCreditForm({ ...vndCreditForm, issueDate: e.target.value })} />
            </Field>
          </div>
          <Field label="Reason *"><input required className="gp-input" value={vndCreditForm.reason} onChange={(e) => setVndCreditForm({ ...vndCreditForm, reason: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={vndCreditBusy} onClick={() => setVndCreditOpen(false)}>Cancel</button>
            <button type="submit" disabled={vndCreditBusy || (Boolean(selectedVendorCreditBill?.groupCost?.allocations?.length) && vndCreditForm.allocationMethod === "manual" && Math.abs(manualVendorCreditAllocated - Number(vndCreditForm.amount || 0)) > 0.01)} className="gp-btn gp-btn-primary">{vndCreditBusy ? "Saving..." : "Issue Vendor Credit"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
