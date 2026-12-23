"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Banknote, CheckCircle2, Plus, Receipt, Trash2, Wallet } from "lucide-react";
import { Field, Modal } from "@/components/ui";
import { usePaymentAccounts, type BankDirectoryOption } from "@/components/travel/PaymentAccountFields";
import { moneyTk, newIdempotencyKey } from "@/components/travel/TravelUI";
import { BRAND } from "@/lib/brand";
import { TRAVEL_PAYMENT_METHODS, TRAVEL_PAYMENT_METHOD_LABELS, type TravelPaymentMethod } from "@/lib/travel/payment-methods";

export type PayInvoiceLike = {
  _id: string;
  invoiceNo: string;
  passengerId?: { _id?: string; fullName?: string } | null;
  agentId?: { name?: string } | null;
  clientType?: string;
  subtotal?: number;
  discount?: number;
  tax?: number;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: string;
  paymentDate?: string;
  passengerShares?: Array<{
    _id?: string;
    passengerId?: string;
    passengerName?: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: string;
  }>;
};

type Line = {
  key: string;
  method: TravelPaymentMethod;
  amount: string;
  bankName: string;
  bankAccountId: string;
  transactionRef: string;
};

type CommittedReceipt = {
  opKey: string;
  data: { payment?: { receiptNo?: string; allocations?: Array<Record<string, unknown>> }; invoice?: Record<string, unknown> } | null;
  amounts: {
    paymentsTotal: number;
    extraDiscount: number;
    remainingDue: number;
    cashTotal: number;
    bankTotal: number;
    mobileTotal: number;
    cumulativePaid: number;
    netPayable: number;
  };
  message: string;
};

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0;
}

function esc(v: unknown): string {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function printDocument(html: string) {
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 60000);
  }, 400);
}

export default function RecordPaymentModal({
  open,
  invoice,
  canApplyDiscount,
  agents = [],
  defaultPassengerId,
  onClose,
  onPaid,
  onCommitted,
}: {
  open: boolean;
  invoice: PayInvoiceLike | null;
  canApplyDiscount: boolean;
  agents?: { _id: string; name: string; agentCode?: string }[];
  defaultPassengerId?: string;
  onClose: () => void;
  onPaid: (message: string) => void;
  onCommitted?: (message: string) => void;
}) {
  const [lines, setLines] = useState<Line[]>([{ key: "l1", method: "cash", amount: "", bankName: "", bankAccountId: "", transactionRef: "" }]);
  const [discountType, setDiscountType] = useState<"none" | "fixed" | "percent">("none");
  const [discountValue, setDiscountValue] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [payerAgentId, setPayerAgentId] = useState("");
  const [note, setNote] = useState("");
  const [opKey, setOpKey] = useState("");
  const [shareAmounts, setShareAmounts] = useState<Record<string, string>>({});
  const [committedReceipt, setCommittedReceipt] = useState<CommittedReceipt | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { banks, bankNames, canManage, loading: banksLoading, error: banksError } = usePaymentAccounts(open);
  const initializedForRef = useRef("");

  useEffect(() => {
    if (!open) {
      initializedForRef.current = "";
      return;
    }
    const initKey = `${invoice?._id || ""}:${defaultPassengerId || ""}`;
    if (initializedForRef.current === initKey) return;
    initializedForRef.current = initKey;
    const t = setTimeout(() => {
      const sharesList = Array.isArray(invoice?.passengerShares) ? invoice!.passengerShares! : [];
      const matchingShare = defaultPassengerId
        ? sharesList.find((s) => String(s.passengerId || "") === String(defaultPassengerId))
        : null;
      const defaultAmt = matchingShare && num(matchingShare.outstandingAmount) > 0
        ? String(matchingShare.outstandingAmount)
        : String(invoice?.outstandingAmount ?? "");
      const initialShares: Record<string, string> = {};
      if (matchingShare?._id && num(matchingShare.outstandingAmount) > 0) {
        initialShares[String(matchingShare._id)] = String(matchingShare.outstandingAmount);
      }
      setLines([{ key: `l${Date.now()}`, method: "cash", amount: defaultAmt, bankName: "", bankAccountId: "", transactionRef: "" }]);
      setDiscountType("none");
      setDiscountValue("");
      setDiscountReason("");
      setPaymentDate(new Date().toISOString().slice(0, 10));
      setPayerAgentId("");
      setNote("");
      setError("");
      setCommittedReceipt(null);
      setOpKey(newIdempotencyKey("pay"));
      setShareAmounts(initialShares);
      setBusy(false);
    }, 0);
    return () => clearTimeout(t);
  }, [open, invoice, defaultPassengerId]);

  const outstanding = num(invoice?.outstandingAmount);
  const subtotal = num(invoice?.subtotal ?? (num(invoice?.totalAmount) + num(invoice?.discount)));
  const existingDiscount = num(invoice?.discount);
  const previousPayments = num(invoice?.paidAmount);
  const shares = Array.isArray(invoice?.passengerShares) ? invoice!.passengerShares! : [];
  const isShared = shares.length > 0;
  const shareAmountTotal = num(Object.values(shareAmounts).reduce((sum, value) => sum + num(value), 0));
  const manualShareMode = Object.values(shareAmounts).some((value) => num(value) > 0);

  const paymentsTotal = useMemo(() => num(lines.reduce((sum, l) => sum + num(l.amount), 0)), [lines]);
  const cashTotal = useMemo(() => num(lines.filter((l) => l.method === "cash").reduce((s, l) => s + num(l.amount), 0)), [lines]);
  const bankTotal = useMemo(() => num(lines.filter((l) => l.method === "bank").reduce((s, l) => s + num(l.amount), 0)), [lines]);
  const mobileTotal = useMemo(() => num(lines.filter((l) => l.method !== "cash" && l.method !== "bank").reduce((s, l) => s + num(l.amount), 0)), [lines]);

  const extraDiscount = useMemo(() => {
    if (discountType === "none") return 0;
    const v = num(discountValue);
    if (v <= 0) return 0;
    const raw = discountType === "percent" ? num((outstanding * v) / 100) : v;
    return Math.min(outstanding, Math.max(0, raw));
  }, [discountType, discountValue, outstanding]);

  const applied = num(paymentsTotal + extraDiscount);
  const remainingDue = num(Math.max(0, outstanding - applied));
  const netPayable = num(num(invoice?.totalAmount) - extraDiscount);
  const cumulativePaid = num(previousPayments + paymentsTotal);
  const statusAfter = remainingDue <= 0.005 ? "paid" : cumulativePaid > 0 ? "partial" : "unpaid";
  const discountSettledOnly = paymentsTotal <= 0 && extraDiscount > 0 && remainingDue <= 0.005;

  const bankChoices = useMemo<BankDirectoryOption[]>(() => {
    const out: BankDirectoryOption[] = [...bankNames];
    const activeBanks = banks.filter((b) => b.type === "bank");
    for (const acct of activeBanks) {
      const grp = acct.bankGroup || acct.name;
      if (grp && !out.some((b) => b.name.toLowerCase() === grp.toLowerCase())) {
        out.push({
          name: grp,
          accountsCount: activeBanks.filter((a) => (a.bankGroup || a.name).toLowerCase() === grp.toLowerCase()).length,
        });
      }
    }
    return out;
  }, [bankNames, banks]);

  function addLine(method: TravelPaymentMethod) {
    setLines((prev) => [...prev, { key: `l${Date.now()}${prev.length}`, method, amount: "", bankName: "", bankAccountId: "", transactionRef: "" }]);
  }
  function removeLine(key: string) {
    setLines((prev) => (prev.length === 1 ? prev : prev.filter((l) => l.key !== key)));
  }
  function updateLine(key: string, patch: Partial<Line>) {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function fillRemaining() {
    setLines((prev) => {
      const idx = prev.map((l) => num(l.amount) > 0).lastIndexOf(true);
      const target = idx >= 0 ? idx : 0;
      return prev.map((l, i) => (i === target ? { ...l, amount: String(remainingDue > 0 ? num(remainingDue + num(l.amount)) : outstanding) } : l));
    });
  }

  function fillShareAllocations() {
    let remaining = paymentsTotal;
    const next: Record<string, string> = {};
    for (const share of shares) {
      if (remaining <= 0.005) break;
      const take = num(Math.min(Math.max(0, num(share.outstandingAmount)), remaining));
      if (take > 0) next[String(share._id || "")] = String(take);
      remaining = num(remaining - take);
    }
    setShareAmounts(next);
  }

  function printReceipt(result: { payment?: { receiptNo?: string; allocations?: Array<Record<string, unknown>> }; invoice?: Record<string, unknown> } | null, amounts: { paymentsTotal: number; extraDiscount: number; remainingDue: number; cashTotal: number; bankTotal: number; mobileTotal: number; cumulativePaid: number; netPayable: number }) {
    if (!invoice) return;
    const r = result || {};
    const payment = r.payment || {};
    const allocs = Array.isArray(payment.allocations) && payment.allocations.length
      ? payment.allocations
      : [{ method: lines.find((l) => num(l.amount) > 0)?.method || "cash", amount: amounts.paymentsTotal }];
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Payment Receipt ${esc(payment.receiptNo || "")}</title>
      <style>body{font-family:Arial;margin:22px;color:#0f172a}.head{display:flex;justify-content:space-between;border-bottom:2px solid #0b1120;padding-bottom:10px;margin-bottom:12px}h1{font-size:18px;margin:0 0 2px}.sub{font-size:11px;color:#475569}table{width:100%;border-collapse:collapse;font-size:11px;margin:10px 0}th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left}th{background:#f1f5f9}.right{text-align:right}.total{font-weight:700;font-size:13px;text-align:right;margin-top:6px}@page{size:A5;margin:10mm}</style></head><body>
      <div class="head"><div style="display:flex;align-items:center;gap:8px;background:#fff;padding:4px 8px;border:1px solid #e2e8f0;border-radius:8px"><img src="/shukran-air-logo.png" style="height:36px;width:auto;object-fit:contain" alt="Shukran"/><span style="display:inline-block;width:1px;height:26px;background:#cbd5e1"></span><img src="/separa-overseas-logo.png" style="height:36px;width:auto;object-fit:contain" alt="Separa Overseas"/></div><div class="right"><strong>${esc(BRAND.company)}</strong><br/><span class="sub">${esc(BRAND.documentTagline)}</span></div></div>
      <h1>Payment Receipt</h1>
      <p class="sub">Receipt ${esc(payment.receiptNo || "—")} · ${esc(invoice.invoiceNo)} · ${esc(invoice.passengerId?.fullName || "Passenger")} · ${esc(invoice.paymentDate || new Date().toLocaleDateString())}</p>
      <table><thead><tr><th>Method</th><th>Account / Reference</th><th class="right">Amount</th></tr></thead><tbody>
      ${allocs.map((a) => `<tr><td>${esc(String(a.method || "").toUpperCase())}</td><td>${esc([a.bankName, a.transactionRef].filter(Boolean).join(" · "))}</td><td class="right">${esc(moneyTk(a.amount))}</td></tr>`).join("")}
      </tbody></table>
      <table><tbody>
        <tr><td>Original Amount</td><td class="right">${esc(moneyTk(subtotal))}</td></tr>
        <tr><td>Existing Discount</td><td class="right">${esc(moneyTk(existingDiscount))}</td></tr>
        <tr><td>Additional Discount</td><td class="right">${esc(moneyTk(amounts.extraDiscount))}</td></tr>
        <tr><td>Net Payable</td><td class="right">${esc(moneyTk(amounts.netPayable))}</td></tr>
        <tr><td>Payment This Receipt (Cash ${esc(moneyTk(amounts.cashTotal))} + Bank ${esc(moneyTk(amounts.bankTotal))} + Mobile ${esc(moneyTk(amounts.mobileTotal))})</td><td class="right">${esc(moneyTk(amounts.paymentsTotal))}</td></tr>
        <tr><td>Cumulative Paid</td><td class="right">${esc(moneyTk(amounts.cumulativePaid))}</td></tr>
        <tr><td><strong>Remaining Due</strong></td><td class="right"><strong>${esc(moneyTk(amounts.remainingDue))}</strong></td></tr>
      </tbody></table>
      <p class="total">${amounts.remainingDue <= 0.005 ? (amounts.extraDiscount > 0 && amounts.paymentsTotal <= 0 ? "Settled by approved discount" : "Paid in full") : "Partially Paid"}</p>
      </body></html>`;
    printDocument(html);
  }

  async function submit(print: boolean) {
    if (!invoice || busy) return;
    if (committedReceipt && committedReceipt.opKey === opKey) {
      if (print) {
        printReceipt(committedReceipt.data, committedReceipt.amounts);
      } else {
        onPaid(committedReceipt.message);
      }
      return;
    }
    setError("");
    const validLines = lines.filter((l) => num(l.amount) > 0);
    for (const line of validLines) {
      if (line.method !== "cash" && !line.bankAccountId) {
        setError(`Select a ${TRAVEL_PAYMENT_METHOD_LABELS[line.method]} account for every non-cash payment line.`);
        return;
      }
      if (num(line.amount) <= 0) {
        setError("Each payment line must be a positive amount.");
        return;
      }
    }
    const discountInvalid = discountType !== "none" && num(discountValue) <= 0;
    if (discountInvalid) {
      setError("Enter a discount value greater than zero.");
      return;
    }
    if (validLines.length === 0 && extraDiscount <= 0) {
      setError("Add at least one Cash, Bank or Mobile Banking payment line (or an approved discount settlement).");
      return;
    }
    if (extraDiscount > 0 && discountType !== "none" && !canApplyDiscount) {
      setError("You are not authorized to apply discounts.");
      return;
    }
    if (extraDiscount > 0 && discountReason.trim().length < 3) {
      setError("A discount reason is required.");
      return;
    }
    if (discountType === "percent" && num(discountValue) > 100) {
      setError("Percentage discount cannot exceed 100%.");
      return;
    }
    if (applied > outstanding + 0.005) {
      setError("Payment and discount together cannot exceed the current outstanding amount.");
      return;
    }
    if (validLines.length === 0 && remainingDue > 0.005) {
      setError("A discount without a payment line must settle the remaining balance.");
      return;
    }
    if (isShared && manualShareMode) {
      if (Math.abs(shareAmountTotal - paymentsTotal) > 0.01) {
        setError("Passenger allocations must add up to the payment total.");
        return;
      }
      for (const share of shares) {
        const amount = num(shareAmounts[String(share._id || "")]);
        if (amount > num(share.outstandingAmount) + 0.005) {
          setError(`${share.passengerName || "Passenger"} allocation exceeds their outstanding balance.`);
          return;
        }
      }
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/travel/invoices/${invoice._id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payments: validLines.map((l) => ({
            method: l.method,
            amount: num(l.amount),
            bankAccountId: l.method !== "cash" ? l.bankAccountId : undefined,
            transactionRef: l.transactionRef,
          })),
          discount: extraDiscount > 0 ? { type: discountType, value: num(discountValue), reason: discountReason.trim() } : undefined,
          paymentDate,
          note,
          payerAgentId: payerAgentId || undefined,
          passengerAllocations: isShared && manualShareMode
            ? shares
                .filter((share) => num(shareAmounts[String(share._id || "")]) > 0)
                .map((share) => ({
                  shareId: String(share._id || ""),
                  passengerId: share.passengerId,
                  amount: num(shareAmounts[String(share._id || "")]),
                }))
            : undefined,
          idempotencyKey: opKey,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Payment failed");
      const receiptNo = json?.data?.payment?.receiptNo ? `Receipt ${json.data.payment.receiptNo}. ` : "";
      const parts = [];
      if (paymentsTotal > 0) parts.push(`${moneyTk(paymentsTotal)} received`);
      if (extraDiscount > 0) parts.push(`${moneyTk(extraDiscount)} discount applied`);
      parts.push(`${moneyTk(remainingDue)} remaining`);
      const summaryMessage = `${receiptNo}${parts.join(" · ")}.`;
      const amountsSnapshot = { paymentsTotal, extraDiscount, remainingDue, cashTotal, bankTotal, mobileTotal, cumulativePaid, netPayable };
      if (print) {
        setCommittedReceipt({
          opKey,
          data: json?.data || null,
          amounts: amountsSnapshot,
          message: summaryMessage,
        });
        printReceipt(json?.data || null, amountsSnapshot);
        setBusy(false);
        onCommitted?.(summaryMessage);
        return;
      }
      setBusy(false);
      onPaid(summaryMessage);
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : "Payment could not be saved.");
    }
  }

  function handleCloseModal() {
    if (busy) return;
    if (committedReceipt) {
      onPaid(committedReceipt.message);
      return;
    }
    onClose();
  }

  return (
    <Modal open={open} title={invoice ? `Record Payment — ${invoice.invoiceNo}` : "Record Payment"} onClose={handleCloseModal} wide scrollBody>
      {invoice ? (
        <div className="space-y-3">
          <div className="rounded-2xl border border-[#1E293B] px-4 py-3 text-white" style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 55%, #0B2B45 100%)" }}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[0.66rem] font-extrabold uppercase tracking-[0.16em] text-[#38BDF8]">Invoice {invoice.invoiceNo}</p>
                <p className="mt-0.5 text-sm font-extrabold">{invoice.passengerId?.fullName || "Passenger"}</p>
                <p className="text-[11px] text-[#CBD5E1]">{invoice.agentId?.name || invoice.clientType || "direct"} · Due {moneyTk(outstanding)}</p>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="rounded-full bg-white/10 px-2.5 py-1 font-bold">Original {moneyTk(subtotal)}</span>
                <span className="rounded-full bg-white/10 px-2.5 py-1 font-bold">Paid {moneyTk(previousPayments)}</span>
                <span className="rounded-full bg-rose-500/20 px-2.5 py-1 font-extrabold text-rose-200">Due {moneyTk(outstanding)}</span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-[#BAE6FD] bg-[#F0F9FF] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0369A1]">Payment Method Split</p>
              <div className="flex items-center gap-1.5">
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => addLine("cash")}><Plus className="h-3.5 w-3.5" /> Add Payment Method</button>
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={fillRemaining}>Fill Remaining</button>
              </div>
            </div>
            <div className="mt-2 space-y-2">
              {lines.map((line, i) => {
                const activeForBank = banks.filter((b) => b.type === "bank");
                const selectedAcct = line.method !== "cash" ? banks.find((b) => b.id === line.bankAccountId) || null : null;
                const effectiveBankName = line.method === "bank" ? (line.bankName || selectedAcct?.bankGroup || selectedAcct?.name || "") : "";
                const matchingAccounts = line.method === "cash"
                  ? []
                  : line.method === "bank"
                    ? (effectiveBankName
                        ? activeForBank.filter((b) => (b.bankGroup || b.name).toLowerCase() === effectiveBankName.toLowerCase())
                        : activeForBank)
                    : banks.filter((b) => b.type === line.method);
                const missingAccountMsg =
                  line.method === "bank" && effectiveBankName && matchingAccounts.length === 0 && !banksLoading
                    ? `No active receiving account configured for ${effectiveBankName}.`
                    : line.method !== "cash" && matchingAccounts.length === 0 && !banksLoading
                      ? (banksError || `No active ${TRAVEL_PAYMENT_METHOD_LABELS[line.method]} accounts configured.`)
                      : "";

                return (
                <div key={line.key} className={`rounded-xl border p-2.5 ${line.method === "cash" ? "border-emerald-200 bg-emerald-50/60" : line.method === "bank" ? "border-blue-200 bg-blue-50/60" : "border-violet-200 bg-violet-50/60"}`}>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-2">
                      <Field label={`Method ${i + 1}`}>
                        <select className="gp-input" disabled={Boolean(committedReceipt)} value={line.method} onChange={(e) => updateLine(line.key, { method: e.target.value as TravelPaymentMethod, bankName: "", bankAccountId: "", transactionRef: "" })}>
                          {TRAVEL_PAYMENT_METHODS.map((value) => (
                            <option key={value} value={value}>{TRAVEL_PAYMENT_METHOD_LABELS[value]}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Amount (BDT)">
                        <input type="number" min="0" step="0.01" className="gp-input" disabled={Boolean(committedReceipt)} value={line.amount} onChange={(e) => updateLine(line.key, { amount: e.target.value })} />
                      </Field>
                    </div>
                    {line.method === "bank" ? (
                      <>
                        <div className="sm:col-span-2">
                          <Field label="Bank Name">
                            <select
                              className="gp-input"
                              disabled={Boolean(committedReceipt) || banksLoading}
                              value={effectiveBankName}
                              onChange={(e) => {
                                const nextBank = e.target.value;
                                if (!nextBank) {
                                  updateLine(line.key, { bankName: "", bankAccountId: "" });
                                  return;
                                }
                                const matches = activeForBank.filter(
                                  (b) => (b.bankGroup || b.name).toLowerCase() === nextBank.toLowerCase(),
                                );
                                updateLine(line.key, {
                                  bankName: nextBank,
                                  bankAccountId: matches.length === 1 ? matches[0].id : "",
                                });
                              }}
                            >
                              <option value="">All Banks</option>
                              {bankChoices.map((b) => (
                                <option key={b.name} value={b.name}>
                                  {b.name}{b.accountsCount === 0 ? " (Unconfigured)" : ` (${b.accountsCount})`}
                                </option>
                              ))}
                            </select>
                          </Field>
                        </div>
                        <div className="sm:col-span-3">
                          <Field label="Bank Account">
                            <select
                              className="gp-input"
                              disabled={Boolean(committedReceipt) || banksLoading || matchingAccounts.length === 0}
                              value={line.bankAccountId}
                              onChange={(e) => updateLine(line.key, { bankAccountId: e.target.value })}
                            >
                              <option value="">Select Bank account</option>
                              {matchingAccounts.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                            </select>
                          </Field>
                        </div>
                        <div className="sm:col-span-2">
                          <Field label="Transaction Ref">
                            <input className="gp-input" disabled={Boolean(committedReceipt)} value={line.transactionRef} onChange={(e) => updateLine(line.key, { transactionRef: e.target.value })} />
                          </Field>
                        </div>
                      </>
                    ) : line.method !== "cash" ? (
                      <>
                        <div className="sm:col-span-5">
                          <Field label={`${TRAVEL_PAYMENT_METHOD_LABELS[line.method]} Account`}>
                            <select className="gp-input" disabled={Boolean(committedReceipt) || banksLoading || matchingAccounts.length === 0} value={line.bankAccountId} onChange={(e) => updateLine(line.key, { bankAccountId: e.target.value })}>
                              <option value="">Select {TRAVEL_PAYMENT_METHOD_LABELS[line.method]} account</option>
                              {matchingAccounts.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                            </select>
                          </Field>
                        </div>
                        <div className="sm:col-span-2">
                          <Field label="Transaction Ref">
                            <input className="gp-input" disabled={Boolean(committedReceipt)} value={line.transactionRef} onChange={(e) => updateLine(line.key, { transactionRef: e.target.value })} />
                          </Field>
                        </div>
                      </>
                    ) : (
                      <div className="sm:col-span-7 flex items-end">
                        <p className="rounded-lg border border-emerald-200 bg-white px-2.5 py-2 text-[11px] font-semibold text-emerald-800">
                          <Wallet className="mr-1 inline h-3.5 w-3.5" /> Cash in Hand · {cashTotal > 0 ? moneyTk(cashTotal) : "—"}
                        </p>
                      </div>
                    )}
                    <div className="sm:col-span-1 flex items-end justify-end">
                      {lines.length > 1 && !committedReceipt ? (
                        <button type="button" className="gp-btn gp-btn-ghost px-2" title="Remove payment method" onClick={() => removeLine(line.key)}><Trash2 className="h-3.5 w-3.5" /></button>
                      ) : null}
                    </div>
                  </div>
                  {missingAccountMsg ? (
                    <p className="mt-1 text-[11px] font-semibold text-rose-700">
                      {missingAccountMsg}{" "}
                      {canManage ? (
                        <Link href="/travel/accounting-controls#payment-accounts" className="underline text-[#0369A1]">
                          Set up in Payment Accounts
                        </Link>
                      ) : null}
                    </p>
                  ) : null}
                </div>
                );
              })}
            </div>
          </div>

          {isShared ? (
            <div className="rounded-2xl border border-[#BAE6FD] bg-[#F0F9FF] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-wider text-[#0369A1]">Passenger Allocation</p>
                  <p className="text-[11px] text-[#475569]">Leave all blank to allocate in passenger order, or enter each passenger&apos;s share.</p>
                </div>
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={fillShareAllocations}>Auto Allocate (FIFO)</button>
              </div>
              <div className="mt-2 space-y-2">
                {shares.map((share) => (
                  <div key={String(share._id || share.passengerId || share.passengerName)} className="grid grid-cols-1 gap-2 rounded-xl border border-[#BAE6FD] bg-white p-2.5 sm:grid-cols-12 sm:items-end">
                    <div className="sm:col-span-6">
                      <p className="text-xs font-bold text-[#0F172A]">{share.passengerName || "Passenger"}</p>
                      <p className="text-[11px] text-[#64748B]">Total {moneyTk(share.totalAmount)} · Outstanding {moneyTk(share.outstandingAmount)}</p>
                    </div>
                    <div className="sm:col-span-3">
                      <Field label="Allocate Payment (BDT)">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          max={share.outstandingAmount}
                          className="gp-input"
                          value={shareAmounts[String(share._id || "")] || ""}
                          onChange={(e) => setShareAmounts((prev) => ({ ...prev, [String(share._id || "")]: e.target.value }))}
                          placeholder="Auto"
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-3 text-right text-[11px]">
                      {manualShareMode
                        ? <span className="font-bold text-[#0369A1]">Manual: {moneyTk(shareAmountTotal)} / {moneyTk(paymentsTotal)}</span>
                        : <span className="font-semibold text-[#64748B]">Automatic allocation</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {canApplyDiscount && !isShared ? (
            <div className="rounded-2xl border border-[#DDD6FE] bg-[#F5F3FF] p-3">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#6D28D9]">Discount / Concession</p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <Field label="Discount Type">
                    <select className="gp-input" value={discountType} onChange={(e) => setDiscountType(e.target.value as "none" | "fixed" | "percent")}>
                      <option value="none">No additional discount</option>
                      <option value="fixed">Fixed Amount (BDT)</option>
                      <option value="percent">Percentage (%)</option>
                    </select>
                  </Field>
                </div>
                <div className="sm:col-span-3">
                  <Field label={discountType === "percent" ? "Discount (%)" : "Discount (BDT)"}>
                    <input type="number" min="0" step="0.01" className="gp-input" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} disabled={discountType === "none"} placeholder={discountType === "percent" ? "e.g. 5" : "e.g. 10000"} />
                  </Field>
                </div>
                <div className="sm:col-span-6">
                  <Field label="Discount Reason (required)">
                    <input className="gp-input" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} disabled={discountType === "none"} placeholder="e.g. Management-approved concession" />
                  </Field>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-[#6D28D9]">Discounts reduce the receivable and net revenue. They are not counted as cash or bank collections.</p>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <div className="sm:col-span-3">
              <Field label="Payment Date"><input type="date" className="gp-input" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} /></Field>
            </div>
            <div className="sm:col-span-4">
              <Field label="Paid By (Agent, optional)">
                <select className="gp-input" value={payerAgentId} onChange={(e) => setPayerAgentId(e.target.value)}>
                  <option value="">Default (billed client / passenger)</option>
                  {agents.map((a) => <option key={a._id} value={a._id}>{a.name}{a.agentCode ? ` (${a.agentCode})` : ""}</option>)}
                </select>
                <p className="mt-1 text-[0.66rem] text-[#64748B]">Recorded on this receipt only. It does not create a new agent receivable.</p>
              </Field>
            </div>
            <div className="sm:col-span-5">
              <Field label="Note"><input className="gp-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note" /></Field>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#475569]">Live Calculation</p>
            <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-4">
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Original Amount</span><b>{moneyTk(subtotal)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Existing Discount</span><b>{moneyTk(existingDiscount)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Previous Payments</span><b>{moneyTk(previousPayments)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Current Cash</span><b className="text-emerald-700">{moneyTk(cashTotal)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Current Bank</span><b className="text-blue-700">{moneyTk(bankTotal)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Current Mobile Banking</span><b className="text-violet-700">{moneyTk(mobileTotal)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Payment Total</span><b>{moneyTk(paymentsTotal)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Additional Discount</span><b className="text-[#6D28D9]">{moneyTk(extraDiscount)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Net Payable</span><b>{moneyTk(netPayable)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Cumulative Paid</span><b className="text-emerald-700">{moneyTk(cumulativePaid)}</b></div>
              <div className="flex justify-between gap-2"><span className="text-[#64748B]">Remaining Due</span><b className={remainingDue > 0 ? "text-rose-700" : "text-emerald-700"}>{moneyTk(remainingDue)}</b></div>
              <div className="flex justify-between gap-2 sm:col-span-2">
                <span className="text-[#64748B]">Status after posting</span>
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[0.65rem] font-extrabold uppercase ${remainingDue <= 0.005 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : cumulativePaid > 0 ? "border-amber-200 bg-amber-50 text-amber-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>
                  {discountSettledOnly ? "Settled by discount" : statusAfter === "paid" ? "Paid" : statusAfter === "partial" ? "Partially Paid" : "Unpaid"}
                </span>
              </div>
            </div>
          </div>

          {committedReceipt ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{committedReceipt.message} Printing again will not post a duplicate receipt.</span>
            </div>
          ) : null}

          {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p> : null}

          <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] bg-white/95 pb-1 pt-3">
            {committedReceipt ? (
              <>
                <button type="button" className="gp-btn gp-btn-primary" onClick={() => printReceipt(committedReceipt.data, committedReceipt.amounts)}>
                  <Receipt className="h-4 w-4" /> Reprint Receipt
                </button>
                <button type="button" className="gp-btn gp-btn-ghost" onClick={handleCloseModal}>Done</button>
              </>
            ) : (
              <>
                <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={handleCloseModal}>Cancel</button>
                <button type="button" className="gp-btn gp-btn-primary" disabled={busy} onClick={() => void submit(true)}>
                  <Receipt className="h-4 w-4" /> {busy ? "Saving..." : "Record Payment & Print Receipt"}
                </button>
                <button type="button" className="gp-btn gp-btn-primary" disabled={busy} onClick={() => void submit(false)}>
                  <Banknote className="h-4 w-4" /> {busy ? "Saving..." : "Record Payment"}
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
