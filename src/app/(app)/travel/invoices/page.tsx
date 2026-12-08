"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { CreditCard, Eye, FileDown, Plus, Printer, Search } from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { PaymentAccountFields, usePaymentAccounts } from "@/components/travel/PaymentAccountFields";
import { fmtDate, moneyTk, newIdempotencyKey, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type PurposeOption = {
  _id: string;
  code: string;
  name: string;
  nameBn?: string;
  isActive: boolean;
  formFields: { key: string; label: string; type: string; required?: boolean }[];
};

type PaxOption = { _id: string; fullName: string; passportNumber: string; paxCode: string; clientType: string; agentId?: { _id: string } };
type AgentOption = { _id: string; name: string; agentCode: string };
type VendorOption = { _id: string; name: string; category: string };
type UmrahGroupOption = { _id: string; groupName: string; groupCode: string; packageName: string };

type InvoiceRow = {
  _id: string;
  invoiceNo: string;
  purposeCode: string;
  purposeName: string;
  passengerId?: { _id: string; fullName: string; passportNumber: string; paxCode: string };
  agentId?: { _id: string; name: string };
  clientType: string;
  serviceDetails: Record<string, unknown>;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: string;
  invoiceDate: string;
  dueDate?: string;
  isOverdue: boolean;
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
  const [initPayMethod, setInitPayMethod] = useState<"cash" | "bank">("cash");
  const [initAccountId, setInitAccountId] = useState("");
  const [transactionRef, setTransactionRef] = useState("");

  const [vendorId, setVendorId] = useState("");
  const [vendorCost, setVendorCost] = useState("");

  const [payInv, setPayInv] = useState<InvoiceRow | null>(null);
  const [payAmt, setPayAmt] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "bank">("cash");
  const [payAccountId, setPayAccountId] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payKey, setPayKey] = useState("");
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const createAccounts = usePaymentAccounts(createOpen);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "50" });
      if (q.trim()) qs.set("q", q.trim());
      if (purposeFilter) qs.set("purposeCode", purposeFilter);
      if (statusFilter) qs.set("paymentStatus", statusFilter);
      if (overdueOnly) qs.set("overdueOnly", "1");

      const [invRes, purRes, paxRes, agRes, vndRes, umrRes] = await Promise.all([
        fetch(`/api/travel/invoices?${qs}`),
        fetch("/api/travel/purposes?activeOnly=1"),
        fetch("/api/travel/passengers?limit=100"),
        fetch("/api/travel/agents"),
        fetch("/api/travel/vendors"),
        fetch("/api/travel/umrah/groups"),
      ]);
      if (invRes.ok) setRows((await invRes.json()).data || []);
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

  const activePurpose = useMemo(
    () => purposes.find((p) => p._id === purposeId) || null,
    [purposes, purposeId],
  );

  function openNewInvoice() {
    const first = purposes.find((p) => p.code === "air_ticket") || purposes[0];
    setPurposeId(first?._id || "");
    setPassengerId("");
    setClientType("direct");
    setAgentId("");
    setUmrahGroupId("");
    setDetails({});
    setSubtotal("");
    setDiscount("0");
    setTax("0");
    setDueDate("");
    setNotes("");
    setInitPayAmt("0");
    setInitPayMethod("cash");
    setInitAccountId("");
    setTransactionRef("");
    setVendorId("");
    setVendorCost("");
    setInvKey(newIdempotencyKey("inv"));
    setCreateOpen(true);
  }

  async function submitInvoice(e: FormEvent) {
    e.preventDefault();
    if (Number(initPayAmt || 0) > 0 && initPayMethod === "bank" && !initAccountId) {
      setBanner({ tone: "error", message: "Select an active bank account for bank payment." });
      return;
    }
    setSaving(true);
    try {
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
                  bankAccountId: initPayMethod === "bank" ? initAccountId : undefined,
                  transactionRef,
                }
              : undefined,
          vendorCostEntry:
            vendorId && Number(vendorCost || 0) > 0
              ? { vendorId, totalCost: Number(vendorCost) }
              : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Invoice creation failed");
      setCreateOpen(false);
      setBanner({ tone: "success", message: `Invoice ${json.data?.invoiceNo} created.` });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setSaving(false);
    }
  }

  async function submitPayment(e: FormEvent) {
    e.preventDefault();
    if (!payInv) return;
    if (payMethod === "bank" && !payAccountId) {
      setPayError("Select a bank account.");
      return;
    }
    setPaying(true);
    setPayError("");
    try {
      const res = await fetch(`/api/travel/invoices/${payInv._id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(payAmt),
          method: payMethod,
          bankAccountId: payMethod === "bank" ? payAccountId : undefined,
          transactionRef: payRef,
          idempotencyKey: payKey,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Payment failed");
      setPayInv(null);
      setBanner({ tone: "success", message: "Payment allocated cleanly." });
      await load();
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Payment could not be saved.");
    } finally {
      setPaying(false);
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
          kicker={bn ? "শুকরান হজ্ব ওমরাহ · মডিউল ৬" : "Shukran Hajj Umrah · Module 6"}
          title={bn ? "স্মার্ট ডাইনামিক ইনভয়েস" : "Smart Dynamic Invoice"}
          subtitle="Service-driven billing for Air Ticket, Umrah, Hajj, Visa, Hotel, Medical, BMET & custom purposes."
          actions={
            <>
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
                <th>Status</th>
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
                  <td><TravelStatusBadge status={inv.paymentStatus} /></td>
                  <td className="no-print">
                    <div className="flex items-center gap-1">
                      <Link href={`/travel/invoices/${inv._id}`} className="gp-btn gp-btn-ghost" title="A4 View / Print">
                        <Eye className="h-3.5 w-3.5" />
                      </Link>
                      <a href={`/api/travel/invoices/${inv._id}/pdf`} target="_blank" rel="noreferrer" className="gp-btn gp-btn-ghost" title="Download PDF">
                        <FileDown className="h-3.5 w-3.5" />
                      </a>
                      {inv.outstandingAmount > 0 ? (
                        <button
                          type="button"
                          className="gp-btn gp-btn-primary text-xs"
                          onClick={() => {
                            setPayInv(inv);
                            setPayAmt(String(inv.outstandingAmount));
                            setPayMethod("cash");
                            setPayAccountId("");
                            setPayRef("");
                            setPayError("");
                            setPayKey(newIdempotencyKey("pay"));
                          }}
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
                onChange={(e) => { setPurposeId(e.target.value); setDetails({}); }}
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
              <div className="gp-form-grid">
                {activePurpose.code === "umrah" ? (
                  <Field label="Umrah Group">
                    <select className="gp-input" value={umrahGroupId} onChange={(e) => setUmrahGroupId(e.target.value)}>
                      <option value="">-- Optional Group --</option>
                      {umrahGroups.map((g) => <option key={g._id} value={g._id}>{g.groupName} ({g.groupCode})</option>)}
                    </select>
                  </Field>
                ) : null}

                {(activePurpose.formFields || [])
                  .filter((f) => !(activePurpose.code === "umrah" && (f.key === "country" || f.key === "visaCountry")))
                  .map((f) => (
                    <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}`} className={f.type === "textarea" ? "sm:col-span-2" : ""}>
                      {f.type === "textarea" ? (
                        <textarea
                          rows={2}
                          required={f.required}
                          className="gp-input"
                          value={details[f.key] || ""}
                          onChange={(e) => setDetails({ ...details, [f.key]: e.target.value })}
                        />
                      ) : (
                        <input
                          type={f.type === "date" ? "date" : f.type === "number" ? "number" : "text"}
                          required={f.required}
                          className="gp-input"
                          value={details[f.key] || ""}
                          onChange={(e) => setDetails({ ...details, [f.key]: e.target.value })}
                        />
                      )}
                    </Field>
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

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F0F9FF]/60 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <b className="text-xs uppercase text-[#0F172A]">Initial Payment & Optional Vendor Cost</b>
              <span className="gp-money text-sm text-[#0F172A]">Net Total: {moneyTk(totalNet)}</span>
            </div>
            <div className="gp-form-grid">
              <Field label="Paid Now (BDT)"><input type="number" min="0" step="0.01" max={totalNet} className="gp-input" value={initPayAmt} onChange={(e) => setInitPayAmt(e.target.value)} /></Field>
              <Field label="Payment Method">
                <select className="gp-input" value={initPayMethod} onChange={(e) => { setInitPayMethod(e.target.value as "cash" | "bank"); setInitAccountId(""); }}>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                </select>
              </Field>
              {initPayMethod === "bank" ? (
                <>
                  <Field label="Bank Account *">
                    <select className="gp-input" required value={initAccountId} onChange={(e) => setInitAccountId(e.target.value)}>
                      <option value="">Select bank account</option>
                      {createAccounts.banks.map((bank) => (
                        <option key={bank.id} value={bank.id}>{bank.label}</option>
                      ))}
                    </select>
                    {createAccounts.loading ? <p className="text-xs text-slate-500">Loading bank accounts…</p> : null}
                    {createAccounts.error ? <p className="text-xs font-semibold text-rose-700">{createAccounts.error}</p> : null}
                    {!createAccounts.loading && !createAccounts.error && createAccounts.banks.length === 0 ? (
                      <p className="text-xs font-semibold text-rose-700">
                        No active bank accounts configured.{" "}
                        {createAccounts.canManage ? (
                          <Link href="/travel/finance#bank-accounts" className="underline">Manage Bank Accounts</Link>
                        ) : null}
                      </p>
                    ) : createAccounts.canManage ? (
                      <p className="text-xs text-slate-500">
                        Need another account?{" "}
                        <Link href="/travel/finance#bank-accounts" className="font-semibold text-[#0369A1] underline">Manage Bank Accounts</Link>
                      </p>
                    ) : null}
                  </Field>
                  <Field label="Transaction Ref *"><input className="gp-input" required value={transactionRef} onChange={(e) => setTransactionRef(e.target.value)} /></Field>
                </>
              ) : null}
              <Field label="Linked Vendor (Optional)">
                <select className="gp-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                  <option value="">-- No Vendor Cost --</option>
                  {vendors.map((v) => <option key={v._id} value={v._id}>{v.name} ({v.category})</option>)}
                </select>
              </Field>
              <Field label="Vendor Cost (BDT)">
                <input type="number" min="0" step="0.01" className="gp-input" value={vendorCost} onChange={(e) => setVendorCost(e.target.value)} placeholder="0" />
              </Field>
            </div>
            <Field label="Notes"><input className="gp-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" disabled={saving || (Number(initPayAmt || 0) > 0 && initPayMethod === "bank" && !initAccountId)} className="gp-btn gp-btn-primary">{saving ? "Creating..." : "Create Invoice"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(payInv)} title={payInv ? `Record Payment — ${payInv.invoiceNo}` : ""} onClose={() => !paying && setPayInv(null)} compact>
        {payInv ? (
          <form onSubmit={submitPayment} className="space-y-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm">
              <p className="font-bold text-[#0F172A]">{payInv.invoiceNo}</p>
              <p className="text-xs text-slate-600">
                {payInv.passengerId?.fullName || "Passenger"} · {payInv.agentId?.name || payInv.clientType}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Outstanding <b className="text-[#0F172A]">{moneyTk(payInv.outstandingAmount)}</b>
              </p>
            </div>
            <Field label="Amount (BDT) *">
              <input type="number" step="0.01" min="0.01" max={payInv.outstandingAmount} required className="gp-input" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} />
            </Field>
            <PaymentAccountFields
              enabled={Boolean(payInv)}
              method={payMethod}
              onMethodChange={setPayMethod}
              bankAccountId={payAccountId}
              onBankAccountId={setPayAccountId}
              transactionRef={payRef}
              onTransactionRef={setPayRef}
              amount={Number(payAmt) || 0}
              direction="in"
            />
            {payError ? <p className="text-xs font-semibold text-rose-700">{payError}</p> : null}
            <div className="flex justify-end gap-2">
              <button type="button" className="gp-btn gp-btn-ghost" disabled={paying} onClick={() => setPayInv(null)}>Cancel</button>
              <button type="submit" disabled={paying || (payMethod === "bank" && !payAccountId)} className="gp-btn gp-btn-primary">{paying ? "Saving..." : "Record Payment"}</button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
