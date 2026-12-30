"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Calculator, ChevronDown, ChevronUp } from "lucide-react";
import { Field } from "@/components/ui";
import { usePaymentAccounts } from "@/components/travel/PaymentAccountFields";
import {
  MultiVendorCostEditor,
  type MultiVendorOption,
  type VendorCostDraftRow,
} from "@/components/travel/MultiVendorCostEditor";
import { moneyTk } from "@/components/travel/TravelUI";
import {
  TRAVEL_PAYMENT_METHODS,
  TRAVEL_PAYMENT_METHOD_LABELS,
  type TravelPaymentMethod,
} from "@/lib/travel/payment-methods";

export type ServiceBillingFormState = {
  clientPrice: string;
  discount: string;
  tax: string;
  serviceDate: string;
  clientPaidNow: string;
  clientPaymentMethod: TravelPaymentMethod;
  clientBankAccountId: string;
  clientTransactionRef: string;
  clientPaymentDate: string;
  autoDraftInvoice: boolean;
  notes: string;
  vendorRows: VendorCostDraftRow[];
};

export function emptyServiceBillingState(defaultDate?: string): ServiceBillingFormState {
  return {
    clientPrice: "",
    discount: "0",
    tax: "0",
    serviceDate: defaultDate || new Date().toISOString().slice(0, 10),
    clientPaidNow: "0",
    clientPaymentMethod: "cash",
    clientBankAccountId: "",
    clientTransactionRef: "",
    clientPaymentDate: new Date().toISOString().slice(0, 10),
    autoDraftInvoice: true,
    notes: "",
    vendorRows: [],
  };
}

export function serializeServiceBillingPayload(state: ServiceBillingFormState, taskType: string) {
  const clientPrice = Number(state.clientPrice || 0);
  const validVendors = state.vendorRows.filter(
    (v) => v.vendorId && (Number(v.totalCost || 0) > 0 || Number(v.newPayAmount || 0) > 0 || v.existingVendorBillId),
  );
  if (clientPrice <= 0 && validVendors.length === 0 && Number(state.clientPaidNow || 0) <= 0) {
    return undefined;
  }
  return {
    clientPrice,
    discount: Number(state.discount || 0),
    tax: Number(state.tax || 0),
    serviceDate: state.serviceDate || undefined,
    clientPaidNow: Number(state.clientPaidNow || 0),
    clientPaymentMethod: state.clientPaymentMethod,
    clientBankAccountId: state.clientPaymentMethod !== "cash" ? state.clientBankAccountId : undefined,
    clientTransactionRef: state.clientTransactionRef,
    clientPaymentDate: state.clientPaymentDate || undefined,
    autoDraftInvoice: state.autoDraftInvoice,
    notes: state.notes,
    vendorItems: validVendors.map((v) => ({
      vendorId: v.vendorId,
      serviceType: v.serviceType || taskType,
      description: v.description,
      vendorRef: v.vendorRef,
      totalCost: Number(v.totalCost || 0),
      newPayAmount: Number(v.newPayAmount || 0),
      paymentMethod: v.paymentMethod,
      bankAccountId: v.paymentMethod !== "cash" ? v.bankAccountId : undefined,
      paymentDate: v.paymentDate || undefined,
      transactionRef: v.transactionRef,
      notes: v.notes,
      vendorBillId: v.existingVendorBillId,
    })),
  };
}

export function ServiceBillingSection({
  passengerId,
  taskType,
  clientLabel,
  agentCommission = 0,
  vendors: passedVendors,
  value,
  onChange,
  defaultExpanded = false,
}: {
  passengerId: string;
  taskType: string;
  clientLabel?: string;
  agentCommission?: number;
  vendors?: MultiVendorOption[];
  value: ServiceBillingFormState;
  onChange: (next: ServiceBillingFormState) => void;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [fetchedVendors, setFetchedVendors] = useState<MultiVendorOption[]>([]);
  const [loadedFromApi, setLoadedFromApi] = useState(false);
  const [linkedInvoiceId, setLinkedInvoiceId] = useState<string | null>(null);
  const accounts = usePaymentAccounts(expanded);

  const vendors = passedVendors && passedVendors.length ? passedVendors : fetchedVendors;

  useEffect(() => {
    let cancelled = false;
    if (!passengerId || loadedFromApi) return;

    Promise.all([
      fetch(`/api/travel/passengers/${passengerId}/service-billing`, { cache: "no-store" }).then((r) => r.json()),
      passedVendors && passedVendors.length
        ? Promise.resolve(null)
        : fetch("/api/travel/vendors", { cache: "no-store" }).then((r) => r.json()),
    ])
      .then(([sbJson, vJson]) => {
        if (cancelled) return;
        if (vJson?.data) setFetchedVendors(vJson.data);
        const stage = (sbJson?.data?.stageItems || []).find(
          (item: { taskType: string }) => item.taskType === taskType,
        );
        if (stage) {
          setLinkedInvoiceId(stage.linkedInvoiceId || null);
          const hasSavedBilling =
            Number(stage.clientPrice || 0) > 0 ||
            (Array.isArray(stage.vendorItems) && stage.vendorItems.length > 0);
          if (hasSavedBilling) {
            setExpanded(true);
            onChange({
              ...value,
              clientPrice: stage.clientPrice ? String(stage.clientPrice) : "",
              discount: String(stage.discount || 0),
              tax: String(stage.tax || 0),
              serviceDate: stage.serviceDate ? String(stage.serviceDate).slice(0, 10) : value.serviceDate,
              clientPaidNow: String(stage.clientPaidNow || 0),
              vendorRows: (stage.vendorItems || []).map((v: Record<string, unknown>, i: number) => ({
                key: `loaded-${i}-${String(v.vendorBillId || i)}`,
                vendorId: String(v.vendorId || ""),
                serviceType: String(v.serviceType || taskType),
                description: String(v.description || ""),
                vendorRef: String(v.vendorRef || ""),
                totalCost: String(v.totalCost || ""),
                previouslyPaid: String(v.previouslyPaid || 0),
                newPayAmount: "0",
                paymentMethod: "cash",
                bankAccountId: "",
                paymentDate: new Date().toISOString().slice(0, 10),
                transactionRef: "",
                notes: String(v.notes || ""),
                existingVendorBillId: v.vendorBillId ? String(v.vendorBillId) : undefined,
                existingVendorBillNo: String(v.vendorBillNo || ""),
              })),
            });
          }
        }
        setLoadedFromApi(true);
      })
      .catch(() => {
        if (!cancelled) setLoadedFromApi(true);
      });

    return () => {
      cancelled = true;
    };
  }, [passengerId, taskType, loadedFromApi, passedVendors, value, onChange]);

  const netClientTotal = Math.max(
    0,
    (Number(value.clientPrice || 0) || 0) - (Number(value.discount || 0) || 0) + (Number(value.tax || 0) || 0),
  );

  return (
    <div className="rounded-xl border border-[#CBD5E1] bg-[#F8FAFC]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left cursor-pointer"
      >
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0F172A] text-[#38BDF8]">
            <Calculator className="h-4 w-4" />
          </span>
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
              Service Billing &amp; Vendor Accounting
            </p>
            <p className="text-[11px] text-[#64748B]">
              Client Bill: <b>{moneyTk(netClientTotal)}</b> · Vendors: <b>{value.vendorRows.length}</b>
              {linkedInvoiceId ? " · Linked to Smart Invoice" : " · Auto-generates Draft Smart Invoice"}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0F172A]">
          {expanded ? (
            <>Hide <ChevronUp className="h-3.5 w-3.5" /></>
          ) : (
            <>Open Billing <ChevronDown className="h-3.5 w-3.5" /></>
          )}
        </span>
      </button>

      {expanded ? (
        <div className="space-y-3 border-t border-[#E2E8F0] p-3.5">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Client Service Price (BDT)">
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input text-xs font-bold"
                placeholder="0"
                value={value.clientPrice}
                onChange={(e) => onChange({ ...value, clientPrice: e.target.value })}
              />
            </Field>
            <Field label="Discount (BDT)">
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input text-xs"
                value={value.discount}
                onChange={(e) => onChange({ ...value, discount: e.target.value })}
              />
            </Field>
            <Field label="Tax (BDT)">
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input text-xs"
                value={value.tax}
                onChange={(e) => onChange({ ...value, tax: e.target.value })}
              />
            </Field>
            <Field label="Service Date">
              <input
                type="date"
                className="gp-input text-xs"
                value={value.serviceDate}
                onChange={(e) => onChange({ ...value, serviceDate: e.target.value })}
              />
            </Field>
          </div>

          <div className="grid gap-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Client Paid Now (BDT)">
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input text-xs font-bold text-emerald-700"
                value={value.clientPaidNow}
                onChange={(e) => onChange({ ...value, clientPaidNow: e.target.value })}
              />
            </Field>
            <Field label="Client Payment Method">
              <select
                className="gp-input text-xs"
                value={value.clientPaymentMethod}
                onChange={(e) =>
                  onChange({
                    ...value,
                    clientPaymentMethod: e.target.value as TravelPaymentMethod,
                    clientBankAccountId: "",
                  })
                }
              >
                {TRAVEL_PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>{TRAVEL_PAYMENT_METHOD_LABELS[m]}</option>
                ))}
              </select>
            </Field>
            {value.clientPaymentMethod !== "cash" ? (
              <Field label="Payment Account *">
                <select
                  className="gp-input text-xs"
                  value={value.clientBankAccountId}
                  onChange={(e) => onChange({ ...value, clientBankAccountId: e.target.value })}
                >
                  <option value="">-- Select Account --</option>
                  {accounts.banks
                    .filter((b) => b.type === value.clientPaymentMethod)
                    .map((b) => (
                      <option key={b.id} value={b.id}>{b.label}</option>
                    ))}
                </select>
              </Field>
            ) : (
              <Field label="Client / Agent Info">
                <div className="flex h-[38px] items-center rounded-lg border border-[#E2E8F0] bg-slate-50 px-2.5 text-xs font-semibold text-[#334155]">
                  {clientLabel || "Direct Client"}
                </div>
              </Field>
            )}
            <Field label="Transaction Ref">
              <input
                type="text"
                className="gp-input text-xs"
                placeholder="Receipt / Bank Ref"
                value={value.clientTransactionRef}
                onChange={(e) => onChange({ ...value, clientTransactionRef: e.target.value })}
              />
            </Field>
          </div>

          <MultiVendorCostEditor
            title="Vendor Cost & Payment Management"
            addButtonLabel="+ Add Another Vendor"
            vendors={vendors}
            rows={value.vendorRows}
            onChange={(vendorRows) => onChange({ ...value, vendorRows })}
            defaultServiceType={taskType === "ticket" ? "air_ticket" : taskType}
            showServiceType={false}
            netClientTotal={netClientTotal}
            agentCommission={agentCommission}
            enabled={expanded}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="flex cursor-pointer items-center gap-2 font-semibold text-[#0F172A]">
              <input
                type="checkbox"
                checked={value.autoDraftInvoice}
                onChange={(e) => onChange({ ...value, autoDraftInvoice: e.target.checked })}
                className="accent-[#0EA5E9]"
              />
              Auto-generate / update Draft Smart Invoice for unbilled completed services
            </label>
            {linkedInvoiceId ? (
              <Link href={`/travel/invoices/${linkedInvoiceId}`} className="font-bold text-[#0284C7] hover:underline">
                View Linked Smart Invoice →
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
