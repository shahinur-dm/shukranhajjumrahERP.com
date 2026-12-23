"use client";

import { FormEvent, useState } from "react";
import { Field, Modal } from "@/components/ui";
import { PaymentAccountFields } from "@/components/travel/PaymentAccountFields";
import { moneyTk, newIdempotencyKey } from "@/components/travel/TravelUI";
import type { TravelPaymentMethod } from "@/lib/travel/payment-methods";
import type { AirTicketRow } from "./types";

type Mode = "customer_payment" | "vendor_payment" | "customer_refund" | "vendor_refund";

export function TicketPaymentModal({
  open,
  ticket,
  initialMode = "customer_payment",
  canVendorSettle = true,
  onClose,
  onCompleted,
}: {
  open: boolean;
  ticket: AirTicketRow | null;
  initialMode?: Mode;
  canVendorSettle?: boolean;
  onClose: () => void;
  onCompleted: (msg: string) => void;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [amount, setAmount] = useState(() => {
    if (!ticket) return "";
    if (initialMode === "vendor_payment") return String(ticket.vendorDueAmount || "");
    if (initialMode === "customer_refund") {
      return String(Math.max(0, ticket.customerPaidAmount - ticket.customerRefundedAmount) || "");
    }
    if (initialMode === "vendor_refund") {
      return String(Math.max(0, ticket.vendorPaidAmount - ticket.vendorRefundedAmount) || "");
    }
    return String(ticket.customerDueAmount || "");
  });
  const [method, setMethod] = useState<TravelPaymentMethod>("cash");
  const [bankAccountId, setBankAccountId] = useState("");
  const [transactionRef, setTransactionRef] = useState("");
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [markRefunded, setMarkRefunded] = useState(initialMode === "customer_refund");
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey("tktpay"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (!ticket) return null;

  const isRefund = mode === "customer_refund" || mode === "vendor_refund";
  const isVendor = mode === "vendor_payment" || mode === "vendor_refund";
  const maxAllowed =
    mode === "customer_payment"
      ? ticket.customerDueAmount
      : mode === "vendor_payment"
        ? ticket.vendorDueAmount
        : mode === "customer_refund"
          ? Math.max(0, ticket.customerPaidAmount - ticket.customerRefundedAmount)
          : Math.max(0, ticket.vendorPaidAmount - ticket.vendorRefundedAmount);

  function switchMode(next: Mode) {
    if (!ticket) return;
    setMode(next);
    setError("");
    setIdempotencyKey(newIdempotencyKey("tktpay"));
    setMarkRefunded(next === "customer_refund");
    if (next === "customer_payment") setAmount(String(ticket.customerDueAmount || ""));
    else if (next === "vendor_payment") setAmount(String(ticket.vendorDueAmount || ""));
    else if (next === "customer_refund") {
      setAmount(String(Math.max(0, ticket.customerPaidAmount - ticket.customerRefundedAmount) || ""));
    } else {
      setAmount(String(Math.max(0, ticket.vendorPaidAmount - ticket.vendorRefundedAmount) || ""));
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!ticket) return;
    const amt = Number(amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Enter a valid positive amount.");
      return;
    }
    if (amt > maxAllowed + 0.005) {
      setError(`Amount cannot exceed ${moneyTk(maxAllowed)}.`);
      return;
    }
    if (method !== "cash" && !bankAccountId) {
      setError("Select an active payment account.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const endpoint = isRefund
        ? `/api/travel/air-tickets/${ticket.id}/refunds`
        : `/api/travel/air-tickets/${ticket.id}/payments`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          side: isVendor ? "vendor" : "customer",
          amount: amt,
          method,
          bankAccountId: method !== "cash" ? bankAccountId : undefined,
          transactionRef,
          txDate,
          note,
          markTicketRefunded: isRefund ? markRefunded : undefined,
          idempotencyKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Transaction failed.");
      onCompleted(
        `${isVendor ? "Vendor" : "Customer"} ${isRefund ? "refund" : "payment"} (${moneyTk(amt)}) recorded on ${ticket.ticketCode}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transaction failed.");
    } finally {
      setSaving(false);
    }
  }

  const isPkgIncluded = ticket.billingMode === "package_included";
  const tabs: Array<{ key: Mode; label: string; show: boolean }> = [
    { key: "customer_payment", label: "Customer Receipt", show: !isPkgIncluded },
    { key: "vendor_payment", label: "Vendor Settlement", show: canVendorSettle },
    { key: "customer_refund", label: "Customer Refund", show: canVendorSettle && !isPkgIncluded },
    { key: "vendor_refund", label: "Vendor Refund", show: canVendorSettle },
  ];

  return (
    <Modal
      open={open}
      title={`Ticket Settlement — ${ticket.ticketCode} (${ticket.passengerName})`}
      onClose={() => !saving && onClose()}
      compact
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        {isPkgIncluded ? (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
            This ticket is included in package invoice{" "}
            <b className="font-mono">{ticket.linkedInvoiceNo || "Smart Invoice"}</b>. Collect customer receipts on Smart Invoices; record vendor settlement or vendor refund here.
          </div>
        ) : null}
        <div className="flex flex-wrap gap-1.5">
          {tabs
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.key}
                type="button"
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                  mode === t.key ? "bg-[#0B0F19] text-white" : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
                }`}
                onClick={() => switchMode(t.key)}
              >
                {t.label}
              </button>
            ))}
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs space-y-1">
          <div className="flex justify-between">
            <span className="text-[#64748B]">Customer Total / Paid / Due</span>
            <span className="gp-money font-bold text-[#0F172A]">
              {moneyTk(ticket.customerTotalAmount)} / {moneyTk(ticket.customerPaidAmount)} /{" "}
              <b className="text-rose-700">{moneyTk(ticket.customerDueAmount)}</b>
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#64748B]">Vendor ({ticket.vendorName}) Total / Paid / Due</span>
            <span className="gp-money font-bold text-[#0F172A]">
              {moneyTk(ticket.vendorTotalPayable)} / {moneyTk(ticket.vendorPaidAmount)} /{" "}
              <b className="text-amber-700">{moneyTk(ticket.vendorDueAmount)}</b>
            </span>
          </div>
        </div>

        <div className="gp-form-grid">
          <Field label={`Amount (BDT) * (Max: ${moneyTk(maxAllowed)})`}>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={maxAllowed > 0 ? maxAllowed : undefined}
              required
              className="gp-input"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Transaction Date *">
            <input
              type="date"
              required
              className="gp-input"
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
            />
          </Field>
        </div>

        <PaymentAccountFields
          enabled={open}
          method={method}
          onMethodChange={setMethod}
          bankAccountId={bankAccountId}
          onBankAccountId={setBankAccountId}
          transactionRef={transactionRef}
          onTransactionRef={setTransactionRef}
          amount={Number(amount) || 0}
          direction={
            mode === "customer_payment" || mode === "vendor_refund" ? "in" : "out"
          }
        />

        {isRefund ? (
          <label className="flex items-center gap-2 text-xs font-semibold text-[#334155] cursor-pointer">
            <input
              type="checkbox"
              checked={markRefunded}
              onChange={(e) => setMarkRefunded(e.target.checked)}
            />
            Update ticket status to Refunded
          </label>
        ) : null}

        <Field label="Notes">
          <input
            className="gp-input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Receipt / settlement note..."
          />
        </Field>

        {error ? <p className="text-xs font-semibold text-rose-700">{error}</p> : null}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="gp-btn gp-btn-ghost" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || maxAllowed <= 0 || (method !== "cash" && !bankAccountId)}
            className="gp-btn gp-btn-primary"
          >
            {saving
              ? "Recording..."
              : isRefund
                ? "Record Refund"
                : mode === "vendor_payment"
                  ? "Settle Vendor"
                  : "Record Payment"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
