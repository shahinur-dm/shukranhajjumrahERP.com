"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { CheckCircle2, CreditCard, Download, Eye, FileDown, Plus, Printer, Search } from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { usePaymentAccounts } from "@/components/travel/PaymentAccountFields";
import {
  MultiVendorCostEditor,
  type VendorCostDraftRow,
} from "@/components/travel/MultiVendorCostEditor";
import { TRAVEL_PAYMENT_METHODS, TRAVEL_PAYMENT_METHOD_LABELS, type TravelPaymentMethod } from "@/lib/travel/payment-methods";
import RecordPaymentModal from "@/components/travel/RecordPaymentModal";
import { DynamicPurposeFields } from "@/components/travel/DynamicPurposeFields";
import { fmtDate, moneyTk, newIdempotencyKey, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";
import { applyPurposeFieldDefaults, type PurposeFieldDef } from "@/lib/travel/purpose-schema";

type PurposeOption = {
  _id: string;
  code: string;
  name: string;
  nameBn?: string;
  isActive: boolean;
  formFields: PurposeFieldDef[];
};

type PaxOption = { _id: string; fullName: string; passportNumber: string; paxCode: string; clientType: string; agentId?: { _id: string } };
type AgentOption = { _id: string; name: string; agentCode: string };
type VendorOption = { _id: string; name: string; category: string; advanceBalance?: number };
type UmrahGroupOption = { _id: string; groupName: string; groupCode: string; packageName: string };

type ServiceLineRow = {
  key: string;
  sourceTaskId?: string;
  serviceType: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  tax: string;
  serviceDate: string;
};

type InvoiceRow = {
  _id: string;
  invoiceNo: string;
  purposeCode: string;
  purposeName: string;
  approvalStatus?: "draft" | "pending_approval" | "approved" | "rejected" | "cancelled";
  source?: string;
  passengerId?: { _id: string; fullName: string; passportNumber: string; paxCode: string };
  agentId?: { _id: string; name: string };
  clientType: string;
  serviceDetails: Record<string, unknown>;
  subtotal?: number;
  discount?: number;
  tax?: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: string;
  invoiceDate: string;
  dueDate?: string;
  isOverdue: boolean;
  passengerShares?: Array<{ _id?: string; passengerId?: string; passengerName?: string; totalAmount: number; paidAmount: number; outstandingAmount: number; paymentStatus: string }>;
};

export default function SmartDynamicInvoicesPage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [purposes, setPurposes] = useState<PurposeOption[]>([]);
  const [passengers, setPassengers] = useState<PaxOption[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [vendors, setVendors] = useState<VendorOption[]>([]);
  const [umrahGroups, setUmrahGroups] = useState<UmrahGroupOption[]>([]);

  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [purposeFilter, setPurposeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [approvalFilter, setApprovalFilter] = useState("");
  const [approvalCounts, setApprovalCounts] = useState({ draft: 0, pending_approval: 0, approved: 0, rejected: 0 });
  const [canApprove, setCanApprove] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [invKey, setInvKey] = useState("");

  const [purposeId, setPurposeId] = useState("");
  const [passengerId, setPassengerId] = useState("");
  const [clientType, setClientType] = useState<"direct" | "walk_in" | "agent">("direct");
  const [agentId, setAgentId] = useState("");
  const [umrahGroupId, setUmrahGroupId] = useState("");
  const [details, setDetails] = useState<Record<string, string>>({});
  const [subtotal, setSubtotal] = useState("");
  const [discount, setDiscount] = useState("0");
  const [tax, setTax] = useState("0");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");

  const [initPayAmt, setInitPayAmt] = useState("0");
  const [initPayMethod, setInitPayMethod] = useState<TravelPaymentMethod>("cash");
  const [initAccountId, setInitAccountId] = useState("");
  const [initPayerAgentId, setInitPayerAgentId] = useState("");
  const [transactionRef, setTransactionRef] = useState("");

  const [vendorRows, setVendorRows] = useState<VendorCostDraftRow[]>([]);
  const [serviceLines, setServiceLines] = useState<ServiceLineRow[]>([]);
  const [importingPax, setImportingPax] = useState(false);
  const [saveApprovalMode, setSaveApprovalMode] = useState<"approved" | "pending_approval" | "draft">("approved");
  const [commissionPreview, setCommissionPreview] = useState<{ amount: number; reason?: string; rule?: { commissionType?: string; commissionValue?: number } | null } | null>(null);
  const [commissionOverride, setCommissionOverride] = useState("");
  const [commissionOverrideReason, setCommissionOverrideReason] = useState("");

  const [payInv, setPayInv] = useState<InvoiceRow | null>(null);
  const [canApplyDiscount, setCanApplyDiscount] = useState(false);
  const createAccounts = usePaymentAccounts(createOpen);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "50" });
      if (q.trim()) qs.set("q", q.trim());
      if (purposeFilter) qs.set("purposeCode", purposeFilter);
      if (statusFilter) qs.set("paymentStatus", statusFilter);
      if (approvalFilter) qs.set("approvalStatus", approvalFilter);
      if (overdueOnly) qs.set("overdueOnly", "1");

      const [invRes, purRes, paxRes, agRes, vndRes, umrRes] = await Promise.all([
        fetch(`/api/travel/invoices?${qs}`),
        fetch("/api/travel/purposes?activeOnly=1"),
        fetch("/api/travel/passengers?limit=100"),
        fetch("/api/travel/agents"),
        fetch("/api/travel/vendors"),
        fetch("/api/travel/umrah/groups"),
      ]);
      if (invRes.ok) {
        const ij = await invRes.json();
        setRows(ij.data || []);
        setCanApplyDiscount(Boolean(ij.canApplyDiscount));
        setCanApprove(Boolean(ij.canApprove));
        if (ij.approvalCounts) setApprovalCounts(ij.approvalCounts);
      }
      if (purRes.ok) setPurposes((await purRes.json()).data || []);
      if (paxRes.ok) setPassengers((await paxRes.json()).data || []);
      if (agRes.ok) setAgents((await agRes.json()).data || []);
      if (vndRes.ok) setVendors((await vndRes.json()).data || []);
      if (umrRes.ok) setUmrahGroups((await umrRes.json()).data || []);
    } finally {
      setLoading(false);
    }
  }, [q, purposeFilter, statusFilter, overdueOnly]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function quickApproveInvoice(inv: InvoiceRow) {
    try {
      const res = await fetch(`/api/travel/invoices/${inv._id}/approval`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Approval failed");
      setBanner({ tone: "success", message: `Invoice ${inv.invoiceNo} approved & posted to ledgers.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Approval failed" });
    }
  }

  async function importFromPassengerServices() {
    if (!passengerId) {
      setBanner({ tone: "error", message: "Select a passenger first to import unbilled services." });
      return;
    }
    setImportingPax(true);
    try {
      const res = await fetch(`/api/travel/passengers/${passengerId}/service-billing`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not fetch passenger services");
      const stageItems = (json.data?.stageItems || []) as Array<Record<string, unknown>>;
      const unbilled = stageItems.filter(
        (s) => !s.isBilledApproved && (Number(s.clientPrice || 0) > 0 || (Array.isArray(s.vendorItems) && s.vendorItems.length > 0)),
      );
      if (unbilled.length === 0) {
        setBanner({ tone: "error", message: "No unbilled service pricing or vendor bills found for this passenger yet." });
        return;
      }

      const importedLines: ServiceLineRow[] = unbilled.map((s, idx) => ({
        key: `imp-${idx}-${String(s.taskId || idx)}`,
        sourceTaskId: String(s.taskId || ""),
        serviceType: String(s.serviceCode || s.taskType || "other"),
        description: String(s.label || s.taskType || "Service"),
        quantity: "1",
        unitPrice: String(Number(s.clientPrice || 0)),
        discount: String(Number(s.discount || 0)),
        tax: String(Number(s.tax || 0)),
        serviceDate: s.serviceDate ? String(s.serviceDate).slice(0, 10) : new Date().toISOString().slice(0, 10),
      }));

      const importedVendors: VendorCostDraftRow[] = [];
      let totalClientPaid = 0;
      for (const s of unbilled) {
        totalClientPaid += Number(s.clientPaidNow || 0);
        for (const v of (s.vendorItems as Array<Record<string, unknown>>) || []) {
          importedVendors.push({
            key: `iv-${importedVendors.length}-${String(v.vendorBillId || importedVendors.length)}`,
            vendorId: String(v.vendorId || ""),
            serviceType: String(v.serviceType || s.serviceCode || "other"),
            description: String(v.description || `${String(s.label || "")} vendor cost`),
            vendorRef: String(v.vendorRef || ""),
            totalCost: String(Number(v.totalCost || 0)),
            previouslyPaid: String(Number(v.previouslyPaid || 0)),
            newPayAmount: "0",
            paymentMethod: "cash",
            bankAccountId: "",
            paymentDate: new Date().toISOString().slice(0, 10),
            transactionRef: "",
            notes: String(v.notes || ""),
            existingVendorBillId: v.vendorBillId ? String(v.vendorBillId) : undefined,
            existingVendorBillNo: String(v.vendorBillNo || ""),
          });
        }
      }

      setServiceLines(importedLines);
      if (importedVendors.length) setVendorRows(importedVendors);
      const sumSub = importedLines.reduce((acc, l) => acc + Number(l.unitPrice || 0) * Number(l.quantity || 1), 0);
      const sumDisc = importedLines.reduce((acc, l) => acc + Number(l.discount || 0), 0);
      const sumTax = importedLines.reduce((acc, l) => acc + Number(l.tax || 0), 0);
      setSubtotal(String(sumSub));
      setDiscount(String(sumDisc));
      setTax(String(sumTax));
      if (totalClientPaid > 0 && Number(initPayAmt || 0) === 0) setInitPayAmt(String(totalClientPaid));

      const multiPurpose = purposes.find((p) => p.code === "multi_service") || purposes[0];
      if (importedLines.length > 1 && multiPurpose) {
        setPurposeId(multiPurpose._id);
      } else if (importedLines.length === 1) {
        const matched = purposes.find((p) => p.code === importedLines[0].serviceType);
        if (matched) setPurposeId(matched._id);
      }
      setBanner({ tone: "success", message: `Imported ${importedLines.length} unbilled service(s) & ${importedVendors.length} vendor allocation(s).` });
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Import failed" });
    } finally {
      setImportingPax(false);
    }
  }

  const activePurpose = useMemo(
    () => purposes.find((p) => p._id === purposeId) || null,
    [purposes, purposeId],
  );

  useEffect(() => {
    if (!createOpen) return;
    const timer = setTimeout(() => {
      void fetch("/api/travel/commissions/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientType,
          agentId: clientType === "agent" ? agentId : undefined,
          service: activePurpose?.code || "other",
          grossSelling: Number(subtotal || 0),
          discount: Number(discount || 0),
          tax: Number(tax || 0),
          overrideAmount: commissionOverride === "" ? undefined : Number(commissionOverride),
          overrideReason: commissionOverrideReason,
        }),
      }).then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (res.ok) setCommissionPreview(json.data || null);
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [createOpen, clientType, agentId, activePurpose?.code, subtotal, discount, tax, commissionOverride, commissionOverrideReason]);

  function openNewInvoice() {
    const first = purposes.find((p) => p.code === "air_ticket") || purposes[0];
    setPurposeId(first?._id || "");
    setPassengerId("");
    setClientType("direct");
    setAgentId("");
    setUmrahGroupId("");
    setDetails(applyPurposeFieldDefaults(first?.formFields || []));
    setSubtotal("");
    setDiscount("0");
    setTax("0");
    setDueDate("");
    setNotes("");
    setInitPayAmt("0");
    setInitPayMethod("cash");
    setInitAccountId("");
    setInitPayerAgentId("");
    setTransactionRef("");
    setVendorRows([]);
    setServiceLines([]);
    setSaveApprovalMode(canApprove ? "approved" : "draft");
    setInvKey(newIdempotencyKey("inv"));
    setCreateOpen(true);
  }

  async function submitInvoice(e: FormEvent) {
    e.preventDefault();
    if (Number(initPayAmt || 0) > 0 && initPayMethod !== "cash" && !initAccountId) {
      setBanner({ tone: "error", message: `Select an active ${TRAVEL_PAYMENT_METHOD_LABELS[initPayMethod]} account for this payment.` });
      return;
    }
    for (const vr of vendorRows) {
      if (Number(vr.newPayAmount || 0) > 0 && vr.paymentMethod !== "cash" && !vr.bankAccountId) {
        setBanner({ tone: "error", message: `Select a payment account for Vendor payment (${vr.description || vr.serviceType}).` });
        return;
      }
    }
    setSaving(true);
    try {
      const validVendorEntries = vendorRows
        .filter((vr) => vr.vendorId && Number(vr.totalCost || 0) > 0)
        .map((vr) => ({
          vendorId: vr.vendorId,
          serviceType: vr.serviceType,
          description: vr.description,
          vendorRef: vr.vendorRef,
          totalCost: Number(vr.totalCost || 0),
          previouslyPaid: Number(vr.previouslyPaid || 0),
          newPayAmount: Number(vr.newPayAmount || 0),
          paymentMethod: vr.paymentMethod,
          bankAccountId: vr.paymentMethod !== "cash" ? vr.bankAccountId : undefined,
          paymentDate: vr.paymentDate,
          transactionRef: vr.transactionRef,
          notes: vr.notes,
          existingVendorBillId: vr.existingVendorBillId,
        }));

      const res = await fetch("/api/travel/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purposeId,
          passengerId,
          clientType,
          agentId: clientType === "agent" ? agentId : undefined,
          umrahGroupId: activePurpose?.code === "umrah" && umrahGroupId ? umrahGroupId : undefined,
          serviceDetails: details,
          serviceItems: serviceLines.length
            ? serviceLines.map((l) => ({
                sourceTaskId: l.sourceTaskId,
                serviceType: l.serviceType,
                description: l.description,
                quantity: Number(l.quantity || 1),
                unitPrice: Number(l.unitPrice || 0),
                discount: Number(l.discount || 0),
                tax: Number(l.tax || 0),
                serviceDate: l.serviceDate,
              }))
            : undefined,
          approvalStatus: saveApprovalMode,
          subtotal: Number(subtotal || 0),
          discount: Number(discount || 0),
          tax: Number(tax || 0),
          dueDate: dueDate || undefined,
          notes,
          idempotencyKey: invKey,
          initialPayment:
            Number(initPayAmt || 0) > 0
              ? {
                  amount: Number(initPayAmt),
                  method: initPayMethod,
                  bankAccountId: initPayMethod !== "cash" ? initAccountId : undefined,
                  transactionRef,
                  payerAgentId: initPayerAgentId || undefined,
                }
              : undefined,
          vendorEntries: validVendorEntries,
          commissionOverride:
            commissionOverride !== ""
              ? { amount: Number(commissionOverride), reason: commissionOverrideReason }
              : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Invoice creation failed");
      setCreateOpen(false);
      setBanner({ tone: "success", message: `Invoice ${json.data?.invoiceNo} (${saveApprovalMode.replace("_", " ")}) saved.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setSaving(false);
    }
  }

  const totalNet = Math.max(0, (Number(subtotal) || 0) - (Number(discount) || 0) + (Number(tax) || 0));

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead
        title={purposeFilter === "air_ticket" ? "Flight & Air Ticket Billing List" : "Smart Dynamic Invoices"}
        subtitle={`Records: ${rows.length}`}
      />
      <div className="no-print">
        <PageHeader
          kicker={bn ? "শুকরান এয়ার ইন্টারন্যাশনাল · মডিউল ৬" : "Shukran Air International · Module 6"}
          title={bn ? "স্মার্ট ডাইনামিক ইনভয়েস" : "Smart Dynamic Invoice"}
          subtitle="Service-driven billing for Air Ticket, Umrah, Hajj, Visa, Hotel, Medical, BMET & custom purposes."
          actions={
            <>
              <Link href="/travel/shared-invoices" className="gp-btn gp-btn-ghost">
                Shared Invoices
              </Link>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print List
              </button>
              <button type="button" className="gp-btn gp-btn-primary" onClick={openNewInvoice}>
                <Plus className="h-4 w-4" /> New Dynamic Invoice
              </button>
            </>
          }
        />
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      <div className="flex flex-wrap items-center gap-2 no-print">
        {[
          { key: "", label: `All Invoices (${approvalCounts.draft + approvalCounts.pending_approval + approvalCounts.approved + approvalCounts.rejected})` },
          { key: "draft", label: `Draft (${approvalCounts.draft})` },
          { key: "pending_approval", label: `Pending Approval (${approvalCounts.pending_approval})` },
          { key: "approved", label: `Approved (${approvalCounts.approved})` },
          { key: "rejected", label: `Rejected (${approvalCounts.rejected})` },
        ].map((chip) => (
          <button
            key={chip.key}
            type="button"
            onClick={() => setApprovalFilter(chip.key)}
            className={`gp-btn text-xs ${approvalFilter === chip.key ? "gp-btn-primary" : "gp-btn-ghost"}`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <div className="dash-panel grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-4 no-print">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input className="gp-input gp-input-icon-left" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search invoice no, PNR, airline..." />
        </div>
        <select className="gp-input" value={purposeFilter} onChange={(e) => setPurposeFilter(e.target.value)}>
          <option value="">All Purposes</option>
          {purposes.map((p) => <option key={p._id} value={p.code}>{p.name}</option>)}
        </select>
        <select className="gp-input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Payment Status</option>
          <option value="paid">Paid</option>
          <option value="partial">Partial</option>
          <option value="unpaid">Unpaid</option>
        </select>
        <label className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-bold cursor-pointer">
          <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} className="accent-[#0EA5E9]" />
          Overdue Only (Red Alert)
        </label>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={8} />
      ) : rows.length === 0 ? (
        <EmptyState title="No invoices found" message="Create a Smart Dynamic Invoice by selecting any service purpose." />
      ) : (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Invoice No</th>
                <th>Purpose & Service</th>
                <th>Passenger</th>
                <th>Client / Agent</th>
                <th>Total</th>
                <th>Paid</th>
                <th>Outstanding / Due Date</th>
                <th>Approval</th>
                <th>Payment</th>
                <th className="no-print">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((inv) => (
                <tr key={inv._id}>
                  <td>
                    <Link href={`/travel/invoices/${inv._id}`} className="font-mono font-bold text-[#0284C7] hover:underline">
                      {inv.invoiceNo}
                    </Link>
                    <p className="text-xs text-[#64748B]">{fmtDate(inv.invoiceDate)}</p>
                  </td>
                  <td>
                    <span className="font-bold text-[#0F172A]">{inv.purposeName}</span>
                    {inv.serviceDetails?.pnr ? (
                      <p className="text-xs text-[#64748B]">PNR: {String(inv.serviceDetails.pnr)} · {String(inv.serviceDetails.airline || "")}</p>
                    ) : null}
                  </td>
                  <td>
                    <Link href={`/travel/passengers/${inv.passengerId?._id}`} className="font-semibold hover:underline">
                      {inv.passengerId?.fullName || "—"}
                    </Link>
                    <p className="text-xs font-mono text-[#64748B]">{inv.passengerId?.passportNumber}</p>
                  </td>
                  <td className="text-xs">
                    {inv.clientType === "agent" && inv.agentId ? inv.agentId.name : inv.clientType.replace("_", "-")}
                  </td>
                  <td className="gp-money">{moneyTk(inv.totalAmount)}</td>
                  <td className="gp-money text-emerald-700">{moneyTk(inv.paidAmount)}</td>
                  <td>
                    <span className={`gp-money ${inv.isOverdue ? "text-rose-600 font-extrabold" : inv.outstandingAmount > 0 ? "text-amber-700" : "text-[#64748B]"}`}>
                      {moneyTk(inv.outstandingAmount)}
                    </span>
                    {inv.dueDate ? (
                      <p className={`text-xs ${inv.isOverdue ? "text-rose-600 font-bold" : "text-[#64748B]"}`}>
                        Due: {fmtDate(inv.dueDate)} {inv.isOverdue ? "(OVERDUE)" : ""}
                      </p>
                    ) : null}
                  </td>
                  <td>
                    <TravelStatusBadge status={inv.approvalStatus || "approved"} />
                  </td>
                  <td><TravelStatusBadge status={inv.paymentStatus} /></td>
                  <td className="no-print">
                    <div className="flex items-center gap-1">
                      <Link href={`/travel/invoices/${inv._id}`} className="gp-btn gp-btn-ghost" title="A4 View / Print">
                        <Eye className="h-3.5 w-3.5" />
                      </Link>
                      <a href={`/api/travel/invoices/${inv._id}/pdf`} target="_blank" rel="noreferrer" className="gp-btn gp-btn-ghost" title="Download PDF">
                        <FileDown className="h-3.5 w-3.5" />
                      </a>
                      {canApprove && (inv.approvalStatus === "draft" || inv.approvalStatus === "pending_approval") ? (
                        <button
                          type="button"
                          className="gp-btn gp-btn-primary text-xs !bg-emerald-600 hover:!bg-emerald-700"
                          onClick={() => void quickApproveInvoice(inv)}
                          title="Approve & Post to Ledgers"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </button>
                      ) : null}
                      {inv.outstandingAmount > 0 && inv.approvalStatus !== "rejected" && inv.approvalStatus !== "cancelled" ? (
                        <button
                          type="button"
                          className="gp-btn gp-btn-primary text-xs"
                          onClick={() => setPayInv(inv)}
                        >
                          <CreditCard className="h-3.5 w-3.5" /> Pay
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Dynamic Invoice Creation Modal */}
      <Modal open={createOpen} title="Create Smart Dynamic Invoice" onClose={() => setCreateOpen(false)} wide scrollBody>
        <form onSubmit={submitInvoice} className="space-y-4">
          <div className="gp-form-grid">
            <Field label="Service Purpose *">
              <select
                className="gp-input font-bold"
                required
                value={purposeId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPurposeId(nextId);
                  const nextPurpose = purposes.find((p) => p._id === nextId);
                  setDetails(applyPurposeFieldDefaults(nextPurpose?.formFields || []));
                }}
              >
                {purposes.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
              </select>
            </Field>
            <Field label="Passenger *">
              <select
                className="gp-input"
                required
                value={passengerId}
                onChange={(e) => {
                  const p = passengers.find((x) => x._id === e.target.value);
                  setPassengerId(e.target.value);
                  if (p) {
                    const ct = (p.clientType as "direct" | "walk_in" | "agent") || "direct";
                    setClientType(ct);
                    setAgentId(ct === "agent" && p.agentId ? String(p.agentId._id || p.agentId) : "");
                  }
                }}
              >
                <option value="">-- Select Passenger --</option>
                {passengers.map((p) => <option key={p._id} value={p._id}>{p.fullName} ({p.passportNumber})</option>)}
              </select>
              {passengerId ? (
                <button
                  type="button"
                  disabled={importingPax}
                  onClick={() => void importFromPassengerServices()}
                  className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-[#0284C7] hover:underline cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  {importingPax ? "Importing services..." : "Import Unbilled Services from Passport / Pax"}
                </button>
              ) : null}
            </Field>
            <Field label="Client Mode">
              <select className="gp-input" value={clientType} onChange={(e) => setClientType(e.target.value as "direct" | "walk_in" | "agent")}>
                <option value="direct">Direct Client</option>
                <option value="walk_in">Walk-in Client</option>
                <option value="agent">Local / Foreign Agent</option>
              </select>
            </Field>
            {clientType === "agent" ? (
              <Field label="Select Agent *">
                <select className="gp-input" required value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                  <option value="">-- Select Agent --</option>
                  {agents.map((a) => <option key={a._id} value={a._id}>{a.name} ({a.agentCode})</option>)}
                </select>
              </Field>
            ) : <div />}
          </div>

          {/* Service-Driven Dynamic Fields */}
          {activePurpose ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">
                {activePurpose.name} Service Details
                {activePurpose.code === "umrah" ? " (Country field hidden per SRS)" : ""}
              </p>
              {activePurpose.code === "umrah" ? (
                <div className="gp-form-grid">
                  <Field label="Umrah Group">
                    <select className="gp-input" value={umrahGroupId} onChange={(e) => setUmrahGroupId(e.target.value)}>
                      <option value="">-- Optional Group --</option>
                      {umrahGroups.map((g) => <option key={g._id} value={g._id}>{g.groupName} ({g.groupCode})</option>)}
                    </select>
                  </Field>
                </div>
              ) : null}

              <DynamicPurposeFields
                fields={activePurpose.formFields || []}
                values={details}
                onChange={(key, value) => setDetails((prev) => ({ ...prev, [key]: value }))}
                purposeCode={activePurpose.code}
                idPrefix="invoice-purpose"
              />
            </div>
          ) : null}

          {serviceLines.length > 0 ? (
            <div className="rounded-xl border border-sky-200 bg-[#F0F9FF]/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">
                  Multi-Service Line Breakdown ({serviceLines.length})
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setServiceLines((prev) => [
                      ...prev,
                      {
                        key: `sl-${Date.now()}`,
                        serviceType: "other",
                        description: "",
                        quantity: "1",
                        unitPrice: "0",
                        discount: "0",
                        tax: "0",
                        serviceDate: new Date().toISOString().slice(0, 10),
                      },
                    ])
                  }
                  className="text-xs font-bold text-[#0284C7] hover:underline cursor-pointer"
                >
                  + Add Service Line
                </button>
              </div>
              <div className="space-y-1.5">
                {serviceLines.map((line) => (
                  <div key={line.key} className="grid gap-2 rounded-lg border border-[#E2E8F0] bg-white p-2 sm:grid-cols-6 items-end">
                    <Field label="Service" className="sm:col-span-2">
                      <input
                        className="gp-input text-xs"
                        value={line.description}
                        onChange={(e) =>
                          setServiceLines((prev) => prev.map((x) => (x.key === line.key ? { ...x, description: e.target.value } : x)))
                        }
                      />
                    </Field>
                    <Field label="Price (BDT)">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="gp-input text-xs font-bold"
                        value={line.unitPrice}
                        onChange={(e) => {
                          const next = serviceLines.map((x) => (x.key === line.key ? { ...x, unitPrice: e.target.value } : x));
                          setServiceLines(next);
                          setSubtotal(String(next.reduce((s, r) => s + Number(r.unitPrice || 0) * Number(r.quantity || 1), 0)));
                        }}
                      />
                    </Field>
                    <Field label="Discount">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="gp-input text-xs"
                        value={line.discount}
                        onChange={(e) => {
                          const next = serviceLines.map((x) => (x.key === line.key ? { ...x, discount: e.target.value } : x));
                          setServiceLines(next);
                          setDiscount(String(next.reduce((s, r) => s + Number(r.discount || 0), 0)));
                        }}
                      />
                    </Field>
                    <Field label="Tax">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="gp-input text-xs"
                        value={line.tax}
                        onChange={(e) => {
                          const next = serviceLines.map((x) => (x.key === line.key ? { ...x, tax: e.target.value } : x));
                          setServiceLines(next);
                          setTax(String(next.reduce((s, r) => s + Number(r.tax || 0), 0)));
                        }}
                      />
                    </Field>
                    <button
                      type="button"
                      onClick={() => {
                        const next = serviceLines.filter((x) => x.key !== line.key);
                        setServiceLines(next);
                        if (next.length) {
                          setSubtotal(String(next.reduce((s, r) => s + Number(r.unitPrice || 0) * Number(r.quantity || 1), 0)));
                        }
                      }}
                      className="gp-btn gp-btn-ghost text-xs text-rose-700"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="gp-form-grid">
            <Field label="Service Price / Subtotal (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input font-bold" value={subtotal} onChange={(e) => setSubtotal(e.target.value)} /></Field>
            <Field label="Discount (BDT)"><input type="number" min="0" step="0.01" className="gp-input" value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
            <Field label="Tax (BDT)"><input type="number" min="0" step="0.01" className="gp-input" value={tax} onChange={(e) => setTax(e.target.value)} /></Field>
            <Field label="Due Date (for overdue tracking)"><input type="date" className="gp-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Agent Commission</p>
            <p className="text-xs text-[#475569]">
              {clientType !== "agent"
                ? "Direct and walk-in clients have zero commission."
                : commissionPreview
                  ? `Calculated commission ${moneyTk(commissionPreview.amount)}${commissionPreview.rule ? ` · ${commissionPreview.rule.commissionType} ${commissionPreview.rule.commissionValue}` : ""}${commissionPreview.reason ? ` · ${commissionPreview.reason}` : ""}`
                  : "Select an agent to calculate commission from the saved rule."}
            </p>
            {clientType === "agent" ? (
              <div className="gp-form-grid">
                <Field label="Authorized override (BDT)"><input className="gp-input" type="number" min="0" step="0.01" value={commissionOverride} onChange={(e) => setCommissionOverride(e.target.value)} /></Field>
                <Field label="Override reason"><input className="gp-input" value={commissionOverrideReason} onChange={(e) => setCommissionOverrideReason(e.target.value)} placeholder="Required when overriding" /></Field>
              </div>
            ) : null}
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F0F9FF]/60 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <b className="text-xs uppercase text-[#0F172A]">Initial Payment & Optional Vendor Cost</b>
              <span className="gp-money text-sm text-[#0F172A]">Net Total: {moneyTk(totalNet)}</span>
            </div>
            <div className="gp-form-grid">
              <Field label="Paid Now (BDT)"><input type="number" min="0" step="0.01" max={totalNet} className="gp-input" value={initPayAmt} onChange={(e) => setInitPayAmt(e.target.value)} /></Field>
              <Field label="Payment Method">
                <select className="gp-input" value={initPayMethod} onChange={(e) => { setInitPayMethod(e.target.value as TravelPaymentMethod); setInitAccountId(""); }}>
                  {TRAVEL_PAYMENT_METHODS.map((value) => <option key={value} value={value}>{TRAVEL_PAYMENT_METHOD_LABELS[value]}</option>)}
                </select>
              </Field>
              <Field label="Paid By (Agent, optional)">
                <select className="gp-input" value={initPayerAgentId} onChange={(e) => setInitPayerAgentId(e.target.value)}>
                  <option value="">Default (billed client / passenger)</option>
                  {agents.map((a) => <option key={a._id} value={a._id}>{a.name} ({a.agentCode})</option>)}
                </select>
              </Field>
              {initPayMethod !== "cash" ? (
                <>
                  <Field label={`${TRAVEL_PAYMENT_METHOD_LABELS[initPayMethod]} Account *`}>
                    <select className="gp-input" required value={initAccountId} onChange={(e) => setInitAccountId(e.target.value)}>
                      <option value="">Select {TRAVEL_PAYMENT_METHOD_LABELS[initPayMethod]} account</option>
                      {createAccounts.banks.filter((bank) => bank.type === initPayMethod).map((bank) => (
                        <option key={bank.id} value={bank.id}>{bank.label}</option>
                      ))}
                    </select>
                    {createAccounts.loading ? <p className="text-xs text-slate-500">Loading payment accounts...</p> : null}
                    {createAccounts.error ? <p className="text-xs font-semibold text-rose-700">{createAccounts.error}</p> : null}
                    {!createAccounts.loading && !createAccounts.error && createAccounts.banks.filter((bank) => bank.type === initPayMethod).length === 0 ? (
                      <p className="text-xs font-semibold text-rose-700">
                        No active {TRAVEL_PAYMENT_METHOD_LABELS[initPayMethod]} accounts configured.{" "}
                        {createAccounts.canManage ? (
                          <Link href="/travel/finance#bank-accounts" className="underline">Manage Payment Accounts</Link>
                        ) : null}
                      </p>
                    ) : createAccounts.canManage ? (
                      <p className="text-xs text-slate-500">
                        Need another account?{" "}
                        <Link href="/travel/finance#bank-accounts" className="font-semibold text-[#0369A1] underline">Manage Payment Accounts</Link>
                      </p>
                    ) : null}
                  </Field>
                  <Field label="Transaction Ref *"><input className="gp-input" required value={transactionRef} onChange={(e) => setTransactionRef(e.target.value)} /></Field>
                </>
              ) : null}
            </div>
            <Field label="Notes"><input className="gp-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>

          <MultiVendorCostEditor
            title="Vendor Cost & Payment Management"
            addButtonLabel="+ Add Vendor"
            vendors={vendors}
            rows={vendorRows}
            onChange={setVendorRows}
            defaultServiceType={activePurpose?.code || "other"}
            netClientTotal={totalNet}
            agentCommission={commissionPreview?.amount || 0}
            enabled={createOpen}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-[#334155]">Workflow Action:</span>
              <select
                className="gp-input !min-h-[36px] !py-1 text-xs font-semibold"
                value={saveApprovalMode}
                onChange={(e) => setSaveApprovalMode(e.target.value as "approved" | "pending_approval" | "draft")}
              >
                <option value="draft">Save as Draft (No GL Posting Yet)</option>
                <option value="pending_approval">Submit for Admin Approval</option>
                {canApprove ? <option value="approved">Create &amp; Approve Immediately</option> : null}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
              <button type="submit" disabled={saving || (Number(initPayAmt || 0) > 0 && initPayMethod !== "cash" && !initAccountId)} className="gp-btn gp-btn-primary">
                {saving
                  ? "Saving..."
                  : saveApprovalMode === "draft"
                    ? "Save Draft Invoice"
                    : saveApprovalMode === "pending_approval"
                      ? "Submit for Approval"
                      : "Create & Approve"}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      <RecordPaymentModal
        open={Boolean(payInv)}
        invoice={payInv}
        canApplyDiscount={canApplyDiscount}
        agents={agents}
        onClose={() => setPayInv(null)}
        onCommitted={(message) => {
          setBanner({ tone: "success", message });
          void load();
        }}
        onPaid={(message) => {
          setPayInv(null);
          setBanner({ tone: "success", message });
          void load();
        }}
      />
    </div>
  );
}
