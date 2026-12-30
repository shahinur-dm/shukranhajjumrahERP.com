"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Field, Modal } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";

type AccountRow = {
  id: string;
  name: string;
  bankGroup?: string;
  nickname?: string;
  label: string;
  accountNoMasked: string;
  balance: number;
  isActive: boolean;
  isSystem: boolean;
  openingBalance: number;
  openingBalanceDate: string | null;
  type: string;
  mappedLedgerAccountId?: string;
  mappedLedgerCode?: string;
  mappedLedgerName?: string;
};

type AssetLedgerOption = {
  id: string;
  code: string;
  name: string;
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
  const [bankNames, setBankNames] = useState<string[]>([]);
  const [assetLedgerAccounts, setAssetLedgerAccounts] = useState<AssetLedgerOption[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ name: "IBBL", bankChoice: "IBBL", nickname: "", type: "bank", accountNo: "", openingBalance: "0", openingBalanceDate: new Date().toISOString().slice(0, 10), ledgerAccountId: "" });
  const [editFor, setEditFor] = useState<AccountRow | null>(null);
  const [editForm, setEditForm] = useState({ name: "", nickname: "", accountNo: "", isActive: true, ledgerAccountId: "" });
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
    setBankNames(Array.isArray(json.bankNames) ? json.bankNames : []);
    setAssetLedgerAccounts(Array.isArray(json.assetLedgerAccounts) ? json.assetLedgerAccounts : []);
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

  function openAddModal(prefillBank?: string) {
    setFormError("");
    const bankName = prefillBank || bankNames[0] || "IBBL";
    setForm({
      name: bankName,
      bankChoice: bankNames.includes(bankName) ? bankName : bankName ? "__other" : "",
      nickname: "",
      type: "bank",
      accountNo: "",
      openingBalance: "0",
      openingBalanceDate: new Date().toISOString().slice(0, 10),
      ledgerAccountId: "",
    });
    setOpen(true);
  }

  async function createAccount(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const payloadName = form.type === "bank" ? (form.bankChoice === "__other" ? form.name : form.bankChoice || form.name) : form.name;
      const res = await fetch("/api/travel/bank-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: payloadName,
          nickname: form.nickname,
          type: form.type,
          accountNo: form.accountNo,
          openingBalance: Number(form.openingBalance),
          openingBalanceDate: form.openingBalanceDate,
          ledgerAccountId: form.ledgerAccountId || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Could not add the bank account.");
      setOpen(false);
      setForm({ name: bankNames[0] || "IBBL", bankChoice: bankNames[0] || "IBBL", nickname: "", type: "bank", accountNo: "", openingBalance: "0", openingBalanceDate: new Date().toISOString().slice(0, 10), ledgerAccountId: "" });
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not add the bank account.");
    } finally {
      setSaving(false);
    }
  }

  async function saveEditAccount(e: FormEvent) {
    e.preventDefault();
    if (!editFor) return;
    setSaving(true);
    setFormError("");
    try {
      const payload: Record<string, unknown> = {
        action: "update_account",
        name: editForm.name,
        nickname: editForm.nickname,
        isActive: editForm.isActive,
        ledgerAccountId: editForm.ledgerAccountId || undefined,
      };
      if (editForm.accountNo.trim()) {
        payload.accountNo = editForm.accountNo.trim();
      }
      const res = await fetch(`/api/travel/bank-accounts/${editFor.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Could not update payment account.");
      setEditFor(null);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not update payment account.");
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

  async function toggleActive(account: AccountRow) {
    const nextActive = !account.isActive;
    const res = await fetch(`/api/travel/bank-accounts/${account.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nextActive ? { action: "update_account", isActive: true } : { isActive: false }),
    });
    if (res.ok) await load();
  }

  const rows = cash ? [cash, ...banks] : banks;
  const activeBankCounts = bankNames.map((bankName) => ({
    bankName,
    count: banks.filter(
      (b) => b.type === "bank" && b.isActive && (b.bankGroup || b.name).toLowerCase() === bankName.toLowerCase(),
    ).length,
  }));

  return (
    <section id="bank-accounts" className="dash-panel space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-extrabold text-[#0F172A]">Payment Accounts (Bank, Mobile &amp; Cash)</h2>
          <p className="text-xs text-[#64748B]">Shared receiving accounts for Record Payment and Pay Vendor. Deactivated accounts retain historical receipts and ledgers.</p>
        </div>
        {canManage ? (
          <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => openAddModal()}>
            Add Payment Account
          </button>
        ) : null}
      </div>
      {activeBankCounts.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[11px]">
          <span className="font-extrabold uppercase tracking-wider text-[#475569]">Bank Directory:</span>
          {activeBankCounts.map(({ bankName, count }) => (
            <button
              key={bankName}
              type="button"
              disabled={!canManage}
              onClick={() => openAddModal(bankName)}
              title={canManage ? `Add receiving account for ${bankName}` : bankName}
              className={`rounded-full border px-2.5 py-0.5 font-semibold transition ${
                count > 0
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
              }`}
            >
              {bankName}: {count > 0 ? `${count} active` : "Not configured"}
            </button>
          ))}
        </div>
      ) : null}
      {error ? <p className="text-xs font-semibold text-rose-700">{error}</p> : null}
      <div className="overflow-x-auto">
        <table className="gp-table min-w-[780px]">
          <thead>
            <tr>
              <th>Account</th>
              <th>Type</th>
              <th>Number</th>
              <th>GL Mapping</th>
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
                <td className="text-xs uppercase">{account.type}</td>
                <td className="font-mono text-xs">{account.accountNoMasked || "—"}</td>
                <td className="text-xs text-[#475569]">
                  {account.mappedLedgerCode ? `${account.mappedLedgerCode} · ${account.mappedLedgerName}` : "Default / Unmapped"}
                </td>
                <td>
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${account.isActive ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-300 bg-slate-100 text-slate-600"}`}>
                    {account.isActive ? "Active" : "Inactive"}
                  </span>
                </td>
                <td className="gp-money text-right">{moneyTk(account.balance)}</td>
                <td className="space-x-2 text-right whitespace-nowrap">
                  <button type="button" className="text-xs font-bold text-[#0F172A]" onClick={() => void openLedger(account)}>
                    Ledger
                  </button>
                  {canManage && !account.isSystem ? (
                    <button
                      type="button"
                      className="text-xs font-bold text-[#0369A1]"
                      onClick={() => {
                        setFormError("");
                        setEditFor(account);
                        setEditForm({
                          name: account.name || "",
                          nickname: account.nickname || "",
                          accountNo: "",
                          isActive: account.isActive,
                          ledgerAccountId: account.mappedLedgerAccountId || "",
                        });
                      }}
                    >
                      Edit
                    </button>
                  ) : null}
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
                  {canManage && !account.isSystem ? (
                    <button
                      type="button"
                      className={`text-xs font-bold ${account.isActive ? "text-rose-700" : "text-emerald-700"}`}
                      onClick={() => void toggleActive(account)}
                    >
                      {account.isActive ? "Deactivate" : "Reactivate"}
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
            <select
              className="gp-input"
              required
              value={form.type}
              onChange={(e) => {
                const nextType = e.target.value;
                const defaultName =
                  nextType === "bank"
                    ? bankNames[0] || "IBBL"
                    : nextType === "bkash"
                      ? "bKash"
                      : nextType === "nagad"
                        ? "Nagad"
                        : "Rocket";
                setForm({
                  ...form,
                  type: nextType,
                  bankChoice: nextType === "bank" ? (bankNames[0] || "IBBL") : "",
                  name: defaultName,
                });
              }}
            >
              <option value="bank">Bank</option>
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="rocket">Rocket</option>
            </select>
          </Field>
          {form.type === "bank" ? (
            <>
              <Field label="Bank Name *">
                <select
                  className="gp-input"
                  value={form.bankChoice}
                  onChange={(e) => {
                    const val = e.target.value;
                    setForm({ ...form, bankChoice: val, name: val === "__other" ? "" : val });
                  }}
                >
                  {bankNames.map((bn) => <option key={bn} value={bn}>{bn}</option>)}
                  <option value="__other">Other Bank...</option>
                </select>
              </Field>
              {form.bankChoice === "__other" ? (
                <Field label="Custom Bank Name *">
                  <input className="gp-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Enter bank name" />
                </Field>
              ) : null}
            </>
          ) : (
            <Field label="Provider / Account Name *">
              <input className="gp-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. bKash Merchant" />
            </Field>
          )}
          <Field label="Display label / nickname"><input className="gp-input" value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} placeholder="e.g. Main Hajj Collection" /></Field>
          <Field label="Account number *"><input className="gp-input" required value={form.accountNo} onChange={(e) => setForm({ ...form, accountNo: e.target.value })} /></Field>
          <Field label="Opening balance (BDT) *"><input type="number" min="0" step="0.01" required className="gp-input" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} /></Field>
          <Field label="Effective date *"><input type="date" required className="gp-input" value={form.openingBalanceDate} onChange={(e) => setForm({ ...form, openingBalanceDate: e.target.value })} /></Field>
          {assetLedgerAccounts.length > 0 ? (
            <Field label="Approved GL Ledger Mapping (Optional)">
              <select className="gp-input" value={form.ledgerAccountId} onChange={(e) => setForm({ ...form, ledgerAccountId: e.target.value })}>
                <option value="">Default / Unmapped</option>
                {assetLedgerAccounts.map((la) => (
                  <option key={la.id} value={la.id}>{la.code} · {la.name}</option>
                ))}
              </select>
            </Field>
          ) : null}
          {formError ? <p className="text-xs font-semibold text-rose-700">{formError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={saving} onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={saving}>{saving ? "Saving..." : "Add Payment Account"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editFor)} title={editFor ? `Edit Payment Account — ${editFor.label}` : ""} onClose={() => !saving && setEditFor(null)} compact>
        <form onSubmit={saveEditAccount} className="space-y-3">
          <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-[11px] text-[#475569]">
            Edits apply to future selections only. Historical receipts, balances and past journals keep their original references.
          </p>
          <Field label={editFor?.type === "bank" ? "Bank Name *" : "Provider / Account Name *"}>
            <input className="gp-input" required value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
          </Field>
          <Field label="Display label / nickname">
            <input className="gp-input" value={editForm.nickname} onChange={(e) => setEditForm({ ...editForm, nickname: e.target.value })} />
          </Field>
          <Field label={`Account number (current: ${editFor?.accountNoMasked || "—"})`}>
            <input className="gp-input" value={editForm.accountNo} onChange={(e) => setEditForm({ ...editForm, accountNo: e.target.value })} placeholder="Leave blank to keep existing number" />
          </Field>
          {assetLedgerAccounts.length > 0 ? (
            <Field label="Approved GL Ledger Mapping (Future Postings)">
              <select className="gp-input" value={editForm.ledgerAccountId} onChange={(e) => setEditForm({ ...editForm, ledgerAccountId: e.target.value })}>
                <option value="">Keep current / Unchanged</option>
                {assetLedgerAccounts.map((la) => (
                  <option key={la.id} value={la.id}>{la.code} · {la.name}</option>
                ))}
              </select>
            </Field>
          ) : null}
          <label className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
            <input type="checkbox" checked={editForm.isActive} onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })} />
            Active for new payments
          </label>
          {formError ? <p className="text-xs font-semibold text-rose-700">{formError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={saving} onClick={() => setEditFor(null)}>Cancel</button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={saving}>{saving ? "Saving..." : "Save Changes"}</button>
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
                      ) : line.referenceType === "vendor" && line.referenceId ? (
                        canOpenSource ? (
                          <Link className="font-bold text-[#0369A1]" href={`/travel/vendors/${line.referenceId}`} onClick={() => setLedgerAccount(null)}>{line.referenceNo || "Vendor Advance"}</Link>
                        ) : (
                          <span>{line.referenceNo || "Vendor Advance"}</span>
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
