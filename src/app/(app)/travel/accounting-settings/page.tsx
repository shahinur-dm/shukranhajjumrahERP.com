"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Info, RefreshCw, Save, ShieldCheck } from "lucide-react";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { fmtDate } from "@/components/travel/TravelUI";

type RecognitionMode = "invoice_issue" | "completion";

type ServiceRow = {
  key: string;
  label: string;
  description: string;
  configuredMode: RecognitionMode;
  effectiveMode: RecognitionMode;
};

type PurposeRow = { code: string; name: string; isActive: boolean };

type PendingPolicy = {
  key: string;
  label: string;
  status: string;
  implemented: boolean;
  explanation: string;
};

type PolicyData = {
  recognition: {
    mode: RecognitionMode;
    services: Record<string, RecognitionMode>;
    approvedAt: string | null;
    approvedBy: string | null;
    approvedByName: string;
    approvalReference: string;
    note: string;
  };
  approval: {
    isApproved: boolean;
    approvedAt: string | null;
    approvedBy: string | null;
    approvedByName: string;
    approvalReference: string;
    note: string;
  };
  services: ServiceRow[];
  purposeCodes: Record<string, PurposeRow[]>;
  otherPolicies: PendingPolicy[];
  updatedAt?: string | null;
};

const MODE_LABELS: Record<RecognitionMode, string> = {
  invoice_issue: "On invoice issue",
  completion: "On service completion",
};

const OTHER_POLICY_STATUS_LABELS: Record<string, string> = {
  pending_policy_decision: "Pending policy decision",
  not_implemented: "Not implemented",
};

export default function AccountingSettingsPage() {
  const [data, setData] = useState<PolicyData | null>(null);
  const [services, setServices] = useState<Record<string, RecognitionMode>>({});
  const [note, setNote] = useState("");
  const [approvalReference, setApprovalReference] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const applyData = useCallback((payload: PolicyData) => {
    setData(payload);
    setServices({ ...payload.recognition.services });
    setNote(payload.recognition.note || "");
    setApprovalReference(payload.recognition.approvalReference || "");
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch("/api/travel/accounting/policies", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not load accounting policies.");
      applyData(json.data as PolicyData);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load accounting policies.");
    } finally {
      setLoading(false);
    }
  }, [applyData]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const requiresApproval = useMemo(() => {
    if (!data) return false;
    return data.services.some(
      (service) =>
        services[service.key] === "completion" &&
        (!data.approval.isApproved || service.effectiveMode !== "completion"),
    );
  }, [data, services]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    if (requiresApproval && !approvalReference.trim()) {
      setError("Enter the approval reference before activating completion recognition for a service.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/travel/accounting/policies", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recognition: {
            services,
            note,
            approvalReference,
          },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not save accounting policy.");
      applyData(json.data as PolicyData);
      setMessage("Accounting policy saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save accounting policy.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting Settings"
        title="Accounting Settings & Policy Management"
        subtitle="Approved revenue recognition policy per service, with read-only status of accounting policies that are not implemented yet."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/travel/finance" className="gp-btn gp-btn-ghost">
              <ArrowLeft className="h-4 w-4" /> Finance
            </Link>
            <Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost">Accounting Controls</Link>
            <Link href="/travel/accounting-controls#payment-accounts" className="gp-btn gp-btn-ghost">Payment Accounts</Link>
            <Link href="/travel/chart-of-accounts" className="gp-btn gp-btn-ghost">Chart of Accounts</Link>
            <Link href="/travel/reconciliation" className="gp-btn gp-btn-ghost">Reconciliation</Link>
            <Link href="/travel/opening-balances" className="gp-btn gp-btn-ghost">Opening Balances</Link>
          </div>
        }
      />

      {loadError ? <AlertBanner tone="error" message={loadError} /> : null}
      {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}
      {message ? <AlertBanner tone="success" message={message} onClose={() => setMessage("")} /> : null}
      {loading && !data ? <p className="text-sm text-slate-500">Loading accounting policies…</p> : null}

      {data ? (
        <div className="grid gap-4 xl:grid-cols-[1.35fr_0.65fr]">
          <div className="space-y-4">
            <section className="dash-panel space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-[#0F172A]">Revenue Recognition Policy</h2>
                  <p className="text-xs text-[#64748B]">
                    Set when each service&apos;s invoice revenue is recognized: immediately on invoice issue or on
                    authorized service completion.
                  </p>
                </div>
                <button
                  type="button"
                  className="gp-btn gp-btn-ghost text-xs"
                  disabled={loading || saving}
                  onClick={() => void load()}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-[11px] leading-relaxed text-sky-900">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Completion mode requires an approved policy and defers revenue until an authorized service-completion
                  confirmation. Invoice-issue mode recognizes revenue when the invoice is issued. The mode is resolved
                  from the invoice purpose when the invoice is created; existing invoices keep the mode recorded on them.
                  A service can only move from invoice issue to completion with an approval reference, and the change is
                  written to the travel audit log.
                </p>
              </div>

              <div
                className={`rounded-xl border p-3 text-xs ${
                  data.approval.isApproved
                    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                    : "border-amber-200 bg-amber-50 text-amber-900"
                }`}
              >
                <div className="flex items-center gap-2 font-bold">
                  <ShieldCheck className="h-4 w-4" />
                  {data.approval.isApproved
                    ? "Recognition policy approval on record"
                    : "No completion policy currently approved"}
                </div>
                {data.approval.isApproved ? (
                  <>
                    <p className="mt-1">
                      Latest approval: {fmtDate(data.approval.approvedAt)} by{" "}
                      {data.approval.approvedByName || data.approval.approvedBy || "—"}
                      {data.approval.approvalReference
                        ? ` · Approval reference: ${data.approval.approvalReference}`
                        : ""}
                    </p>
                    <p className="mt-1">
                      {data.services.some((service) => service.effectiveMode === "completion")
                        ? `Effective completion services: ${data.services
                            .filter((service) => service.effectiveMode === "completion")
                            .map((service) => service.label)
                            .join(", ")}.`
                        : "No service is currently effective in completion mode."}
                    </p>
                  </>
                ) : (
                  <p className="mt-1">
                    Without an approved policy every service is effectively invoice issue, even if completion was
                    previously selected.
                  </p>
                )}
                {data.approval.note ? <p className="mt-1">Policy note: {data.approval.note}</p> : null}
              </div>

              <form onSubmit={save} className="space-y-3">
                <div className="overflow-x-auto">
                  <table className="gp-table min-w-[940px]">
                    <thead>
                      <tr>
                        <th>Service</th>
                        <th>Invoice purposes mapped</th>
                        <th>Recognition mode</th>
                        <th>Effective (saved)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.services.map((service) => {
                        const selected = services[service.key] ?? "invoice_issue";
                        const purposes = data.purposeCodes[service.key] || [];
                        return (
                          <tr key={service.key}>
                            <td>
                              <div className="text-xs font-extrabold text-[#0F172A]">{service.label}</div>
                              <div className="text-[11px] text-[#64748B]">{service.description}</div>
                            </td>
                            <td>
                              {purposes.length === 0 ? (
                                <span className="text-[11px] text-slate-400">No matching purposes</span>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {purposes.map((purpose) => (
                                    <span
                                      key={purpose.code}
                                      title={purpose.name}
                                      className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-600"
                                    >
                                      {purpose.code}
                                      {purpose.isActive === false ? " (inactive)" : ""}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td>
                              <select
                                aria-label={`Recognition mode for ${service.label}`}
                                className="gp-input w-48 text-xs"
                                value={selected}
                                disabled={saving}
                                onChange={(e) =>
                                  setServices((prev) => ({
                                    ...prev,
                                    [service.key]: e.target.value as RecognitionMode,
                                  }))
                                }
                              >
                                <option value="invoice_issue">{MODE_LABELS.invoice_issue}</option>
                                <option value="completion">{MODE_LABELS.completion}</option>
                              </select>
                            </td>
                            <td>
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                  service.effectiveMode === "completion"
                                    ? "border-violet-200 bg-violet-50 text-violet-700"
                                    : "border-slate-200 bg-white text-slate-600"
                                }`}
                              >
                                {MODE_LABELS[service.effectiveMode]}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Approval reference">
                    <input
                      className="gp-input"
                      value={approvalReference}
                      disabled={saving}
                      onChange={(e) => setApprovalReference(e.target.value)}
                      placeholder="Board/management approval reference"
                    />
                    <span className="mt-1 block text-[10px] text-slate-500">
                      Required when activating completion for a service that is not already approved for completion.
                    </span>
                  </Field>
                  <Field label="Global policy note">
                    <textarea
                      className="gp-input min-h-[38px]"
                      rows={2}
                      value={note}
                      disabled={saving}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Optional note recorded with the recognition policy"
                    />
                  </Field>
                </div>

                <button type="submit" className="gp-btn gp-btn-primary" disabled={saving || loading}>
                  <Save className="h-4 w-4" /> {saving ? "Saving..." : "Save Policy"}
                </button>
              </form>
            </section>
          </div>

          <div className="space-y-4">
            <section className="dash-panel space-y-3 p-4">
              <div>
                <h2 className="text-sm font-extrabold text-[#0F172A]">Pending Policy Decisions</h2>
                <p className="text-xs text-[#64748B]">
                  These accounting policies are not active. They are shown for transparency only and have no controls
                  until business approval and implementation.
                </p>
              </div>
              {data.otherPolicies.map((policy) => (
                <div key={policy.key} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#0F172A]">{policy.label}</span>
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      {OTHER_POLICY_STATUS_LABELS[policy.status] || policy.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#64748B]">{policy.explanation}</p>
                </div>
              ))}
            </section>

            <section className="dash-panel space-y-2 p-4">
              <h2 className="text-sm font-extrabold text-[#0F172A]">Related Accounting Settings</h2>
              <p className="text-xs text-[#64748B]">
                Mapping, chart of accounts, reconciliation and opening balances remain managed on their dedicated pages.
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost text-xs">Accounting Controls</Link>
                <Link href="/travel/chart-of-accounts" className="gp-btn gp-btn-ghost text-xs">Chart of Accounts</Link>
                <Link href="/travel/reconciliation" className="gp-btn gp-btn-ghost text-xs">Reconciliation</Link>
                <Link href="/travel/opening-balances" className="gp-btn gp-btn-ghost text-xs">Opening Balances</Link>
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}
