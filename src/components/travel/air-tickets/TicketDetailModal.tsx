"use client";

import { useEffect, useState } from "react";
import { Printer, RefreshCw, CreditCard, Edit3, RotateCcw, MessageCircle, Phone } from "lucide-react";
import { Modal } from "@/components/ui";
import { DualBrandLogos } from "@/components/BrandLogo";
import { buildTelUrl, buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { fmtDate, moneyTk, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";
import { AIR_TICKET_STATUS_META } from "@/lib/travel/air-ticket-constants";
import type { AirTicketDetailPayload, AirTicketPermissions, AirTicketRow } from "./types";

export function TicketDetailModal({
  ticketId,
  open,
  permissions,
  onClose,
  onEdit,
  onReissue,
  onPayCustomer,
  onPayVendor,
  onRefund,
}: {
  ticketId: string | null;
  open: boolean;
  permissions: AirTicketPermissions | null;
  onClose: () => void;
  onEdit: (ticket: AirTicketRow) => void;
  onReissue: (ticket: AirTicketRow) => void;
  onPayCustomer: (ticket: AirTicketRow) => void;
  onPayVendor: (ticket: AirTicketRow) => void;
  onRefund: (ticket: AirTicketRow) => void;
}) {
  const [data, setData] = useState<AirTicketDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !ticketId) return;
    let cancelled = false;
    Promise.resolve().then(async () => {
      if (cancelled) return;
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/travel/air-tickets/${ticketId}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.message || "Could not load ticket record.");
        if (!cancelled) setData(json as AirTicketDetailPayload);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load ticket record.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, ticketId]);

  const tk = data?.ticket;
  const statusMeta = tk ? AIR_TICKET_STATUS_META[tk.status] : null;
  const isClosed = tk ? tk.status === "cancelled" || tk.status === "refunded" : false;

  return (
    <Modal
      open={open}
      title={tk ? `Air Ticket Record — ${tk.ticketCode}` : "Air Ticket Record"}
      onClose={onClose}
      wide
      scrollBody
    >
      {loading ? (
        <p className="py-6 text-center text-sm text-[#64748B]">Loading ticket manifest & ledger...</p>
      ) : error ? (
        <p className="py-4 text-sm font-semibold text-rose-700">{error}</p>
      ) : tk && data ? (
        <div className="space-y-4">
          <TravelPrintLetterhead
            title="AIR TICKET MANIFEST & LEDGER RECORD"
            subtitle={`${tk.ticketCode} · PNR ${tk.pnr}`}
          />

          {/* Quick Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <div className="flex items-center gap-2">
              {statusMeta ? (
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${statusMeta.badgeClass}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                  {statusMeta.label}
                </span>
              ) : null}
              {tk.reissuedFrom ? (
                <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                  Re-issued from {tk.reissuedFrom.ticketCode} (PNR {tk.reissuedFrom.pnr})
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {buildTelUrl(tk.contactNumber) ? (
                <a
                  href={buildTelUrl(tk.contactNumber)!}
                  className="gp-btn gp-btn-ghost text-xs text-sky-700"
                >
                  <Phone className="h-3.5 w-3.5" /> Call
                </a>
              ) : null}
              {buildWhatsAppUrl(
                tk.contactNumber,
                `Assalamu Alaikum ${tk.passengerName}, here is your Air Ticket E-Pass (${tk.ticketCode}):\n• Route: ${tk.route} (${tk.airline} ${tk.flightNumber})\n• Flight Date: ${fmtDate(tk.flightDate)}${tk.departureTime ? ` at ${tk.departureTime}` : ""}\n• PNR: ${tk.pnr}${tk.ticketNumber ? `\n• Ticket No: ${tk.ticketNumber}` : ""}${tk.customerDueAmount > 0 ? `\n• Outstanding Due: ${moneyTk(tk.customerDueAmount)}` : "\n• Payment Status: FULLY PAID"}\nThank you — Shukran Air International / Separa Overseas`,
              ) ? (
                <a
                  href={
                    buildWhatsAppUrl(
                      tk.contactNumber,
                      `Assalamu Alaikum ${tk.passengerName}, here is your Air Ticket E-Pass (${tk.ticketCode}):\n• Route: ${tk.route} (${tk.airline} ${tk.flightNumber})\n• Flight Date: ${fmtDate(tk.flightDate)}${tk.departureTime ? ` at ${tk.departureTime}` : ""}\n• PNR: ${tk.pnr}${tk.ticketNumber ? `\n• Ticket No: ${tk.ticketNumber}` : ""}${tk.customerDueAmount > 0 ? `\n• Outstanding Due: ${moneyTk(tk.customerDueAmount)}` : "\n• Payment Status: FULLY PAID"}\nThank you — Shukran Air International / Separa Overseas`,
                    )!
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp E-Ticket
                </a>
              ) : null}
              {permissions?.canReceivePayment && !isClosed && tk.customerDueAmount > 0 ? (
                <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => onPayCustomer(tk)}>
                  <CreditCard className="h-3.5 w-3.5" /> Collect Due
                </button>
              ) : null}
              {permissions?.canReceivePayment && (permissions?.canEdit || permissions?.canManageVendorFinance) && !isClosed && tk.vendorDueAmount > 0 ? (
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => onPayVendor(tk)}>
                  <CreditCard className="h-3.5 w-3.5" /> Settle Vendor
                </button>
              ) : null}
              {permissions?.canEdit && (tk.customerPaidAmount > tk.customerRefundedAmount || tk.vendorPaidAmount > tk.vendorRefundedAmount) ? (
                <button type="button" className="gp-btn gp-btn-ghost text-xs text-purple-700" onClick={() => onRefund(tk)}>
                  <RotateCcw className="h-3.5 w-3.5" /> Refund
                </button>
              ) : null}
              {permissions?.canEdit && !isClosed ? (
                <button type="button" className="gp-btn gp-btn-ghost text-xs text-indigo-700" onClick={() => onReissue(tk)}>
                  <RefreshCw className="h-3.5 w-3.5" /> Re-issue
                </button>
              ) : null}
              {permissions?.canEdit ? (
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => onEdit(tk)}>
                  <Edit3 className="h-3.5 w-3.5" /> Edit
                </button>
              ) : null}
              {permissions?.canPrint ? (
                <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" /> Print
                </button>
              ) : null}
            </div>
          </div>

          {/* Modern Dual-Branded E-Ticket Boarding Summary */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-r from-[#0B1120] via-[#13294B] to-[#0E3854] p-4 text-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <DualBrandLogos size="invoice" className="h-10 w-40 rounded-lg border border-white/20 px-1.5 py-0.5" />
                <div>
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-sky-300">
                    PASSENGER BOARDING &amp; E-TICKET SUMMARY
                  </p>
                  <p className="text-base font-extrabold">{tk.passengerName}</p>
                </div>
              </div>
              <div className="flex items-center gap-4 text-right">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300">Sector</p>
                  <p className="font-mono text-base font-extrabold text-sky-300">{tk.route}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300">Airline PNR</p>
                  <p className="font-mono text-base font-extrabold text-emerald-300">{tk.pnr}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Passenger & Flight Info */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs space-y-1.5">
              <p className="font-extrabold uppercase tracking-wider text-[#0F172A]">Passenger Details</p>
              <p>Name: <b className="text-sm text-[#0F172A]">{tk.passengerName}</b> ({tk.paxCode || "PAX"})</p>
              <p>Passport No: <b className="font-mono">{tk.passportNumber}</b></p>
              <p>Contact: <b>{tk.contactNumber || "—"}</b> · Nationality: <b>{tk.nationality}</b></p>
              <p>Client / Sub-Agent: <b>{tk.agentName}</b></p>
              <p>Vendor / Consolidator: <b>{tk.vendorName}</b></p>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs space-y-1.5">
              <p className="font-extrabold uppercase tracking-wider text-[#0F172A]">Flight & PNR</p>
              <p>Sector: <b className="font-mono text-[#0369A1]">{tk.route}</b> ({tk.tripType.replace("_", " ")} · {tk.sectorNote})</p>
              <p>Airline & Flight: <b>{tk.airline} · {tk.flightNumber}</b> ({tk.travelClass})</p>
              <p>Flight Date: <b>{fmtDate(tk.flightDate)}</b> {tk.departureTime ? `· ${tk.departureTime}` : ""} {tk.terminal ? `· ${tk.terminal}` : ""}</p>
              <p>PNR: <b className="font-mono text-[#0F172A]">{tk.pnr}</b></p>
              <p>Ticket Number: <b className="font-mono">{tk.ticketNumber || "Pending Tkt Issue"}</b></p>
            </div>
          </div>

          {/* Customer Receivable vs Vendor Payable vs Gross Profit */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold uppercase text-[#0F172A]">Customer Receivable</span>
                {tk.billingMode === "package_included" ? (
                  <span className="rounded bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-700 border border-sky-200">
                    Pkg Included
                  </span>
                ) : (
                  <TravelStatusBadge status={tk.customerPaymentStatus} />
                )}
              </div>
              {tk.billingMode === "package_included" ? (
                <p className="text-sky-800">
                  Customer billing included in package invoice{" "}
                  {tk.linkedInvoiceNo ? <b className="font-mono">{tk.linkedInvoiceNo}</b> : "(Unlinked)"}.
                </p>
              ) : (
                <p>Sale ({moneyTk(tk.salePrice)}) + Charges ({moneyTk(tk.serviceCharge + tk.additionalCharges)}) - Disc ({moneyTk(tk.discount)})</p>
              )}
              <p className="text-sm font-extrabold text-[#0F172A]">Net Sale: {moneyTk(tk.customerTotalAmount)}</p>
              <p className="text-emerald-700 font-bold">Collected: {moneyTk(tk.customerPaidAmount)}</p>
              {tk.customerRefundedAmount > 0 ? (
                <p className="text-purple-700 font-bold">Refunded: {moneyTk(tk.customerRefundedAmount)}</p>
              ) : null}
              <p className={`text-sm font-extrabold ${tk.customerDueAmount > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                Customer Due: {moneyTk(tk.customerDueAmount)}
              </p>
            </div>

            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-extrabold uppercase text-[#0F172A]">Vendor Payable</span>
                <TravelStatusBadge status={tk.vendorPaymentStatus} />
              </div>
              <p>Purchase ({moneyTk(tk.vendorPurchasePrice)}) + Charges ({moneyTk(tk.vendorCharges)})</p>
              <p className="text-sm font-extrabold text-[#0F172A]">Total Payable: {moneyTk(tk.vendorTotalPayable)}</p>
              <p className="text-sky-700 font-bold">Settled to Vendor: {moneyTk(tk.vendorPaidAmount)}</p>
              {tk.vendorRefundedAmount > 0 ? (
                <p className="text-purple-700 font-bold">Vendor Refunded: {moneyTk(tk.vendorRefundedAmount)}</p>
              ) : null}
              <p className={`text-sm font-extrabold ${tk.vendorDueAmount > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                Vendor Due: {moneyTk(tk.vendorDueAmount)}
              </p>
            </div>

            <div className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-3 text-xs space-y-1">
              <span className="font-extrabold uppercase text-[#0369A1]">Net Profit Margin</span>
              {tk.billingMode === "package_included" ? (
                <>
                  <p className="text-sm font-extrabold text-[#0369A1]">Tracked on Package Invoice</p>
                  <p className="text-[#475569]">Package revenue sits on {tk.linkedInvoiceNo || "Smart Invoice"}; vendor cost tracked separately.</p>
                </>
              ) : (
                <>
                  <p className={`gp-money text-xl font-extrabold ${tk.grossProfit >= 0 ? "text-emerald-700" : "text-rose-700"}`}>
                    {moneyTk(tk.grossProfit)}
                  </p>
                  <p className="text-[#475569]">Customer Total - Vendor Purchase</p>
                </>
              )}
              {tk.notes ? <p className="pt-1 text-[#334155]">Note: {tk.notes}</p> : null}
            </div>
          </div>

          {/* Processing Tasks (BMET / Medical / TTC / Finger) */}
          {data.tasks.length > 0 ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
                Passenger Processing & BMET Clearance Status
              </p>
              <div className="flex flex-wrap gap-2">
                {data.tasks.map((task) => (
                  <div key={task.taskType} className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1 text-xs">
                    <span className="font-bold uppercase text-[#334155]">{task.taskType}</span>
                    <TravelStatusBadge status={task.status} />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Payment & Refund Audit Ledger */}
          <div>
            <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
              Payment, Settlement & Refund History ({data.transactions.length})
            </p>
            <div className="overflow-x-auto rounded-xl border border-[#E2E8F0]">
              <table className="gp-table min-w-[680px]">
                <thead>
                  <tr>
                    <th>Tx No</th>
                    <th>Date</th>
                    <th>Side</th>
                    <th>Type</th>
                    <th>Account / Method</th>
                    <th>Ref</th>
                    <th>Recorded By</th>
                    <th className="text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {data.transactions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="text-center text-xs text-[#64748B]">
                        No payments or refunds recorded on this ticket yet.
                      </td>
                    </tr>
                  ) : (
                    data.transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="font-mono text-xs font-bold">{tx.txNo}</td>
                        <td>{fmtDate(tx.txDate)}</td>
                        <td className="capitalize font-semibold">{tx.side}</td>
                        <td className="capitalize">{tx.txType.replace("_", " ")}</td>
                        <td className="text-xs">{tx.bankAccountLabel || tx.method}</td>
                        <td className="font-mono text-xs">{tx.transactionRef || "—"}</td>
                        <td className="text-xs">{tx.receivedByName || "—"}</td>
                        <td className={`gp-money text-right font-bold ${tx.txType === "refund" ? "text-purple-700" : tx.side === "customer" ? "text-emerald-700" : "text-amber-700"}`}>
                          {moneyTk(tx.amount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Audit Trail */}
          {tk.history.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#0F172A]">
                Ticket Status & Change Audit Log
              </p>
              <div className="space-y-1.5 max-h-40 overflow-y-auto rounded-xl border border-[#E2E8F0] p-2.5 text-xs">
                {[...tk.history].reverse().map((h, i) => (
                  <div key={i} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-1 last:border-0">
                    <span className="text-[#334155]">{h.summary}</span>
                    <span className="shrink-0 text-[#64748B]">
                      {h.changedByName || "System"} · {fmtDate(h.changedAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
