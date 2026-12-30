"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, FilePlus2, RefreshCw, Save, Send, XCircle } from "lucide-react";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";

type Account = { _id: string; code: string; name: string; type: string; openingBalance: number; openingBalanceDate?: string | null; isActive?: boolean };
type Line = { accountId: string; accountCode: string; accountName: string; accountType: string; debit: number; credit: number; memo?: string; evidenceReference?: string };
type Batch = {
  _id: string;
  batchNo: string;
  name: string;
  asOfDate: string;
  status: string;
  version: number;
  totalDebit: number;
  totalCredit: number;
  difference: number;
  lines: Line[];
  evidenceReference?: string;
  notes?: string;
  submittedBy?: string;
  submittedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  approvalReference?: string;
  rejectionReason?: string;
  approvalHistory?: Array<{ action?: string; byName?: string; at?: string; reference?: string; note?: string }>;
};

export default function OpeningBalancesPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [name, setName] = useState(`Opening Balance ${new Date().getFullYear()}`);
  const [asOfDate, setAsOfDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [approvalReference, setApprovalReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [addAccountId, setAddAccountId] = useState("");

  const selected = useMemo(() => batches.find((batch) => batch._id === selectedId) || null, [batches, selectedId]);
  const editable = selected ? ["draft", "rejected"].includes(selected.status) : false;
  const totals = useMemo(() => ({
    debit: lines.reduce((sum, line) => sum + Number(line.debit || 0), 0),
    credit: lines.reduce((sum, line) => sum + Number(line.credit || 0), 0),
  }), [lines]);
  const currentOpeningBalances = useMemo(() => ({
    debit: accounts.filter((account) => Number(account.openingBalance || 0) > 0).reduce((sum, account) => sum + Number(account.openingBalance || 0), 0),
    credit: accounts.filter((account) => Number(account.openingBalance || 0) < 0).reduce((sum, account) => sum + Math.abs(Number(account.openingBalance || 0)), 0),
  }), [accounts]);

  const load = useCallback(async () => {
    const res = await fetch("/api/travel/opening-balances", { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) {
      setError(json.message || json.error || "Failed to load opening balances.");
      return;
    }
    setAccounts(json.currentAccounts || []);
    setBatches(json.data || []);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function chooseBatch(batch: Batch) {
    setSelectedId(batch._id);
    setLines((batch.lines || []).map((line) => ({ ...line, debit: Number(line.debit || 0), credit: Number(line.credit || 0) })));
    setName(batch.name);
    setAsOfDate(String(batch.asOfDate || "").slice(0, 10));
    setNotes(batch.notes || "");
    setEvidenceReference(batch.evidenceReference || "");
    setApprovalReference(batch.approvalReference || "");
    setMessage("");
    setError("");
  }

  function updateLine(index: number, field: "debit" | "credit", value: string) {
    const amount = Math.max(0, Number(value || 0));
    setLines((current) => current.map((line, i) => i === index ? { ...line, [field]: amount } : line));
  }

  function addAccountLine() {
    const account = accounts.find((row) => row._id === addAccountId);
    if (!account) return;
    if (lines.some((line) => line.accountId === account._id)) {
      setError("That ledger account is already in this opening batch.");
      return;
    }
    setLines((current) => [...current, {
      accountId: account._id,
      accountCode: account.code,
      accountName: account.name,
      accountType: account.type,
      debit: 0,
      credit: 0,
      memo: "",
    }]);
    setAddAccountId("");
    setError("");
  }

  async function refreshSelected(batchId: string) {
    const res = await fetch("/api/travel/opening-balances", { cache: "no-store" });
    const json = await res.json();
    if (res.ok) {
      setBatches(json.data || []);
      setAccounts(json.currentAccounts || []);
      const next = (json.data || []).find((row: Batch) => row._id === batchId);
      if (next) chooseBatch(next);
    }
  }

  async function createDraft() {
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/travel/opening-balances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, asOfDate, notes, evidenceReference, idempotencyKey: `opening-ui-${Date.now()}` }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not create opening balance draft.");
      await load();
      chooseBatch(json.data);
      setMessage(`Draft ${json.data.batchNo} created from current ledger openings. Add balanced debit/credit lines, save, submit, then obtain approval from a different authorized user.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create opening balance draft.");
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    if (!selected) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch(`/api/travel/opening-balances/${selected._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, asOfDate, lines, notes, evidenceReference }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not save opening balance draft.");
      await refreshSelected(selected._id);
      setMessage("Opening balance draft saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save opening balance draft.");
    } finally {
      setBusy(false);
    }
  }

  async function submitBatch() {
    if (!selected) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await saveDraft();
      const res = await fetch(`/api/travel/opening-balances/${selected._id}/submit`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not submit opening balance batch.");
      await refreshSelected(selected._id);
      setMessage("Opening balance batch submitted for independent approval.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit opening balance batch.");
    } finally {
      setBusy(false);
    }
  }

  async function approveBatch(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch(`/api/travel/opening-balances/${selected._id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalReference, note: "Approved from opening balance management screen." }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not approve opening balance batch.");
      await refreshSelected(selected._id);
      setMessage("Opening balance batch approved and applied to the general ledger. Reports now use the approved openings.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve opening balance batch.");
    } finally {
      setBusy(false);
    }
  }

  async function rejectBatch() {
    if (!selected) return;
    const reason = window.prompt("Reason for rejecting this opening balance batch?", "Rejected pending supporting evidence");
    if (!reason) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch(`/api/travel/opening-balances/${selected._id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not reject opening balance batch.");
      await refreshSelected(selected._id);
      setMessage("Opening balance batch rejected and returned for correction.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject opening balance batch.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting"
        title="Opening Balance Management"
        subtitle="Verified account-wise opening balances with independent approval, supporting references and full audit history."
        actions={<Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost"><ArrowLeft className="h-4 w-4" /> Controls</Link>}
      />
      {error ? <AlertBanner tone="error" message={error} /> : null}
      {message ? <AlertBanner tone="success" message={message} /> : null}

      <section className="dash-panel mb-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Current Ledger Opening Position</h2>
            <p className="text-xs text-[#64748B]">Only approved opening batches update these values. Unbalanced legacy openings are shown, not concealed.</p>
          </div>
          <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" /> Refresh</button>
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-xs">
          <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Debit openings <b className="ml-1 gp-money">{moneyTk(currentOpeningBalances.debit)}</b></span>
          <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Credit openings <b className="ml-1 gp-money">{moneyTk(currentOpeningBalances.credit)}</b></span>
          <span className={`rounded-lg border px-3 py-2 font-semibold ${Math.abs(currentOpeningBalances.debit - currentOpeningBalances.credit) <= 0.01 ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
            {Math.abs(currentOpeningBalances.debit - currentOpeningBalances.credit) <= 0.01 ? "Opening position is balanced" : `Opening difference ${moneyTk(currentOpeningBalances.debit - currentOpeningBalances.credit)} — approve a balanced batch before treating statements as final`}
          </span>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="gp-table min-w-[700px]">
            <thead><tr><th>Code</th><th>Account</th><th>Type</th><th className="text-right">Opening Balance</th><th>As Of</th></tr></thead>
            <tbody>
              {accounts.filter((account) => Math.abs(Number(account.openingBalance || 0)) > 0.005).map((account) => (
                <tr key={account._id}>
                  <td className="font-mono font-bold">{account.code}</td>
                  <td>{account.name}</td>
                  <td className="capitalize">{account.type}</td>
                  <td className="gp-money text-right">{moneyTk(account.openingBalance)}</td>
                  <td>{account.openingBalanceDate ? fmtDate(account.openingBalanceDate) : "—"}</td>
                </tr>
              ))}
              {accounts.filter((account) => Math.abs(Number(account.openingBalance || 0)) > 0.005).length === 0 ? <tr><td colSpan={5} className="text-center text-xs text-slate-500">No opening balances have been entered.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        <section className="dash-panel space-y-3 p-4">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Opening Balance Batches</h2>
            <p className="text-xs text-[#64748B]">Approve only after debit equals credit and every account is supported by evidence.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Batch Name"><input className="gp-input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="As Of Date"><input type="date" className="gp-input" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} /></Field>
            <Field label="Evidence / Supporting Reference"><input className="gp-input" value={evidenceReference} onChange={(e) => setEvidenceReference(e.target.value)} placeholder="Board approval, trial balance, signed sheet" /></Field>
            <Field label="Notes"><input className="gp-input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>
          <button type="button" className="gp-btn gp-btn-primary" disabled={busy} onClick={() => void createDraft()}><FilePlus2 className="h-4 w-4" /> New Draft From Current Openings</button>
          <div className="space-y-2">
            {batches.length === 0 ? <p className="text-xs text-slate-500">No opening balance batches yet.</p> : batches.map((batch) => (
              <button key={batch._id} type="button" onClick={() => chooseBatch(batch)} className={`w-full rounded-lg border p-3 text-left transition ${selectedId === batch._id ? "border-sky-400 bg-sky-50" : "border-slate-200 bg-white hover:border-slate-300"}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-[#0F172A]">{batch.batchNo} · {batch.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${batch.status === "approved" ? "bg-emerald-100 text-emerald-700" : batch.status === "pending_approval" ? "bg-amber-100 text-amber-700" : batch.status === "rejected" ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"}`}>{batch.status.replace(/_/g, " ")}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500">
                  <span>{fmtDate(batch.asOfDate)}</span><span>v{batch.version}</span>
                  <span>Dr {moneyTk(batch.totalDebit)}</span><span>Cr {moneyTk(batch.totalCredit)}</span>
                  <span className={Math.abs(Number(batch.difference || 0)) <= 0.01 ? "text-emerald-700" : "text-amber-700"}>Diff {moneyTk(batch.difference)}</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        <section className="dash-panel space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-[#0F172A]">{selected ? `${selected.batchNo} · ${selected.status.replace(/_/g, " ")}` : "Select a Batch"}</h2>
              <p className="text-xs text-[#64748B]">Only approved batches affect statements. Draft edits are audited.</p>
            </div>
            {selected?.status === "approved" ? <span className="flex items-center gap-1 text-xs font-bold text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Approved</span> : null}
          </div>

          {!selected ? <p className="text-xs text-slate-500">Choose a batch on the left, or create a new draft.</p> : (
            <>
              {editable ? (
                <>
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label="Add ledger account">
                      <select className="gp-input min-w-[220px]" value={addAccountId} onChange={(e) => setAddAccountId(e.target.value)}>
                        <option value="">Select account</option>
                        {accounts.filter((account) => !lines.some((line) => line.accountId === account._id)).map((account) => <option key={account._id} value={account._id}>{account.code} · {account.name}</option>)}
                      </select>
                    </Field>
                    <button type="button" className="gp-btn gp-btn-ghost" onClick={addAccountLine}>Add Line</button>
                  </div>
                  <div className="max-h-[480px] overflow-auto rounded-lg border border-slate-200">
                    <table className="gp-table min-w-[780px]">
                      <thead className="sticky top-0"><tr><th>Account</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th>Memo</th></tr></thead>
                      <tbody>
                        {lines.map((line, index) => (
                          <tr key={line.accountId}>
                            <td><div className="font-mono text-[11px] font-bold">{line.accountCode}</div><div className="text-xs">{line.accountName}</div></td>
                            <td><input type="number" min="0" step="0.01" className="gp-input w-28 text-right" value={line.debit} onChange={(e) => updateLine(index, "debit", e.target.value)} /></td>
                            <td><input type="number" min="0" step="0.01" className="gp-input w-28 text-right" value={line.credit} onChange={(e) => updateLine(index, "credit", e.target.value)} /></td>
                            <td><input className="gp-input w-full text-xs" value={line.memo || ""} onChange={(e) => setLines((current) => current.map((row, i) => i === index ? { ...row, memo: e.target.value } : row))} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                    <span>Debit <b>{moneyTk(totals.debit)}</b></span>
                    <span>Credit <b>{moneyTk(totals.credit)}</b></span>
                    <span className={Math.abs(totals.debit - totals.credit) <= 0.01 ? "font-bold text-emerald-700" : "font-bold text-amber-700"}>Difference <b>{moneyTk(totals.debit - totals.credit)}</b></span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => void saveDraft()}><Save className="h-4 w-4" /> Save Draft</button>
                    <button type="button" className="gp-btn gp-btn-primary" disabled={busy || Math.abs(totals.debit - totals.credit) > 0.01} onClick={() => void submitBatch()}><Send className="h-4 w-4" /> Save & Submit for Approval</button>
                  </div>
                </>
              ) : (
                <div className="max-h-[480px] overflow-auto rounded-lg border border-slate-200">
                  <table className="gp-table min-w-[680px]">
                    <thead><tr><th>Account</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th>Memo</th></tr></thead>
                    <tbody>
                      {(selected.lines || []).map((line) => (
                        <tr key={line.accountId}><td>{line.accountCode} · {line.accountName}</td><td className="text-right">{moneyTk(line.debit)}</td><td className="text-right">{moneyTk(line.credit)}</td><td>{line.memo || "—"}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                <div className="grid gap-2 sm:grid-cols-2">
                  <span><b>Batch:</b> {selected.batchNo}</span><span><b>As of:</b> {fmtDate(selected.asOfDate)}</span>
                  <span><b>Evidence:</b> {selected.evidenceReference || "—"}</span><span><b>Submitted:</b> {selected.submittedAt ? fmtDate(selected.submittedAt) : "—"}</span>
                  <span><b>Approved by:</b> {selected.approvedBy || "—"}</span><span><b>Approval reference:</b> {selected.approvalReference || "—"}</span>
                </div>
                {selected.rejectionReason ? <p className="mt-2 font-semibold text-rose-700">Rejected: {selected.rejectionReason}</p> : null}
                {selected.approvalHistory?.length ? <div className="mt-2 border-t border-slate-100 pt-2"><b>Approval history:</b>{selected.approvalHistory.map((row, index) => <div key={index} className="mt-1 text-slate-600">{row.action} · {row.byName || ""} · {row.at ? fmtDate(row.at) : ""} {row.reference ? `· ${row.reference}` : ""} {row.note ? `· ${row.note}` : ""}</div>)}</div> : null}
              </div>

              {selected.status === "pending_approval" ? (
                <form onSubmit={approveBatch} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs font-semibold text-amber-900">Maker-checker: the approving user must be different from the submitting user. Approval updates the ledger opening balances and all financial statements.</p>
                  <Field label="Approval Reference *"><input required className="gp-input" value={approvalReference} onChange={(e) => setApprovalReference(e.target.value)} placeholder="Board/management approval reference" /></Field>
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}><CheckCircle2 className="h-4 w-4" /> Approve & Apply</button>
                    <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => void rejectBatch()}><XCircle className="h-4 w-4" /> Reject</button>
                  </div>
                </form>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
