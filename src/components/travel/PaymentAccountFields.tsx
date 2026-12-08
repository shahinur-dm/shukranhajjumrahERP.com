"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Field } from "@/components/ui";
import { moneyTk } from "@/components/travel/TravelUI";

export type PaymentAccountOption = {
  id: string;
  name: string;
  label: string;
  accountNoMasked: string;
  balance: number;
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
  method: "cash" | "bank";
  onMethodChange: (method: "cash" | "bank") => void;
  bankAccountId: string;
  onBankAccountId: (id: string) => void;
  transactionRef: string;
  onTransactionRef: (value: string) => void;
  amount: number;
  direction: "in" | "out";
  enabled: boolean;
}) {
  const { banks, cash, canManage, loading, error } = usePaymentAccounts(enabled);
  const selected = banks.find((bank) => bank.id === bankAccountId) || null;
  const target = method === "bank" ? selected?.label : cash?.label || cash?.name || "";
  const verb = direction === "in" ? "added to" : "deducted from";
  const bankBlocked = method === "bank" && !loading && !error && banks.length === 0;

  return (
    <div className="space-y-3">
      <Field label="Method">
        <select
          className="gp-input"
          value={method}
          onChange={(e) => {
            const next = e.target.value === "bank" ? "bank" : "cash";
            onMethodChange(next);
            if (next === "cash") onBankAccountId("");
          }}
        >
          <option value="cash">Cash</option>
          <option value="bank">Bank</option>
        </select>
      </Field>

      {method === "bank" ? (
        <Field label="Bank Account *">
          <select
            className="gp-input"
            required
            value={bankAccountId}
            disabled={loading || bankBlocked}
            onChange={(e) => onBankAccountId(e.target.value)}
          >
            <option value="">Select bank account</option>
            {banks.map((bank) => (
              <option key={bank.id} value={bank.id}>
                {bank.label}
              </option>
            ))}
          </select>
          {loading ? <p className="text-xs text-slate-500">Loading bank accounts…</p> : null}
          {error ? <p className="text-xs font-semibold text-rose-700">{error}</p> : null}
          {bankBlocked ? (
            <p className="text-xs font-semibold text-rose-700">
              No active bank accounts configured.{" "}
              {canManage ? (
                <Link href="/travel/finance#bank-accounts" className="underline">
                  Manage Bank Accounts
                </Link>
              ) : null}
            </p>
          ) : canManage ? (
            <p className="text-xs text-slate-500">
              Need another account?{" "}
              <Link href="/travel/finance#bank-accounts" className="font-semibold text-[#0369A1] underline">
                Manage Bank Accounts
              </Link>
            </p>
          ) : null}
        </Field>
      ) : null}

      <Field label={method === "bank" ? "Transaction Ref *" : "Transaction Ref"}>
        <input
          className="gp-input"
          required={method === "bank"}
          value={transactionRef}
          onChange={(e) => onTransactionRef(e.target.value)}
          placeholder={method === "bank" ? "Bank reference" : "Optional reference"}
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
