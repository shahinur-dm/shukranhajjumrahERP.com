"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Field, Modal } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";

type AccountRow = {
  id: string;
  name: string;
  label: string;
  accountNoMasked: string;
  balance: number;
  isActive: boolean;
  isSystem: boolean;
  openingBalance: number;
  openingBalanceDate: string | null;
  type: string;
};

type LedgerLine = {
  id: string;
  entryDate?: string;
  description: string;
  moneyIn: number;
  moneyOut: number;
  balance: number;
  transactionRef: string;
  referenceType: string;
  referenceId: string;
  referenceNo: string;
};

export function BankCashAccountsPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const [cash, setCash] = useState<AccountRow | null>(null);
  const [banks, setBanks] = useState<AccountRow[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "", nickname: "", type: "bank", accountNo: "", openingBalance: "0", openingBalanceDate: new Date().toISOString().slice(0, 10) });
  const [formError, setFormError] = useState("");
  const [ledgerAccount, setLedgerAccount] = useState<AccountRow | null>(null);
  const [lines, setLines] = useState<LedgerLine[]>([]);
  const [canOpenSource, setCanOpenSource] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState("");
  const [openingFor, setOpeningFor] = useState<AccountRow | null>(null);
  const [openingForm, setOpeningForm] = useState({ openingBalance: "0", openingBalanceDate: new Date().toISOString().slice(0, 10) });

  const load = useCallback(async () => {
    setError("");
    const res = await fetch("/api/travel/bank-accounts", { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(json.message || "Could not load bank accounts.");
      return;
    }
    setCash(json.cash || null);
    setBanks(json.banks || []);
    setCanManage(Boolean(json.canManage));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, refreshKey]);

  async function openLedger(account: AccountRow) {
    setLedgerAccount(account);
    setLines([]);
    setCanOpenSource(false);
    setLedgerLoading(true);
    setLedgerError("");
    try {
      const res = await fetch(`/api/travel/bank-accounts/${account.id}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLedgerError(json.message || "Could not load account ledger.");
        return;
      }
      if (json.account) setLedgerAccount(json.account);
      setCanOpenSource(Boolean(json.canOpenSource));
      setLines(json.lines || []);
    } catch {
      setLedgerError("Could not load account ledger.");
    } finally {
      setLedgerLoading(false);
    }
  }

  async function createAccount(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const res = await fetch("/api/travel/bank-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, openingBalance: Number(form.openingBalance) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Could not add the bank account.");
      setOpen(false);
      setForm({ name: "", nickname: "", type: "bank", accountNo: "", openingBalance: "0", openingBalanceDate: new Date().toISOString().slice(0, 10) });
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not add the bank account.");
    } finally {
      setSaving(false);
    }
  }

  async function saveOpening(e: FormEvent) {
    e.preventDefault();
    if (!openingFor) return;
    setSaving(true);
    setFormError("");
    try {
      const res = await fetch(`/api/travel/bank-accounts/${openingFor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ openingBalance: Number(openingForm.openingBalance), openingBalanceDate: openingForm.openingBalanceDate }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Could not save the opening balance.");
      setOpeningFor(null);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save the opening balance.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(account: AccountRow) {
    const res = await fetch(`/api/travel/bank-accounts/${account.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    });
    if (res.ok) await load();
  }

  const rows = cash ? [cash, ...banks] : banks;

  return (
    <section id="bank-accounts" className="dash-panel space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-[#0F172A]">Bank, Mobile & Cash Accounts</h2>
          <p className="text-xs text-[#64748B]">Balances used by Record Payment and Pay Vendor. Account numbers are masked.</p>
        </div>
        {canManage ? (
          <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => { setFormError(""); setOpen(true); }}>
            Add Payment Account
          </button>
        ) : null}
      </div>
      {error ? <p className="text-xs font-semibold text-rose-700">{error}</p> : null}
      <div className="overflow-x-auto">
        <table className="gp-table min-w-[720px]">
          <thead>
            <tr>
              <th>Account</th>
              <th>Number</th>
              <th>Status</th>
              <th className="text-right">Balance</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((account) => (
              <tr key={account.id}>
                <td>
                  <button type="button" className="font-bold text-[#0369A1]" onClick={() => void openLedger(account)}>
                    {account.isSystem ? "Cash in Hand" : account.label}
                  </button>
                </td>
                <td className="font-mono text-xs">{account.accountNoMasked || "—"}</td>
                <td>{account.isActive ? "Active" : "Inactive"}</td>
                <td className="gp-money text-right">{moneyTk(account.balance)}</td>
                <td className="space-x-2 text-right">
                  <button type="button" className="text-xs font-bold text-[#0F172A]" onClick={() => void openLedger(account)}>
                    Ledger
                  </button>
                  {canManage ? (
                    <button
                      type="button"
                      className="text-xs font-bold text-[#0369A1]"
                      onClick={() => {
                        setFormError("");
                        setOpeningFor(account);
                        setOpeningForm({
                          openingBalance: String(account.openingBalance || 0),
                          openingBalanceDate: account.openingBalanceDate ? String(account.openingBalanceDate).slice(0, 10) : new Date().toISOString().slice(0, 10),
                        });
                      }}
                    >
                      Opening balance
                    </button>
                  ) : null}
                  {canManage && !account.isSystem && account.isActive ? (
                    <button type="button" className="text-xs font-bold text-rose-700" onClick={() => void deactivate(account)}>
                      Deactivate
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={open} title="Add Payment Account" onClose={() => !saving && setOpen(false)} compact>
        <form onSubmit={createAccount} className="space-y-3">
          <Field label="Account type *">
            <select className="gp-input" required value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
              <option value="bank">Bank</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="rocket">Rocket</option>
            </select>
          </Field>
          <Field label="Account name *"><input className="gp-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Account label / nickname"><input className="gp-input" value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} /></Field>
          <Field label="Account number *"><input className="gp-input" required value={form.accountNo} onChange={(e) => setForm({ ...form, accountNo: e.target.value })} /></Field>
          <Field label="Opening balance (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></Field>
          <Field label="Effective date *"><input type="date" required className="gp-input" value={form.openingBalanceDate} onChange={(e) => setForm({ ...form, openingBalanceDate: e.target.value })} /></Field>
          {formError ? <p className="text-xs font-semibold text-rose-700">{formError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={saving} onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={saving}>{saving ? "Saving..." : "Add Payment Account"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(openingFor)} title={openingFor ? `Opening balance — ${openingFor.isSystem ? "Cash in Hand" : openingFor.name}` : ""} onClose={() => !saving && setOpeningFor(null)} compact>
        <form onSubmit={saveOpening} className="space-y-3">
          <Field label="Opening balance (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input" value={openingForm.openingBalance} onChange={(e) => setOpeningForm({ ...openingForm, openingBalance: e.target.value })} /></Field>
          <Field label="Effective date *"><input type="date" required className="gp-input" value={openingForm.openingBalanceDate} onChange={(e) => setOpeningForm({ ...openingForm, openingBalanceDate: e.target.value })} /></Field>
          <p className="text-xs text-[#64748B]">This replaces the opening entry. Payments already linked to the account stay as they are.</p>
          {formError ? <p className="text-xs font-semibold text-rose-700">{formError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={saving} onClick={() => setOpeningFor(null)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={saving}>{saving ? "Saving..." : "Save opening balance"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(ledgerAccount)} title={ledgerAccount ? `${ledgerAccount.isSystem ? "Cash in Hand" : ledgerAccount.label} ledger` : ""} onClose={() => setLedgerAccount(null)} wide scrollBody>
        {ledgerAccount ? (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs">
            <span className="font-semibold text-[#334155]">
              {ledgerAccount.isSystem ? "Cash in Hand" : `${ledgerAccount.name} (${ledgerAccount.accountNoMasked || "—"})`}
              {" · "}
              <span className={ledgerAccount.isActive ? "text-emerald-700" : "text-slate-500"}>
                {ledgerAccount.isActive ? "Active" : "Inactive (history retained)"}
              </span>
            </span>
            <span className="gp-money font-extrabold text-[#0F172A]">Current Balance: {moneyTk(ledgerAccount.balance)}</span>
          </div>
        ) : null}
        {ledgerError ? <p className="mb-2 text-xs font-semibold text-rose-700">{ledgerError}</p> : null}
        <div className="overflow-x-auto">
          <table className="gp-table min-w-[760px]">
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>Reference</th>
                <th className="text-right">In</th>
                <th className="text-right">Out</th>
                <th className="text-right">Balance</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {ledgerLoading ? (
                <tr>
                  <td colSpan={7} className="text-center text-xs text-slate-500">Loading ledger entries…</td>
                </tr>
              ) : lines.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center text-xs text-slate-500">No ledger entries recorded yet.</td>
                </tr>
              ) : (
                lines.map((line) => (
                  <tr key={line.id}>
                    <td>{line.entryDate ? fmtDate(line.entryDate) : "—"}</td>
                    <td>{line.description}</td>
                    <td className="font-mono text-xs">{line.transactionRef || "—"}</td>
                    <td className="gp-money text-right">{line.moneyIn ? moneyTk(line.moneyIn) : "—"}</td>
                    <td className="gp-money text-right">{line.moneyOut ? moneyTk(line.moneyOut) : "—"}</td>
                    <td className="gp-money text-right">{moneyTk(line.balance)}</td>
                    <td>
                      {line.referenceType === "invoice" && line.referenceId ? (
                        canOpenSource ? (
                          <Link className="font-bold text-[#0369A1]" href={`/travel/invoices/${line.referenceId}`}>{line.referenceNo || "Invoice"}</Link>
                        ) : (
                          <span>{line.referenceNo || "Invoice"}</span>
                        )
                      ) : line.referenceType === "vendor_bill" && line.referenceNo ? (
                        canOpenSource ? (
                          <Link className="font-bold text-[#0369A1]" href="/travel/finance?tab=bills" onClick={() => setLedgerAccount(null)}>{line.referenceNo}</Link>
                        ) : (
                          <span>{line.referenceNo}</span>
                        )
                      ) : line.referenceType === "air_ticket" && line.referenceNo ? (
                        canOpenSource ? (
                          <Link className="font-bold text-[#0369A1]" href={`/travel/air-tickets?q=${encodeURIComponent(line.referenceNo)}`} onClick={() => setLedgerAccount(null)}>{line.referenceNo}</Link>
                        ) : (
                          <span>{line.referenceNo}</span>
                        )
                      ) : "Opening"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Modal>
    </section>
  );
}
