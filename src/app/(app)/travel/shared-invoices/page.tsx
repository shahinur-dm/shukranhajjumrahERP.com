"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, ReceiptText, Trash2 } from "lucide-react";
import { AlertBanner, EmptyState, Field, PageHeader } from "@/components/ui";
import { DynamicPurposeFields } from "@/components/travel/DynamicPurposeFields";
import { fmtDate, moneyTk, newIdempotencyKey, TravelStatusBadge } from "@/components/travel/TravelUI";
import { applyPurposeFieldDefaults, type PurposeFieldDef } from "@/lib/travel/purpose-schema";

type PurposeOption = { _id: string; code: string; name: string; formFields: PurposeFieldDef[] };
type PaxOption = { _id: string; fullName: string; passportNumber: string; paxCode: string };
type AgentOption = { _id: string; name: string; agentCode: string };
type ShareRow = { key: string; passengerId: string; rate: string; discount: string; note: string };
type SharedInvoiceRow = {
  _id: string;
  invoiceNo: string;
  purposeName?: string;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: string;
  invoiceDate?: string;
  passengerShares?: Array<{ _id?: string; passengerId?: string; passengerName?: string; totalAmount?: number; paidAmount?: number; outstandingAmount?: number }>;
};

function num(value: unknown) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function rowKey() {
  return `share-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function SharedInvoicesPage() {
  const router = useRouter();
  const [purposes, setPurposes] = useState<PurposeOption[]>([]);
  const [passengers, setPassengers] = useState<PaxOption[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [rows, setRows] = useState<SharedInvoiceRow[]>([]);
  const [purposeId, setPurposeId] = useState("");
  const [clientType, setClientType] = useState<"direct" | "walk_in" | "agent">("direct");
  const [agentId, setAgentId] = useState("");
  const [details, setDetails] = useState<Record<string, string>>({});
  const [shares, setShares] = useState<ShareRow[]>([
    { key: rowKey(), passengerId: "", rate: "", discount: "0", note: "" },
    { key: rowKey(), passengerId: "", rate: "", discount: "0", note: "" },
  ]);
  const [notes, setNotes] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState("");
  const [banner, setBanner] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [purRes, paxRes, agRes, invRes] = await Promise.all([
        fetch("/api/travel/purposes?activeOnly=1", { cache: "no-store" }),
        fetch("/api/travel/passengers?limit=200", { cache: "no-store" }),
        fetch("/api/travel/agents", { cache: "no-store" }),
        fetch("/api/travel/invoices?limit=100", { cache: "no-store" }),
      ]);
      if (purRes.ok) {
        const list = ((await purRes.json()).data || []) as PurposeOption[];
        setPurposes(list);
        setPurposeId((current) => current || list.find((p) => p.code === "umrah")?._id || list[0]?._id || "");
      }
      if (paxRes.ok) setPassengers((await paxRes.json()).data || []);
      if (agRes.ok) setAgents((await agRes.json()).data || []);
      if (invRes.ok) {
        const list = ((await invRes.json()).data || []) as SharedInvoiceRow[];
        setRows(list.filter((row) => Array.isArray(row.passengerShares) && row.passengerShares.length > 0));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => { setIdempotencyKey(newIdempotencyKey("shared-inv")); }, 0);
    return () => clearTimeout(timer);
  }, []);

  const activePurpose = useMemo(
    () => purposes.find((p) => p._id === purposeId) || null,
    [purposes, purposeId],
  );

  const totals = useMemo(() => {
    const subtotal = shares.reduce((sum, share) => sum + num(share.rate), 0);
    const discount = shares.reduce((sum, share) => sum + num(share.discount), 0);
    return { subtotal, discount, total: Math.max(0, subtotal - discount) };
  }, [shares]);

  function updateShare(key: string, patch: Partial<ShareRow>) {
    setShares((prev) => prev.map((share) => (share.key === key ? { ...share, ...patch } : share)));
  }

  function addShare() {
    setShares((prev) => [...prev, { key: rowKey(), passengerId: "", rate: "", discount: "0", note: "" }]);
  }

  function removeShare(key: string) {
    setShares((prev) => (prev.length <= 1 ? prev : prev.filter((share) => share.key !== key)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBanner(null);
    if (!purposeId) { setError("Select a service purpose."); return; }
    if (shares.length < 2) { setError("A shared invoice needs at least two passengers."); return; }
    const active = shares.filter((share) => share.passengerId && num(share.rate) > 0);
    if (active.length !== shares.length) { setError("Select a passenger and a positive package rate for every row."); return; }
    const ids = active.map((share) => share.passengerId);
    if (new Set(ids).size !== ids.length) { setError("A passenger can appear only once in the same invoice."); return; }
    if (clientType === "agent" && !agentId) { setError("Select the billing agent."); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/travel/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purposeId,
          passengerId: active[0].passengerId,
          clientType,
          agentId: clientType === "agent" ? agentId : undefined,
          serviceDetails: details,
          dueDate: dueDate || undefined,
          notes,
          idempotencyKey: idempotencyKey || undefined,
          passengerShares: active.map((share) => ({
            passengerId: share.passengerId,
            packageRate: num(share.rate),
            items: [{ description: `${activePurpose?.name || "Travel service"} package`, quantity: 1, unitPrice: num(share.rate) }],
            discount: num(share.discount),
            note: share.note.trim(),
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not create the shared invoice.");
      router.push(`/travel/invoices/${json.data?._id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the shared invoice.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting"
        title="Shared Invoices"
        subtitle="One invoice for multiple passengers with passenger-wise rates, discounts, payments, refunds and outstanding balances."
        actions={
          <Link href="/travel/invoices" className="gp-btn gp-btn-ghost">
            <ArrowLeft className="h-4 w-4" /> All Invoices
          </Link>
        }
      />

      {banner ? <AlertBanner tone="success" message={banner} onClose={() => setBanner(null)} /> : null}

      <form onSubmit={submit} className="dash-panel space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Create Multi-Passenger Invoice</h2>
            <p className="text-xs text-[#64748B]">Parent totals always equal the sum of passenger shares.</p>
          </div>
          <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-extrabold text-sky-800">
            Net {moneyTk(totals.total)}
          </span>
        </div>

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
          <Field label="Client Mode">
            <select className="gp-input" value={clientType} onChange={(e) => setClientType(e.target.value as "direct" | "walk_in" | "agent")}>
              <option value="direct">Direct Client</option>
              <option value="walk_in">Walk-in Client</option>
              <option value="agent">Local / Foreign Agent</option>
            </select>
          </Field>
          {clientType === "agent" ? (
            <Field label="Billing Agent *">
              <select className="gp-input" required value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                <option value="">-- Select Agent --</option>
                {agents.map((agent) => <option key={agent._id} value={agent._id}>{agent.name} ({agent.agentCode})</option>)}
              </select>
            </Field>
          ) : null}
          <Field label="Due Date"><input type="date" className="gp-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
        </div>

        {activePurpose ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">{activePurpose.name} Service Details</p>
            <DynamicPurposeFields
              fields={activePurpose.formFields || []}
              values={details}
              onChange={(key, value) => setDetails((prev) => ({ ...prev, [key]: value }))}
              purposeCode={activePurpose.code}
              idPrefix="shared-invoice-purpose"
            />
          </div>
        ) : null}

        <div className="rounded-xl border border-[#E2E8F0] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Passengers &amp; Package Rates</h3>
            <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={addShare}>
              <Plus className="h-3.5 w-3.5" /> Add Passenger
            </button>
          </div>
          <div className="space-y-2">
            {shares.map((share, index) => (
              <div key={share.key} className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <Field label={`Passenger ${index + 1} *`}>
                    <select className="gp-input" required value={share.passengerId} onChange={(e) => updateShare(share.key, { passengerId: e.target.value })}>
                      <option value="">-- Select Passenger --</option>
                      {passengers.map((passenger) => <option key={passenger._id} value={passenger._id}>{passenger.fullName} ({passenger.passportNumber})</option>)}
                    </select>
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Package Rate (BDT) *">
                    <input type="number" min="0.01" step="0.01" required className="gp-input" value={share.rate} onChange={(e) => updateShare(share.key, { rate: e.target.value })} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Discount (BDT)">
                    <input type="number" min="0" step="0.01" className="gp-input" value={share.discount} onChange={(e) => updateShare(share.key, { discount: e.target.value })} />
                  </Field>
                </div>
                <div className="sm:col-span-3">
                  <Field label="Note">
                    <input className="gp-input" value={share.note} onChange={(e) => updateShare(share.key, { note: e.target.value })} placeholder="Optional passenger note" />
                  </Field>
                </div>
                <div className="flex items-end justify-end sm:col-span-1">
                  {shares.length > 1 ? (
                    <button type="button" className="gp-btn gp-btn-ghost px-2" title="Remove passenger" onClick={() => removeShare(share.key)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Invoice Notes"><input className="gp-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note for the consolidated invoice" /></Field>
          <div className="flex flex-wrap items-end justify-end gap-3 rounded-xl border border-[#E2E8F0] bg-[#F0F9FF]/60 p-3 text-xs">
            <span>Subtotal <b>{moneyTk(totals.subtotal)}</b></span>
            <span>Discount <b>{moneyTk(totals.discount)}</b></span>
            <span className="text-sm">Net Total <b>{moneyTk(totals.total)}</b></span>
          </div>
        </div>

        {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p> : null}

        <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
          <Link href="/travel/invoices" className="gp-btn gp-btn-ghost">Cancel</Link>
          <button type="submit" className="gp-btn gp-btn-primary" disabled={saving || loading || shares.length < 2}>
            <ReceiptText className="h-4 w-4" /> {saving ? "Creating..." : "Create Shared Invoice"}
          </button>
        </div>
      </form>

      <div className="dash-panel p-4">
        <h2 className="text-sm font-extrabold text-[#0F172A]">Shared Invoice Register</h2>
        <p className="mb-3 text-xs text-[#64748B]">Consolidated invoices with passenger-wise balances.</p>
        {loading ? (
          <p className="text-xs text-[#64748B]">Loading shared invoices...</p>
        ) : rows.length === 0 ? (
          <EmptyState title="No shared invoices yet" message="Create a multi-passenger invoice above." />
        ) : (
          <div className="overflow-x-auto">
            <table className="gp-table min-w-[900px]">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Purpose</th>
                  <th>Passengers</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">Paid</th>
                  <th className="text-right">Outstanding</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row._id}>
                    <td className="font-mono font-bold">{row.invoiceNo}</td>
                    <td>{row.purposeName || "—"}</td>
                    <td>
                      {(row.passengerShares || []).map((share) => share.passengerName || "Passenger").join(", ")}
                    </td>
                    <td className="gp-money text-right">{moneyTk(row.totalAmount)}</td>
                    <td className="gp-money text-right">{moneyTk(row.paidAmount)}</td>
                    <td className="gp-money text-right font-bold">{moneyTk(row.outstandingAmount)}</td>
                    <td><TravelStatusBadge status={row.paymentStatus} /></td>
                    <td>{row.invoiceDate ? fmtDate(row.invoiceDate) : "—"}</td>
                    <td className="text-right">
                      <Link href={`/travel/invoices/${row._id}`} className="gp-btn gp-btn-ghost text-xs">Open</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
