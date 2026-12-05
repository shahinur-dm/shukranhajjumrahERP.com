"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CreditCard, Printer } from "lucide-react";
import { AlertBanner, Field, Modal, PageHeader } from "@/components/ui";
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
  passengerId?: { fullName: string; paxCode: string };
  invoiceId?: { invoiceNo: string };
};

type VendorPaymentRow = {
  _id: string;
  paymentNo: string;
  amount: number;
  method: string;
  bankName?: string;
  transactionRef?: string;
  paymentDate: string;
  vendorBillId?: { billNo: string };
  passengerId?: { fullName: string };
};

type VendorLedgerData = {
  vendor: { _id: string; vendorCode: string; name: string; category: string; phone?: string; contactPerson?: string };
  summary: { totalBilled: number; totalPaid: number; outstandingBalance: number };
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
  const [payForm, setPayForm] = useState({ amount: "", method: "cash", bankName: "", bankAccount: "", transactionRef: "", note: "" });
  const [payKey, setPayKey] = useState("");
  const [paying, setPaying] = useState(false);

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
          method: payForm.method,
          bankName: payForm.bankName,
          bankAccount: payForm.bankAccount,
          transactionRef: payForm.transactionRef,
          note: payForm.note,
          idempotencyKey: payKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Payment failed");
      setPayBill(null);
      setBanner({ tone: "success", message: "Vendor payment recorded cleanly." });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Payment error" });
    } finally {
      setPaying(false);
    }
  }

  if (loading) return <div className="gp-desk p-6 text-sm text-[#756F67]">Loading vendor ledger...</div>;
  if (!data) return <AlertBanner tone="error" message="Vendor not found" />;

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title={`Vendor Ledger — ${data.vendor.name}`} subtitle={`${data.vendor.vendorCode} · ${data.vendor.category}`} />
      <div className="no-print">
        <PageHeader
          kicker={`Vendor Ledger · ${data.vendor.vendorCode}`}
          title={data.vendor.name}
          subtitle={`Category: ${data.vendor.category.replace("_", " ").toUpperCase()} · ${data.vendor.phone || "No phone"}`}
          actions={
            <>
              <Link href="/travel/vendors" className="gp-btn gp-btn-ghost"><ArrowLeft className="h-4 w-4" /> Back</Link>
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}><Printer className="h-4 w-4" /> Print A4</button>
            </>
          }
        />
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      <div className="gp-kpi-grid">
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#756F67]">Total Billed</span><p className="gp-money mt-1 text-xl">{moneyTk(data.summary.totalBilled)}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-emerald-700">Total Paid</span><p className="gp-money mt-1 text-xl text-emerald-700">{moneyTk(data.summary.totalPaid)}</p></div>
        <div className="gp-card p-3.5 border-l-4 border-l-rose-600"><span className="text-xs font-bold uppercase text-rose-700">Outstanding Payable</span><p className="gp-money mt-1 text-xl text-rose-700">{moneyTk(data.summary.outstandingBalance)}</p></div>
        <div className="gp-card p-3.5"><span className="text-xs font-bold uppercase text-[#756F67]">Total Bills / Payments</span><p className="gp-money mt-1 text-xl">{data.bills.length} / {data.payments.length}</p></div>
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
        <h2 className="font-bold text-[#30251B]">Vendor Bills ({data.bills.length})</h2>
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
                          setPayForm({ amount: String(b.outstandingAmount), method: "cash", bankName: "", bankAccount: "", transactionRef: "", note: "" });
                        }}
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Pay
                      </button>
                    ) : <span className="text-xs text-[#756F67]">Settled</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="dash-panel space-y-2">
        <h2 className="font-bold text-[#30251B]">Payment History ({data.payments.length})</h2>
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
                  <td className="font-mono">{p.vendorBillId?.billNo || "—"}</td>
                  <td className="uppercase">{p.method}</td>
                  <td>{[p.bankName, p.transactionRef].filter(Boolean).join(" · ") || "—"}</td>
                  <td className="gp-money text-emerald-700">{moneyTk(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={Boolean(payBill)} title={payBill ? `Pay Vendor Bill ${payBill.billNo}` : ""} onClose={() => setPayBill(null)} compact>
        {payBill ? (
          <form onSubmit={submitPayment} className="space-y-3">
            <p className="text-xs text-[#756F67]">Outstanding: <b>{moneyTk(payBill.outstandingAmount)}</b></p>
            <Field label="Amount (BDT) *">
              <input type="number" step="0.01" max={payBill.outstandingAmount} min="0.01" required className="gp-input" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
            </Field>
            <Field label="Payment Method">
              <select className="gp-input" value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}>
                <option value="cash">Cash</option>
                <option value="bank">Bank</option>
              </select>
            </Field>
            {payForm.method === "bank" ? (
              <>
                <Field label="Bank Name"><input className="gp-input" required value={payForm.bankName} onChange={(e) => setPayForm({ ...payForm, bankName: e.target.value })} /></Field>
                <Field label="Transaction Ref"><input className="gp-input" required value={payForm.transactionRef} onChange={(e) => setPayForm({ ...payForm, transactionRef: e.target.value })} /></Field>
              </>
            ) : null}
            <Field label="Note"><input className="gp-input" value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} /></Field>
            <div className="flex justify-end gap-2">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setPayBill(null)}>Cancel</button>
              <button type="submit" disabled={paying} className="gp-btn gp-btn-primary">{paying ? "Processing..." : "Record Payment"}</button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
