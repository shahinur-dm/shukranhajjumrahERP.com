"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { Eye, FileCheck2, Pencil, Plus, Printer, Search, Users } from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import AgentDocumentFields, { type StagedAgentDocument } from "@/components/travel/AgentDocumentFields";
import { CommissionRulesEditor, type CommissionRuleForm } from "@/components/travel/CommissionRulesEditor";
import { moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";

type AgentRow = {
  _id: string;
  agentCode: string;
  name: string;
  agentType: "local" | "foreign";
  country: string;
  address?: string;
  phone: string;
  whatsapp?: string;
  email?: string;
  contactPerson?: string;
  status: string;
  openingBalance: number;
  openingBalanceType?: "agent_owes" | "advance_held" | null;
  openingBalanceDate?: string | null;
  openingBalanceRef?: string | null;
  notes?: string;
  totalPassengers: number;
  totalBilling: number;
  totalCollected: number;
  invoiceReceivable?: number;
  outstandingBalance: number;
  advanceBalance: number;
  unallocatedAdvance?: number;
  commissionPayable?: number | null;
  openingBalanceClass?: string;
  documentSummary?: {
    totalCount: number;
    hasPhoto: boolean;
    hasIdCard: boolean;
    hasPassport: boolean;
  };
};

type BuiltInSummary = {
  direct: { passengers: number; totalBilling: number; totalCollected: number };
  walk_in: { passengers: number; totalBilling: number; totalCollected: number };
};

const EMPTY_AGENT = {
  _id: "",
  name: "",
  agentType: "local",
  country: "Bangladesh",
  address: "",
  phone: "",
  whatsapp: "",
  email: "",
  contactPerson: "",
  status: "active",
  openingBalance: "0",
  openingBalanceType: "agent_owes",
  openingBalanceDate: "",
  openingBalanceRef: "",
  notes: "",
};

export default function TravelAgentsPage() {
  const locale = useLocale();
  const bn = locale === "bn";

  const [rows, setRows] = useState<AgentRow[]>([]);
  const [builtIn, setBuiltIn] = useState<BuiltInSummary>({
    direct: { passengers: 0, totalBilling: 0, totalCollected: 0 },
    walk_in: { passengers: 0, totalBilling: 0, totalCollected: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [agentType, setAgentType] = useState("");
  const [banner, setBanner] = useState<{ tone: "success" | "error"; message: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_AGENT);
  const [documents, setDocuments] = useState<StagedAgentDocument[]>([]);
  const [docError, setDocError] = useState("");
  const [saving, setSaving] = useState(false);
  const [commissionRules, setCommissionRules] = useState<CommissionRuleForm[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set("q", q.trim());
      if (agentType) qs.set("agentType", agentType);
      const res = await fetch(`/api/travel/agents?${qs}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Load failed");
      setRows(json.data || []);
      if (json.builtInClients) setBuiltIn(json.builtInClients);
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Error" });
    } finally {
      setLoading(false);
    }
  }, [q, agentType]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function saveAgent(e: FormEvent) {
    e.preventDefault();
    const isEdit = Boolean(form._id);
    if (!isEdit && documents.length === 0) {
      setDocError("Please upload at least one agent photo, ID card, or passport copy.");
      return;
    }
    setDocError("");
    setSaving(true);
    try {
      const payload = isEdit
        ? { ...form, openingBalance: Number(form.openingBalance || 0) }
        : { ...form, openingBalance: Number(form.openingBalance || 0), documents };
      const res = await fetch(isEdit ? `/api/travel/agents/${form._id}` : "/api/travel/agents", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.error === "identification_document_required" || json.error === "invalid_document") {
          setDocError(json.message || "Please upload at least one agent photo, ID card, or passport copy.");
        }
        throw new Error(json.message || json.error || "Save failed");
      }
      const agentId = String(json.data?._id || form._id || "");
      if (agentId) {
        const rulesRes = await fetch(`/api/travel/agents/${agentId}/commission-rules`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rules: commissionRules
              .filter((rule) => rule.commissionValue !== "")
              .map((rule) => ({ ...rule, commissionValue: Number(rule.commissionValue || 0) })),
          }),
        });
        const rulesJson = await rulesRes.json().catch(() => ({}));
        if (!rulesRes.ok) throw new Error(rulesJson.message || rulesJson.error || "Agent saved, but commission rules were not saved.");
      }
      setOpen(false);
      setDocuments([]);
      setDocError("");
      setBanner({ tone: "success", message: isEdit ? "Agent updated" : "Agent created" });
      await load();
    } catch (err) {
      setBanner({ tone: "error", message: err instanceof Error ? err.message : "Save error" });
    } finally {
      setSaving(false);
    }
  }

  const totalBilling = rows.reduce((s, r) => s + r.totalBilling, 0);
  const totalCollected = rows.reduce((s, r) => s + r.totalCollected, 0);
  const totalDue = rows.reduce((s, r) => s + r.outstandingBalance, 0);

  return (
    <div className="gp-desk">
      <TravelPrintLetterhead title="Agent & Client Ledger Directory" subtitle={`Agents: ${rows.length}`} />
      <div className="no-print">
        <PageHeader
          kicker={bn ? "শুকরান এয়ার ইন্টারন্যাশনাল · মডিউল ২" : "Shukran Air International · Module 2"}
          title={bn ? "এজেন্ট ও ক্লায়েন্ট ব্যবস্থাপনা" : "Agent & Client Management"}
          subtitle={
            bn
              ? "লোকাল ও ফরেন এজেন্ট, ডাইরেক্ট ও ওয়াক-ইন ক্লায়েন্ট, এবং এজেন্টভিত্তিক লেজার স্টেটমেন্ট।"
              : "Unlimited local & foreign agents, built-in direct/walk-in clients, and real-time agent ledgers."
          }
          stats={[
            { label: "Agents", value: rows.length },
            { label: "Total Due", value: moneyTk(totalDue) },
          ]}
          actions={
            <>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print List
              </button>
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                onClick={() => {
                  setForm(EMPTY_AGENT);
                  setDocuments([]);
                  setDocError("");
                  setCommissionRules([]);
                  setOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                Add Agent
              </button>
            </>
          }
        />
      </div>

      {banner ? <AlertBanner tone={banner.tone} message={banner.message} onClose={() => setBanner(null)} /> : null}

      <div className="gp-kpi-grid">
        <div className="gp-card p-3.5">
          <span className="text-xs font-bold uppercase text-[#64748B]">Agent Billing / Collected</span>
          <p className="gp-money mt-1 text-lg text-[#0F172A]">{moneyTk(totalBilling)}</p>
          <p className="text-xs text-emerald-700 font-semibold">Collected: {moneyTk(totalCollected)}</p>
        </div>
        <div className="gp-card p-3.5 border-l-4 border-l-rose-600">
          <span className="text-xs font-bold uppercase text-rose-700">Total Agent Outstanding</span>
          <p className="gp-money mt-1 text-lg text-rose-700">{moneyTk(totalDue)}</p>
          <p className="text-xs text-[#64748B]">{rows.length} registered agents</p>
        </div>
        <div className="gp-card p-3.5 bg-[#F0F9FF]/60">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-[#0284C7]">Direct Clients (Built-in)</span>
            <Users className="h-4 w-4 text-[#0284C7]" />
          </div>
          <p className="gp-money mt-1 text-lg text-[#0F172A]">{builtIn.direct.passengers} Pax</p>
          <p className="text-xs text-[#64748B]">
            Bill: {moneyTk(builtIn.direct.totalBilling)} · Paid: {moneyTk(builtIn.direct.totalCollected)}
          </p>
        </div>
        <div className="gp-card p-3.5 bg-[#F0F9FF]/60">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-[#0284C7]">Walk-in Clients (Built-in)</span>
            <Users className="h-4 w-4 text-[#0284C7]" />
          </div>
          <p className="gp-money mt-1 text-lg text-[#0F172A]">{builtIn.walk_in.passengers} Pax</p>
          <p className="text-xs text-[#64748B]">
            Bill: {moneyTk(builtIn.walk_in.totalBilling)} · Paid: {moneyTk(builtIn.walk_in.totalCollected)}
          </p>
        </div>
      </div>

      <div className="dash-panel grid gap-2 p-3 sm:grid-cols-3 no-print">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            className="gp-input gp-input-icon-left"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search agent name, code, phone, country..."
          />
        </div>
        <select className="gp-input" value={agentType} onChange={(e) => setAgentType(e.target.value)}>
          <option value="">All Agent Types</option>
          <option value="local">Local Agent</option>
          <option value="foreign">Foreign Agent</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={7} />
      ) : rows.length === 0 ? (
        <EmptyState title="No agents yet" message="Add your first local or foreign agent. Direct & Walk-in clients are already selectable on Passengers & Invoices." />
      ) : (
        <div className="gp-table-wrap">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>Type / Country</th>
                <th>Contact</th>
                <th>Pax</th>
                <th>Total Bill</th>
                <th>Collected</th>
                <th>Due / Advance</th>
                <th>Status</th>
                <th className="no-print">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r._id}>
                  <td>
                    <Link href={`/travel/agents/${r._id}`} className="font-bold text-[#0284C7] hover:underline">
                      {r.name}
                    </Link>
                    <p className="text-xs text-[#64748B] font-mono">{r.agentCode}</p>
                  </td>
                  <td className="capitalize">
                    <span className="font-semibold">{r.agentType}</span>
                    <p className="text-xs text-[#64748B]">{r.country}</p>
                  </td>
                  <td>
                    <span>{r.phone}</span>
                    {r.contactPerson ? <p className="text-xs text-[#64748B]">{r.contactPerson}</p> : null}
                  </td>
                  <td className="gp-money">{r.totalPassengers}</td>
                  <td className="gp-money">{moneyTk(r.totalBilling)}</td>
                  <td className="gp-money text-emerald-700">{moneyTk(r.totalCollected)}</td>
                  <td className="gp-money">
                    {r.outstandingBalance > 0 ? (
                      <span className="text-rose-700">Due {moneyTk(r.outstandingBalance)}</span>
                    ) : r.advanceBalance > 0 ? (
                      <span className="text-emerald-700">Adv {moneyTk(r.advanceBalance)}</span>
                    ) : (
                      <span className="text-[#64748B]">Settled</span>
                    )}
                  </td>
                  <td>
                    <TravelStatusBadge status={r.status} />
                    {r.documentSummary && r.documentSummary.totalCount > 0 ? (
                      <p className="mt-1 inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0284C7]">
                        <FileCheck2 className="h-3 w-3" />
                        {r.documentSummary.totalCount} ID Doc{r.documentSummary.totalCount > 1 ? "s" : ""}
                      </p>
                    ) : null}
                  </td>
                  <td className="no-print">
                    <div className="flex items-center gap-1">
                      <Link href={`/travel/agents/${r._id}`} className="gp-btn gp-btn-ghost" title="Statement">
                        <Eye className="h-3.5 w-3.5" />
                      </Link>
                      <button
                        type="button"
                        className="gp-btn gp-btn-ghost"
                        onClick={() => {
                          setCommissionRules([]);
                          void fetch(`/api/travel/agents/${r._id}/commission-rules`).then(async (res) => {
                            const json = await res.json().catch(() => ({}));
                            if (!res.ok) return;
                            setCommissionRules((json.data || []).map((rule: Record<string, unknown>) => ({
                              service: String(rule.service || "other"),
                              packageName: String(rule.packageName || ""),
                              commissionType: rule.commissionType === "fixed" ? "fixed" : "percentage",
                              commissionValue: String(rule.commissionValue ?? ""),
                              calculationBasis: (rule.calculationBasis as CommissionRuleForm["calculationBasis"]) || "net_selling",
                              effectiveDate: rule.effectiveDate ? String(rule.effectiveDate).slice(0, 10) : "",
                              active: rule.active !== false,
                              additive: Boolean(rule.additive),
                              notes: String(rule.notes || ""),
                            })));
                          });
                          setForm({
                            _id: r._id,
                            name: r.name,
                            agentType: r.agentType,
                            country: r.country || "",
                            address: r.address || "",
                            phone: r.phone || "",
                            whatsapp: r.whatsapp || "",
                            email: r.email || "",
                            contactPerson: r.contactPerson || "",
                            status: r.status || "active",
                            openingBalance: String(r.openingBalance || 0),
                            openingBalanceType: r.openingBalanceType || (r.openingBalance > 0 ? "legacy_agent_owes" : r.openingBalance < 0 ? "legacy_advance_held" : "none"),
                            openingBalanceDate: r.openingBalanceDate ? String(r.openingBalanceDate).slice(0, 10) : "",
                            openingBalanceRef: r.openingBalanceRef || "",
                            notes: r.notes || "",
                          });
                          setOpen(true);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={open}
        title={form._id ? "Edit Agent" : "Add Local / Foreign Agent"}
        onClose={() => {
          setOpen(false);
          setDocError("");
        }}
        wide
        scrollBody
      >
        <form onSubmit={saveAgent} className="gp-form-grid">
          <Field label="Agent Name *">
            <input className="gp-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Agent Type *">
            <select
              className="gp-input"
              value={form.agentType}
              onChange={(e) => setForm({ ...form, agentType: e.target.value, country: e.target.value === "local" ? "Bangladesh" : form.country })}
            >
              <option value="local">Local Agent</option>
              <option value="foreign">Foreign Agent</option>
            </select>
          </Field>
          <Field label="Country">
            <input className="gp-input" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
          </Field>
          <Field label="Phone *">
            <input className="gp-input" required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="WhatsApp">
            <input className="gp-input" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />
          </Field>
          <Field label="Email">
            <input type="email" className="gp-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Contact Person">
            <input className="gp-input" value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} />
          </Field>
          <Field label="Opening Balance (BDT)">
            <input type="number" min="0" step="0.01" disabled={Boolean(form._id)} className="gp-input" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} />
          </Field>
          {form._id ? (
            <div className="sm:col-span-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-xs">
              <p className="font-bold text-[#334155]">
                Opening Classification:{" "}
                {["agent_owes", "legacy_agent_owes"].includes(form.openingBalanceType)
                  ? "Agent Owes Us"
                  : ["advance_held", "legacy_advance_held"].includes(form.openingBalanceType)
                    ? "Agent Advance Held"
                    : "No opening balance"}
                {form.openingBalanceType.startsWith("legacy_") ? <span className="ml-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[0.62rem] font-bold text-amber-800">Legacy — not backfilled</span> : null}
              </p>
              <p className="mt-1 text-[#64748B]">
                Effective date: {form.openingBalanceDate || "Not recorded"} · Reference: {form.openingBalanceRef || "Not recorded"}.
                Opening balance must be changed through an authorized adjustment; this form keeps it disabled.
              </p>
            </div>
          ) : (
            <>
              <Field label="Opening Balance Direction">
                <select
                  className="gp-input"
                  required={Number(form.openingBalance || 0) > 0}
                  value={form.openingBalanceType}
                  disabled={Number(form.openingBalance || 0) <= 0}
                  onChange={(e) => setForm({ ...form, openingBalanceType: e.target.value })}
                >
                  <option value="agent_owes">Agent Owes Us (Receivable)</option>
                  <option value="advance_held">Agent Advance Held (Liability)</option>
                </select>
              </Field>
              <Field label="Opening Effective Date">
                <input type="date" required={Number(form.openingBalance || 0) > 0} className="gp-input" value={form.openingBalanceDate} disabled={Number(form.openingBalance || 0) <= 0} onChange={(e) => setForm({ ...form, openingBalanceDate: e.target.value })} />
              </Field>
              <Field label="Opening Reference">
                <input required={Number(form.openingBalance || 0) > 0} className="gp-input" value={form.openingBalanceRef} disabled={Number(form.openingBalance || 0) <= 0} onChange={(e) => setForm({ ...form, openingBalanceRef: e.target.value })} placeholder="e.g. AGT-OPEN-001 / approved schedule" />
              </Field>
              {Number(form.openingBalance || 0) > 0 ? (
                <p className="sm:col-span-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[0.7rem] text-amber-900">
                  Opening balances are recorded with explicit direction, effective date and reference. Accounts posting for opening balances is not enabled until the approved opening-balance account mapping is configured.
                </p>
              ) : null}
            </>
          )}
          <Field label="Address" className="sm:col-span-2">
            <input className="gp-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label="Status">
            <select className="gp-input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </Field>
          <Field label="Notes">
            <input className="gp-input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          <CommissionRulesEditor rules={commissionRules} onChange={setCommissionRules} />
          {!form._id ? (
            <AgentDocumentFields
              documents={documents}
              onChange={(next) => {
                setDocuments(next);
                if (next.length > 0) setDocError("");
              }}
              validationError={docError}
              onClearValidationError={() => setDocError("")}
            />
          ) : null}
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="gp-btn gp-btn-ghost"
              onClick={() => {
                setOpen(false);
                setDocuments([]);
                setDocError("");
              }}
            >
              Cancel
            </button>
            <button type="submit" disabled={saving} className="gp-btn gp-btn-primary">
              {saving ? "Saving..." : "Save Agent"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
