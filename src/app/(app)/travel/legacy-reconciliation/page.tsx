"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, RefreshCw, Send, ShieldCheck, XCircle } from "lucide-react";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";

type Issue = {
  issueKey: string; issueType: string; title: string; amount: number; recordCount: number; discrepancy: string;
  originalRecords: Array<Record<string, unknown>>;
  proposedTreatments: Array<{ code: string; label: string; description: string; requires: string[] }>;
  status: string; selectedTreatment: string; approvalReference: string; notes: string; evidenceReference: string;
  submittedBy: string | null; submittedAt: string | null; approvedBy: string | null; approvedAt: string | null;
  rejectedBy: string | null; rejectedAt: string | null; rejectionReason: string; actionJournalKeys: string[];
  actionSummary: Record<string, unknown>;
  approvalHistory: Array<{ action?: string; byName?: string; at?: string; reference?: string; note?: string; treatment?: string }>;
};

function todayDhaka() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export default function LegacyReconciliationPage() {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [selectedKey, setSelectedKey] = useState("");
  const [treatments, setTreatments] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [classifications, setClassifications] = useState<Record<string, string>>({});
  const [approvalRefs, setApprovalRefs] = useState<Record<string, string>>({});
  const [effectiveDates, setEffectiveDates] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/travel/legacy-reconciliation", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) {
      setError(json.message || json.error || "Could not load legacy reconciliation.");
      return;
    }
    setIssues(json.data || []);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const selected = useMemo(() => issues.find((issue) => issue.issueKey === selectedKey) || null, [issues, selectedKey]);
  const openIssues = issues.filter((issue) => ["open", "pending_approval", "rejected"].includes(issue.status));
  const pendingCount = issues.filter((issue) => issue.status === "pending_approval").length;
  const totalPendingAmount = openIssues.reduce((sum, issue) => sum + Number(issue.amount || 0), 0);

  function selectIssue(issue: Issue) {
    setSelectedKey(issue.issueKey);
    setTreatments((current) => ({ ...current, [issue.issueKey]: current[issue.issueKey] || issue.selectedTreatment || issue.proposedTreatments[0]?.code || "" }));
    setNotes((current) => ({ ...current, [issue.issueKey]: current[issue.issueKey] || issue.notes || "" }));
    setEvidence((current) => ({ ...current, [issue.issueKey]: current[issue.issueKey] || issue.evidenceReference || "" }));
    setApprovalRefs((current) => ({ ...current, [issue.issueKey]: current[issue.issueKey] || issue.approvalReference || "" }));
    setEffectiveDates((current) => ({ ...current, [issue.issueKey]: current[issue.issueKey] || todayDhaka() }));
    if (issue.issueKey === "agent-openings") {
      setClassifications((current) => {
        const next = { ...current };
        for (const record of issue.originalRecords) {
          const agentId = String(record.agentId || "");
          if (!next[agentId]) next[agentId] = String(record.openingBalanceType || current[agentId] || "agent_owes");
        }
        return next;
      });
    }
    setError(""); setMessage("");
  }

  async function submitIssue(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const treatment = treatments[selected.issueKey] || selected.proposedTreatments[0]?.code || "";
    setBusy("submit");
    setError(""); setMessage("");
    try {
      const res = await fetch("/api/travel/legacy-reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issueKey: selected.issueKey,
          treatment,
          notes: notes[selected.issueKey] || "",
          evidenceReference: evidence[selected.issueKey] || "",
          effectiveDate: effectiveDates[selected.issueKey] || undefined,
          ...(selected.issueKey === "agent-openings" ? {
            agentClassifications: selected.originalRecords.map((record) => ({ agentId: String(record.agentId || ""), type: classifications[String(record.agentId || "")] || treatment })),
          } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not submit legacy correction.");
      setMessage("Legacy correction submitted for independent approval.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit legacy correction.");
    } finally {
      setBusy("");
    }
  }

  async function approveIssue(issue: Issue) {
    const reference = approvalRefs[issue.issueKey] || "";
    if (!reference.trim()) {
      setError("Enter an approval reference before applying the correction.");
      return;
    }
    setBusy(`approve:${issue.issueKey}`);
    setError(""); setMessage("");
    try {
      const res = await fetch(`/api/travel/legacy-reconciliation/${encodeURIComponent(issue.issueKey)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalReference: reference, effectiveDate: effectiveDates[issue.issueKey] || undefined, note: "Approved through Legacy Reconciliation Center." }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not approve legacy correction.");
      setMessage("Legacy correction approved and applied. Original records and journals remain auditable.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve legacy correction.");
    } finally {
      setBusy("");
    }
  }

  async function rejectIssue(issue: Issue) {
    const reason = window.prompt(`Reason for rejecting ${issue.issueKey}?`, "Insufficient supporting evidence");
    if (!reason) return;
    setBusy(`reject:${issue.issueKey}`);
    setError(""); setMessage("");
    try {
      const res = await fetch(`/api/travel/legacy-reconciliation/${encodeURIComponent(issue.issueKey)}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not reject legacy correction.");
      setMessage("Legacy correction rejected and returned for evidence.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject legacy correction.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting"
        title="Legacy Reconciliation Center"
        subtitle="Approval-based remediation of legacy agent openings, historical discounts, orphan entries and unlinked medical fees. No arbitrary balancing entry is permitted."
        actions={<Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost"><ArrowLeft className="h-4 w-4" /> Controls</Link>}
      />
      {error ? <AlertBanner tone="error" message={error} /> : null}
      {message ? <AlertBanner tone="success" message={message} /> : null}

      <section className="dash-panel mb-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Current Legacy Issue Register</h2>
            <p className="text-xs text-[#64748B]">Amounts and records are recalculated from the current staging/production data at load time; historical report figures are not hard-coded.</p>
          </div>
          <button type="button" className="gp-btn gp-btn-ghost text-xs" disabled={Boolean(busy)} onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-3"><div className="text-[10px] font-bold uppercase text-slate-500">Issues</div><div className="text-xl font-extrabold">{issues.length}</div></div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3"><div className="text-[10px] font-bold uppercase text-amber-700">Pending approval</div><div className="text-xl font-extrabold">{pendingCount}</div></div>
          <div className="rounded-lg border border-slate-200 bg-white p-3"><div className="text-[10px] font-bold uppercase text-slate-500">Unresolved amount</div><div className="gp-money text-xl font-extrabold">{moneyTk(totalPendingAmount)}</div></div>
          <div className="rounded-lg border border-slate-200 bg-white p-3"><div className="text-[10px] font-bold uppercase text-slate-500">Resolved</div><div className="text-xl font-extrabold">{issues.filter((issue) => ["resolved", "approved"].includes(issue.status)).length}</div></div>
        </div>
        <div className="mt-3 space-y-2">
          {issues.map((issue) => (
            <button key={issue.issueKey} type="button" onClick={() => selectIssue(issue)} className={`w-full rounded-lg border p-3 text-left transition ${selectedKey === issue.issueKey ? "border-sky-400 bg-sky-50" : "border-slate-200 bg-white hover:border-slate-300"}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-[#0F172A]">{issue.title}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${issue.status === "resolved" || issue.status === "approved" ? "bg-emerald-100 text-emerald-700" : issue.status === "pending_approval" ? "bg-amber-100 text-amber-700" : issue.status === "rejected" ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"}`}>{issue.status.replace(/_/g, " ")}</span>
              </div>
              <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-500"><span>{issue.recordCount} record(s)</span><span className="gp-money font-semibold">{moneyTk(issue.amount)}</span><span>{issue.issueKey}</span></div>
            </button>
          ))}
          {issues.length === 0 ? <p className="text-xs text-slate-500">No legacy issues currently detected.</p> : null}
        </div>
      </section>

      {selected ? (
        <section className="dash-panel space-y-4 p-4">
          <div className="flex flex-wrap justify-between gap-2">
            <div><h2 className="text-base font-extrabold text-[#0F172A]">{selected.title}</h2><p className="mt-1 max-w-4xl text-xs text-[#64748B]">{selected.discrepancy}</p></div>
            <span className="text-xs font-semibold text-slate-500">{selected.issueKey}</span>
          </div>

          {selected.status === "pending_approval" ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900"><ShieldCheck className="h-4 w-4" /> Pending independent approval</div>
              <p className="mt-1 text-[11px] text-amber-800">Treatment: {selected.selectedTreatment} · Submitted {selected.submittedAt ? fmtDate(selected.submittedAt) : "—"} by {selected.submittedBy || "—"}. A different authorized user must enter an approval reference and apply this correction.</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <Field label="Approval Reference *"><input className="gp-input" value={approvalRefs[selected.issueKey] || ""} onChange={(e) => setApprovalRefs((current) => ({ ...current, [selected.issueKey]: e.target.value }))} /></Field>
                <Field label="Effective Date"><input type="date" className="gp-input" value={effectiveDates[selected.issueKey] || todayDhaka()} onChange={(e) => setEffectiveDates((current) => ({ ...current, [selected.issueKey]: e.target.value }))} /></Field>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="gp-btn gp-btn-primary" disabled={Boolean(busy)} onClick={() => void approveIssue(selected)}><CheckCircle2 className="h-4 w-4" /> {busy === `approve:${selected.issueKey}` ? "Applying..." : "Approve & Apply"}</button>
                <button type="button" className="gp-btn gp-btn-ghost" disabled={Boolean(busy)} onClick={() => void rejectIssue(selected)}><XCircle className="h-4 w-4" /> Reject</button>
              </div>
            </div>
          ) : ["open", "rejected"].includes(selected.status) ? (
            <form onSubmit={submitIssue} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <Field label="Proposed Treatment">
                <select className="gp-input" value={treatments[selected.issueKey] || selected.proposedTreatments[0]?.code || ""} onChange={(e) => setTreatments((current) => ({ ...current, [selected.issueKey]: e.target.value }))}>
                  {selected.proposedTreatments.map((treatment) => <option key={treatment.code} value={treatment.code}>{treatment.label}</option>)}
                </select>
              </Field>
              <p className="text-xs text-slate-600">{selected.proposedTreatments.find((row) => row.code === (treatments[selected.issueKey] || selected.proposedTreatments[0]?.code))?.description}</p>
              {selected.issueKey === "agent-openings" ? (
                <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                  <table className="gp-table min-w-[600px]">
                    <thead><tr><th>Agent</th><th>Code</th><th className="text-right">Opening</th><th>Classification</th></tr></thead>
                    <tbody>
                      {selected.originalRecords.map((record) => {
                        const agentId = String(record.agentId || "");
                        return (
                          <tr key={agentId}>
                            <td>{String(record.name || "")}</td><td className="font-mono text-xs">{String(record.agentCode || "")}</td>
                            <td className="gp-money text-right">{moneyTk(Number(record.openingBalance || 0))}</td>
                            <td><select className="gp-input" value={classifications[agentId] || "agent_owes"} onChange={(e) => setClassifications((current) => ({ ...current, [agentId]: e.target.value }))}><option value="agent_owes">Agent owes (receivable)</option><option value="advance_held">Advance held (liability)</option></select></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="Evidence / Supporting Reference *"><input required className="gp-input" value={evidence[selected.issueKey] || ""} onChange={(e) => setEvidence((current) => ({ ...current, [selected.issueKey]: e.target.value }))} placeholder="Signed approval, statement, source reference" /></Field>
                <Field label="Notes"><input className="gp-input" value={notes[selected.issueKey] || ""} onChange={(e) => setNotes((current) => ({ ...current, [selected.issueKey]: e.target.value }))} /></Field>
              </div>
              {selected.rejectionReason ? <p className="text-xs font-semibold text-rose-700">Previously rejected: {selected.rejectionReason}</p> : null}
              <button type="submit" className="gp-btn gp-btn-primary" disabled={Boolean(busy)}><Send className="h-4 w-4" /> {busy === "submit" ? "Submitting..." : "Submit for Independent Approval"}</button>
            </form>
          ) : null}

          <details className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
            <summary className="cursor-pointer font-bold text-slate-700">Original records ({selected.originalRecords.length}) and audit history</summary>
            <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-3 text-[10px] leading-relaxed text-slate-100">{JSON.stringify(selected.originalRecords, null, 2)}</pre>
            {selected.approvalHistory?.length ? <div className="mt-3 space-y-1">{selected.approvalHistory.map((row, index) => <div key={index} className="text-slate-600">{row.action} · {row.byName || ""} · {row.at ? fmtDate(row.at) : ""} {row.reference ? `· ${row.reference}` : ""} {row.treatment ? `· ${row.treatment}` : ""} {row.note ? `· ${row.note}` : ""}</div>)}</div> : null}
            {selected.actionJournalKeys?.length ? <div className="mt-2"><b>Journal keys:</b> {selected.actionJournalKeys.join(", ")}</div> : null}
          </details>
        </section>
      ) : <p className="text-sm text-slate-500">Select a legacy issue to review its original records and proposed treatment.</p>}
    </div>
  );
}
