"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Building2, Plus, Search, Trash2 } from "lucide-react";
import { Field } from "@/components/ui";
import { usePaymentAccounts } from "@/components/travel/PaymentAccountFields";
import { moneyTk } from "@/components/travel/TravelUI";
import {
  TRAVEL_PAYMENT_METHODS,
  TRAVEL_PAYMENT_METHOD_LABELS,
  type TravelPaymentMethod,
} from "@/lib/travel/payment-methods";

export type MultiVendorOption = {
  _id: string;
  name: string;
  category?: string;
  advanceBalance?: number;
};

export type VendorCostDraftRow = {
  key: string;
  vendorId: string;
  serviceType: string;
  description: string;
  vendorRef: string;
  totalCost: string;
  previouslyPaid: string;
  newPayAmount: string;
  paymentMethod: TravelPaymentMethod;
  bankAccountId: string;
  paymentDate: string;
  transactionRef: string;
  notes: string;
  existingVendorBillId?: string;
  existingVendorBillNo?: string;
};

export function createEmptyVendorRow(serviceType = "other"): VendorCostDraftRow {
  return {
    key: `vr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    vendorId: "",
    serviceType,
    description: "",
    vendorRef: "",
    totalCost: "",
    previouslyPaid: "0",
    newPayAmount: "0",
    paymentMethod: "cash",
    bankAccountId: "",
    paymentDate: new Date().toISOString().slice(0, 10),
    transactionRef: "",
    notes: "",
  };
}

export function MultiVendorCostEditor({
  title = "Vendor Cost & Payment Management",
  addButtonLabel = "+ Add Vendor",
  vendors,
  rows,
  onChange,
  defaultServiceType = "other",
  showServiceType = true,
  netClientTotal = 0,
  agentCommission = 0,
  enabled = true,
}: {
  title?: string;
  addButtonLabel?: string;
  vendors: MultiVendorOption[];
  rows: VendorCostDraftRow[];
  onChange: (next: VendorCostDraftRow[]) => void;
  defaultServiceType?: string;
  showServiceType?: boolean;
  netClientTotal?: number;
  agentCommission?: number;
  enabled?: boolean;
}) {
  const [vendorSearch, setVendorSearch] = useState("");
  const accounts = usePaymentAccounts(enabled);

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    if (!q) return vendors;
    return vendors.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        String(v.category || "").toLowerCase().includes(q),
    );
  }, [vendors, vendorSearch]);

  const summary = useMemo(() => {
    let totalCost = 0;
    let totalPrevPaid = 0;
    let totalNewPay = 0;
    for (const r of rows) {
      totalCost += Math.max(0, Number(r.totalCost || 0));
      totalPrevPaid += Math.max(0, Number(r.previouslyPaid || 0));
      totalNewPay += Math.max(0, Number(r.newPayAmount || 0));
    }
    const totalPaid = totalPrevPaid + totalNewPay;
    const totalDue = Math.max(0, totalCost - totalPaid);
    const grossProfit = netClientTotal - totalCost;
    const profitAfterCommission = grossProfit - Math.max(0, agentCommission || 0);
    return {
      totalCost,
      totalPrevPaid,
      totalNewPay,
      totalPaid,
      totalDue,
      grossProfit,
      profitAfterCommission,
    };
  }, [rows, netClientTotal, agentCommission]);

  function updateRow(key: string, patch: Partial<VendorCostDraftRow>) {
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  function removeRow(key: string) {
    onChange(rows.filter((r) => r.key !== key));
  }

  function addRow() {
    onChange([...rows, createEmptyVendorRow(defaultServiceType)]);
  }

  return (
    <div className="space-y-3 rounded-xl border border-[#CBD5E1] bg-white p-3.5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-50 text-cyan-700 border border-cyan-200">
            <Building2 className="h-4 w-4" />
          </span>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">{title}</p>
            <p className="text-[11px] text-[#64748B]">Add multiple vendors &amp; settlements for this service or invoice.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              className="gp-input !min-h-[32px] !py-1 !pl-8 !text-xs w-44"
              placeholder="Filter vendor list..."
              value={vendorSearch}
              onChange={(e) => setVendorSearch(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1E293B] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5 text-[#38BDF8]" />
            {addButtonLabel.replace(/^\+\s*/, "")}
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-4 text-center text-xs text-[#64748B]">
          No external vendor added yet. Click <b>{addButtonLabel}</b> if an external vendor supplies part of this service.
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row, idx) => {
            const cost = Math.max(0, Number(row.totalCost || 0));
            const prevPaid = Math.max(0, Number(row.previouslyPaid || 0));
            const newPay = Math.max(0, Number(row.newPayAmount || 0));
            const rowTotalPaid = prevPaid + newPay;
            const rowDue = Math.max(0, cost - rowTotalPaid);
            const selectedVendor = vendors.find((v) => v._id === row.vendorId);

            return (
              <div
                key={row.key}
                className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-[#0F172A] px-2 py-0.5 text-[10px] font-bold text-[#38BDF8]">
                      VENDOR #{idx + 1}
                    </span>
                    {row.existingVendorBillNo ? (
                      <span className="rounded border border-cyan-200 bg-cyan-50 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-800">
                        Bill: {row.existingVendorBillNo}
                      </span>
                    ) : null}
                    {selectedVendor && Number(selectedVendor.advanceBalance || 0) > 0 ? (
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        Vendor Adv: {moneyTk(Number(selectedVendor.advanceBalance || 0))}
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeRow(row.key)}
                    className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove Vendor
                  </button>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Vendor Name *" className="lg:col-span-2">
                    <select
                      className="gp-input text-xs"
                      value={row.vendorId}
                      onChange={(e) => updateRow(row.key, { vendorId: e.target.value })}
                    >
                      <option value="">-- Select Vendor --</option>
                      {filteredVendors.map((v) => (
                        <option key={v._id} value={v._id}>
                          {v.name}{v.category ? ` (${v.category})` : ""}
                        </option>
                      ))}
                    </select>
                  </Field>

                  {showServiceType ? (
                    <Field label="Service Type">
                      <select
                        className="gp-input text-xs"
                        value={row.serviceType}
                        onChange={(e) => updateRow(row.key, { serviceType: e.target.value })}
                      >
                        <option value="air_ticket">Air Ticket</option>
                        <option value="umrah">Umrah</option>
                        <option value="hajj">Hajj</option>
                        <option value="medical">Medical</option>
                        <option value="ttc">TTC</option>
                        <option value="finger">Finger</option>
                        <option value="clearance">Clearance / BMET</option>
                        <option value="visa">Visa Processing</option>
                        <option value="visit_visa">Visit Visa</option>
                        <option value="hotel">Hotel</option>
                        <option value="transport">Transport</option>
                        <option value="other">Other Service</option>
                      </select>
                    </Field>
                  ) : null}

                  <Field label="Vendor Invoice Ref (Optional)">
                    <input
                      type="text"
                      className="gp-input text-xs"
                      placeholder="e.g. V-INV-201"
                      value={row.vendorRef}
                      onChange={(e) => updateRow(row.key, { vendorRef: e.target.value })}
                    />
                  </Field>

                  <Field label="Service Description" className={showServiceType ? "sm:col-span-2" : "sm:col-span-3"}>
                    <input
                      type="text"
                      className="gp-input text-xs"
                      placeholder="e.g. Medical slip & fitness check"
                      value={row.description}
                      onChange={(e) => updateRow(row.key, { description: e.target.value })}
                    />
                  </Field>

                  <Field label="Vendor Bill / Cost (BDT) *">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="gp-input text-xs font-bold"
                      placeholder="0"
                      value={row.totalCost}
                      onChange={(e) => updateRow(row.key, { totalCost: e.target.value })}
                    />
                  </Field>

                  <Field label="Previously Paid">
                    <input
                      type="text"
                      readOnly
                      className="gp-input bg-slate-100 text-xs font-semibold text-slate-600"
                      value={moneyTk(prevPaid)}
                    />
                  </Field>

                  <Field label="New Payment Amount (BDT)">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="gp-input text-xs font-bold text-emerald-700"
                      placeholder="0"
                      value={row.newPayAmount}
                      onChange={(e) => updateRow(row.key, { newPayAmount: e.target.value })}
                    />
                  </Field>

                  <Field label="Total Paid / Outstanding Due">
                    <div className="flex h-[38px] items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-xs">
                      <span className="font-bold text-emerald-700">{moneyTk(rowTotalPaid)}</span>
                      <span className={`font-extrabold ${rowDue > 0 ? "text-rose-700" : "text-slate-500"}`}>
                        Due {moneyTk(rowDue)}
                      </span>
                    </div>
                  </Field>

                  <Field label="Payment Method">
                    <select
                      className="gp-input text-xs"
                      value={row.paymentMethod}
                      onChange={(e) =>
                        updateRow(row.key, {
                          paymentMethod: e.target.value as TravelPaymentMethod,
                          bankAccountId: "",
                        })
                      }
                    >
                      {TRAVEL_PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>{TRAVEL_PAYMENT_METHOD_LABELS[m]}</option>
                      ))}
                    </select>
                  </Field>

                  {row.paymentMethod !== "cash" ? (
                    <Field label={`${TRAVEL_PAYMENT_METHOD_LABELS[row.paymentMethod]} Account *`}>
                      <select
                        className="gp-input text-xs"
                        value={row.bankAccountId}
                        onChange={(e) => updateRow(row.key, { bankAccountId: e.target.value })}
                      >
                        <option value="">-- Select Account --</option>
                        {accounts.banks
                          .filter((b) => b.type === row.paymentMethod)
                          .map((b) => (
                            <option key={b.id} value={b.id}>{b.label}</option>
                          ))}
                      </select>
                      {accounts.banks.filter((b) => b.type === row.paymentMethod).length === 0 ? (
                        <Link href="/travel/finance#bank-accounts" className="text-[10px] font-semibold text-rose-700 underline">
                          Configure account in Payment Accounts
                        </Link>
                      ) : null}
                    </Field>
                  ) : null}

                  <Field label="Payment Date">
                    <input
                      type="date"
                      className="gp-input text-xs"
                      value={row.paymentDate}
                      onChange={(e) => updateRow(row.key, { paymentDate: e.target.value })}
                    />
                  </Field>

                  <Field label="Payment Reference">
                    <input
                      type="text"
                      className="gp-input text-xs"
                      placeholder="Cheque / Txn / Slip Ref"
                      value={row.transactionRef}
                      onChange={(e) => updateRow(row.key, { transactionRef: e.target.value })}
                    />
                  </Field>

                  <Field label="Notes" className="sm:col-span-2 lg:col-span-2">
                    <input
                      type="text"
                      className="gp-input text-xs"
                      placeholder="Vendor payment or delivery note"
                      value={row.notes}
                      onChange={(e) => updateRow(row.key, { notes: e.target.value })}
                    />
                  </Field>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Instant Financial Summary */}
      <div className="grid gap-2 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3 text-xs sm:grid-cols-4 lg:grid-cols-8">
        <div>
          <span className="text-[10px] font-bold uppercase text-[#64748B]">Total Vendor Cost</span>
          <p className="gp-money font-extrabold text-[#0F172A]">{moneyTk(summary.totalCost)}</p>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase text-[#64748B]">Prev. Paid</span>
          <p className="gp-money font-bold text-slate-700">{moneyTk(summary.totalPrevPaid)}</p>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase text-[#64748B]">New Payment</span>
          <p className="gp-money font-bold text-sky-700">{moneyTk(summary.totalNewPay)}</p>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase text-[#64748B]">Total Vendor Paid</span>
          <p className="gp-money font-extrabold text-emerald-700">{moneyTk(summary.totalPaid)}</p>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase text-[#64748B]">Total Vendor Due</span>
          <p className={`gp-money font-extrabold ${summary.totalDue > 0 ? "text-rose-700" : "text-slate-600"}`}>
            {moneyTk(summary.totalDue)}
          </p>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase text-[#64748B]">Gross Profit</span>
          <p className={`gp-money font-extrabold ${summary.grossProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
            {moneyTk(summary.grossProfit)}
          </p>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase text-[#64748B]">Agent Comm.</span>
          <p className="gp-money font-bold text-violet-700">{moneyTk(agentCommission)}</p>
        </div>
        <div>
          <span className="text-[10px] font-bold uppercase text-[#64748B]">Net Profit</span>
          <p className={`gp-money font-extrabold ${summary.profitAfterCommission >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
            {moneyTk(summary.profitAfterCommission)}
          </p>
        </div>
      </div>
    </div>
  );
}
