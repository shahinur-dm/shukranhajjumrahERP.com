"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CreditCard, Pencil, Plus, Printer } from "lucide-react";
import { AlertBanner, Field, Modal, PageHeader } from "@/components/ui";
import { VendorCategoryBadge } from "@/components/travel/VendorCategoryBadge";
import { vendorCategoryLabel } from "@/lib/travel/vendor-categories";
import { PaymentAccountFields } from "@/components/travel/PaymentAccountFields";
import { SettlementManagerSection } from "@/components/travel/SettlementManagerSection";
import { fmtDate, moneyTk, newIdempotencyKey, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type VendorBillRow = {
  _id: string;
  billNo: string;
  serviceType: string;
  description: string;
  totalCost: number;
  paidAmount: number;
  outstandingAmount: number;
  status: string;
  billDate: string;
  passengerId?: { _id?: string; fullName: string; paxCode: string };
  invoiceId?: { invoiceNo: string };
};

type VendorPaymentRow = {
  _id: string;
  paymentNo: string;
  paymentType?: "bill_payment" | "advance_deposit" | "advance_apply";
  amount: number;
  appliedBillAmount?: number;
  advanceAmount?: number;
  method: string;
  bankName?: string;
  transactionRef?: string;
  paymentDate: string;
  note?: string;
  vendorBillId?: { billNo: string };
  passengerId?: { fullName: string };
};

type VendorLedgerData = {
  vendor: {
    _id: string;
    vendorCode: string;
    name: string;
    category: string;
    phone?: string;
    contactPerson?: string;
    advanceBalance?: number;
    openingBalance?: number;
    openingBalanceType?: "vendor_payable" | "vendor_receivable" | null;
    openingBalanceDate?: string | null;
    openingBalanceRef?: string;
  };
  summary: {
    openingBalance?: number;
    advanceBalance?: number;
    billBilled?: number;
    billOutstanding?: number;
    totalBilled: number;
    totalPaid: number;
    outstandingBalance: number;
    vendorPayable?: number;
    adminReceivable?: number;
  };
  bills: VendorBillRow[];
  payments: VendorPaymentRow[];
};

export default function VendorLedgerPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<VendorLedgerData | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [payBill, setPayBill] = useState<VendorBillRow | null>(null);
  const [payForm, setPayForm] = useState({ amount: "", method: "cash" as "cash" | "bank" | "bkash" | "nagad" | "rocket", bankAccountId: "", transactionRef: "", note: "", useAdvance: false });
  const [payKey, setPayKey] = useState("");
  const [paying, setPaying] = useState(false);

  const [advOpen, setAdvOpen] = useState(false);
  const [advForm, setAdvForm] = useState({ amount: "", method: "cash" as "cash" | "bank" | "bkash" | "nagad" | "rocket", bankAccountId: "", transactionRef: "", note: "" });
  const [advKey, setAdvKey] = useState("");
  const [advSaving, setAdvSaving] = useState(false);

  const [openingOpen, setOpeningOpen] = useState(false);
  const [openingForm, setOpeningForm] = useState({
    openingBalanceType: "vendor_payable" as "vendor_payable" | "vendor_receivable",
    openingBalance: "",
    openingBalanceDate: "",
    openingBalanceRef: "",
  });
  const [openingSaving, setOpeningSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await fetch(`/api/travel/vendors/${params.id}?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load");
      setData(json.data);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setLoading(false);
    }
  }, [params.id, from, to]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function openOpeningModal() {
    if (!data) return;
    const ob = Number(data.vendor.openingBalance || 0);
    setOpeningForm({
      openingBalanceType:
        data.vendor.openingBalanceType || (ob < 0 ? "vendor_receivable" : "vendor_payable"),
      openingBalance: ob !== 0 ? String(Math.abs(ob)) : "",
      openingBalanceDate: data.vendor.openingBalanceDate
        ? String(data.vendor.openingBalanceDate).slice(0, 10)
        : new Date().toISOString().slice(0, 10),
      openingBalanceRef: data.vendor.openingBalanceRef || "",
    });
    setOpeningOpen(true);
  }

  async function saveOpeningBalance(e: FormEvent) {
    e.preventDefault();
    setOpeningSaving(true);
    try {
      const res = await fetch(`/api/travel/vendors/${params.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          openingBalance: Number(openingForm.openingBalance || 0),
          openingBalanceType: openingForm.openingBalanceType,
          openingBalanceDate: openingForm.openingBalanceDate,
          openingBalanceRef: openingForm.openingBalanceRef,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed to update opening balance");
      setOpeningOpen(false);
      setBanner({ tone: "success", message: "Vendor opening balance updated." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Update failed" });
    } finally {
      setOpeningSaving(false);
    }
  }

  async function submitPayment(e: FormEvent) {
    e.preventDefault();
    if (!payBill) return;
    setPaying(true);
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
      if (!res.ok) throw new Error(json.message || json.error || "Payment failed");
      const excess = Number(json.data?.payment?.advanceAmount || 0);
      setPayBill(null);
      setBanner({
        tone: "success",
        message: payForm.useAdvance
          ? "Bill settled using stored advance deposit balance."
          : excess > 0
            ? `Bill settled & ${moneyTk(excess)} saved to vendor advance deposit balance.`
            : "Vendor payment recorded cleanly.",
      });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Payment error" });
    } finally {
      setPaying(false);
    }
  }

  async function submitAdvanceDeposit(e: FormEvent) {
    e.preventDefault();
    setAdvSaving(true);
    try {
      const res = await fetch("/api/travel/vendor-payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorId: params.id,
          amount: Number(advForm.amount),
          method: advForm.method,
          bankAccountId: advForm.method !== "cash" ? advForm.bankAccountId : undefined,
          transactionRef: advForm.transactionRef,
          note: advForm.note,
          idempotencyKey: advKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Advance deposit failed");
      setAdvOpen(false);
      setBanner({ tone: "success", message: `Advance deposit of ${moneyTk(Number(advForm.amount || 0))} recorded.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Advance deposit failed" });
    } finally {
      setAdvSaving(false);
    }
  }

  if (loading) return <div className="gp-desk p-6 text-sm text-[#64748B]">Loading vendor ledger...</div>;
  if (!data) return <AlertBanner tone="error" message="Vendor not found" />;

  const openingSigned = Number(data.summary.openingBalance ?? data.vendor.openingBalance ?? 0);
  const advanceBalance = Number(data.summary.advanceBalance ?? data.vendor.advanceBalance ?? 0);
  const vendorPayable = Number(
    data.summary.vendorPayable ?? (data.summary.outstandingBalance > 0 ? data.summary.outstandingBalance : 0),
  );
  const adminReceivable = Number(
    data.summary.adminReceivable ??
      (data.summary.outstandingBalance < 0 ? Math.abs(data.summary.outstandingBalance) : 0),
  );
  const billOutstanding = Number(data.summary.billOutstanding ?? 0);

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title={`Vendor Ledger — ${data.vendor.name}`} subtitle={`${data.vendor.vendorCode} · ${vendorCategoryLabel(data.vendor.category)}`} />
      <div className="no-print">
        <PageHeader
          kicker={`Vendor Ledger · ${data.vendor.vendorCode}`}
          title={data.vendor.name}
          subtitle={`Category: ${vendorCategoryLabel(data.vendor.category).toUpperCase()} · ${data.vendor.phone || "No phone"}`}
          actions={
            <>
              <Link href="/travel/vendors" className="gp-btn gp-btn-ghost"><ArrowLeft className="h-4 w-4" /> Back</Link>
              <button
                type="button"
                className="gp-btn gp-btn-ghost"
                onClick={() => {
                  setAdvKey(newIdempotencyKey("vadv"));
                  setAdvForm({ amount: "", method: "cash", bankAccountId: "", transactionRef: "", note: "" });
                  setAdvOpen(true);
                }}
              >
                <Plus className="h-4 w-4" /> Pay Advance
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={openOpeningModal}>
                <Pencil className="h-4 w-4" /> Opening Balance
              </button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print A4</button>
            </>
          }
        />
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <VendorCategoryBadge category={data.vendor.category} />
        </div>
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={openOpeningModal}
          className="gp-card cursor-pointer border-l-4 border-l-[#0F172A] p-3.5 text-left transition hover:border-[#0EA5E9] hover:shadow-md"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase text-[#475569]">Opening Balance</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                openingSigned > 0
                  ? "border border-rose-200 bg-rose-50 text-rose-700"
                  : openingSigned < 0
                    ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border border-slate-200 bg-slate-100 text-slate-600"
              }`}
            >
              {openingSigned > 0 ? "Payable" : openingSigned < 0 ? "Receivable" : "None"}
            </span>
          </div>
          <p className="gp-money mt-1 text-xl">{moneyTk(Math.abs(openingSigned))}</p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            {data.vendor.openingBalanceRef ? `Ref: ${data.vendor.openingBalanceRef}` : "Click to set or update"}
            {data.vendor.openingBalanceDate ? ` · ${fmtDate(data.vendor.openingBalanceDate)}` : ""}
          </p>
        </button>

        <div className="gp-card border-l-4 border-l-rose-600 p-3.5">
          <span className="text-xs font-bold uppercase text-rose-700">Payable (To Vendor)</span>
          <p className="gp-money mt-1 text-xl text-rose-700">{moneyTk(vendorPayable)}</p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            Opening {moneyTk(openingSigned > 0 ? openingSigned : 0)} · Bills Due {moneyTk(billOutstanding)}
          </p>
        </div>

        <div className="gp-card border-l-4 border-l-emerald-600 p-3.5">
          <span className="text-xs font-bold uppercase text-emerald-700">Receivable (Advance / Deposit)</span>
          <p className="gp-money mt-1 text-xl text-emerald-700">{moneyTk(adminReceivable)}</p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            Advance Deposit: <strong className="text-emerald-700">{moneyTk(advanceBalance)}</strong>
            {openingSigned < 0 ? ` · Opening Adv: ${moneyTk(Math.abs(openingSigned))}` : ""}
          </p>
        </div>

        <div className="gp-card p-3.5">
          <span className="text-xs font-bold uppercase text-[#64748B]">Total Billed &amp; Paid</span>
          <p className="gp-money mt-1 text-xl">{moneyTk(data.summary.totalBilled)}</p>
          <p className="mt-1 text-[11px] text-[#64748B]">
            Paid: <strong className="text-emerald-700">{moneyTk(data.summary.totalPaid)}</strong> · {data.bills.length} Bills / {data.payments.length} Pays
          </p>
        </div>
      </div>

      <div className="dash-panel grid gap-2 p-3 sm:grid-cols-3 sm:items-end no-print">
        <Field label="From Date"><input type="date" className="gp-input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To Date"><input type="date" className="gp-input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <div className="flex gap-2">
          <button type="button" className="gp-btn gp-btn-primary flex-1" onClick={() => void load()}>Filter</button>
          <button type="button" className="gp-btn gp-btn-ghost" onClick={() => { setFrom(""); setTo(""); }}>Reset</button>
        </div>
      </div>

      <div className="dash-panel space-y-2">
        <h2 className="font-bold text-[#0F172A]">Vendor Bills ({data.bills.length})</h2>
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr><th>Bill No</th><th>Date</th><th>Passenger</th><th>Service</th><th>Total Cost</th><th>Paid</th><th>Outstanding</th><th>Status</th><th className="no-print">Pay</th></tr>
            </thead>
            <tbody>
              {data.bills.map((b) => (
                <tr key={b._id}>
                  <td className="font-mono font-bold">{b.billNo}</td>
                  <td>{fmtDate(b.billDate)}</td>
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
                          setPayForm({ amount: String(b.outstandingAmount), method: "cash", bankAccountId: "", transactionRef: "", note: "", useAdvance: false });
                        }}
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Pay
                      </button>
                    ) : <span className="text-xs text-[#64748B]">Settled</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="dash-panel space-y-2">
        <h2 className="font-bold text-[#0F172A]">Payment History ({data.payments.length})</h2>
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr><th>Payment No</th><th>Date</th><th>Bill</th><th>Method</th><th>Reference / Bank</th><th>Amount</th></tr>
            </thead>
            <tbody>
              {data.payments.map((p) => (
                <tr key={p._id}>
                  <td className="font-mono font-bold">{p.paymentNo}</td>
                  <td>{fmtDate(p.paymentDate)}</td>
                  <td className="font-mono text-xs">
                    {p.vendorBillId?.billNo || (p.paymentType === "advance_deposit" ? "Advance Deposit" : "—")}
                    {p.paymentType === "advance_apply" ? (
                      <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 font-sans text-[10px] font-bold text-emerald-700">From Advance</span>
                    ) : Number(p.advanceAmount || 0) > 0 ? (
                      <span className="ml-1.5 rounded bg-sky-50 px-1.5 py-0.5 font-sans text-[10px] font-bold text-sky-700">+{moneyTk(Number(p.advanceAmount || 0))} Deposit</span>
                    ) : null}
                  </td>
                  <td className="uppercase">{p.method}</td>
                  <td>{[p.bankName, p.transactionRef].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="gp-money text-emerald-700">{moneyTk(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <SettlementManagerSection
        settlementType="vendor"
        partyId={data.vendor._id}
        partyName={data.vendor.name}
        items={data.bills.map((b) => ({
          id: b._id,
          refNo: b.billNo,
          date: b.billDate,
          passengerId: b.passengerId?._id,
          passengerName: b.passengerId?.fullName || "General",
          serviceType: b.serviceType,
          description: b.description,
          grossAmount: b.totalCost,
          paidAmount: b.paidAmount,
          outstandingAmount: b.outstandingAmount,
          status: b.status,
        }))}
        onRefreshParent={() => void load()}
      />

      <Modal open={openingOpen} title={`Opening Balance — ${data.vendor.name}`} onClose={() => setOpeningOpen(false)} compact>
        <form onSubmit={saveOpeningBalance} className="space-y-3">
          <Field label="Balance Type">
            <select
              className="gp-input"
              value={openingForm.openingBalanceType}
              onChange={(e) =>
                setOpeningForm({
                  ...openingForm,
                  openingBalanceType: e.target.value as "vendor_payable" | "vendor_receivable",
                })
              }
            >
              <option value="vendor_payable">Payable (To Vendor)</option>
              <option value="vendor_receivable">Receivable (From Vendor / Advance)</option>
            </select>
          </Field>
          <Field label="Opening Amount (BDT)">
            <input
              type="number"
              min="0"
              step="0.01"
              className="gp-input"
              placeholder="0"
              value={openingForm.openingBalance}
              onChange={(e) => setOpeningForm({ ...openingForm, openingBalance: e.target.value })}
            />
          </Field>
          <Field label="Effective Date">
            <input
              type="date"
              className="gp-input"
              value={openingForm.openingBalanceDate}
              onChange={(e) => setOpeningForm({ ...openingForm, openingBalanceDate: e.target.value })}
            />
          </Field>
          <Field label="Reference / Note">
            <input
              className="gp-input"
              placeholder="e.g. Old Khata / Advance"
              value={openingForm.openingBalanceRef}
              onChange={(e) => setOpeningForm({ ...openingForm, openingBalanceRef: e.target.value })}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpeningOpen(false)}>Cancel</button>
            <button type="submit" disabled={openingSaving} className="gp-btn gp-btn-primary">
              {openingSaving ? "Saving..." : "Save Opening Balance"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(payBill)} title={payBill ? `Pay Vendor Bill ${payBill.billNo}` : ""} onClose={() => setPayBill(null)} compact>
        {payBill ? (() => {
          const enteredAmount = Number(payForm.amount) || 0;
          const excessDeposit = !payForm.useAdvance && enteredAmount > payBill.outstandingAmount
            ? Number((enteredAmount - payBill.outstandingAmount).toFixed(2))
            : 0;
          return (
          <form onSubmit={submitPayment} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
              <span>Outstanding: <b>{moneyTk(payBill.outstandingAmount)}</b></span>
              {advanceBalance > 0 ? <span className="font-semibold text-emerald-700">Advance Deposit: {moneyTk(advanceBalance)}</span> : null}
            </div>
            {advanceBalance > 0 ? (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <input
                  type="checkbox"
                  checked={payForm.useAdvance}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setPayForm((prev) => ({
                      ...prev,
                      useAdvance: checked,
                      amount: checked ? String(Math.min(payBill.outstandingAmount, advanceBalance)) : String(payBill.outstandingAmount),
                    }));
                  }}
                />
                <span>Use Advance Deposit Balance ({moneyTk(advanceBalance)} available)</span>
              </label>
            ) : null}
            <Field label={payForm.useAdvance ? "Amount from Advance (BDT) *" : "Amount (BDT) *"}>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={payForm.useAdvance ? Math.min(payBill.outstandingAmount, advanceBalance) : undefined}
                required
                className="gp-input"
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
              />
            </Field>
            {excessDeposit > 0 ? (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                <p>Bill Settlement: <b>{moneyTk(payBill.outstandingAmount)}</b></p>
                <p className="mt-0.5 font-bold text-emerald-700">Extra Saved as Vendor Advance Deposit: {moneyTk(excessDeposit)}</p>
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
            ) : null}
            <Field label="Note"><input className="gp-input" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} /></Field>
            <div className="flex justify-end gap-2">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setPayBill(null)}>Cancel</button>
              <button type="submit" disabled={paying} className="gp-btn gp-btn-primary">
                {paying ? "Processing..." : payForm.useAdvance ? "Apply Advance" : "Record Payment"}
              </button>
            </div>
          </form>
          );
        })() : null}
      </Modal>

      <Modal open={advOpen} title={`Pay Advance Deposit — ${data.vendor.name}`} onClose={() => !advSaving && setAdvOpen(false)} compact>
        <form onSubmit={submitAdvanceDeposit} className="space-y-3">
          <Field label="Advance Deposit Amount (BDT) *">
            <input type="number" step="0.01" min="0.01" required className="gp-input" placeholder="e.g. 100000" value={advForm.amount} onChange={(e) => setAdvForm({ ...advForm, amount: e.target.value })} />
          </Field>
          <PaymentAccountFields
            enabled={advOpen}
            method={advForm.method}
            onMethodChange={(method) => setAdvForm((prev) => ({ ...prev, method, bankAccountId: "" }))}
            bankAccountId={advForm.bankAccountId}
            onBankAccountId={(bankAccountId) => setAdvForm((prev) => ({ ...prev, bankAccountId }))}
            transactionRef={advForm.transactionRef}
            onTransactionRef={(transactionRef) => setAdvForm((prev) => ({ ...prev, transactionRef }))}
            amount={Number(advForm.amount) || 0}
            direction="out"
          />
          <Field label="Note"><input className="gp-input" placeholder="Advance deposit reference" value={advForm.note} onChange={(e) => setAdvForm({ ...advForm, note: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={advSaving} onClick={() => setAdvOpen(false)}>Cancel</button>
            <button type="submit" disabled={advSaving || (advForm.method !== "cash" && !advForm.bankAccountId)} className="gp-btn gp-btn-primary">
              {advSaving ? "Saving..." : "Deposit Advance"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
