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
  label: string;
  accountNoMasked: string;
  balance: number;
  type: string;
};

type AccountPayload = {
  banks: PaymentAccountOption[];
  cash: PaymentAccountOption | null;
  canManage?: boolean;
};

export function usePaymentAccounts(enabled: boolean) {
  const [banks, setBanks] = useState<PaymentAccountOption[]>([]);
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
        setCash(json.cash || null);
        setCanManage(Boolean(json.canManage));
      } catch (err: unknown) {
        if (cancelled) return;
        setBanks([]);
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

  return { banks, cash, canManage, loading: !loaded || loading, error };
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
  const { banks, cash, canManage, loading, error } = usePaymentAccounts(enabled);
  const methodAccounts = method === "cash" ? [] : banks.filter((account) => account.type === method);
  const selected = methodAccounts.find((account) => account.id === bankAccountId) || null;
  const target = method === "cash" ? cash?.label || cash?.name || "" : selected?.label || "";
  const verb = direction === "in" ? "added to" : "deducted from";
  const accountsBlocked = method !== "cash" && !loading && !error && methodAccounts.length === 0;
  const methodLabel = TRAVEL_PAYMENT_METHOD_LABELS[method];

  return (
    <div className="space-y-3">
      <Field label="Method">
        <select
          className="gp-input"
          value={method}
          onChange={(e) => {
            const next = e.target.value as TravelPaymentMethod;
            onMethodChange(next);
            onBankAccountId("");
          }}
        >
          {TRAVEL_PAYMENT_METHODS.map((value) => (
            <option key={value} value={value}>{TRAVEL_PAYMENT_METHOD_LABELS[value]}</option>
          ))}
        </select>
      </Field>

      {method !== "cash" ? (
        <Field label={`${methodLabel} Account *`}>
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
              No active {methodLabel} accounts configured.{" "}
              {canManage ? (
                <Link href="/travel/finance#bank-accounts" className="underline">
                  Manage Payment Accounts
                </Link>
              ) : null}
            </p>
          ) : canManage ? (
            <p className="text-xs text-slate-500">
              Need another account?{" "}
              <Link href="/travel/finance#bank-accounts" className="font-semibold text-[#0369A1] underline">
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
