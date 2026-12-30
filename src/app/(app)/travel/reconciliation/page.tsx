"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowLeftRight, CheckCircle2, RefreshCw, Save, ShieldCheck } from "lucide-react";
import { AlertBanner, Field, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";

type WalletSummary = {
  accountId: string; name: string; type: string; opening: number; periodNet: number; closing: number;
  declaredOpeningBalance: number; cachedBalance: number; mappedLedgerId: string | null; mappedLedgerCode: string | null;
  mappedLedgerName: string | null; mapped: boolean; sharedLedger: boolean; entryCount: number; matchedCount: number; unmatchedCount: number;
};
type LedgerGroup = {
  ledgerAccountId: string; ledgerCode: string; ledgerName: string; walletAccounts: Array<{ accountId: string; name: string; type: string }>;
  sharedLedger: boolean; walletOpening: number; walletPeriodNet: number; walletClosing: number; glOpening: number; glPeriodNet: number;
  glClosing: number; openingDifference: number; periodDifference: number; difference: number; balanced: boolean;
};
type PendingEntry = { accountId: string; accountName: string; entryId?: string; date?: string; direction: string; amount: number; sourceType: string; sourceNo: string; note?: string };
type GlLine = { journalId: string; entryNo: string; date: string; sourceNo: string; sourceType: string; action: string; accountName: string; debit: number; credit: number; direction: string; amount: number; memo: string };
type Duplicate = { accountName: string; sourceNo: string; direction: string; amount: number; date: string; count: number };
type ReconciliationRecord = {
  _id: string; reconciliationNo: string; ledgerAccountId: string; asOfDate: string; sharedLedger: boolean;
  walletClosing: number; glClosing: number; difference: number; status: string; explanation?: string;
  evidenceReference?: string; approvalReference?: string; submittedAt?: string; approvedAt?: string; submittedBy?: string; approvedBy?: string;
  approvalHistory?: Array<{ action?: string; byName?: string; at?: string; reference?: string; note?: string }>;
};
type Data = {
  range: { from: string; to: string };
  mappingEnabled: boolean; mappingComplete: boolean;
  accounts: WalletSummary[]; ledgerGroups: LedgerGroup[];
  unmatchedWalletEntries: PendingEntry[]; glLinesWithoutWallet: GlLine[]; duplicates: Duplicate[];
  totals: { walletClosing: number; glClosing: number; difference: number; mappedLedgerCount: number };
  records: ReconciliationRecord[];
};

function todayDhaka() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function monthStartDhaka() {
  return `${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit" }).format(new Date())}-01`;
}

export default function ReconciliationPage() {
  const [from, setFrom] = useState(monthStartDhaka());
  const [to, setTo] = useState(todayDhaka());
  const [data, setData] = useState<Data | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [explanation, setExplanation] = useState("");
  const [evidenceReference, setEvidenceReference] = useState("");
  const [approvalReference, setApprovalReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferForm, setTransferForm] = useState({ fromAccountId: "", toAccountId: "", amount: "", transferDate: todayDhaka(), referenceNo: "", note: "" });

  const load = useCallback(async () => {
    const res = await fetch(`/api/travel/reconciliation?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { cache: "no-store" });
    const json = await res.json();
    if (!res.ok) {
      setError(json.message || json.error || "Could not load reconciliation.");
      return;
    }
    setData(json.data);
  }, [from, to]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const selectedGroup = useMemo(() => data?.ledgerGroups.find((group) => group.ledgerAccountId === selectedGroupId) || null, [data, selectedGroupId]);
  const selectedWalletIds = useMemo(() => new Set(selectedGroup?.walletAccounts.map((row) => row.accountId) || []), [selectedGroup]);
  const pendingGroupEntries = useMemo(() => data?.unmatchedWalletEntries.filter((entry) => selectedWalletIds.has(entry.accountId)) || [], [data, selectedWalletIds]);
  const groupRecords = useMemo(() => (data?.records || []).filter((record) => record.ledgerAccountId === selectedGroupId), [data, selectedGroupId]);

  async function submitSnapshot(e: FormEvent) {
    e.preventDefault();
    if (!selectedGroup) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/travel/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ledgerAccountId: selectedGroup.ledgerAccountId, from, to, explanation, evidenceReference, idempotencyKey: `recon-ui-${selectedGroup.ledgerAccountId}-${from}-${to}-${Date.now()}` }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not submit reconciliation snapshot.");
      setMessage(`Reconciliation snapshot ${json.data.reconciliationNo} submitted for independent approval.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit reconciliation snapshot.");
    } finally {
      setBusy(false);
    }
  }

  async function approveRecord(record: ReconciliationRecord) {
    const reference = window.prompt(`Approval reference for ${record.reconciliationNo}?`, approvalReference || "Finance approval");
    if (!reference) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch(`/api/travel/reconciliation/${record._id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approvalReference: reference, note: "Approved from reconciliation center." }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not approve reconciliation.");
      setMessage(`Reconciliation ${record.reconciliationNo} approved.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve reconciliation.");
    } finally {
      setBusy(false);
    }
  }

  async function submitTransfer(e: FormEvent) {
    e.preventDefault();
    setTransferBusy(true); setError(""); setMessage("");
    try {
      const res = await fetch("/api/travel/internal-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...transferForm, amount: Number(transferForm.amount), idempotencyKey: `transfer-ui-${crypto.randomUUID()}` }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Could not post internal transfer.");
      setMessage(`Internal transfer ${json.data.transferNo} posted. Both wallet ledgers and the GL were updated atomically.`);
      setTransferForm({ fromAccountId: "", toAccountId: "", amount: "", transferDate: todayDhaka(), referenceNo: "", note: "" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post internal transfer.");
    } finally {
      setTransferBusy(false);
    }
  }

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting"
        title="Cash, Bank & Mobile Banking Reconciliation"
        subtitle="Journal-derived GL (authoritative) reconciled to every wallet account with unmatched transactions, duplicate checks and independent approval."
        actions={<Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost"><ArrowLeft className="h-4 w-4" /> Controls</Link>}
      />
      {error ? <AlertBanner tone="error" message={error} /> : null}
      {message ? <AlertBanner tone="success" message={message} /> : null}

      {data ? (
        <section className="dash-panel mb-4 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-[#0F172A]"><ArrowLeftRight className="mr-1 inline h-4 w-4" /> Internal Fund Transfer</h2>
              <p className="text-xs text-[#64748B]">Moves funds between cash, bank and mobile wallets. Posts two wallet movements and one balanced GL journal; no revenue or expense is created.</p>
            </div>
            <span className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${data.mappingEnabled && data.mappingComplete ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>{data.mappingEnabled && data.mappingComplete ? "GL mapping ready" : "Complete wallet/GL mapping first"}</span>
          </div>
          <form onSubmit={submitTransfer} className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="From Wallet *">
              <select required className="gp-input" value={transferForm.fromAccountId} onChange={(e) => setTransferForm({ ...transferForm, fromAccountId: e.target.value })}>
                <option value="">Select source</option>
                {data.accounts.filter((account) => account.mapped).map((account) => <option key={account.accountId} value={account.accountId}>{account.name} · {account.type} · {moneyTk(account.closing)}</option>)}
              </select>
            </Field>
            <Field label="To Wallet *">
              <select required className="gp-input" value={transferForm.toAccountId} onChange={(e) => setTransferForm({ ...transferForm, toAccountId: e.target.value })}>
                <option value="">Select destination</option>
                {data.accounts.filter((account) => account.mapped).map((account) => <option key={account.accountId} value={account.accountId}>{account.name} · {account.type}</option>)}
              </select>
            </Field>
            <Field label="Amount (BDT) *"><input required type="number" min="0.01" step="0.01" className="gp-input" value={transferForm.amount} onChange={(e) => setTransferForm({ ...transferForm, amount: e.target.value })} /></Field>
            <Field label="Transfer Date"><input type="date" className="gp-input" value={transferForm.transferDate} onChange={(e) => setTransferForm({ ...transferForm, transferDate: e.target.value })} /></Field>
            <Field label="Reference"><input className="gp-input" value={transferForm.referenceNo} onChange={(e) => setTransferForm({ ...transferForm, referenceNo: e.target.value })} /></Field>
            <Field label="Note"><input className="gp-input" value={transferForm.note} onChange={(e) => setTransferForm({ ...transferForm, note: e.target.value })} /></Field>
            <div className="flex items-end">
              <button type="submit" className="gp-btn gp-btn-primary" disabled={transferBusy || !data.mappingEnabled || !data.mappingComplete || transferForm.fromAccountId === transferForm.toAccountId}>{transferBusy ? "Posting..." : "Post Internal Transfer"}</button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="dash-panel mb-4 p-4">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="From"><input type="date" className="gp-input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className="gp-input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <button type="button" className="gp-btn gp-btn-primary" disabled={busy} onClick={() => void load()}><RefreshCw className="h-4 w-4" /> Recalculate</button>
        </div>
        {data ? (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
            <span className={`rounded-lg border px-3 py-2 font-semibold ${data.mappingEnabled && data.mappingComplete ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
              Mapping {data.mappingEnabled ? (data.mappingComplete ? "enabled and complete" : "has unmapped wallets") : "disabled"}
            </span>
            <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Wallet closing <b className="ml-1 gp-money">{moneyTk(data.totals.walletClosing)}</b></span>
            <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Journal-derived GL closing <b className="ml-1 gp-money">{moneyTk(data.totals.glClosing)}</b></span>
            <span className={`rounded-lg border px-3 py-2 font-bold ${Math.abs(data.totals.difference) <= 0.01 ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}>Difference {moneyTk(data.totals.difference)}</span>
            <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Unmatched wallet entries <b className="ml-1">{data.unmatchedWalletEntries.length}</b></span>
            <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">GL lines without wallet <b className="ml-1">{data.glLinesWithoutWallet.length}</b></span>
            <span className="rounded-lg border border-slate-200 bg-white px-3 py-2">Possible duplicates <b className="ml-1">{data.duplicates.length}</b></span>
          </div>
        ) : null}
      </section>

      {data ? (
        <>
          <section className="dash-panel mb-4 p-4">
            <h2 className="text-sm font-extrabold text-[#0F172A]">Ledger-Level Reconciliation</h2>
            <p className="text-xs text-[#64748B]">When one GL ledger serves multiple wallets, the group is reconciled together; per-wallet movement coverage is shown below.</p>
            <div className="mt-3 overflow-x-auto">
              <table className="gp-table min-w-[1100px]">
                <thead><tr><th>Ledger</th><th>Wallets</th><th className="text-right">Wallet Opening</th><th className="text-right">Wallet Period</th><th className="text-right">Wallet Closing</th><th className="text-right">GL Opening</th><th className="text-right">GL Period</th><th className="text-right">GL Closing</th><th className="text-right">Difference</th><th /></tr></thead>
                <tbody>
                  {data.ledgerGroups.map((group) => (
                    <tr key={group.ledgerAccountId} className={selectedGroupId === group.ledgerAccountId ? "bg-sky-50" : ""}>
                      <td><div className="font-mono text-xs font-bold">{group.ledgerCode}</div><div className="text-xs">{group.ledgerName}</div>{group.sharedLedger ? <span className="text-[10px] font-semibold text-amber-700">shared ledger</span> : null}</td>
                      <td className="text-xs">{group.walletAccounts.map((wallet) => wallet.name).join(", ")}</td>
                      <td className="gp-money text-right">{moneyTk(group.walletOpening)}</td>
                      <td className="gp-money text-right">{moneyTk(group.walletPeriodNet)}</td>
                      <td className="gp-money text-right font-bold">{moneyTk(group.walletClosing)}</td>
                      <td className="gp-money text-right">{moneyTk(group.glOpening)}</td>
                      <td className="gp-money text-right">{moneyTk(group.glPeriodNet)}</td>
                      <td className="gp-money text-right font-bold">{moneyTk(group.glClosing)}</td>
                      <td className={`gp-money text-right font-bold ${Math.abs(group.difference) <= 0.01 ? "text-emerald-700" : "text-rose-700"}`}>{moneyTk(group.difference)}</td>
                      <td><button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]" onClick={() => { setSelectedGroupId(group.ledgerAccountId); setExplanation(""); setEvidenceReference(""); setMessage(""); setError(""); }}>Select</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {selectedGroup ? (
            <section className="dash-panel mb-4 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-[#0F172A]">Selected: {selectedGroup.ledgerCode} {selectedGroup.ledgerName}</h2>
                  <p className="text-xs text-[#64748B]">Difference {moneyTk(selectedGroup.difference)} · Opening difference {moneyTk(selectedGroup.openingDifference)} · Period difference {moneyTk(selectedGroup.periodDifference)}</p>
                </div>
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => setSelectedGroupId("")}>Clear</button>
              </div>
              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <div className="overflow-x-auto">
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Wallet Movement Coverage</h3>
                  <table className="gp-table min-w-[520px]">
                    <thead><tr><th>Wallet</th><th>Type</th><th className="text-right">Opening</th><th className="text-right">Period</th><th className="text-right">Closing</th><th className="text-right">Matched</th><th className="text-right">Unmatched</th></tr></thead>
                    <tbody>
                      {data.accounts.filter((account) => selectedWalletIds.has(account.accountId)).map((account) => (
                        <tr key={account.accountId}>
                          <td>{account.name}</td><td>{account.type}</td><td className="text-right">{moneyTk(account.opening)}</td><td className="text-right">{moneyTk(account.periodNet)}</td><td className="text-right font-bold">{moneyTk(account.closing)}</td><td className="text-right">{account.matchedCount}</td><td className="text-right font-bold text-amber-700">{account.unmatchedCount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <h3 className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-slate-600">Unmatched Wallet Entries</h3>
                  <div className="max-h-56 overflow-auto">
                    <table className="gp-table min-w-[520px]">
                      <thead><tr><th>Date</th><th>Wallet</th><th>Source</th><th>Dir</th><th className="text-right">Amount</th></tr></thead>
                      <tbody>{pendingGroupEntries.length ? pendingGroupEntries.map((entry, index) => <tr key={`${entry.entryId || index}`}><td>{fmtDate(entry.date)}</td><td>{entry.accountName}</td><td><div className="text-[11px]">{entry.sourceType}</div><div className="font-mono text-[10px]">{entry.sourceNo}</div></td><td>{entry.direction}</td><td className="text-right">{moneyTk(entry.amount)}</td></tr>) : <tr><td colSpan={5} className="text-center text-xs text-slate-500">No unmatched wallet entries in this range.</td></tr>}</tbody>
                    </table>
                  </div>
                </div>
                <div>
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-600">Submit Snapshot for Approval</h3>
                  <form onSubmit={submitSnapshot} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="space-y-1 text-[11px] text-slate-600">
                      <div className="flex justify-between"><span>Wallet closing</span><b>{moneyTk(selectedGroup.walletClosing)}</b></div>
                      <div className="flex justify-between"><span>GL closing</span><b>{moneyTk(selectedGroup.glClosing)}</b></div>
                      <div className="flex justify-between"><span>Difference</span><b className={Math.abs(selectedGroup.difference) <= 0.01 ? "text-emerald-700" : "text-rose-700"}>{moneyTk(selectedGroup.difference)}</b></div>
                    </div>
                    <Field label={Math.abs(selectedGroup.difference) > 0.01 ? "Difference Explanation *" : "Explanation"}><textarea className="gp-input min-h-[70px]" value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="Explain unmatched items, timing differences or mapping gaps; do not use arbitrary plugs." /></Field>
                    <Field label="Supporting Reference *"><input required className="gp-input" value={evidenceReference} onChange={(e) => setEvidenceReference(e.target.value)} placeholder="Bank statement / cash count / reconciliation sheet reference" /></Field>
                    <Field label="Approval Reference (for the approver)"><input className="gp-input" value={approvalReference} onChange={(e) => setApprovalReference(e.target.value)} placeholder="Optional: approver enters their reference later" /></Field>
                    <button type="submit" className="gp-btn gp-btn-primary" disabled={busy}><Save className="h-4 w-4" /> Submit Snapshot</button>
                  </form>
                  <h3 className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-slate-600">Snapshots for this Ledger</h3>
                  <div className="max-h-64 overflow-auto rounded-lg border border-slate-200">
                    <table className="gp-table min-w-[520px]">
                      <thead><tr><th>Record</th><th>Status</th><th className="text-right">Diff</th><th /></tr></thead>
                      <tbody>
                        {groupRecords.length ? groupRecords.map((record) => (
                          <tr key={record._id}>
                            <td><div className="font-mono text-[11px] font-bold">{record.reconciliationNo}</div><div className="text-[10px] text-slate-500">{fmtDate(record.asOfDate)}</div></td>
                            <td>{record.status.replace(/_/g, " ")}</td>
                            <td className="text-right">{moneyTk(record.difference)}</td>
                            <td className="text-right">{record.status === "pending_approval" ? <button type="button" className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]" disabled={busy} onClick={() => void approveRecord(record)}><ShieldCheck className="h-3.5 w-3.5" /> Approve</button> : record.status === "approved" ? <CheckCircle2 className="ml-auto h-4 w-4 text-emerald-600" /> : null}</td>
                          </tr>
                        )) : <tr><td colSpan={4} className="text-center text-xs text-slate-500">No reconciliation snapshots yet.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          <section className="dash-panel mb-4 p-4">
            <h2 className="text-sm font-extrabold text-[#0F172A]">Wallet Account Summary</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="gp-table min-w-[950px]">
                <thead><tr><th>Account</th><th>Type</th><th>Mapped Ledger</th><th className="text-right">Declared Opening</th><th className="text-right">Movement Opening</th><th className="text-right">Period</th><th className="text-right">Closing</th><th className="text-right">Matched</th><th className="text-right">Unmatched</th></tr></thead>
                <tbody>
                  {data.accounts.map((account) => (
                    <tr key={account.accountId}>
                      <td>{account.name}</td><td>{account.type}</td>
                      <td>{account.mappedLedgerCode ? `${account.mappedLedgerCode} ${account.mappedLedgerName}` : <span className="font-semibold text-rose-700">Unmapped</span>}</td>
                      <td className="text-right">{moneyTk(account.declaredOpeningBalance)}</td><td className="text-right">{moneyTk(account.opening)}</td><td className="text-right">{moneyTk(account.periodNet)}</td><td className="text-right font-bold">{moneyTk(account.closing)}</td><td className="text-right">{account.matchedCount}</td><td className="text-right font-bold text-amber-700">{account.unmatchedCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="dash-panel p-4">
              <h2 className="text-sm font-extrabold text-[#0F172A]">GL Lines Without Wallet</h2>
              <p className="text-xs text-[#64748B]">Cash/bank ledger lines that could not be matched to a wallet movement in the selected period.</p>
              <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-slate-200">
                <table className="gp-table min-w-[520px]">
                  <thead><tr><th>Entry</th><th>Account</th><th>Source</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
                  <tbody>{data.glLinesWithoutWallet.length ? data.glLinesWithoutWallet.map((line, index) => <tr key={`${line.journalId}-${index}`}><td>{line.entryNo}</td><td>{line.accountName}</td><td><div className="text-[11px]">{line.sourceType}</div><div className="font-mono text-[10px]">{line.sourceNo}</div></td><td className="text-right">{moneyTk(line.debit)}</td><td className="text-right">{moneyTk(line.credit)}</td></tr>) : <tr><td colSpan={5} className="text-center text-xs text-slate-500">No unmatched GL cash lines.</td></tr>}</tbody>
                </table>
              </div>
            </div>
            <div className="dash-panel p-4">
              <h2 className="text-sm font-extrabold text-[#0F172A]">Possible Duplicate Wallet Entries</h2>
              <p className="text-xs text-[#64748B]">Same wallet, source, direction, amount and Asia/Dhaka day. Review before reversal; no automatic deletion.</p>
              <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-slate-200">
                <table className="gp-table min-w-[520px]">
                  <thead><tr><th>Date</th><th>Wallet</th><th>Source</th><th>Dir</th><th className="text-right">Amount</th><th className="text-right">Count</th></tr></thead>
                  <tbody>{data.duplicates.length ? data.duplicates.map((row) => <tr key={row.sourceNo + row.accountName + row.amount + row.date}><td>{row.date}</td><td>{row.accountName}</td><td className="font-mono text-[11px]">{row.sourceNo}</td><td>{row.direction}</td><td className="text-right">{moneyTk(row.amount)}</td><td className="text-right font-bold text-amber-700">{row.count}</td></tr>) : <tr><td colSpan={6} className="text-center text-xs text-slate-500">No duplicate groups detected.</td></tr>}</tbody>
                </table>
              </div>
            </div>
          </section>
        </>
      ) : <p className="text-sm text-slate-500">Loading reconciliation…</p>}
    </div>
  );
}
