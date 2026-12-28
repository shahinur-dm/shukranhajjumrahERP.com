"use client";

import { FormEvent, useState } from "react";
import { Field, Modal } from "@/components/ui";
import { PaymentAccountFields } from "@/components/travel/PaymentAccountFields";
import { moneyTk, newIdempotencyKey } from "@/components/travel/TravelUI";
import type { TravelPaymentMethod } from "@/lib/travel/payment-methods";
import {
  AIR_TICKET_BILLING_MODES,
  AIR_TICKET_STATUS_META,
  AIR_TICKET_STATUS_VALUES,
  AIR_TICKET_TRIP_TYPES,
  COMMON_AIRLINES,
  COMMON_TRAVEL_CLASSES,
  type AirTicketBillingMode,
  type AirTicketStatus,
  type AirTicketTripType,
} from "@/lib/travel/air-ticket-constants";
import type { AirTicketFilterOptions, AirTicketRow } from "./types";

type Props = {
  open: boolean;
  mode: "create" | "edit" | "reissue";
  initial?: AirTicketRow | null;
  options: AirTicketFilterOptions;
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function TicketFormModal({ open, mode, initial, options, onClose, onSaved }: Props) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [paxSearch, setPaxSearch] = useState("");
  const [idempotencyKey] = useState(() => newIdempotencyKey("airtkt"));

  const [passengerId, setPassengerId] = useState(initial?.passengerId || options.passengers[0]?.id || "");
  const [agentId, setAgentId] = useState(initial?.agentId || "");
  const [departureAirport, setDepartureAirport] = useState(initial?.departureAirport || "DAC");
  const [destinationAirport, setDestinationAirport] = useState(initial?.destinationAirport || "JED");
  const [tripType, setTripType] = useState<AirTicketTripType>(initial?.tripType || "one_way");
  const [sectorNote, setSectorNote] = useState(initial?.sectorNote || "Direct");
  const [airline, setAirline] = useState(initial?.airline || "Saudia");
  const [flightNumber, setFlightNumber] = useState(initial?.flightNumber || "");
  const [flightDate, setFlightDate] = useState(
    initial?.flightDate ? initial.flightDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
  );
  const [departureTime, setDepartureTime] = useState(initial?.departureTime || "");
  const [arrivalTime, setArrivalTime] = useState(initial?.arrivalTime || "");
  const [terminal, setTerminal] = useState(initial?.terminal || "Terminal 1");
  const [travelClass, setTravelClass] = useState(initial?.travelClass || "Economy");
  const [pnr, setPnr] = useState(initial?.pnr || "");
  const [gdsPnr, setGdsPnr] = useState(initial?.gdsPnr || "");
  const [airlinesPnr, setAirlinesPnr] = useState(initial?.airlinesPnr || initial?.pnr || "");
  const [issuedBy, setIssuedBy] = useState(initial?.issuedBy || "");
  const [ticketNumber, setTicketNumber] = useState(initial?.ticketNumber || "");
  const [vendorId, setVendorId] = useState(initial?.vendorId || options.vendors[0]?.id || "");
  const [billingMode, setBillingMode] = useState<AirTicketBillingMode>(initial?.billingMode || "standalone");
  const [linkedInvoiceId, setLinkedInvoiceId] = useState(initial?.linkedInvoiceId || "");
  const [status, setStatus] = useState<AirTicketStatus>(
    mode === "reissue" ? "re_issued" : initial?.status || "booked",
  );
  const [salePrice, setSalePrice] = useState(String(initial?.salePrice ?? ""));
  const [serviceCharge, setServiceCharge] = useState(String(initial?.serviceCharge ?? "0"));
  const [additionalCharges, setAdditionalCharges] = useState(String(initial?.additionalCharges ?? "0"));
  const [discount, setDiscount] = useState(String(initial?.discount ?? "0"));
  const [vendorPurchasePrice, setVendorPurchasePrice] = useState(String(initial?.vendorPurchasePrice ?? ""));
  const [vendorCharges, setVendorCharges] = useState(String(initial?.vendorCharges ?? "0"));
  const [cancellationReason, setCancellationReason] = useState(initial?.cancellationReason || "");
  const [notes, setNotes] = useState(initial?.notes || "");

  // Optional initial customer payment when creating a ticket
  const [initPayAmt, setInitPayAmt] = useState("0");
  const [initPayMethod, setInitPayMethod] = useState<TravelPaymentMethod>("cash");
  const [initBankId, setInitBankId] = useState("");
  const [initRef, setInitRef] = useState("");

  const filteredPax = options.passengers.filter((p) => {
    const q = paxSearch.trim().toLowerCase();
    if (!q) return true;
    return `${p.fullName} ${p.passportNumber} ${p.paxCode} ${p.mobile}`.toLowerCase().includes(q);
  });

  const selectedPax = options.passengers.find((p) => p.id === passengerId) || null;
  const isPkgIncluded = billingMode === "package_included";
  const packageInvoices = options.umrahHajjInvoices || [];
  const paxInvoices = packageInvoices.filter((inv) => inv.passengerId === passengerId);
  const custTotal = isPkgIncluded
    ? 0
    : Math.max(
        0,
        (Number(salePrice) || 0) +
          (Number(serviceCharge) || 0) +
          (Number(additionalCharges) || 0) -
          (Number(discount) || 0),
      );
  const vndTotal = Math.max(0, (Number(vendorPurchasePrice) || 0) + (Number(vendorCharges) || 0));
  const estProfit = isPkgIncluded ? 0 : custTotal - vndTotal;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");

    const payAmt = isPkgIncluded ? 0 : Number(initPayAmt || 0);
    if (mode === "create" && payAmt > 0 && initPayMethod !== "cash" && !initBankId) {
      setError("Select an active payment account for initial customer receipt.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(mode === "create" ? { passengerId, idempotencyKey } : {}),
        agentId: agentId || null,
        departureAirport,
        destinationAirport,
        tripType,
        sectorNote,
        airline,
        flightNumber,
        flightDate,
        departureTime,
        arrivalTime,
        terminal,
        travelClass,
        pnr: pnr || airlinesPnr || gdsPnr,
        gdsPnr,
        airlinesPnr: airlinesPnr || pnr,
        issuedBy,
        ticketNumber,
        vendorId,
        billingMode,
        linkedInvoiceId: isPkgIncluded ? linkedInvoiceId || null : null,
        salePrice: isPkgIncluded ? 0 : Number(salePrice || 0),
        serviceCharge: isPkgIncluded ? 0 : Number(serviceCharge || 0),
        additionalCharges: isPkgIncluded ? 0 : Number(additionalCharges || 0),
        discount: isPkgIncluded ? 0 : Number(discount || 0),
        vendorPurchasePrice: Number(vendorPurchasePrice || 0),
        vendorCharges: Number(vendorCharges || 0),
        status,
        cancellationReason,
        notes,
        ...(mode === "create" && payAmt > 0 && !isPkgIncluded
          ? {
              initialCustomerPayment: {
                amount: payAmt,
                method: initPayMethod,
                bankAccountId: initPayMethod !== "cash" ? initBankId : undefined,
                transactionRef: initRef,
              },
            }
          : {}),
      };

      const url = mode === "create" ? "/api/travel/air-tickets" : `/api/travel/air-tickets/${initial?.id}`;
      const res = await fetch(url, {
        method: mode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not save ticket.");
      onSaved(
        mode === "create"
          ? `Air ticket ${json.data?.ticketCode || ""} saved cleanly.`
          : mode === "reissue"
            ? `Ticket ${initial?.ticketCode || ""} re-issued with audit history preserved.`
            : `Ticket ${initial?.ticketCode || ""} updated.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save ticket.");
    } finally {
      setSaving(false);
    }
  }

  const title =
    mode === "create"
      ? "Issue New Air Ticket"
      : mode === "reissue"
        ? `Re-issue Ticket — ${initial?.ticketCode}`
        : `Edit Ticket — ${initial?.ticketCode}`;

  return (
    <Modal open={open} title={title} onClose={() => !saving && onClose()} wide scrollBody>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </div>
        ) : null}

        {/* Passenger Section */}
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-3">
          <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Passenger & Agency</p>
          {mode === "create" ? (
            <div className="gp-form-grid">
              <Field label="Search Passenger">
                <input
                  className="gp-input"
                  value={paxSearch}
                  onChange={(e) => setPaxSearch(e.target.value)}
                  placeholder="Search by name, passport, or PAX code..."
                />
              </Field>
              <Field label="Passenger *">
                <select
                  className="gp-input"
                  required
                  value={passengerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setPassengerId(id);
                    const p = options.passengers.find((x) => x.id === id);
                    if (p) setAgentId(p.agentId || "");
                  }}
                >
                  <option value="">Select passenger</option>
                  {filteredPax.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} · {p.passportNumber} ({p.paxCode})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          ) : (
            <div className="text-xs text-[#334155]">
              <b>{initial?.passengerName}</b> · Passport <span className="font-mono">{initial?.passportNumber}</span>
              {initial?.contactNumber ? ` · ${initial.contactNumber}` : ""} · {initial?.nationality}
            </div>
          )}

          {selectedPax && mode === "create" ? (
            <p className="text-xs text-[#475569]">
              Passport: <b className="font-mono text-[#0F172A]">{selectedPax.passportNumber}</b> · Contact:{" "}
              <b>{selectedPax.mobile || "—"}</b> · Nationality: <b>{selectedPax.nationality}</b>
            </p>
          ) : null}

          <div className="gp-form-grid">
            <Field label="Sub-Agent / Client Source">
              <select className="gp-input" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                <option value="">Direct Client / Walk-In</option>
                {options.agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.code})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Vendor / Consolidator *">
              <select className="gp-input" required value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">Select vendor / consolidator</option>
                {options.vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.category || "vendor"})
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </div>

        {/* Flight & Ticket Details */}
        <div className="rounded-xl border border-[#E2E8F0] p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">Flight & PNR Information</p>
            <div className="flex flex-wrap gap-1">
              {[
                { label: "DAC → JED (Saudia)", dep: "DAC", dst: "JED", airline: "Saudia", flight: "SV-805", note: "Direct Umrah" },
                { label: "DAC → MED (Saudia)", dep: "DAC", dst: "MED", airline: "Saudia", flight: "SV-803", note: "Direct Madinah" },
                { label: "DAC → RUH (Flynas)", dep: "DAC", dst: "RUH", airline: "Flynas", flight: "XY-412", note: "Work Visa" },
                { label: "DAC → DXB (Emirates)", dep: "DAC", dst: "DXB", airline: "Emirates", flight: "EK-583", note: "Direct" },
                { label: "DAC → DOH (Qatar)", dep: "DAC", dst: "DOH", airline: "Qatar Airways", flight: "QR-639", note: "Direct" },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setDepartureAirport(preset.dep);
                    setDestinationAirport(preset.dst);
                    setAirline(preset.airline);
                    if (!flightNumber) setFlightNumber(preset.flight);
                    setSectorNote(preset.note);
                  }}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 hover:bg-sky-100 cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Departure Airport (IATA) *">
              <input
                className="gp-input uppercase font-mono"
                required
                maxLength={6}
                value={departureAirport}
                onChange={(e) => setDepartureAirport(e.target.value.toUpperCase())}
                placeholder="DAC"
              />
            </Field>
            <Field label="Destination Airport (IATA) *">
              <input
                className="gp-input uppercase font-mono"
                required
                maxLength={6}
                value={destinationAirport}
                onChange={(e) => setDestinationAirport(e.target.value.toUpperCase())}
                placeholder="JED"
              />
            </Field>
            <Field label="Trip Type">
              <select
                className="gp-input"
                value={tripType}
                onChange={(e) => setTripType(e.target.value as AirTicketTripType)}
              >
                {AIR_TICKET_TRIP_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Airline *">
              <input
                className="gp-input"
                required
                list="air-ticket-airlines-list"
                value={airline}
                onChange={(e) => setAirline(e.target.value)}
                placeholder="Saudia"
              />
              <datalist id="air-ticket-airlines-list">
                {Array.from(new Set([...COMMON_AIRLINES, ...options.airlines])).map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </Field>
            <Field label="Flight Number *">
              <input
                className="gp-input uppercase font-mono"
                required
                value={flightNumber}
                onChange={(e) => setFlightNumber(e.target.value.toUpperCase())}
                placeholder="SV-805"
              />
            </Field>
            <Field label="Travel Class">
              <input
                className="gp-input"
                list="air-ticket-classes-list"
                value={travelClass}
                onChange={(e) => setTravelClass(e.target.value)}
                placeholder="Economy (V)"
              />
              <datalist id="air-ticket-classes-list">
                {COMMON_TRAVEL_CLASSES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </Field>
            <Field label="Flight Date *">
              <input
                type="date"
                required
                className="gp-input"
                value={flightDate}
                onChange={(e) => setFlightDate(e.target.value)}
              />
            </Field>
            <Field label="Departure Time">
              <input
                className="gp-input"
                value={departureTime}
                onChange={(e) => setDepartureTime(e.target.value)}
                placeholder="21:45 LT"
              />
            </Field>
            <Field label="Arrival Time">
              <input
                className="gp-input"
                value={arrivalTime}
                onChange={(e) => setArrivalTime(e.target.value)}
                placeholder="02:15 LT"
              />
            </Field>
            <Field label="Airlines PNR *">
              <input
                className="gp-input uppercase font-mono"
                required
                value={airlinesPnr || pnr}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  setAirlinesPnr(val);
                  setPnr(val);
                }}
                placeholder="0AUBQ1"
              />
            </Field>
            <Field label="GDS PNR">
              <input
                className="gp-input uppercase font-mono"
                value={gdsPnr}
                onChange={(e) => setGdsPnr(e.target.value.toUpperCase())}
                placeholder="Optional GDS PNR"
              />
            </Field>
            <Field label="Issued By">
              <input
                className="gp-input"
                value={issuedBy}
                onChange={(e) => setIssuedBy(e.target.value)}
                placeholder="Vendor / Staff / Desk"
              />
            </Field>
            <Field label="Ticket Number">
              <input
                className="gp-input font-mono"
                value={ticketNumber}
                onChange={(e) => setTicketNumber(e.target.value)}
                placeholder="065-2490182410"
              />
            </Field>
            <Field label="Ticket Status *">
              <select
                className="gp-input font-bold"
                value={status}
                onChange={(e) => setStatus(e.target.value as AirTicketStatus)}
              >
                {AIR_TICKET_STATUS_VALUES.map((st) => (
                  <option key={st} value={st}>
                    {AIR_TICKET_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Terminal">
              <input
                className="gp-input"
                value={terminal}
                onChange={(e) => setTerminal(e.target.value)}
                placeholder="Terminal 1"
              />
            </Field>
            <Field label="Sector / Transit Note">
              <input
                className="gp-input"
                value={sectorNote}
                onChange={(e) => setSectorNote(e.target.value)}
                placeholder="Direct / 30D / Transit"
              />
            </Field>
          </div>
          {status === "cancelled" || status === "refunded" ? (
            <Field label="Cancellation / Refund Reason">
              <input
                className="gp-input"
                value={cancellationReason}
                onChange={(e) => setCancellationReason(e.target.value)}
                placeholder="Reason for cancellation or refund..."
              />
            </Field>
          ) : null}
        </div>

        {/* Separated Financial Pricing (Customer Sale vs Vendor Purchase) */}
        <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF]/60 p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#0369A1]">
              Ticket Financial Ledger (Receivable vs Vendor Payable)
            </p>
            <div className="flex items-center gap-1.5">
              {AIR_TICKET_BILLING_MODES.map((bm) => (
                <button
                  key={bm.value}
                  type="button"
                  onClick={() => {
                    setBillingMode(bm.value);
                    if (bm.value === "package_included" && !linkedInvoiceId) {
                      const firstMatch = packageInvoices.find((inv) => inv.passengerId === passengerId);
                      if (firstMatch) setLinkedInvoiceId(firstMatch.id);
                    }
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                    billingMode === bm.value
                      ? "bg-[#0B0F19] text-white"
                      : "bg-white text-[#475569] border border-[#CBD5E1] hover:bg-slate-50"
                  }`}
                >
                  {bm.label}
                </button>
              ))}
            </div>
          </div>

          {isPkgIncluded ? (
            <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 space-y-2">
              <p>
                <b>Package-Included Mode:</b> Customer ticket revenue &amp; receivable stay inside the passenger&apos;s Umrah/Hajj Smart Invoice to avoid double-counting. Only <b>Vendor Cost / Payable</b> and flight/PNR tracking are recorded here.
              </p>
              <Field label="Linked Umrah / Hajj Package Invoice (Optional)">
                <select
                  className="gp-input bg-white"
                  value={linkedInvoiceId}
                  onChange={(e) => setLinkedInvoiceId(e.target.value)}
                >
                  <option value="">No specific invoice linked</option>
                  {paxInvoices.length > 0 ? (
                    <optgroup label="Selected Passenger Invoices">
                      {paxInvoices.map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.invoiceNo} · {inv.serviceType.toUpperCase()} · Total {moneyTk(inv.totalAmount)} (Due {moneyTk(inv.dueAmount)})
                        </option>
                      ))}
                    </optgroup>
                  ) : null}
                  <optgroup label="Recent Invoices">
                    {packageInvoices
                      .filter((inv) => inv.passengerId !== passengerId)
                      .slice(0, 50)
                      .map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.invoiceNo} · {inv.passengerName} ({inv.serviceType}) · {moneyTk(inv.totalAmount)}
                        </option>
                      ))}
                  </optgroup>
                </select>
              </Field>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {!isPkgIncluded ? (
              <>
                <Field label="Passenger Sale Price (BDT) *">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    className="gp-input"
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                    placeholder="85000"
                  />
                </Field>
                <Field label="Service Charge (BDT)">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="gp-input"
                    value={serviceCharge}
                    onChange={(e) => setServiceCharge(e.target.value)}
                  />
                </Field>
                <Field label="Additional Charges (BDT)">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="gp-input"
                    value={additionalCharges}
                    onChange={(e) => setAdditionalCharges(e.target.value)}
                  />
                </Field>
                <Field label="Discount (BDT)">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="gp-input"
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                  />
                </Field>
              </>
            ) : null}
            <Field label="Vendor Purchase Price (BDT) *">
              <input
                type="number"
                min="0"
                step="0.01"
                required
                className="gp-input"
                value={vendorPurchasePrice}
                onChange={(e) => setVendorPurchasePrice(e.target.value)}
                placeholder="70000"
              />
            </Field>
            <Field label="Vendor Extra Charges (BDT)">
              <input
                type="number"
                min="0"
                step="0.01"
                className="gp-input"
                value={vendorCharges}
                onChange={(e) => setVendorCharges(e.target.value)}
              />
            </Field>
          </div>

          {!isPkgIncluded && Number(vendorPurchasePrice || 0) > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-bold text-sky-800">Quick Markup from Vendor Cost:</span>
              {[
                { label: "+5%", fn: (v: number) => Math.round(v * 1.05) },
                { label: "+10%", fn: (v: number) => Math.round(v * 1.1) },
                { label: "+15%", fn: (v: number) => Math.round(v * 1.15) },
                { label: "+৳5,000", fn: (v: number) => v + 5000 },
                { label: "+৳10,000", fn: (v: number) => v + 10000 },
              ].map((m) => (
                <button
                  key={m.label}
                  type="button"
                  onClick={() => setSalePrice(String(m.fn(Number(vendorPurchasePrice || 0))))}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                >
                  {m.label}
                </button>
              ))}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 rounded-lg bg-white p-2.5 border border-[#BAE6FD] text-xs">
            <div>
              <span className="text-[#64748B]">Net Customer Receivable</span>
              <p className="gp-money text-sm font-extrabold text-[#0F172A]">
                {isPkgIncluded ? "Pkg Included (৳0)" : moneyTk(custTotal)}
              </p>
            </div>
            <div>
              <span className="text-[#64748B]">Net Vendor Payable</span>
              <p className="gp-money text-sm font-extrabold text-[#0F172A]">{moneyTk(vndTotal)}</p>
            </div>
            <div>
              <span className="text-[#64748B]">Estimated Gross Profit</span>
              <p className={`gp-money text-sm font-extrabold ${estProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                {isPkgIncluded ? "On Package Invoice" : moneyTk(estProfit)}
              </p>
            </div>
          </div>

          {mode === "create" && !isPkgIncluded ? (
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-3 space-y-2">
              <p className="text-xs font-bold text-[#0F172A]">Initial Customer Payment (Optional)</p>
              <div className="gp-form-grid">
                <Field label="Initial Received (BDT)">
                  <input
                    type="number"
                    min="0"
                    max={custTotal}
                    step="0.01"
                    className="gp-input"
                    value={initPayAmt}
                    onChange={(e) => setInitPayAmt(e.target.value)}
                  />
                </Field>
              </div>
              {Number(initPayAmt || 0) > 0 ? (
                <PaymentAccountFields
                  enabled={open && Number(initPayAmt || 0) > 0}
                  method={initPayMethod}
                  onMethodChange={setInitPayMethod}
                  bankAccountId={initBankId}
                  onBankAccountId={setInitBankId}
                  transactionRef={initRef}
                  onTransactionRef={setInitRef}
                  amount={Number(initPayAmt || 0)}
                  direction="in"
                />
              ) : null}
            </div>
          ) : null}
        </div>

        <Field label="Remarks / Manifest Notes">
          <textarea
            rows={2}
            className="gp-input"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Baggage allowance, GDS notes, visa dependency..."
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="gp-btn gp-btn-ghost" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className="gp-btn gp-btn-primary">
            {saving
              ? "Saving..."
              : mode === "create"
                ? "Save Air Ticket"
                : mode === "reissue"
                  ? "Confirm Re-issue"
                  : "Save Changes"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
