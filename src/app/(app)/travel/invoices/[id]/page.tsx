"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, FileDown, Plus, Printer } from "lucide-react";
import { AlertBanner, Field, Modal, PageHeader } from "@/components/ui";
import { BRAND } from "@/lib/brand";
import { fmtDate, moneyTk, TravelStatusBadge } from "@/components/travel/TravelUI";

type InvoiceDetail = {
  _id: string;
  invoiceNo: string;
  purposeCode: string;
  purposeName: string;
  clientType: string;
  passengerId?: { fullName: string; passportNumber: string; paxCode: string; mobile: string; address?: string };
  agentId?: { name: string; agentCode: string; phone: string };
  serviceDetails: Record<string, unknown>;
  subtotal: number;
  discount: number;
  tax: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: string;
  invoiceDate: string;
  dueDate?: string;
  isOverdue: boolean;
  notes?: string;
  payments: { _id: string; receiptNo: string; amount: number; method: string; bankName?: string; transactionRef?: string; paymentDate: string }[];
  agentReceiptAllocations?: {
    _id: string;
    receiptNo: string;
    amount: number;
    method: string;
    bankName?: string;
    transactionRef?: string;
    paymentDate: string;
    payerName?: string;
    source?: string;
  }[];
  vendorBills: { _id: string; billNo: string; vendorId?: { name: string }; totalCost: number; paidAmount: number; status: string }[];
  creditNotes?: { _id: string; creditNoteNo: string; amount: number; reason?: string; issueDate: string; approvalStatus: string }[];
};

export default function TravelInvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const [inv, setInv] = useState<InvoiceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creditOpen, setCreditOpen] = useState(false);
  const [creditBusy, setCreditBusy] = useState(false);
  const [creditForm, setCreditForm] = useState({ amount: "", reason: "", issueDate: new Date().toISOString().slice(0, 10) });
  const [creditKey, setCreditKey] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/travel/invoices/${params.id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Not found");
      setInv(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function createCreditNote() {
    if (!inv) return;
    setCreditBusy(true);
    try {
      const res = await fetch("/api/travel/credit-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          creditType: "customer",
          invoiceId: inv._id,
          amount: Number(creditForm.amount),
          reason: creditForm.reason,
          issueDate: creditForm.issueDate,
          idempotencyKey: creditKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not record credit note.");
      setCreditOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record credit note.");
    } finally {
      setCreditBusy(false);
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
      if (!res.ok) throw new Error(json.message || json.error || "Could not reverse credit note.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reverse credit note.");
    }
  }

  if (loading) return <div className="gp-desk p-6 text-sm text-[#64748B]">Loading invoice...</div>;
  if (!inv) return <AlertBanner tone="error" message={error || "Invoice not found"} />;

  const detailEntries = Object.entries(inv.serviceDetails || {}).filter(
    ([k, v]) => v != null && v !== "" && !(inv.purposeCode === "umrah" && (k === "country" || k === "visaCountry")),
  );

  return (
    <div className="gp-desk">
      <div className="no-print">
        <PageHeader
          kicker={`Smart Dynamic Invoice · ${inv.purposeName}`}
          title={inv.invoiceNo}
          subtitle={`Date: ${fmtDate(inv.invoiceDate)} · Status: ${inv.paymentStatus.toUpperCase()}`}
          actions={
            <>
              <Link href="/travel/invoices" className="gp-btn gp-btn-ghost"><ArrowLeft className="h-4 w-4" /> Back</Link>
              <a href={`/api/travel/invoices/${inv._id}/pdf`} target="_blank" rel="noreferrer" className="gp-btn gp-btn-ghost">
                <FileDown className="h-4 w-4" /> Download A4 PDF
              </a>
              {inv.outstandingAmount > 0 ? (
                <button
                  type="button"
                  className="gp-btn gp-btn-ghost"
                  onClick={() => {
                    setCreditKey(crypto.randomUUID());
                    setCreditForm({ amount: "", reason: "", issueDate: new Date().toISOString().slice(0, 10) });
                    setCreditOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" /> Credit Note
                </button>
              ) : null}
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print A4
              </button>
            </>
          }
        />
      </div>

      <article className="mx-auto w-full max-w-4xl rounded-2xl border border-[#E2E8F0] bg-white p-6 md:p-8 shadow-sm print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b-2 border-[#0F172A] pb-4">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={BRAND.logoPath} alt={BRAND.appName} className="h-[72px] w-auto object-contain" />
            <div>
              <h2 className="text-xl font-extrabold text-[#0F172A]">{BRAND.company}</h2>
              <p className="text-xs font-semibold text-[#0284C7]">{BRAND.documentTagline}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs font-bold uppercase tracking-widest text-[#64748B]">{inv.purposeName} Invoice</p>
            <p className="font-mono text-xl font-extrabold text-[#0F172A]">{inv.invoiceNo}</p>
            <TravelStatusBadge status={inv.paymentStatus} />
          </div>
        </header>

        <div className="mt-5 grid gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:grid-cols-2 text-sm">
          <div>
            <p className="text-xs font-bold uppercase text-[#64748B]">Passenger Details</p>
            <p className="mt-1 font-bold text-[#0F172A]">{inv.passengerId?.fullName || "—"}</p>
            <p>Passport: <b className="font-mono">{inv.passengerId?.passportNumber || "—"}</b> ({inv.passengerId?.paxCode})</p>
            <p>Mobile: {inv.passengerId?.mobile || "—"}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-bold uppercase text-[#64748B]">Billing & Dates</p>
            <p className="mt-1">
              Client:{" "}
              <b>{inv.clientType === "agent" && inv.agentId ? `${inv.agentId.name} (${inv.agentId.agentCode})` : inv.clientType.replace("_", "-").toUpperCase()}</b>
            </p>
            <p>Invoice Date: <b>{fmtDate(inv.invoiceDate)}</b></p>
            {inv.dueDate ? (
              <p className={inv.isOverdue ? "text-rose-600 font-bold" : ""}>
                Due Date: {fmtDate(inv.dueDate)} {inv.isOverdue ? "(OVERDUE)" : ""}
              </p>
            ) : null}
          </div>
        </div>

        {detailEntries.length > 0 ? (
          <div className="mt-5">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">Service Specification</h3>
            <table className="w-full border-collapse border border-[#E2E8F0] text-sm">
              <tbody>
                {detailEntries.map(([k, v]) => (
                  <tr key={k} className="border-b border-[#E2E8F0]">
                    <th className="w-48 bg-[#F0F9FF] px-3 py-2 text-left text-xs font-bold uppercase text-[#0F172A]">
                      {k.replace(/([A-Z])/g, " $1").replace(/_/g, " ")}
                    </th>
                    <td className="px-3 py-2 text-[#0F172A]">{String(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <div className="mt-5 flex justify-end">
          <div className="w-full max-w-xs space-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#F0F9FF]/50 p-4 text-sm">
            <div className="flex justify-between"><span>Subtotal</span><b className="gp-money">{moneyTk(inv.subtotal)}</b></div>
            <div className="flex justify-between"><span>Discount</span><b className="gp-money">{moneyTk(inv.discount)}</b></div>
            <div className="flex justify-between"><span>Tax</span><b className="gp-money">{moneyTk(inv.tax)}</b></div>
            <div className="flex justify-between border-t border-[#CBD5E1] pt-1.5 text-base font-extrabold"><span>Total</span><b className="gp-money">{moneyTk(inv.totalAmount)}</b></div>
            <div className="flex justify-between text-emerald-700"><span>Paid</span><b className="gp-money">{moneyTk(inv.paidAmount)}</b></div>
            <div className={`flex justify-between border-t border-[#CBD5E1] pt-1.5 font-extrabold ${inv.isOverdue ? "text-rose-600" : "text-[#0F172A]"}`}>
              <span>Outstanding</span><b className="gp-money">{moneyTk(inv.outstandingAmount)}</b>
            </div>
          </div>
        </div>

        {inv.payments.length > 0 ? (
          <div className="mt-6">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Payment Allocations</h3>
            <table className="w-full border-collapse border border-[#E2E8F0] text-xs">
              <thead>
                <tr className="bg-[#F0F9FF]">
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Receipt No</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Date</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Method</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Bank / Ref</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {inv.payments.map((p) => (
                  <tr key={p._id}>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 font-mono font-bold">{p.receiptNo}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{fmtDate(p.paymentDate)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 uppercase">{p.method}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{[p.bankName, p.transactionRef].filter(Boolean).join(" / ") || "—"}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {(inv.agentReceiptAllocations || []).length > 0 ? (
          <div className="mt-6">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Agent Receipt Allocations</h3>
            <table className="w-full border-collapse border border-[#E2E8F0] text-xs">
              <thead>
                <tr className="bg-[#F0F9FF]">
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Receipt No</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Date</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Payer</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Method</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Source</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(inv.agentReceiptAllocations || []).map((p) => (
                  <tr key={p._id}>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 font-mono font-bold">{p.receiptNo}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{fmtDate(p.paymentDate)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{p.payerName || "—"}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 uppercase">{p.method}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{p.source === "agent_advance_application" ? "Advance applied" : "Receipt allocation"}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {(inv.creditNotes || []).length > 0 ? (
          <div className="mt-6">
            <h3 className="mb-1 text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Credit Notes</h3>
            <p className="mb-2 text-[11px] text-[#64748B]">Approved credit notes reduce the invoice total and receivable. They are included in the Discount line above and do not create a cash movement.</p>
            <table className="w-full border-collapse border border-[#E2E8F0] text-xs">
              <thead>
                <tr className="bg-[#F0F9FF]">
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Credit Note</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Date</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Reason</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Status</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Amount</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {(inv.creditNotes || []).map((note) => (
                  <tr key={note._id}>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 font-mono font-bold">{note.creditNoteNo}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{fmtDate(note.issueDate)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{note.reason || "—"}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 uppercase">{note.approvalStatus}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(note.amount)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">
                      {note.approvalStatus === "approved" ? (
                        <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]" onClick={() => void reverseCreditNote(note._id, note.creditNoteNo)}>
                          Reverse
                        </button>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <footer className="mt-14 flex items-end justify-between text-xs text-[#0F172A]">
          <div className="w-44 border-t border-[#0F172A] pt-1 text-center">Customer / Agent Signature</div>
          <div className="w-44 border-t border-[#0F172A] pt-1 text-center">Authorized Signature</div>
        </footer>
      </article>

      <Modal open={creditOpen} title="Issue Customer Credit Note" onClose={() => { if (!creditBusy) setCreditOpen(false); }} compact>
        <form onSubmit={(e) => { e.preventDefault(); void createCreditNote(); }} className="space-y-3">
          <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
            Maximum now: {moneyTk(Math.min(inv.outstandingAmount, Math.max(0, inv.subtotal - inv.discount)))}. A credit note reduces the invoice value and receivable without a cash movement. For a fully paid invoice, record a payment refund first to reopen the due, then issue the credit note.
          </p>
          <Field label="Credit Amount (BDT) *">
            <input type="number" required min="0.01" step="0.01" max={Math.min(inv.outstandingAmount, Math.max(0, inv.subtotal - inv.discount))} className="gp-input" value={creditForm.amount} onChange={(e) => setCreditForm({ ...creditForm, amount: e.target.value })} />
          </Field>
          <Field label="Issue Date">
            <input type="date" className="gp-input" value={creditForm.issueDate} onChange={(e) => setCreditForm({ ...creditForm, issueDate: e.target.value })} />
          </Field>
          <Field label="Reason *">
            <input required className="gp-input" value={creditForm.reason} onChange={(e) => setCreditForm({ ...creditForm, reason: e.target.value })} />
          </Field>
          {error ? <p className="text-xs font-semibold text-rose-700">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={creditBusy} onClick={() => setCreditOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={creditBusy}>{creditBusy ? "Saving..." : "Issue Credit Note"}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
