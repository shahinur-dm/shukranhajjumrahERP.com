"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MessageCircle, Printer, Search } from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { fmtDate, moneyTk, newIdempotencyKey, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";
import { COMMON_AIRLINES, COMMON_TRAVEL_CLASSES } from "@/lib/travel/air-ticket-constants";
import type { AirTicketFilterOptions } from "./types";

type UpcomingRow = {
  id: string;
  ticketCode: string;
  passengerId: string;
  passengerName: string;
  passportNumber: string;
  contactNumber: string;
  route: string;
  airline: string;
  flightNumber: string;
  flightDate: string;
  departureTime: string;
  pnr: string;
  totalSalePrice: number;
  totalPaid: number;
  outstandingDue: number;
  paymentStatus: string;
  ticketStatus: string;
  daysUntilFlight: number;
};

export function TicketUpcomingView({
  onSelectTicket,
}: {
  onSelectTicket: (ticketId: string) => void;
}) {
  const [windowFilter, setWindowFilter] = useState("all_upcoming");
  const [dueFilter, setDueFilter] = useState("all");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<UpcomingRow[]>([]);
  const [summary, setSummary] = useState({
    upcomingCount: 0,
    duePassengerCount: 0,
    totalUpcomingSale: 0,
    totalUpcomingPaid: 0,
    totalUpcomingDue: 0,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ window: windowFilter, dueFilter });
      if (q.trim()) sp.set("q", q.trim());
      const res = await fetch(`/api/travel/air-tickets/upcoming?${sp}`, { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setRows(json.rows || []);
        setSummary(json.summary || {});
      }
    } finally {
      setLoading(false);
    }
  }, [windowFilter, dueFilter, q]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const timeChips = [
    { key: "today", label: "Today's Flights" },
    { key: "tomorrow", label: "Tomorrow's Flights" },
    { key: "7d", label: "Next 7 Days" },
    { key: "30d", label: "Next 30 Days" },
    { key: "all_upcoming", label: "All Upcoming Flights" },
  ];
  const dueChips = [
    { key: "all", label: "All Payment States" },
    { key: "with_due", label: "Passengers With Due" },
    { key: "fully_paid", label: "Fully Paid Passengers" },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Upcoming Tickets</p>
          <p className="mt-1 text-2xl font-extrabold text-[#0F172A]">{summary.upcomingCount}</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Passengers With Due</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700">{summary.duePassengerCount}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Total Upcoming Sales</p>
          <p className="gp-money mt-1 text-xl font-extrabold text-emerald-700">{moneyTk(summary.totalUpcomingSale)}</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">Pre-Flight Due Receivables</p>
          <p className="gp-money mt-1 text-xl font-extrabold text-rose-700">{moneyTk(summary.totalUpcomingDue)}</p>
        </div>
      </div>

      <div className="dash-panel p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {timeChips.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`gp-btn text-xs ${windowFilter === c.key ? "gp-btn-primary" : "gp-btn-ghost"}`}
                onClick={() => setWindowFilter(c.key)}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {dueChips.map((c) => (
              <button
                key={c.key}
                type="button"
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                  dueFilter === c.key
                    ? "border-[#0284C7] bg-[#E0F2FE] text-[#0369A1]"
                    : "border-[#E2E8F0] bg-white text-[#475569]"
                }`}
                onClick={() => setDueFilter(c.key)}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          <input
            className="gp-input pl-8"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter passenger, passport, route, PNR..."
          />
        </div>
      </div>

      {loading ? (
        <div className="dash-panel p-8 text-center text-sm text-[#64748B]">Loading upcoming flights...</div>
      ) : rows.length === 0 ? (
        <EmptyState title="No upcoming flights found" message="Adjust the flight window or due filter." />
      ) : (
        <div className="gp-table-wrap">
          <table className="gp-table min-w-[960px]">
            <thead>
              <tr>
                <th>Passenger Name</th>
                <th>Passport Number</th>
                <th>Route</th>
                <th>Airline</th>
                <th>Flight Date</th>
                <th>PNR</th>
                <th className="text-right">Total Sale Price</th>
                <th className="text-right">Total Paid</th>
                <th className="text-right">Outstanding Due</th>
                <th>Payment Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={r.outstandingDue > 0 && r.daysUntilFlight <= 3 ? "bg-rose-50/40" : ""}>
                  <td>
                    <p className="font-bold text-[#0F172A]">{r.passengerName}</p>
                    <p className="text-[11px] text-[#64748B]">{r.contactNumber || r.ticketCode}</p>
                  </td>
                  <td className="font-mono text-xs">{r.passportNumber}</td>
                  <td>
                    <span className="rounded bg-[#E0F2FE] px-2 py-0.5 font-mono text-xs font-bold text-[#0369A1]">
                      {r.route}
                    </span>
                  </td>
                  <td className="text-xs font-semibold">
                    {r.airline} · {r.flightNumber}
                  </td>
                  <td>
                    <p className="font-semibold text-[#0F172A]">{fmtDate(r.flightDate)}</p>
                    <p className="text-[11px] text-[#64748B]">
                      {r.daysUntilFlight === 0 ? "Today" : r.daysUntilFlight === 1 ? "Tomorrow" : `In ${r.daysUntilFlight}d`}
                      {r.departureTime ? ` · ${r.departureTime}` : ""}
                    </p>
                  </td>
                  <td className="font-mono text-xs font-bold">{r.pnr}</td>
                  <td className="gp-money text-right font-semibold">{moneyTk(r.totalSalePrice)}</td>
                  <td className="gp-money text-right text-emerald-700 font-semibold">{moneyTk(r.totalPaid)}</td>
                  <td className={`gp-money text-right font-extrabold ${r.outstandingDue > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                    {moneyTk(r.outstandingDue)}
                  </td>
                  <td>
                    <TravelStatusBadge status={r.paymentStatus} />
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => onSelectTicket(r.id)}>
                        {r.outstandingDue > 0 ? "Collect / View" : "View"}
                      </button>
                      {buildWhatsAppUrl(
                        r.contactNumber,
                        `Assalamu Alaikum ${r.passengerName}, reminder for your ${r.airline} (${r.flightNumber}) flight ${r.route} on ${fmtDate(r.flightDate)} (PNR ${r.pnr}).${r.outstandingDue > 0 ? ` Pending ticket balance: ${moneyTk(r.outstandingDue)}.` : ""} Thank you — Shukran Air International.`,
                      ) ? (
                        <a
                          href={
                            buildWhatsAppUrl(
                              r.contactNumber,
                              `Assalamu Alaikum ${r.passengerName}, reminder for your ${r.airline} (${r.flightNumber}) flight ${r.route} on ${fmtDate(r.flightDate)} (PNR ${r.pnr}).${r.outstandingDue > 0 ? ` Pending ticket balance: ${moneyTk(r.outstandingDue)}.` : ""} Thank you — Shukran Air International.`,
                            )!
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                          title="Send Flight & Due Reminder on WhatsApp"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                        </a>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

type ReportsData = {
  vendorPurchases: Array<{ vendorId: string; vendorName: string; ticketCount: number; purchaseTotal: number; paidTotal: number; payableDue: number; saleTotal: number; grossProfit: number }>;
  vendorPayables: Array<{ vendorId: string; vendorName: string; ticketCount: number; purchaseTotal: number; paidTotal: number; payableDue: number }>;
  passengerReceivables: Array<{ passengerId: string; passengerName: string; passportNumber: string; contactNumber: string; ticketCount: number; saleTotal: number; paidTotal: number; dueTotal: number }>;
  ticketProfit: Array<{ id: string; ticketCode: string; passengerName: string; passportNumber: string; route: string; airline: string; pnr: string; vendorName: string; status: string; salePrice: number; vendorPurchase: number; grossProfit: number }>;
  airlineSales: Array<{ airline: string; ticketCount: number; totalSales: number; totalPurchase: number; totalDue: number; grossProfit: number }>;
  dateSales: Array<{ date: string; ticketCount: number; totalSales: number; grossProfit: number }>;
  monthlySales: Array<{ month: string; ticketCount: number; totalSales: number; grossProfit: number }>;
  refundReport: Array<{ id: string; txNo: string; side: string; amount: number; method: string; bankAccountLabel: string; txDate: string; ticketCode: string; passengerName: string; vendorName: string; note: string }>;
  paymentCollections: Array<{ id: string; txNo: string; side: string; amount: number; method: string; bankAccountLabel: string; transactionRef: string; receivedByName: string; txDate: string; ticketCode: string; passengerName: string; vendorName: string }>;
};

export function TicketReportsView({
  onSelectTicket,
}: {
  onSelectTicket: (id: string) => void;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [activeReport, setActiveReport] = useState<keyof ReportsData>("vendorPurchases");
  const [data, setData] = useState<ReportsData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (from) sp.set("from", from);
      if (to) sp.set("to", to);
      const res = await fetch(`/api/travel/air-tickets/reports?${sp}`, { cache: "no-store" });
      if (res.ok) setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const reportTabs: Array<{ key: keyof ReportsData; label: string }> = [
    { key: "vendorPurchases", label: "Vendor Purchase" },
    { key: "vendorPayables", label: "Vendor Payable" },
    { key: "passengerReceivables", label: "Passenger Receivable" },
    { key: "ticketProfit", label: "Ticket-wise Profit" },
    { key: "airlineSales", label: "Airline Sales" },
    { key: "dateSales", label: "Date-wise Sales" },
    { key: "monthlySales", label: "Monthly Sales" },
    { key: "refundReport", label: "Refund Report" },
    { key: "paymentCollections", label: "Collections & Payouts" },
  ];

  return (
    <div className="space-y-4">
      <TravelPrintLetterhead title="AIR TICKETS FINANCIAL & PROFIT REPORTS" />
      <div className="dash-panel p-3 flex flex-wrap items-end justify-between gap-3 no-print">
        <div className="flex flex-wrap gap-1.5">
          {reportTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                activeReport === t.key ? "bg-[#0B0F19] text-white" : "bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]"
              }`}
              onClick={() => setActiveReport(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input type="date" className="gp-input text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-xs text-[#64748B]">to</span>
          <input type="date" className="gp-input text-xs" value={to} onChange={(e) => setTo(e.target.value)} />
          <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
        </div>
      </div>

      {loading || !data ? (
        <div className="dash-panel p-8 text-center text-sm text-[#64748B]">Generating financial reports...</div>
      ) : (
        <div className="gp-table-wrap">
          {activeReport === "vendorPurchases" || activeReport === "vendorPayables" ? (
            <table className="gp-table">
              <thead>
                <tr>
                  <th>Vendor / Consolidator</th>
                  <th className="text-right">Tickets</th>
                  <th className="text-right">Vendor Purchase</th>
                  <th className="text-right">Paid to Vendor</th>
                  <th className="text-right">Vendor Payable Due</th>
                </tr>
              </thead>
              <tbody>
                {(data[activeReport] as ReportsData["vendorPurchases"]).map((v) => (
                  <tr key={v.vendorId}>
                    <td className="font-bold text-[#0F172A]">{v.vendorName}</td>
                    <td className="text-right">{v.ticketCount}</td>
                    <td className="gp-money text-right">{moneyTk(v.purchaseTotal)}</td>
                    <td className="gp-money text-right text-emerald-700">{moneyTk(v.paidTotal)}</td>
                    <td className="gp-money text-right font-extrabold text-rose-700">{moneyTk(v.payableDue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : activeReport === "passengerReceivables" ? (
            <table className="gp-table">
              <thead>
                <tr>
                  <th>Passenger</th>
                  <th>Passport</th>
                  <th>Contact</th>
                  <th className="text-right">Tickets</th>
                  <th className="text-right">Total Billed</th>
                  <th className="text-right">Paid</th>
                  <th className="text-right">Customer Due</th>
                </tr>
              </thead>
              <tbody>
                {data.passengerReceivables.map((p) => (
                  <tr key={p.passengerId}>
                    <td className="font-bold text-[#0F172A]">{p.passengerName}</td>
                    <td className="font-mono text-xs">{p.passportNumber}</td>
                    <td className="text-xs">{p.contactNumber || "—"}</td>
                    <td className="text-right">{p.ticketCount}</td>
                    <td className="gp-money text-right">{moneyTk(p.saleTotal)}</td>
                    <td className="gp-money text-right text-emerald-700">{moneyTk(p.paidTotal)}</td>
                    <td className="gp-money text-right font-extrabold text-rose-700">{moneyTk(p.dueTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : activeReport === "ticketProfit" ? (
            <table className="gp-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Passenger</th>
                  <th>Route & Airline</th>
                  <th>PNR</th>
                  <th>Vendor</th>
                  <th className="text-right">Sale</th>
                  <th className="text-right">Purchase</th>
                  <th className="text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody>
                {data.ticketProfit.map((t) => (
                  <tr key={t.id} className="cursor-pointer hover:bg-slate-50" onClick={() => onSelectTicket(t.id)}>
                    <td className="font-mono text-xs font-bold text-[#0369A1]">{t.ticketCode}</td>
                    <td>{t.passengerName}</td>
                    <td className="text-xs">{t.route} · {t.airline}</td>
                    <td className="font-mono text-xs">{t.pnr}</td>
                    <td className="text-xs">{t.vendorName}</td>
                    <td className="gp-money text-right">{moneyTk(t.salePrice)}</td>
                    <td className="gp-money text-right">{moneyTk(t.vendorPurchase)}</td>
                    <td className={`gp-money text-right font-extrabold ${t.grossProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                      {moneyTk(t.grossProfit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : activeReport === "airlineSales" ? (
            <table className="gp-table">
              <thead>
                <tr>
                  <th>Airline</th>
                  <th className="text-right">Tickets</th>
                  <th className="text-right">Total Sales</th>
                  <th className="text-right">Vendor Purchase</th>
                  <th className="text-right">Customer Due</th>
                  <th className="text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody>
                {data.airlineSales.map((a) => (
                  <tr key={a.airline}>
                    <td className="font-bold">{a.airline}</td>
                    <td className="text-right">{a.ticketCount}</td>
                    <td className="gp-money text-right">{moneyTk(a.totalSales)}</td>
                    <td className="gp-money text-right">{moneyTk(a.totalPurchase)}</td>
                    <td className="gp-money text-right text-rose-700">{moneyTk(a.totalDue)}</td>
                    <td className="gp-money text-right font-bold text-emerald-700">{moneyTk(a.grossProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : activeReport === "dateSales" || activeReport === "monthlySales" ? (
            <table className="gp-table">
              <thead>
                <tr>
                  <th>{activeReport === "monthlySales" ? "Month" : "Flight Date"}</th>
                  <th className="text-right">Tickets</th>
                  <th className="text-right">Total Sales</th>
                  <th className="text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody>
                {(activeReport === "monthlySales" ? data.monthlySales : data.dateSales).map((r, i) => (
                  <tr key={i}>
                    <td className="font-mono font-bold">{"month" in r ? r.month : r.date}</td>
                    <td className="text-right">{r.ticketCount}</td>
                    <td className="gp-money text-right">{moneyTk(r.totalSales)}</td>
                    <td className="gp-money text-right font-bold text-emerald-700">{moneyTk(r.grossProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="gp-table">
              <thead>
                <tr>
                  <th>Tx No</th>
                  <th>Date</th>
                  <th>Side</th>
                  <th>Ticket</th>
                  <th>Passenger</th>
                  <th>Account / Method</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {(activeReport === "refundReport" ? data.refundReport : data.paymentCollections).map((tx) => (
                  <tr key={tx.id}>
                    <td className="font-mono text-xs font-bold">{tx.txNo}</td>
                    <td>{fmtDate(tx.txDate)}</td>
                    <td className="capitalize font-semibold">{tx.side}</td>
                    <td className="font-mono text-xs">{tx.ticketCode}</td>
                    <td>{tx.passengerName}</td>
                    <td className="text-xs">{tx.bankAccountLabel || tx.method}</td>
                    <td className="gp-money text-right font-bold">{moneyTk(tx.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

export function BulkAndBmetModals({
  modalMode,
  options,
  onClose,
  onSaved,
}: {
  modalMode: "bulk" | "bmet" | "agency" | null;
  options: AirTicketFilterOptions;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [reports, setReports] = useState<{
    agencyLedgerSummary?: Array<{ agentKey: string; agentName: string; ticketCount: number; totalSale: number; paid: number; due: number }>;
    bmetQueue?: Array<{ ticketId: string; ticketCode: string; passengerId: string; passengerName: string; passportNumber: string; route: string; flightDate: string; pnr: string; clearanceStatus: string; medicalStatus: string; requiresBmetReview: boolean }>;
  } | null>(null);
  const [loadingModal, setLoadingModal] = useState(false);

  // Bulk issuance state
  const [selectedPaxIds, setSelectedPaxIds] = useState<string[]>([]);
  const [paxFilter, setPaxFilter] = useState("");
  const [bulkForm, setBulkForm] = useState({
    departureAirport: "DAC",
    destinationAirport: "JED",
    airline: "Saudia",
    flightNumber: "SV-805",
    flightDate: new Date().toISOString().slice(0, 10),
    travelClass: "Economy",
    pnrPrefix: "GRP",
    vendorId: options.vendors[0]?.id || "",
    salePrice: "85000",
    vendorPurchasePrice: "70000",
    status: "confirmed",
  });
  const [savingBulk, setSavingBulk] = useState(false);
  const [bulkErr, setBulkErr] = useState("");

  useEffect(() => {
    if (modalMode !== "bmet" && modalMode !== "agency") return;
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoadingModal(true);
      try {
        const res = await fetch("/api/travel/air-tickets/reports", { cache: "no-store" });
        if (res.ok && !cancelled) setReports(await res.json());
      } finally {
        if (!cancelled) setLoadingModal(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [modalMode]);

  async function submitBulk(e: FormEvent) {
    e.preventDefault();
    if (selectedPaxIds.length === 0) {
      setBulkErr("Select at least one passenger for bulk ticketing.");
      return;
    }
    setSavingBulk(true);
    setBulkErr("");
    try {
      const items = selectedPaxIds.map((pid, idx) => ({
        passengerId: pid,
        departureAirport: bulkForm.departureAirport,
        destinationAirport: bulkForm.destinationAirport,
        airline: bulkForm.airline,
        flightNumber: bulkForm.flightNumber,
        flightDate: bulkForm.flightDate,
        travelClass: bulkForm.travelClass,
        pnr: `${bulkForm.pnrPrefix.trim().toUpperCase() || "GRP"}${String(idx + 1).padStart(3, "0")}`,
        vendorId: bulkForm.vendorId,
        salePrice: Number(bulkForm.salePrice),
        vendorPurchasePrice: Number(bulkForm.vendorPurchasePrice),
        status: bulkForm.status,
        idempotencyKey: newIdempotencyKey(`bulk-${pid}`),
      }));
      const res = await fetch("/api/travel/air-tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Bulk ticket issuance failed.");
      onSaved(`Issued ${json.count || items.length} air tickets cleanly.`);
    } catch (err) {
      setBulkErr(err instanceof Error ? err.message : "Bulk issuance failed.");
    } finally {
      setSavingBulk(false);
    }
  }

  return (
    <Modal
      open={Boolean(modalMode)}
      title={
        modalMode === "bulk"
          ? "Bulk Air Ticketing Issuance"
          : modalMode === "bmet"
            ? "BMET Emigration & Clearance Queue"
            : "Agency Ticket Ledger Summary"
      }
      onClose={onClose}
      wide
      scrollBody
    >
      {modalMode === "bulk" ? (
        <form onSubmit={submitBulk} className="space-y-3">
          {bulkErr ? <p className="text-xs font-semibold text-rose-700">{bulkErr}</p> : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="From (IATA)"><input className="gp-input uppercase" required value={bulkForm.departureAirport} onChange={(e) => setBulkForm({ ...bulkForm, departureAirport: e.target.value })} /></Field>
            <Field label="To (IATA)"><input className="gp-input uppercase" required value={bulkForm.destinationAirport} onChange={(e) => setBulkForm({ ...bulkForm, destinationAirport: e.target.value })} /></Field>
            <Field label="Airline">
              <select className="gp-input" value={bulkForm.airline} onChange={(e) => setBulkForm({ ...bulkForm, airline: e.target.value })}>
                {COMMON_AIRLINES.map((a) => <option key={a} value={a}>{a}</option>)}
              </select>
            </Field>
            <Field label="Flight No"><input className="gp-input uppercase" required value={bulkForm.flightNumber} onChange={(e) => setBulkForm({ ...bulkForm, flightNumber: e.target.value })} /></Field>
            <Field label="Flight Date"><input type="date" className="gp-input" required value={bulkForm.flightDate} onChange={(e) => setBulkForm({ ...bulkForm, flightDate: e.target.value })} /></Field>
            <Field label="Travel Class">
              <select className="gp-input" value={bulkForm.travelClass} onChange={(e) => setBulkForm({ ...bulkForm, travelClass: e.target.value })}>
                {COMMON_TRAVEL_CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Vendor / Consolidator">
              <select className="gp-input" required value={bulkForm.vendorId} onChange={(e) => setBulkForm({ ...bulkForm, vendorId: e.target.value })}>
                {options.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </Field>
            <Field label="Sale Price / Pax (BDT)"><input type="number" min="0" required className="gp-input" value={bulkForm.salePrice} onChange={(e) => setBulkForm({ ...bulkForm, salePrice: e.target.value })} /></Field>
            <Field label="Vendor Cost / Pax (BDT)"><input type="number" min="0" required className="gp-input" value={bulkForm.vendorPurchasePrice} onChange={(e) => setBulkForm({ ...bulkForm, vendorPurchasePrice: e.target.value })} /></Field>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0F172A]">Select Passengers ({selectedPaxIds.length} selected)</span>
              <input
                className="gp-input max-w-xs text-xs"
                value={paxFilter}
                onChange={(e) => setPaxFilter(e.target.value)}
                placeholder="Filter passengers..."
              />
            </div>
            <div className="max-h-48 overflow-y-auto grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {options.passengers
                .filter((p) => !paxFilter || `${p.fullName} ${p.passportNumber}`.toLowerCase().includes(paxFilter.toLowerCase()))
                .slice(0, 60)
                .map((p) => {
                  const checked = selectedPaxIds.includes(p.id);
                  return (
                    <label key={p.id} className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-2.5 py-1.5 text-xs cursor-pointer hover:bg-slate-50">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedPaxIds((prev) =>
                            checked ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                          )
                        }
                      />
                      <span className="truncate font-semibold">{p.fullName}</span>
                      <span className="ml-auto font-mono text-[11px] text-[#64748B]">{p.passportNumber}</span>
                    </label>
                  );
                })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" disabled={savingBulk} className="gp-btn gp-btn-primary">
              {savingBulk ? "Issuing..." : `Issue ${selectedPaxIds.length} Tickets`}
            </button>
          </div>
        </form>
      ) : loadingModal || !reports ? (
        <p className="py-6 text-center text-sm text-[#64748B]">Loading live ERP records...</p>
      ) : modalMode === "bmet" ? (
        <div className="overflow-x-auto">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Passenger</th>
                <th>Passport</th>
                <th>Route & Date</th>
                <th>Medical</th>
                <th>BMET Clearance</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {(reports.bmetQueue || []).map((row) => (
                <tr key={row.ticketId}>
                  <td className="font-mono text-xs font-bold">{row.ticketCode}</td>
                  <td className="font-semibold">{row.passengerName}</td>
                  <td className="font-mono text-xs">{row.passportNumber}</td>
                  <td className="text-xs">{row.route} · {fmtDate(row.flightDate)}</td>
                  <td><TravelStatusBadge status={row.medicalStatus} /></td>
                  <td><TravelStatusBadge status={row.clearanceStatus} /></td>
                  <td>
                    <Link href={`/travel/passengers/${row.passengerId}`} className="text-xs font-bold text-[#0369A1] hover:underline">
                      Open Passenger
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="gp-table">
            <thead>
              <tr>
                <th>Agency / Client Source</th>
                <th className="text-right">Tickets</th>
                <th className="text-right">Total Billed</th>
                <th className="text-right">Collected</th>
                <th className="text-right">Customer Due</th>
              </tr>
            </thead>
            <tbody>
              {(reports.agencyLedgerSummary || []).map((a) => (
                <tr key={a.agentKey}>
                  <td className="font-bold text-[#0F172A]">{a.agentName}</td>
                  <td className="text-right">{a.ticketCount}</td>
                  <td className="gp-money text-right">{moneyTk(a.totalSale)}</td>
                  <td className="gp-money text-right text-emerald-700">{moneyTk(a.paid)}</td>
                  <td className="gp-money text-right font-extrabold text-rose-700">{moneyTk(a.due)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
