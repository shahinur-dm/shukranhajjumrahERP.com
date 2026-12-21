"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useTranslations, useLocale } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { InvoiceActions, DocumentExportBar } from "@/components/InvoiceActions";
import { NesTradeDocument } from "@/components/NesTradeDocument";
import { EmptyState, Field, Modal } from "@/components/ui";
import { DynamicPurposeFields } from "@/components/travel/DynamicPurposeFields";
import { applyPurposeFieldDefaults, type PurposeFieldDef } from "@/lib/travel/purpose-schema";
import { formatBDT } from "@/lib/utils";

type SaleDoc = {
  _id: string;
  invoiceNo?: string;
  quotationNo?: string;
  salesOrderNo?: string;
  referenceNo?: string;
  poNo?: string;
  poDate?: string;
  subject?: string;
  terms?: string;
  status: string;
  customerName?: string;
  customerMobile?: string;
  customerAddress?: string;
  items: {
    name?: string;
    sku?: string;
    unit?: string;
    description?: string;
    imageUrl?: string;
    qty: number;
    unitPrice: number;
    discount?: number;
    lineTotal: number;
  }[];
  subtotal: number;
  discount: number;
  tax: number;
  shipping: number;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  payments?: { method: string; amount: number }[];
  note?: string;
  soldByName?: string;
  saleDate: string;
  travelInvoiceId?: string | null;
  travelPassengerId?: string | null;
  travelPurposeId?: string | null;
  travelClientType?: string | null;
};

type TravelPurposeOption = { _id: string; code: string; name: string; isActive?: boolean; formFields?: PurposeFieldDef[] };
type TravelPassengerOption = { _id: string; fullName: string; paxCode?: string; passportNumber?: string; clientType?: string; agentId?: string | { _id?: string } };
type TravelAgentOption = { _id: string; name: string; agentCode?: string };

type BusinessDoc = {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  logoUrl?: string;
};

export default function InvoiceViewPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();
  const t = useTranslations();
  const locale = useLocale();
  const [sale, setSale] = useState<SaleDoc | null>(null);
  const [business, setBusiness] = useState<BusinessDoc | null>(null);
  const [shipment, setShipment] = useState<{ shipmentNo?: string; status?: string; shippedDate?: string } | null>(
    null,
  );
  const [locationName, setLocationName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [payMethod, setPayMethod] = useState("cash");
  const [payAmount, setPayAmount] = useState("");
  const [payMessage, setPayMessage] = useState("");
  const [showChrome, setShowChrome] = useState(true);
  const [quoteLookup, setQuoteLookup] = useState("");
  const [lookupMsg, setLookupMsg] = useState("");

  const [travelOpen, setTravelOpen] = useState(false);
  const [travelPurposes, setTravelPurposes] = useState<TravelPurposeOption[]>([]);
  const [travelPassengers, setTravelPassengers] = useState<TravelPassengerOption[]>([]);
  const [travelAgents, setTravelAgents] = useState<TravelAgentOption[]>([]);
  const [travelForm, setTravelForm] = useState({
    passengerId: "",
    purposeId: "",
    clientType: "direct",
    agentId: "",
    serviceDetails: {} as Record<string, string>,
  });
  const [travelBusy, setTravelBusy] = useState(false);
  const [travelError, setTravelError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/sales/${id}`);
      if (!res.ok) {
        setError(t("common.noData"));
        return;
      }
      const json = await res.json();
      setSale(json.data);
      setBusiness(json.business);
      setShipment(json.shipment);
      setLocationName(json.location?.name || "");
      if (json.data?.dueAmount > 0) {
        setPayAmount(String(json.data.dueAmount));
      } else {
        setPayAmount("");
      }
    } catch {
      setError(t("common.error"));
    } finally {
      setLoading(false);
    }
  }, [id, t]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (id) void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [id, load]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (typeof window !== "undefined") {
        setShowChrome(new URLSearchParams(window.location.search).get("hf") !== "0");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (loading || !sale) return;
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("print") !== "1") return;
    const timer = window.setTimeout(() => window.print(), 400);
    return () => window.clearTimeout(timer);
  }, [loading, sale]);

  async function loadQuotationBill() {
    const no = quoteLookup.trim().toUpperCase();
    if (!no) return;
    setLookupMsg("");
    try {
      const res = await fetch(`/api/sales?quotationNo=${encodeURIComponent(no)}&limit=20`);
      const json = await res.json();
      const list = (json.data || []) as { _id: string; status?: string }[];
      const bill = list.find((s) => s.status === "final");
      const quote = list.find((s) => s.status === "quotation");
      const target = bill || quote;
      if (!target?._id) {
        setLookupMsg("Quotation not found");
        return;
      }
      if (String(target._id) === String(id)) return;
      router.push(
        target.status === "final" ? `/sales/${target._id}/invoice` : `/sales/${target._id}/quotation`,
      );
    } catch {
      setLookupMsg(t("common.error"));
    }
  }

  async function recordPayment() {
    if (!sale) return;
    const amount = Number(payAmount || 0);
    if (amount <= 0) return;
    setPayBusy(true);
    setPayMessage("");
    try {
      const res = await fetch(`/api/sales/${sale._id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: payMethod, amount }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      setPayMessage(t("sales.paymentRecorded"));
      await load();
    } catch {
      setPayMessage(t("common.error"));
    } finally {
      setPayBusy(false);
    }
  }

  async function openTravelLinkModal() {
    setTravelError("");
    setTravelBusy(true);
    try {
      const [paxRes, purposeRes, agentRes] = await Promise.all([
        fetch("/api/travel/passengers?limit=100"),
        fetch("/api/travel/purposes"),
        fetch("/api/travel/agents"),
      ]);
      const [paxJson, purposeJson, agentJson] = await Promise.all([
        paxRes.json().catch(() => ({})),
        purposeRes.json().catch(() => ({})),
        agentRes.json().catch(() => ({})),
      ]);
      if (!paxRes.ok || !purposeRes.ok || !agentRes.ok) throw new Error("Could not load travel link options.");
      setTravelPassengers(Array.isArray(paxJson.data) ? paxJson.data : []);
      setTravelPurposes((Array.isArray(purposeJson.data) ? purposeJson.data : []).filter((p: TravelPurposeOption) => p.isActive !== false));
      setTravelAgents(Array.isArray(agentJson.data) ? agentJson.data : []);
      setTravelForm({ passengerId: "", purposeId: "", clientType: "direct", agentId: "", serviceDetails: {} });
      setTravelOpen(true);
    } catch (err) {
      setTravelError(err instanceof Error ? err.message : "Could not prepare the travel link.");
    } finally {
      setTravelBusy(false);
    }
  }

  function selectTravelPurpose(purposeId: string) {
    const purpose = travelPurposes.find((p) => p._id === purposeId);
    setTravelForm((prev) => ({
      ...prev,
      purposeId,
      serviceDetails: purpose ? applyPurposeFieldDefaults(purpose.formFields || []) : {},
    }));
  }

  async function submitTravelLink() {
    if (!sale) return;
    setTravelError("");
    if (!travelForm.passengerId || !travelForm.purposeId) {
      setTravelError("Select a passenger and travel service purpose.");
      return;
    }
    if (travelForm.clientType === "agent" && !travelForm.agentId) {
      setTravelError("Select the billed/receiving agent.");
      return;
    }
    setTravelBusy(true);
    try {
      const res = await fetch(`/api/sales/${sale._id}/travel-invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          passengerId: travelForm.passengerId,
          purposeId: travelForm.purposeId,
          clientType: travelForm.clientType,
          agentId: travelForm.clientType === "agent" ? travelForm.agentId : undefined,
          serviceDetails: travelForm.serviceDetails,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not link the travel invoice.");
      setTravelOpen(false);
      await load();
    } catch (err) {
      setTravelError(err instanceof Error ? err.message : "Could not link the travel invoice.");
    } finally {
      setTravelBusy(false);
    }
  }

  const activeTravelPurpose = travelPurposes.find((p) => p._id === travelForm.purposeId) || null;

  if (loading) {
    return <p className="p-8 text-center text-muted">{t("common.loading")}</p>;
  }

  if (error || !sale) {
    return (
      <div className="space-y-4">
        <Link href="/sales" className="gp-btn gp-btn-ghost inline-flex">
          <ArrowLeft className="h-4 w-4" />
          {t("common.back")}
        </Link>
        <EmptyState message={error || t("common.noData")} />
      </div>
    );
  }

  return (
    <div className="gp-desk">
      <div className="gp-page-header no-print">
        <div className="flex items-center gap-3">
          <Link href="/sales" className="gp-btn gp-btn-ghost min-h-10 px-3">
            <ArrowLeft className="h-4 w-4" />
            {t("common.back")}
          </Link>
          <div>
            <h1 className="gp-display text-2xl font-bold">{t("invoice.title")}</h1>
            <p className="text-sm text-muted">
              {sale.invoiceNo || "—"}
              {sale.referenceNo ? ` · ${sale.referenceNo}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <DocumentExportBar
            printBase={`/sales/${sale._id}/invoice`}
            pdfHref={`/api/sales/${sale._id}/invoice?format=pdf&locale=${locale}`}
          />
          <InvoiceActions saleId={sale._id} saleStatus={sale.status} hidePrintPdf />
        </div>
      </div>

      <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-end gap-2">
        <Field label={t("pos.quotationPiNo")}>
          <input
            className="gp-input"
            value={quoteLookup}
            onChange={(e) => setQuoteLookup(e.target.value.toUpperCase())}
            placeholder="SIG202600001"
          />
        </Field>
        <button type="button" className="gp-btn gp-btn-ghost min-h-10 px-3" onClick={() => void loadQuotationBill()}>
          {t("pos.loadQuotation")}
        </button>
        {lookupMsg ? <p className="text-sm text-muted">{lookupMsg}</p> : null}
      </div>

      <NesTradeDocument
        kind="bill"
        sale={sale}
        business={business}
        challan={shipment}
        locationName={locationName}
        showChrome={showChrome}
      />

      {sale.status === "final" && sale.dueAmount > 0 ? (
        <div className="no-print mx-auto mt-6 max-w-4xl rounded-2xl border border-line bg-white p-4 shadow-sm">
          <h2 className="text-base font-bold">{t("sales.recordPayment")}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <Field label={t("sales.paymentMethod")}>
              <select
                className="gp-input"
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
              >
                <option value="cash">{t("sales.cash")}</option>
                <option value="bkash">{t("sales.bkash")}</option>
                <option value="nagad">{t("sales.nagad")}</option>
                <option value="rocket">{t("sales.rocket")}</option>
                <option value="card">{t("sales.card")}</option>
                <option value="cheque">{t("sales.cheque")}</option>
                <option value="bank">{t("sales.bank")}</option>
              </select>
            </Field>
            <Field label={t("common.amount")}>
              <input
                type="number"
                min={0.01}
                max={sale.dueAmount}
                step="0.01"
                className="gp-input"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
              />
            </Field>
            <div className="flex items-end">
              <button
                type="button"
                className="gp-btn gp-btn-primary w-full"
                disabled={payBusy || Number(payAmount || 0) <= 0}
                onClick={() => void recordPayment()}
              >
                {payBusy ? "..." : t("sales.recordPayment")}
              </button>
            </div>
          </div>
          {payMessage ? <p className="mt-2 text-sm font-semibold text-primary">{payMessage}</p> : null}
        </div>
      ) : null}

      {sale.status === "final" ? (
        <div className="no-print mx-auto mt-6 max-w-4xl rounded-2xl border border-line bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Travel Billing Link</h2>
              <p className="mt-1 text-xs text-muted">
                Create one linked Travel Invoice (and one Passport/Pax service record where the purpose maps) for this confirmed order. Customer, billed party, passenger, agent, items, price and references carry forward. Quotes and leads stay operational until a confirmed invoice exists.
              </p>
            </div>
            {sale.travelInvoiceId ? (
              <Link href={`/travel/invoices/${sale.travelInvoiceId}`} className="gp-btn gp-btn-primary">
                Open Linked Travel Invoice
              </Link>
            ) : (
              <button
                type="button"
                className="gp-btn gp-btn-primary"
                disabled={travelBusy || Number(sale.paidAmount || 0) > 0.005}
                onClick={() => void openTravelLinkModal()}
              >
                {travelBusy ? "Preparing..." : "Create Linked Travel Invoice"}
              </button>
            )}
          </div>
          {sale.travelInvoiceId ? (
            <p className="mt-2 text-xs font-semibold text-emerald-700">This confirmed order is linked to a Travel Invoice. Repeated confirmation/link attempts return the same linked account.</p>
          ) : Number(sale.paidAmount || 0) > 0.005 ? (
            <p className="mt-2 text-xs font-semibold text-amber-700">This confirmed order has recorded Sales payments. Migrating Sales payments into travel receipts is pending bridge approval; link an unpaid order or reverse the Sales payments first.</p>
          ) : null}
          {travelError && !travelOpen ? <p className="mt-2 text-xs font-semibold text-rose-700">{travelError}</p> : null}
        </div>
      ) : null}

      <Modal
        open={travelOpen}
        title="Link Confirmed Order to Travel Invoice"
        onClose={() => { if (!travelBusy) setTravelOpen(false); }}
        wide
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-[#475569]">
            <div><b>Sales invoice:</b> {sale.invoiceNo || sale._id} · <b>Customer:</b> {sale.customerName || "—"} · <b>Total:</b> {formatBDT(sale.grandTotal, locale)}</div>
            <div className="mt-1">Order items, customer and references are copied into the Travel Invoice; no duplicate Sales invoice is created.</div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Travel Passenger *">
              <select
                className="gp-input"
                value={travelForm.passengerId}
                onChange={(e) => {
                  const pax = travelPassengers.find((p) => p._id === e.target.value);
                  const paxAgentId = typeof pax?.agentId === "object" && pax?.agentId ? String(pax.agentId._id || "") : String(pax?.agentId || "");
                  setTravelForm((prev) => ({
                    ...prev,
                    passengerId: e.target.value,
                    clientType: pax?.clientType === "agent" ? "agent" : pax?.clientType === "walk_in" ? "walk_in" : "direct",
                    agentId: paxAgentId || prev.agentId,
                  }));
                }}
              >
                <option value="">Select passenger</option>
                {travelPassengers.map((p) => (
                  <option key={p._id} value={p._id}>{p.fullName} — {p.paxCode || p.passportNumber || "PAX"}</option>
                ))}
              </select>
            </Field>
            <Field label="Travel Service Purpose *">
              <select className="gp-input" value={travelForm.purposeId} onChange={(e) => selectTravelPurpose(e.target.value)}>
                <option value="">Select purpose</option>
                {travelPurposes.map((p) => <option key={p._id} value={p._id}>{p.name} ({p.code})</option>)}
              </select>
            </Field>
            <Field label="Billed / Receiving Party">
              <select
                className="gp-input"
                value={travelForm.clientType}
                onChange={(e) => setTravelForm((prev) => ({
                  ...prev,
                  clientType: e.target.value === "agent" ? "agent" : e.target.value === "walk_in" ? "walk_in" : "direct",
                }))}
              >
                <option value="direct">Direct customer</option>
                <option value="agent">Agent</option>
                <option value="walk_in">Walk-in customer</option>
              </select>
            </Field>
            {travelForm.clientType === "agent" ? (
              <Field label="Billed Agent *">
                <select className="gp-input" value={travelForm.agentId} onChange={(e) => setTravelForm((prev) => ({ ...prev, agentId: e.target.value }))}>
                  <option value="">Select agent</option>
                  {travelAgents.map((a) => <option key={a._id} value={a._id}>{a.name} {a.agentCode ? `(${a.agentCode})` : ""}</option>)}
                </select>
              </Field>
            ) : null}
          </div>
          {activeTravelPurpose ? (
            <div className="rounded-xl border border-[#E2E8F0] p-3">
              <div className="mb-2 text-xs font-bold">Service Details — {activeTravelPurpose.name}</div>
              <DynamicPurposeFields
                fields={activeTravelPurpose.formFields || []}
                values={travelForm.serviceDetails}
                onChange={(key, value) => setTravelForm((prev) => ({
                  ...prev,
                  serviceDetails: { ...prev.serviceDetails, [key]: value },
                }))}
                purposeCode={activeTravelPurpose.code}
                idPrefix="sales-travel-purpose"
                disabled={travelBusy}
              />
            </div>
          ) : null}
          {travelError ? <p className="text-xs font-semibold text-rose-700">{travelError}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" disabled={travelBusy} onClick={() => setTravelOpen(false)}>Cancel</button>
            <button type="button" className="gp-btn gp-btn-primary" disabled={travelBusy} onClick={() => void submitTravelLink()}>
              {travelBusy ? "Linking..." : "Create / Link Travel Invoice"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
