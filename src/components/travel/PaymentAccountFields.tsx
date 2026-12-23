"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Field } from "@/components/ui";
import { moneyTk } from "@/components/travel/TravelUI";
import {
  TRAVEL_PAYMENT_METHODS,
  TRAVEL_PAYMENT_METHOD_LABELS,
  type TravelPaymentMethod,
} from "@/lib/travel/payment-methods";

export type PaymentAccountOption = {
  id: string;
  name: string;
  bankGroup?: string;
  label: string;
  accountNoMasked: string;
  balance: number;
  type: string;
};

export type BankDirectoryOption = {
  name: string;
  accountsCount: number;
};

type AccountPayload = {
  banks: PaymentAccountOption[];
  bankNames?: BankDirectoryOption[];
  cash: PaymentAccountOption | null;
  canManage?: boolean;
};

export function usePaymentAccounts(enabled: boolean) {
  const [banks, setBanks] = useState<PaymentAccountOption[]>([]);
  const [bankNames, setBankNames] = useState<BankDirectoryOption[]>([]);
  const [cash, setCash] = useState<PaymentAccountOption | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoading(true);
      setLoaded(false);
      setError("");
      try {
        const res = await fetch("/api/travel/payment-accounts", { cache: "no-store" });
        const json = (await res.json().catch(() => ({}))) as AccountPayload & { message?: string };
        if (!res.ok) throw new Error(json.message || "Could not load bank accounts.");
        if (cancelled) return;
        setBanks(json.banks || []);
        setBankNames(json.bankNames || []);
        setCash(json.cash || null);
        setCanManage(Boolean(json.canManage));
      } catch (err: unknown) {
        if (cancelled) return;
        setBanks([]);
        setBankNames([]);
        setCash(null);
        setCanManage(false);
        setError(err instanceof Error ? err.message : "Could not load bank accounts.");
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoaded(true);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { banks, bankNames, cash, canManage, loading: !loaded || loading, error };
}

export function PaymentAccountFields({
  method,
  onMethodChange,
  bankAccountId,
  onBankAccountId,
  transactionRef,
  onTransactionRef,
  amount,
  direction,
  enabled,
}: {
  method: TravelPaymentMethod;
  onMethodChange: (method: TravelPaymentMethod) => void;
  bankAccountId: string;
  onBankAccountId: (id: string) => void;
  transactionRef: string;
  onTransactionRef: (value: string) => void;
  amount: number;
  direction: "in" | "out";
  enabled: boolean;
}) {
  const { banks, bankNames, cash, canManage, loading, error } = usePaymentAccounts(enabled);
  const [selectedBankName, setSelectedBankName] = useState("");
  const allBankAccounts = banks.filter((account) => account.type === "bank");
  const selectedFromId = allBankAccounts.find((account) => account.id === bankAccountId) || null;
  const effectiveBankName = selectedBankName || selectedFromId?.bankGroup || selectedFromId?.name || "";
  const bankChoices: BankDirectoryOption[] = [...bankNames];
  for (const acct of allBankAccounts) {
    const grp = acct.bankGroup || acct.name;
    if (grp && !bankChoices.some((b) => b.name.toLowerCase() === grp.toLowerCase())) {
      const count = allBankAccounts.filter((a) => (a.bankGroup || a.name).toLowerCase() === grp.toLowerCase()).length;
      bankChoices.push({ name: grp, accountsCount: count });
    }
  }
  const methodAccounts = method === "cash"
    ? []
    : method === "bank"
      ? (effectiveBankName
          ? allBankAccounts.filter((account) => (account.bankGroup || account.name).toLowerCase() === effectiveBankName.toLowerCase())
          : allBankAccounts)
      : banks.filter((account) => account.type === method);
  const selected = methodAccounts.find((account) => account.id === bankAccountId) || null;
  const target = method === "cash" ? cash?.label || cash?.name || "" : selected?.label || "";
  const verb = direction === "in" ? "added to" : "deducted from";
  const accountsBlocked =
    method !== "cash" &&
    !loading &&
    !error &&
    methodAccounts.length === 0;
  const methodLabel = TRAVEL_PAYMENT_METHOD_LABELS[method];

  return (
    <div className="space-y-3">
      <Field label="Method">
        <select
          className="gp-input"
          value={method}
          onChange={(e) => {
            const next = e.target.value as TravelPaymentMethod;
            setSelectedBankName("");
            onMethodChange(next);
            onBankAccountId("");
          }}
        >
          {TRAVEL_PAYMENT_METHODS.map((value) => (
            <option key={value} value={value}>{TRAVEL_PAYMENT_METHOD_LABELS[value]}</option>
          ))}
        </select>
      </Field>

      {method === "bank" ? (
        <Field label="Bank Name *">
          <select
            className="gp-input"
            value={effectiveBankName}
            disabled={loading}
            onChange={(e) => {
              const nextBank = e.target.value;
              setSelectedBankName(nextBank);
              if (!nextBank) {
                onBankAccountId("");
                return;
              }
              const matches = allBankAccounts.filter(
                (account) => (account.bankGroup || account.name).toLowerCase() === nextBank.toLowerCase(),
              );
              if (matches.length === 1) {
                onBankAccountId(matches[0].id);
              } else {
                onBankAccountId("");
              }
            }}
          >
            <option value="">All / Select Bank Name</option>
            {bankChoices.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}{b.accountsCount === 0 ? " (No receiving account)" : ` (${b.accountsCount})`}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      {method !== "cash" ? (
        <Field label={`${methodLabel} Receiving Account *`}>
          <select
            className="gp-input"
            required
            value={bankAccountId}
            disabled={loading || accountsBlocked}
            onChange={(e) => onBankAccountId(e.target.value)}
          >
            <option value="">Select {methodLabel} account</option>
            {methodAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.label}
              </option>
            ))}
          </select>
          {loading ? <p className="text-xs text-slate-500">Loading payment accounts…</p> : null}
          {error ? <p className="text-xs font-semibold text-rose-700">{error}</p> : null}
          {accountsBlocked ? (
            <p className="text-xs font-semibold text-rose-700">
              {method === "bank" && effectiveBankName
                ? `No active receiving account configured for ${effectiveBankName}. `
                : `No active ${methodLabel} accounts configured. `}
              {canManage ? (
                <Link href="/travel/accounting-controls#payment-accounts" className="underline">
                  Set up in Payment Accounts
                </Link>
              ) : (
                "Ask an authorized administrator to configure a receiving account."
              )}
            </p>
          ) : canManage ? (
            <p className="text-xs text-slate-500">
              Need another account?{" "}
              <Link href="/travel/accounting-controls#payment-accounts" className="font-semibold text-[#0369A1] underline">
                Manage Payment Accounts
              </Link>
            </p>
          ) : null}
        </Field>
      ) : null}

      <Field label={method !== "cash" ? "Transaction Ref *" : "Transaction Ref"}>
        <input
          className="gp-input"
          required={method !== "cash"}
          value={transactionRef}
          onChange={(e) => onTransactionRef(e.target.value)}
          placeholder={method !== "cash" ? `${methodLabel} reference` : "Optional reference"}
        />
      </Field>

      {amount > 0 && target ? (
        <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-950">
          {moneyTk(amount)} will be {verb} {target}.
        </p>
      ) : null}
      {method === "cash" && !loading && !cash && !error ? (
        <p className="text-xs font-semibold text-rose-700">No active cash account is configured.</p>
      ) : null}
    </div>
  );
}
