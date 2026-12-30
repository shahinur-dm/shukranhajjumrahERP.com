"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, CreditCard, FileDown, Pencil, Plus, Printer } from "lucide-react";
import { AlertBanner, Field, Modal, PageHeader } from "@/components/ui";
import { BRAND } from "@/lib/brand";
import { DualBrandLogos } from "@/components/BrandLogo";
import RecordPaymentModal, { type PayInvoiceLike } from "@/components/travel/RecordPaymentModal";
import { fmtDate, moneyTk, TravelStatusBadge } from "@/components/travel/TravelUI";

type InvoiceDetail = {
  _id: string;
  invoiceNo: string;
  purposeCode: string;
  purposeName: string;
  clientType: string;
  umrahGroupId?: string | null;
  passengerId?: { _id?: string; fullName: string; passportNumber: string; paxCode: string; mobile: string; address?: string };
  agentId?: { name: string; agentCode: string; phone: string };
  editState?: {
    isDraftEligible: boolean;
    hasReceipts: boolean;
    hasPostedJournal: boolean;
    hasCreditNotes: boolean;
    hasRefunds: boolean;
    isGroupAgreed: boolean;
    periodLocked: boolean;
  };
  approvalStatus?: "draft" | "pending_approval" | "approved" | "rejected" | "cancelled";
  serviceItems?: Array<{ serviceType?: string; description?: string; quantity?: number; unitPrice?: number; discount?: number; tax?: number; netAmount?: number }>;
  vendorAllocations?: Array<{ vendorId?: string; vendorName?: string; serviceType?: string; description?: string; totalCost?: number; initialPayAmount?: number; vendorBillId?: string }>;
  settlements?: Array<{ _id: string; settlementNo: string; settlementType: string; partyName: string; approvalStatus: string; totalBilled: number; outstandingBalance: number }>;
  permissions?: {
    canEdit: boolean;
    canRecordPayment: boolean;
    canApplyDiscount: boolean;
    canApprove?: boolean;
  };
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
  revenueRecognitionMode?: "invoice_issue" | "completion";
  deferredRevenueAmount?: number;
  revenueRecognizedAt?: string | null;
  completionRecord?: {
    _id: string;
    completionDate: string;
    status: string;
    evidenceReference?: string;
    note?: string;
    recognizedRevenue?: number;
    confirmedAt?: string;
  } | null;
  passengerShares?: {
    _id?: string;
    passengerId?: string;
    passengerName?: string;
    paxCode?: string;
    items?: Array<{ description?: string; quantity?: number; unitPrice?: number; amount?: number; discount?: number }>;
    subtotal: number;
    discount: number;
    tax?: number;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: string;
    note?: string;
  }[];
  payments: {
    _id: string;
    receiptNo: string;
    amount: number;
    method: string;
    bankName?: string;
    transactionRef?: string;
    paymentDate: string;
    passengerAllocations?: Array<{ shareId?: string; passengerId?: string; passengerName?: string; amount?: number }>;
    passengerAllocationPolicy?: string;
  }[];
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
  refunds?: Array<{
    _id: string;
    refundNo: string;
    amount: number;
    method: string;
    refundDate: string;
    status: string;
    reason?: string;
    passengerAllocations?: Array<{ shareId?: string; passengerId?: string; passengerName?: string; amount?: number }>;
  }>;
};

export default function TravelInvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const [inv, setInv] = useState<InvoiceDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creditOpen, setCreditOpen] = useState(false);
  const [creditBusy, setCreditBusy] = useState(false);
  const [creditForm, setCreditForm] = useState({ amount: "", reason: "", issueDate: new Date().toISOString().slice(0, 10), allocationMethod: "proportional" as "manual" | "proportional" | "original_share" });
  const [creditShareAmounts, setCreditShareAmounts] = useState<Record<string, string>>({});
  const [creditKey, setCreditKey] = useState("");
  const [completionOpen, setCompletionOpen] = useState(false);
  const [completionBusy, setCompletionBusy] = useState(false);
  const [completionError, setCompletionError] = useState("");
  const [completionForm, setCompletionForm] = useState({ completionDate: new Date().toISOString().slice(0, 10), evidenceReference: "", note: "" });
  const [editOpen, setEditOpen] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");
  const [editForm, setEditForm] = useState({ subtotal: "0", discount: "0", tax: "0", dueDate: "", notes: "" });
  const [payOpen, setPayOpen] = useState(false);
  const [agents, setAgents] = useState<Array<{ _id: string; name: string; agentCode?: string }>>([]);
  const [actionMessage, setActionMessage] = useState("");
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [returnNav, setReturnNav] = useState<{ returnTo: string; groupId: string }>({ returnTo: "", groupId: "" });

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/travel/invoices/${params.id}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Not found");
      setInv(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const returnTo = qs.get("returnTo") || "";
    const groupId = qs.get("groupId") || "";
    const timer = setTimeout(() => {
      if (returnTo || groupId) {
        setReturnNav({ returnTo, groupId });
      }
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function runApprovalAction(action: "submit" | "approve" | "reject" | "cancel") {
    if (!inv || approvalBusy) return;
    let reason = "";
    if (action === "reject" || action === "cancel") {
      reason = window.prompt(`Enter ${action} reason (optional):`) || "";
    }
    setApprovalBusy(true);
    try {
      const res = await fetch(`/api/travel/invoices/${inv._id}/approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || `Failed to ${action} invoice`);
      setActionMessage(`Invoice ${inv.invoiceNo} status updated to ${String(json.data?.approvalStatus || action)}.`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setApprovalBusy(false);
    }
  }

  function openEditInvoiceModal() {
    if (!inv) return;
    setEditError("");
    setEditForm({
      subtotal: String(inv.subtotal ?? 0),
      discount: String(inv.discount ?? 0),
      tax: String(inv.tax ?? 0),
      dueDate: inv.dueDate ? new Date(inv.dueDate).toISOString().slice(0, 10) : "",
      notes: inv.notes || "",
    });
    setEditOpen(true);
  }

  async function saveEditInvoice(e: FormEvent) {
    e.preventDefault();
    if (!inv || editBusy) return;
    setEditBusy(true);
    setEditError("");
    try {
      const isDraft = Boolean(inv.editState?.isDraftEligible);
      const payload: Record<string, unknown> = {
        dueDate: editForm.dueDate || null,
        notes: editForm.notes,
      };
      if (isDraft) {
        payload.subtotal = Number(editForm.subtotal || 0);
        payload.discount = Number(editForm.discount || 0);
        payload.tax = Number(editForm.tax || 0);
      }
      const res = await fetch(`/api/travel/invoices/${inv._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not update invoice.");
      setEditOpen(false);
      setActionMessage(`Invoice ${inv.invoiceNo} updated.`);
      await load(true);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Could not update invoice.");
    } finally {
      setEditBusy(false);
    }
  }

  async function openPayModal() {
    if (!inv) return;
    if (!agents.length) {
      const agRes = await fetch("/api/travel/agents", { cache: "no-store" }).catch(() => null);
      if (agRes && agRes.ok) {
        const agJson = await agRes.json().catch(() => ({}));
        if (Array.isArray(agJson.data)) setAgents(agJson.data);
      }
    }
    setPayOpen(true);
  }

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
          allocationMethod: creditForm.allocationMethod,
          ...(creditForm.allocationMethod === "manual" && inv.passengerShares?.length
            ? {
                passengerAllocations: inv.passengerShares
                  .filter((share) => Number(creditShareAmounts[String(share._id || "")] || 0) > 0)
                  .map((share) => ({ shareId: share._id, passengerId: share.passengerId, amount: Number(creditShareAmounts[String(share._id || "")] || 0) })),
              }
            : {}),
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

  async function confirmCompletion() {
    if (!inv) return;
    setCompletionBusy(true);
    setCompletionError("");
    try {
      const res = await fetch(`/api/travel/invoices/${inv._id}/completion`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(completionForm),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not confirm completion.");
      setCompletionOpen(false);
      await load();
    } catch (err) {
      setCompletionError(err instanceof Error ? err.message : "Could not confirm completion.");
    } finally {
      setCompletionBusy(false);
    }
  }

  if (loading) return <div className="gp-desk p-6 text-sm text-[#64748B]">Loading invoice...</div>;
  if (!inv) return <AlertBanner tone="error" message={error || "Invoice not found"} />;

  const detailEntries = Object.entries(inv.serviceDetails || {}).filter(
    ([k, v]) => v != null && v !== "" && !(inv.purposeCode === "umrah" && (k === "country" || k === "visaCountry")),
  );
  const manualCreditAllocated = (inv.passengerShares || []).reduce((sum, share) => sum + Number(creditShareAmounts[String(share._id || "")] || 0), 0);

  return (
    <div className="gp-desk">
      <div className="no-print">
        <PageHeader
          kicker={`Smart Dynamic Invoice · ${inv.purposeName}`}
          title={inv.invoiceNo}
          subtitle={`Date: ${fmtDate(inv.invoiceDate)} · Approval: ${(inv.approvalStatus || "approved").replace("_", " ").toUpperCase()} · Payment: ${inv.paymentStatus.toUpperCase()}`}
          actions={
            <>
              <Link
                href={returnNav.returnTo === "umrah" ? (returnNav.groupId ? `/travel/umrah?groupId=${returnNav.groupId}` : "/travel/umrah") : "/travel/invoices"}
                className="gp-btn gp-btn-ghost"
              >
                <ArrowLeft className="h-4 w-4" /> {returnNav.returnTo === "umrah" ? "Back to Umrah Group" : "Back"}
              </Link>
              {inv.approvalStatus === "draft" ? (
                <button type="button" disabled={approvalBusy} className="gp-btn gp-btn-ghost" onClick={() => void runApprovalAction("submit")}>
                  Submit for Approval
                </button>
              ) : null}
              {inv.permissions?.canApprove && (inv.approvalStatus === "draft" || inv.approvalStatus === "pending_approval") ? (
                <>
                  <button type="button" disabled={approvalBusy} className="gp-btn gp-btn-primary !bg-emerald-600 hover:!bg-emerald-700" onClick={() => void runApprovalAction("approve")}>
                    <CheckCircle2 className="h-4 w-4" /> {approvalBusy ? "Posting..." : "Approve & Post"}
                  </button>
                  <button type="button" disabled={approvalBusy} className="gp-btn gp-btn-ghost text-rose-700" onClick={() => void runApprovalAction("reject")}>
                    Reject
                  </button>
                </>
              ) : null}
              <a href={`/api/travel/invoices/${inv._id}/pdf`} target="_blank" rel="noreferrer" className="gp-btn gp-btn-ghost">
                <FileDown className="h-4 w-4" /> Download A4 PDF
              </a>
              {inv.permissions?.canEdit ? (
                <button type="button" className="gp-btn gp-btn-ghost" onClick={openEditInvoiceModal}>
                  <Pencil className="h-4 w-4" /> Edit Invoice
                </button>
              ) : null}
              {inv.permissions?.canRecordPayment !== false && inv.outstandingAmount > 0 ? (
                <button type="button" className="gp-btn gp-btn-primary" onClick={() => void openPayModal()}>
                  <CreditCard className="h-4 w-4" /> Record Payment
                </button>
              ) : null}
              {inv.outstandingAmount > 0 ? (
                <button
                  type="button"
                  className="gp-btn gp-btn-ghost"
                  onClick={() => {
                    setCreditKey(crypto.randomUUID());
                    setCreditForm({ amount: "", reason: "", issueDate: new Date().toISOString().slice(0, 10), allocationMethod: "proportional" });
                    setCreditShareAmounts({});
                    setCreditOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" /> Credit Note
                </button>
              ) : null}
              {["umrah", "hajj"].includes(inv.purposeCode) && inv.completionRecord?.status !== "confirmed" ? (
                <button
                  type="button"
                  className="gp-btn gp-btn-ghost"
                  onClick={() => {
                    setCompletionError("");
                    setCompletionForm({ completionDate: new Date().toISOString().slice(0, 10), evidenceReference: "", note: "" });
                    setCompletionOpen(true);
                  }}
                >
                  <CheckCircle2 className="h-4 w-4" /> Confirm Completion
                </button>
              ) : null}
              <button type="button" className="gp-btn gp-btn-primary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print A4
              </button>
            </>
          }
        />
        {actionMessage ? <div className="mb-3"><AlertBanner tone="success" message={actionMessage} onClose={() => setActionMessage("")} /></div> : null}
      </div>

      {inv.permissions?.canApprove ? (() => {
        const vendorBillsList = inv.vendorBills || [];
        const allocList = inv.vendorAllocations || [];
        const totalVendorCost = vendorBillsList.length
          ? vendorBillsList.reduce((s, b) => s + Number(b.totalCost || 0), 0)
          : allocList.reduce((s, a) => s + Number(a.totalCost || 0), 0);
        const totalVendorPaid = vendorBillsList.length
          ? vendorBillsList.reduce((s, b) => s + Number(b.paidAmount || 0), 0)
          : allocList.reduce((s, a) => s + Number(a.initialPayAmount || 0), 0);
        const totalVendorDue = Math.max(0, totalVendorCost - totalVendorPaid);
        const grossProfit = Number(inv.totalAmount || 0) - totalVendorCost;
        return (
          <div className="no-print mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-extrabold uppercase tracking-wider text-[#0F172A]">Internal Financial &amp; Vendor Summary (Admin Only)</span>
                <TravelStatusBadge status={inv.approvalStatus || "approved"} />
              </div>
              <span className="text-[11px] text-[#64748B]">Hidden from client A4 Print / PDF</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-7">
              <div className="rounded-lg bg-white p-2 border border-slate-200"><span className="text-[10px] uppercase text-[#64748B]">Client Bill</span><p className="gp-money font-extrabold">{moneyTk(inv.totalAmount)}</p></div>
              <div className="rounded-lg bg-white p-2 border border-slate-200"><span className="text-[10px] uppercase text-[#64748B]">Client Paid</span><p className="gp-money font-bold text-emerald-700">{moneyTk(inv.paidAmount)}</p></div>
              <div className="rounded-lg bg-white p-2 border border-slate-200"><span className="text-[10px] uppercase text-[#64748B]">Client Due</span><p className="gp-money font-bold text-rose-700">{moneyTk(inv.outstandingAmount)}</p></div>
              <div className="rounded-lg bg-white p-2 border border-slate-200"><span className="text-[10px] uppercase text-[#64748B]">Vendor Cost</span><p className="gp-money font-extrabold">{moneyTk(totalVendorCost)}</p></div>
              <div className="rounded-lg bg-white p-2 border border-slate-200"><span className="text-[10px] uppercase text-[#64748B]">Vendor Paid</span><p className="gp-money font-bold text-emerald-700">{moneyTk(totalVendorPaid)}</p></div>
              <div className="rounded-lg bg-white p-2 border border-slate-200"><span className="text-[10px] uppercase text-[#64748B]">Vendor Due</span><p className="gp-money font-bold text-rose-700">{moneyTk(totalVendorDue)}</p></div>
              <div className="rounded-lg bg-white p-2 border border-slate-200"><span className="text-[10px] uppercase text-[#64748B]">Gross Profit</span><p className={`gp-money font-extrabold ${grossProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>{moneyTk(grossProfit)}</p></div>
            </div>
            {(vendorBillsList.length > 0 || allocList.length > 0) ? (
              <div className="flex flex-wrap gap-1.5">
                {vendorBillsList.map((vb) => (
                  <span key={vb._id} className="rounded border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[11px] font-semibold text-cyan-900">
                    {vb.billNo} · {vb.vendorId?.name || "Vendor"} ({moneyTk(vb.totalCost)}, {vb.status})
                  </span>
                ))}
                {!vendorBillsList.length && allocList.map((a, i) => (
                  <span key={i} className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                    Planned Vendor: {a.vendorName || "Vendor"} · {moneyTk(Number(a.totalCost || 0))} (posts on approval)
                  </span>
                ))}
              </div>
            ) : null}
            {(inv.settlements || []).length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-[#334155]">Settlement Drafts:</span>
                {inv.settlements!.map((st) => (
                  <span key={st._id} className="rounded border border-violet-200 bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-800">
                    {st.settlementNo} ({st.settlementType}: {st.partyName} · {st.approvalStatus})
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        );
      })() : null}

      <article className="mx-auto w-full max-w-4xl rounded-2xl border border-[#E2E8F0] bg-white p-6 md:p-8 shadow-sm print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        <header className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 border-b-2 border-[#0F172A] pb-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3 sm:flex-nowrap">
            <DualBrandLogos
              size="invoice"
              className="h-12 w-[184px] sm:h-14 sm:w-[216px] print:h-14 print:w-[216px]"
            />
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-extrabold text-[#0F172A] leading-tight">{BRAND.company}</h2>
              <p className="text-xs font-semibold text-[#0284C7]">{BRAND.documentTagline}</p>
            </div>
          </div>
          <div className="ml-auto shrink-0 text-right">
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

        {(inv.serviceItems || []).length > 0 ? (
          <div className="mt-4">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Service Line Items</h3>
            <table className="w-full border-collapse border border-[#E2E8F0] text-xs">
              <thead>
                <tr className="bg-[#F0F9FF]">
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Service &amp; Description</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Qty</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Price</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Discount</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Tax</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Net</th>
                </tr>
              </thead>
              <tbody>
                {(inv.serviceItems || []).map((item, idx) => (
                  <tr key={idx}>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{item.description || item.serviceType}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">{item.quantity || 1}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(Number(item.unitPrice || 0))}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(Number(item.discount || 0))}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(Number(item.tax || 0))}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money font-bold">{moneyTk(Number(item.netAmount || 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {(inv.passengerShares || []).length > 0 ? (
          <div className="mt-5">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">
              Passenger Shares — Consolidated Billing
            </h3>
            <table className="w-full border-collapse border border-[#E2E8F0] text-xs">
              <thead>
                <tr className="bg-[#F0F9FF]">
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Passenger</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Pax Code</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Line Items</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Rate</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Discount</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Total</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Paid</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Outstanding</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {(inv.passengerShares || []).map((share) => (
                  <tr key={share._id || `${share.passengerId}-${share.totalAmount}`}>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 font-bold">{share.passengerName || "Passenger"}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 font-mono">{share.paxCode || "—"}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">
                      {(share.items || []).length > 0
                        ? share.items!.map((item) => `${item.description || "Service"} (${moneyTk(item.amount || 0)})`).join(", ")
                        : "Package rate"}
                    </td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(share.subtotal)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(share.discount)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money font-bold">{moneyTk(share.totalAmount)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money text-emerald-700">{moneyTk(share.paidAmount)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money font-bold">{moneyTk(share.outstandingAmount)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5"><TravelStatusBadge status={share.paymentStatus} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#F8FAFC] font-extrabold">
                  <td className="border border-[#E2E8F0] px-2.5 py-1.5" colSpan={5}>Passenger Share Totals</td>
                  <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(inv.totalAmount)}</td>
                  <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(inv.paidAmount)}</td>
                  <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(inv.outstandingAmount)}</td>
                  <td className="border border-[#E2E8F0] px-2.5 py-1.5" />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : null}

        {inv.completionRecord?.status === "confirmed" ? (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
            <p className="font-extrabold uppercase tracking-wider">Completion Confirmed</p>
            <p className="mt-1">
              Completion date: <b>{fmtDate(inv.completionRecord.completionDate)}</b>
              {inv.completionRecord.evidenceReference ? <> · Evidence: <b>{inv.completionRecord.evidenceReference}</b></> : null}
            </p>
            {inv.revenueRecognitionMode === "completion" ? (
              <p className="mt-1">
                Revenue recognition: {inv.revenueRecognizedAt
                  ? `recognized ${moneyTk(inv.completionRecord.recognizedRevenue || inv.deferredRevenueAmount || 0)} on completion`
                  : `${moneyTk(inv.deferredRevenueAmount || 0)} deferred — recognition journal pending`}
              </p>
            ) : (
              <p className="mt-1">Accounting policy: revenue recognized at invoice issue. Completion is used for management reporting.</p>
            )}
          </div>
        ) : inv.revenueRecognitionMode === "completion" ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Revenue recognition: <b>{moneyTk(inv.deferredRevenueAmount || 0)}</b> is deferred until an authorized completion confirmation.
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
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Passenger Allocation</th>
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
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">
                      {(p.passengerAllocations || []).length > 0
                        ? p.passengerAllocations!.map((allocation) => `${allocation.passengerName || "Passenger"}: ${moneyTk(allocation.amount || 0)}`).join(", ")
                        : "Invoice-level"}
                    </td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {(inv.refunds || []).length > 0 ? (
          <div className="mt-6">
            <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Refund Allocations</h3>
            <table className="w-full border-collapse border border-[#E2E8F0] text-xs">
              <thead>
                <tr className="bg-[#F0F9FF]">
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Refund No</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Date</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Method</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Passenger Allocation</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-left">Status</th>
                  <th className="border border-[#E2E8F0] px-2.5 py-1.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(inv.refunds || []).map((refund) => (
                  <tr key={refund._id}>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 font-mono font-bold">{refund.refundNo}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">{fmtDate(refund.refundDate)}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 uppercase">{refund.method}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5">
                      {(refund.passengerAllocations || []).length > 0
                        ? refund.passengerAllocations!.map((allocation) => `${allocation.passengerName || "Passenger"}: ${moneyTk(allocation.amount || 0)}`).join(", ")
                        : "Invoice-level"}
                    </td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 uppercase">{refund.status}</td>
                    <td className="border border-[#E2E8F0] px-2.5 py-1.5 text-right gp-money">{moneyTk(refund.amount)}</td>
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

      <Modal open={completionOpen} title="Confirm Package Completion" onClose={() => { if (!completionBusy) setCompletionOpen(false); }} compact>
        <form onSubmit={(e) => { e.preventDefault(); void confirmCompletion(); }} className="space-y-3">
          <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
            Confirming completion records the package/service completion date used by management reporting. If the approved policy is completion-based revenue recognition, deferred revenue is released to revenue at the completion date.
          </p>
          <Field label="Completion Date *">
            <input type="date" required className="gp-input" value={completionForm.completionDate} onChange={(e) => setCompletionForm({ ...completionForm, completionDate: e.target.value })} />
          </Field>
          <Field label="Evidence / Reference">
            <input className="gp-input" value={completionForm.evidenceReference} onChange={(e) => setCompletionForm({ ...completionForm, evidenceReference: e.target.value })} placeholder="Return flight, group closure, delivery receipt..." />
          </Field>
          <Field label="Note">
            <input className="gp-input" value={completionForm.note} onChange={(e) => setCompletionForm({ ...completionForm, note: e.target.value })} />
          </Field>
          {completionError ? <p className="text-xs font-semibold text-rose-700">{completionError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={completionBusy} onClick={() => setCompletionOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={completionBusy}>{completionBusy ? "Saving..." : "Confirm Completion"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={creditOpen} title="Issue Customer Credit Note" onClose={() => { if (!creditBusy) setCreditOpen(false); }} compact>
        <form onSubmit={(e) => { e.preventDefault(); void createCreditNote(); }} className="space-y-3">
          <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
            Maximum now: {moneyTk(Math.min(inv.outstandingAmount, Math.max(0, inv.subtotal - inv.discount)))}. A credit note reduces the invoice value and receivable without a cash movement. For a fully paid invoice, record a payment refund first to reopen the due, then issue the credit note.
          </p>
          <Field label="Credit Amount (BDT) *">
            <input type="number" required min="0.01" step="0.01" max={Math.min(inv.outstandingAmount, Math.max(0, inv.subtotal - inv.discount))} className="gp-input" value={creditForm.amount} onChange={(e) => setCreditForm({ ...creditForm, amount: e.target.value })} />
          </Field>
          {inv.passengerShares?.length ? (
            <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-3">
              <div className="text-xs font-bold text-sky-900">Passenger-wise Credit Allocation</div>
              <Field label="Allocation Method">
                <select className="gp-input" value={creditForm.allocationMethod} onChange={(e) => setCreditForm({ ...creditForm, allocationMethod: e.target.value as "manual" | "proportional" | "original_share" })}>
                  <option value="proportional">Proportional to passenger outstanding</option>
                  <option value="original_share">Original invoice-share allocation</option>
                  <option value="manual">Manual passenger allocation</option>
                </select>
              </Field>
              {creditForm.allocationMethod === "manual" ? (
                <div className="space-y-1">
                  {inv.passengerShares.map((share) => (
                    <div key={String(share._id || "")} className="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1.5">
                      <div className="min-w-0 text-xs"><div className="truncate font-semibold">{share.passengerName || "Passenger"}</div><div className="text-[10px] text-slate-500">Outstanding {moneyTk(share.outstandingAmount)}</div></div>
                      <input type="number" min="0" max={share.outstandingAmount} step="0.01" className="gp-input w-28 text-right text-xs" value={creditShareAmounts[String(share._id || "")] || ""} onChange={(e) => setCreditShareAmounts((current) => ({ ...current, [String(share._id || "")]: e.target.value }))} placeholder="0" />
                    </div>
                  ))}
                  <div className={`text-right text-[11px] font-semibold ${Math.abs(manualCreditAllocated - Number(creditForm.amount || 0)) <= 0.01 ? "text-emerald-700" : "text-amber-700"}`}>Allocated {moneyTk(manualCreditAllocated)} of {moneyTk(Number(creditForm.amount || 0))}</div>
                </div>
              ) : <p className="text-[11px] text-sky-800">The server allocates the credit note across shares by the selected method and validates exact totals, caps and duplicate allocations.</p>}
            </div>
          ) : null}
          <Field label="Issue Date">
            <input type="date" className="gp-input" value={creditForm.issueDate} onChange={(e) => setCreditForm({ ...creditForm, issueDate: e.target.value })} />
          </Field>
          <Field label="Reason *">
            <input required className="gp-input" value={creditForm.reason} onChange={(e) => setCreditForm({ ...creditForm, reason: e.target.value })} />
          </Field>
          {error ? <p className="text-xs font-semibold text-rose-700">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={creditBusy} onClick={() => setCreditOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={creditBusy || ((inv.passengerShares?.length ?? 0) > 0 && creditForm.allocationMethod === "manual" && Math.abs(manualCreditAllocated - Number(creditForm.amount || 0)) > 0.01)}>{creditBusy ? "Saving..." : "Issue Credit Note"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={editOpen} title={`Edit Invoice — ${inv.invoiceNo}`} onClose={() => { if (!editBusy) setEditOpen(false); }} compact>
        <form onSubmit={saveEditInvoice} className="space-y-3">
          {inv.editState?.periodLocked ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
              Accounting period is locked for this invoice date ({fmtDate(inv.invoiceDate)}). Edits are rejected until an administrator reopens the period.
            </p>
          ) : null}
          {!inv.editState?.isDraftEligible ? (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-bold">Monetary amounts are locked</p>
              <p>
                This invoice already has posted receipts, journals, group agreed pricing, or approved adjustments. Use Credit Note for permitted monetary adjustments. You can still update Due Date and Notes while the accounting period is open.
              </p>
              {inv.outstandingAmount > 0 ? (
                <button
                  type="button"
                  className="gp-btn gp-btn-ghost text-xs"
                  onClick={() => {
                    setEditOpen(false);
                    setCreditKey(crypto.randomUUID());
                    setCreditForm({ amount: "", reason: "", issueDate: new Date().toISOString().slice(0, 10), allocationMethod: "proportional" });
                    setCreditShareAmounts({});
                    setCreditOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Open Credit Note
                </button>
              ) : null}
            </div>
          ) : (
            <p className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
              Draft-eligible invoice: monetary and metadata edits are permitted before payments or journals are posted.
            </p>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label="Subtotal (BDT)">
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input"
                disabled={!inv.editState?.isDraftEligible || Boolean(inv.editState?.periodLocked)}
                value={editForm.subtotal}
                onChange={(e) => setEditForm({ ...editForm, subtotal: e.target.value })}
              />
            </Field>
            <Field label="Discount (BDT)">
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input"
                disabled={!inv.editState?.isDraftEligible || Boolean(inv.editState?.periodLocked)}
                value={editForm.discount}
                onChange={(e) => setEditForm({ ...editForm, discount: e.target.value })}
              />
            </Field>
            <Field label="Tax (BDT)">
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input"
                disabled={!inv.editState?.isDraftEligible || Boolean(inv.editState?.periodLocked)}
                value={editForm.tax}
                onChange={(e) => setEditForm({ ...editForm, tax: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Due Date">
            <input
              type="date"
              className="gp-input"
              disabled={Boolean(inv.editState?.periodLocked)}
              value={editForm.dueDate}
              onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })}
            />
          </Field>
          <Field label="Notes">
            <input
              className="gp-input"
              disabled={Boolean(inv.editState?.periodLocked)}
              value={editForm.notes}
              onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
            />
          </Field>
          {editError ? <p className="text-xs font-semibold text-rose-700">{editError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={editBusy} onClick={() => setEditOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={editBusy}>{editBusy ? "Saving..." : "Save Invoice Changes"}</button>
          </div>
        </form>
      </Modal>

      <RecordPaymentModal
        open={payOpen}
        invoice={inv as unknown as PayInvoiceLike}
        canApplyDiscount={Boolean(inv.permissions?.canApplyDiscount)}
        agents={agents}
        onClose={() => setPayOpen(false)}
        onCommitted={(message) => {
          setActionMessage(message);
          void load(true);
        }}
        onPaid={(message) => {
          setPayOpen(false);
          setActionMessage(message);
          void load(true);
        }}
      />
    </div>
  );
}
