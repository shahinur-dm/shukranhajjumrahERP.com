"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Pencil,
  Printer,
  RefreshCw,
  Trash2,
  Upload,
  UserPlus,
} from "lucide-react";
import { Modal } from "@/components/ui";
import { BRAND } from "@/lib/brand";
import { FLIGHT_STATUSES } from "@/lib/travel/flight-constants";
import {
  FlightStatusBadge,
  ISSUE_LABELS,
  PaymentBadge,
  RouteChip,
  fmtDateTime,
  fmtLocalSchedule,
  moneyTk,
  type FlightDetailData,
  type FlightRow,
} from "@/components/travel/flight/FlightUI";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "passengers", label: "Passengers" },
  { id: "tickets", label: "Tickets" },
  { id: "payments", label: "Payments" },
  { id: "documents", label: "Documents" },
  { id: "history", label: "Activity History" },
] as const;
type TabId = (typeof TABS)[number]["id"];

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

function downloadBlob(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function FlightDetailModal({
  open,
  flightId,
  onClose,
  onChanged,
  onEdit,
  onAssign,
  version,
}: {
  open: boolean;
  flightId: string | null;
  onClose: () => void;
  onChanged: (message: string) => void;
  onEdit: (row: FlightRow) => void;
  onAssign: (row: FlightRow, passengerIds: string[]) => void;
  version: number;
}) {
  const [data, setData] = useState<FlightDetailData | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<TabId>("overview");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [statusDraft, setStatusDraft] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [targetFlight, setTargetFlight] = useState("");
  const [otherFlights, setOtherFlights] = useState<Array<{ _id: string; label: string }>>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!flightId) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/flights/${flightId}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to load flight");
      setData(json.data);
      setStatusDraft(String(json.data?.flight?.status || ""));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load flight");
    } finally {
      setLoading(false);
    }
  }, [flightId]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      void load();
      setSelected(new Set());
      setMessage("");
      setTab("overview");
    }, 0);
    return () => clearTimeout(timer);
  }, [open, flightId, version, load]);

  useEffect(() => {
    if (!open) return;
    fetch("/api/travel/flights?limit=50&sortBy=departure&sortDir=asc")
      .then((r) => r.json())
      .then((j) => {
        setOtherFlights(
          (j.data || [])
            .filter((f: FlightRow) => f._id !== flightId)
            .map((f: FlightRow) => ({
              _id: f._id,
              label: `${f.flightNumber || f.flightReference} · ${f.departureAirport || "?"} → ${f.arrivalAirport || "?"} · ${String(f.departureLocal || "").slice(0, 10)}`,
            })),
        );
      })
      .catch(() => undefined);
  }, [open, flightId]);

  const flight = data?.flight;
  const metrics = data?.metrics;
  const groupLabel = useMemo(() => {
    const g = flight?.umrahGroupId;
    const h = flight?.hajjSeasonId;
    if (g && typeof g === "object") return g.groupName || g.groupCode || "";
    if (h && typeof h === "object") return h.title || h.seasonCode || "";
    return "";
  }, [flight]);

  async function patchStatus() {
    if (!flight || !statusDraft || statusDraft === flight.status) return;
    if (statusDraft === "cancelled") {
      const ok = window.confirm(
        "Cancel this flight? Passenger assignments, tickets, invoices and history are preserved; only the flight status changes.",
      );
      if (!ok) return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/flights/${flight._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: statusDraft }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Status update failed");
      setMessage(`Status updated to ${statusDraft}`);
      onChanged("Flight status updated");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status update failed");
    } finally {
      setBusy(false);
    }
  }

  async function removePassenger(passengerId: string) {
    if (!flight) return;
    if (!window.confirm("Remove this passenger from the flight? The passenger record stays untouched.")) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/flights/${flight._id}/passengers?passengerId=${passengerId}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Remove failed");
      setMessage("Passenger removed from the flight");
      onChanged("Passenger removed from flight");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setBusy(false);
    }
  }

  async function transferSelected() {
    if (!flight || !targetFlight || selected.size === 0) return;
    const target = otherFlights.find((f) => f._id === targetFlight);
    if (!window.confirm(`Transfer ${selected.size} passenger(s) to ${target?.label || "the selected flight"}?`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/flights/${flight._id}/transfer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passengerIds: [...selected], targetFlightId: targetFlight }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Transfer failed");
      setMessage(`${json.data?.transferred ?? 0} passenger(s) transferred`);
      onChanged("Passengers transferred");
      setSelected(new Set());
      setTargetFlight("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Transfer failed");
    } finally {
      setBusy(false);
    }
  }

  async function uploadDocument(file: File, replaceId?: string) {
    if (!flight) return;
    if (file.size > 10 * 1024 * 1024) {
      setError("Document must be 10MB or smaller.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Could not read the file."));
        reader.readAsDataURL(file);
      });
      const res = await fetch(`/api/travel/flights/${flight._id}/documents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, claimedMime: file.type, dataUrl }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Upload failed");
      if (replaceId) {
        await fetch(`/api/travel/flights/${flight._id}/documents/${replaceId}`, { method: "DELETE" }).catch(() => undefined);
      }
      setMessage(replaceId ? "Document replaced" : "Document attached");
      onChanged("Flight document updated");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function removeDocument(docId: string, name: string) {
    if (!flight) return;
    if (!window.confirm(`Remove document "${name}" from this flight?`)) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/flights/${flight._id}/documents/${docId}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Remove failed");
      setMessage("Document removed");
      onChanged("Flight document removed");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- manifest outputs ---------------- */

  function manifestRows(): string[][] {
    const pax = data?.passengers || [];
    return pax.map((p, i) => [
      String(i + 1),
      p.fullName,
      p.paxCode,
      p.passportNumber,
      p.passportExpiryDate ? String(p.passportExpiryDate).slice(0, 10) : "",
      p.ageCategory,
      p.nationality,
      p.mobile,
      p.pnrNumber,
      p.ticketNumber,
      p.financials.paymentStatus,
      String(p.financials.outstanding),
    ]);
  }

  function exportManifestCsv() {
    if (!flight) return;
    const header = ["SL", "Passenger", "PAX Code", "Passport", "Passport Expiry", "Age", "Nationality", "Mobile", "PNR", "Ticket", "Payment", "Outstanding"];
    const csv = "\uFEFF" + [header, ...manifestRows()].map((row) => row.map(csvCell).join(",")).join("\r\n");
    downloadBlob(csv, `${flight.flightReference || "flight"}-manifest.csv`, "text/csv;charset=utf-8");
  }

  function printManifest() {
    if (!flight) return;
    const rows = (data?.passengers || [])
      .map(
        (p, i) => `<tr>
          <td>${i + 1}</td><td>${escapeHtml(p.fullName)}</td><td>${escapeHtml(p.paxCode)}</td>
          <td>${escapeHtml(p.passportNumber)}</td><td>${escapeHtml(p.passportExpiryDate ? String(p.passportExpiryDate).slice(0, 10) : "")}</td>
          <td>${escapeHtml(p.ageCategory)}</td><td>${escapeHtml(p.mobile)}</td><td>${escapeHtml(p.pnrNumber)}</td>
          <td>${escapeHtml(p.ticketNumber)}</td><td>${escapeHtml(p.financials.paymentStatus)}</td>
          <td>${escapeHtml(moneyTk(p.financials.outstanding))}</td></tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Flight Manifest</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;margin:22px;color:#0f172a}
        .head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0b1120;padding-bottom:10px;margin-bottom:12px}
        .head img{height:56px}
        h1{font-size:18px;margin:0}
        .meta{margin:0 0 12px;font-size:12px;line-height:1.7}
        table{width:100%;border-collapse:collapse;font-size:11px}
        th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}
        thead{display:table-header-group}
        th{background:#f1f5f9;font-weight:700}
        tr{page-break-inside:avoid}
        @page{size:A4 landscape;margin:12mm}
      </style></head><body>
      <div class="head"><div><img src="${escapeHtml(BRAND.logoPath)}" alt="logo"/></div>
      <div style="text-align:right"><strong>${escapeHtml(BRAND.company)}</strong><br/><span>${escapeHtml(BRAND.documentTagline)}</span></div></div>
      <h1>FLIGHT PASSENGER MANIFEST</h1>
      <div class="meta">
        <strong>Flight:</strong> ${escapeHtml(flight.airlineName || "")} ${escapeHtml(flight.flightNumber || flight.flightReference)} · ${escapeHtml(flight.departureAirport || "")} → ${escapeHtml(flight.arrivalAirport || "")} · ${escapeHtml(flight.flightReference || "")}<br/>
        <strong>Departure:</strong> ${escapeHtml(fmtLocalSchedule(flight.departureLocal, flight.departureTimezone))} &nbsp; <strong>Arrival:</strong> ${escapeHtml(fmtLocalSchedule(flight.arrivalLocal, flight.arrivalTimezone))}<br/>
        <strong>Status:</strong> ${escapeHtml(flight.status)} &nbsp; <strong>Passengers:</strong> ${data?.metrics.totalPax ?? 0} (A ${data?.metrics.adultCount ?? 0} / C ${data?.metrics.childCount ?? 0} / I ${data?.metrics.infantCount ?? 0}) &nbsp; <strong>Outstanding:</strong> ${escapeHtml(moneyTk(data?.metrics.outstanding || 0))}
      </div>
      <table><thead><tr><th>#</th><th>Passenger</th><th>PAX Code</th><th>Passport</th><th>Expiry</th><th>Age</th><th>Mobile</th><th>PNR</th><th>Ticket</th><th>Payment</th><th>Outstanding</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="11">No passengers assigned.</td></tr>'}</tbody></table>
      <p style="font-size:11px;margin-top:12px">Printed: ${escapeHtml(new Date().toLocaleString())}</p>
      </body></html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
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
      setTimeout(() => iframe.remove(), 60_000);
    }, 400);
  }

  async function downloadManifestPdf() {
    if (!flight) return;
    setBusy(true);
    try {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
      ]);
      const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
      doc.setFontSize(14);
      doc.text(`${BRAND.company} — Flight Passenger Manifest`, 14, 14);
      doc.setFontSize(10);
      doc.text(
        `${flight.airlineName || ""} ${flight.flightNumber || flight.flightReference} · ${flight.departureAirport || ""} → ${flight.arrivalAirport || ""} · ${flight.flightReference || ""}`,
        14,
        20,
      );
      doc.text(
        `Departure: ${fmtLocalSchedule(flight.departureLocal, flight.departureTimezone)}  |  Arrival: ${fmtLocalSchedule(flight.arrivalLocal, flight.arrivalTimezone)}  |  Status: ${flight.status}`,
        14,
        25,
      );
      autoTable(doc, {
        startY: 30,
        head: [["#", "Passenger", "PAX Code", "Passport", "Expiry", "Age", "Mobile", "PNR", "Ticket", "Payment", "Outstanding"]],
        body: (data?.passengers || []).map((p, i) => [
          String(i + 1),
          p.fullName,
          p.paxCode,
          p.passportNumber,
          p.passportExpiryDate ? String(p.passportExpiryDate).slice(0, 10) : "",
          p.ageCategory,
          p.mobile,
          p.pnrNumber,
          p.ticketNumber,
          p.financials.paymentStatus,
          moneyTk(p.financials.outstanding),
        ]),
        styles: { fontSize: 7.5, cellPadding: 1.6 },
        headStyles: { fillColor: [11, 17, 32], textColor: 255 },
        margin: { left: 8, right: 8 },
      });
      doc.save(`${flight.flightReference || "flight"}-manifest.pdf`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PDF generation failed");
    } finally {
      setBusy(false);
    }
  }

  /* ---------------- rendering ---------------- */

  const paxRows = data?.passengers || [];

  function toggle(passengerId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(passengerId)) next.delete(passengerId);
      else next.add(passengerId);
      return next;
    });
  }

  return (
    <Modal
      open={open}
      title={
        flight
          ? `${flight.airlineName || "Flight"} ${flight.flightNumber || flight.flightReference} · ${flight.departureAirport || "?"} → ${flight.arrivalAirport || "?"}`
          : "Flight Details"
      }
      onClose={onClose}
      wide
      scrollBody
    >
      {loading && !data ? (
        <div className="py-10 text-center text-sm text-[#64748B]">Loading flight…</div>
      ) : !data || !flight ? (
        <div className="py-10 text-center text-sm text-rose-700">{error || "Flight not found."}</div>
      ) : (
        <div className="space-y-3">
          {error ? (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
          {message ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
              {message}
            </div>
          ) : null}

          {/* Header strip */}
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-white"
            style={{ background: "linear-gradient(120deg,#0B1120 0%,#0F172A 55%,#0B2B45 100%)" }}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-extrabold tracking-tight">{flight.airlineName || "Airline"}</span>
                <span className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-sm font-bold">
                  {flight.flightNumber || "—"}
                </span>
                <span className="rounded-md border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-xs">
                  {flight.flightReference}
                </span>
                <FlightStatusBadge status={flight.status} />
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-[#CBD5E1]">
                <RouteChip from={flight.departureAirport} to={flight.arrivalAirport} />
                <span>Dep {fmtLocalSchedule(flight.departureLocal, flight.departureTimezone)}</span>
                <span>Arr {fmtLocalSchedule(flight.arrivalLocal, flight.arrivalTimezone)}</span>
                {groupLabel ? <span>Group: {groupLabel}</span> : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {data.canManage ? (
                <>
                  <button type="button" className="gp-btn gp-btn-ghost" onClick={() => onEdit(flight as FlightRow)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button
                    type="button"
                    className="gp-btn gp-btn-ghost"
                    onClick={() => onAssign(flight as FlightRow, paxRows.map((p) => p.passengerId))}
                  >
                    <UserPlus className="h-3.5 w-3.5" /> Assign Passengers
                  </button>
                </>
              ) : null}
              <button type="button" className="gp-btn gp-btn-ghost" onClick={printManifest}>
                <Printer className="h-3.5 w-3.5" /> Print Manifest
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" disabled={busy} onClick={() => void downloadManifestPdf()}>
                <Download className="h-3.5 w-3.5" /> PDF
              </button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={exportManifestCsv}>
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex flex-wrap gap-1 border-b border-[#E2E8F0] pb-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                  tab === t.id ? "bg-[#0B1120] text-white" : "text-[#475569] hover:bg-[#F1F5F9]"
                }`}
              >
                {t.label}
                {t.id === "passengers" ? ` (${paxRows.length})` : ""}
              </button>
            ))}
          </div>

          {tab === "overview" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: "Passengers", value: `${metrics?.totalPax ?? 0}`, hint: `A ${metrics?.adultCount ?? 0} · C ${metrics?.childCount ?? 0} · I ${metrics?.infantCount ?? 0}`, tone: "#0EA5E9" },
                  { label: "Seats", value: metrics?.seatCapacity === null || metrics?.seatCapacity === undefined ? "Not Set" : `${metrics?.seatsUsed ?? 0} / ${metrics.seatCapacity}`, hint: metrics?.availableSeats === null || metrics?.availableSeats === undefined ? "Capacity not configured" : `${metrics.availableSeats} available`, tone: "#6D28D9" },
                  { label: "Documents", value: metrics?.docPendingCount ? `${metrics.docPendingCount} pending` : "Ready", hint: `${metrics?.docReadyCount ?? 0} ready`, tone: metrics?.docPendingCount ? "#B45309" : "#047857" },
                  { label: "Outstanding", value: moneyTk(metrics?.outstanding || 0), hint: `Billed ${moneyTk(metrics?.invoiceTotal || 0)} · Paid ${moneyTk(metrics?.paidAmount || 0)}`, tone: Number(metrics?.outstanding || 0) > 0 ? "#BE123C" : "#047857" },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                    <p className="text-[0.65rem] font-extrabold uppercase tracking-wide" style={{ color: k.tone }}>
                      {k.label}
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#0F172A]">{k.value}</p>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">{k.hint}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
                  <h4 className="mb-2 text-[0.68rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Flight Information</h4>
                  <dl className="grid grid-cols-[120px_1fr] gap-x-2 gap-y-1.5">
                    <dt className="text-[#64748B]">Reference</dt><dd className="font-mono">{flight.flightReference}</dd>
                    <dt className="text-[#64748B]">Journey / Segment</dt><dd>{flight.journeyType === "round_trip" ? "Round Trip" : "One Way"} · {flight.segmentType === "return" ? "Return" : "Departure"}</dd>
                    <dt className="text-[#64748B]">Service</dt><dd>{flight.serviceType}</dd>
                    <dt className="text-[#64748B]">Airline Vendor</dt><dd>{typeof flight.airlineVendorId === "object" && flight.airlineVendorId ? flight.airlineVendorId.name : "—"}</dd>
                    <dt className="text-[#64748B]">Ticket Vendor</dt><dd>{typeof flight.ticketVendorId === "object" && flight.ticketVendorId ? flight.ticketVendorId.name : "—"}</dd>
                    <dt className="text-[#64748B]">Group</dt><dd>{groupLabel || "—"}</dd>
                    <dt className="text-[#64748B]">Updated</dt><dd>{fmtDateTime(flight.updatedAt)}</dd>
                    <dt className="text-[#64748B]">Notes</dt><dd className="whitespace-pre-wrap">{flight.notes || "—"}</dd>
                  </dl>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
                  <h4 className="mb-2 text-[0.68rem] font-extrabold uppercase tracking-wider text-[#0284C7]">Status</h4>
                  {data.canManage ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="min-w-[180px] flex-1">
                        <select className="gp-input" value={statusDraft} onChange={(e) => setStatusDraft(e.target.value)}>
                          {FLIGHT_STATUSES.map((s) => (
                            <option key={s.value} value={s.value}>{s.label}</option>
                          ))}
                        </select>
                      </div>
                      <button type="button" className="gp-btn gp-btn-primary" disabled={busy || statusDraft === String(flight.status)} onClick={() => void patchStatus()}>
                        <RefreshCw className="h-3.5 w-3.5" /> Update Status
                      </button>
                    </div>
                  ) : (
                    <p className="text-[#64748B]">You do not have permission to change flight status.</p>
                  )}
                  <p className="mt-2 text-[11px] text-[#64748B]">
                    Status is maintained manually. Cancelling keeps passengers, tickets and invoices intact.
                  </p>
                </div>
              </div>

              {Number(metrics?.outstanding || 0) > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
                  <span className="flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4" /> {paxRows.filter((p) => p.financials.outstanding > 0).length} passenger(s) on this flight have outstanding payments totalling {moneyTk(metrics?.outstanding || 0)}.
                  </span>
                  <Link href="/travel/invoices" className="gp-btn gp-btn-ghost text-rose-700">
                    <ExternalLink className="h-3.5 w-3.5" /> Open Invoices
                  </Link>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "passengers" ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#475569]">{selected.size} selected</span>
                <select className="gp-input w-auto" value={targetFlight} onChange={(e) => setTargetFlight(e.target.value)}>
                  <option value="">Transfer to flight…</option>
                  {otherFlights.map((f) => (
                    <option key={f._id} value={f._id}>{f.label}</option>
                  ))}
                </select>
                <button type="button" className="gp-btn gp-btn-ghost" disabled={busy || selected.size === 0 || !targetFlight} onClick={() => void transferSelected()}>
                  Transfer Selected
                </button>
                {data.canManage ? (
                  <button type="button" className="gp-btn gp-btn-ghost" onClick={() => onAssign(flight as FlightRow, paxRows.map((p) => p.passengerId))}>
                    <UserPlus className="h-3.5 w-3.5" /> Assign Passengers
                  </button>
                ) : null}
              </div>
              <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                <table className="gp-table min-w-[1100px] w-full">
                  <thead>
                    <tr>
                      <th className="w-8"></th>
                      <th>#</th>
                      <th>Passenger</th>
                      <th>PAX Code</th>
                      <th>Passport</th>
                      <th>Age</th>
                      <th>Mobile</th>
                      <th>PNR / Ticket</th>
                      <th>Documents</th>
                      <th>Payment</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paxRows.length === 0 ? (
                      <tr><td colSpan={11} className="px-3 py-6 text-center text-xs text-[#64748B]">No passengers assigned yet.</td></tr>
                    ) : (
                      paxRows.map((p, i) => (
                        <tr key={p.passengerId}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Select ${p.fullName}`}
                              checked={selected.has(p.passengerId)}
                              onChange={() => toggle(p.passengerId)}
                            />
                          </td>
                          <td className="text-xs text-[#64748B]">{i + 1}</td>
                          <td>
                            <div className="font-bold text-[#0F172A]">{p.fullName}</div>
                            <div className="text-[11px] text-[#64748B]">{p.nationality || "—"} · {p.ageCategory}</div>
                          </td>
                          <td className="font-mono text-xs">{p.paxCode}</td>
                          <td>
                            <div className="font-mono text-xs">{p.passportNumber}</div>
                            <div className="text-[11px] text-[#64748B]">{p.passportExpiryDate ? `Exp ${String(p.passportExpiryDate).slice(0, 10)}` : "—"}</div>
                          </td>
                          <td className="text-xs capitalize">{p.ageCategory}</td>
                          <td className="text-xs">{p.mobile}</td>
                          <td className="text-xs">
                            <div>PNR: {p.pnrNumber || "—"}</div>
                            <div>Ticket: {p.ticketNumber || "—"}</div>
                          </td>
                          <td>
                            {p.issues.filter((x) => ["passport_expired","passport_expiring","ticket_missing","passport_copy_missing","photo_missing"].includes(x)).length === 0 ? (
                              <span className="text-[11px] font-bold text-emerald-700">Ready</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {p.issues
                                  .filter((x) => ["passport_expired","passport_expiring","ticket_missing","passport_copy_missing","photo_missing"].includes(x))
                                  .map((x) => (
                                    <span key={x} className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                      {ISSUE_LABELS[x] || x}
                                    </span>
                                  ))}
                              </div>
                            )}
                          </td>
                          <td>
                            <PaymentBadge status={p.financials.paymentStatus} />
                            <div className={`mt-0.5 text-[11px] font-bold ${p.financials.outstanding > 0 ? "text-rose-700" : "text-[#64748B]"}`}>
                              {moneyTk(p.financials.outstanding)}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#64748B]">
                              Billed {moneyTk(p.financials.invoiceTotal)} · Paid {moneyTk(p.financials.paidAmount)}
                            </div>
                            <div className="text-[10px] text-[#64748B]">
                              {p.financials.receiptCount || 0} receipt(s)
                              {p.financials.lastPaymentDate ? ` · Last ${fmtDateTime(p.financials.lastPaymentDate)}` : ""}
                            </div>
                          </td>
                          <td>
                            <div className="flex items-center gap-1">
                              <Link href={`/travel/passengers/${p.passengerId}`} className="gp-btn gp-btn-ghost" title="View passenger">
                                <Eye className="h-3.5 w-3.5" />
                              </Link>
                              {data.canManage ? (
                                <button
                                  type="button"
                                  className="gp-btn gp-btn-ghost text-rose-700"
                                  title="Remove from flight"
                                  disabled={busy}
                                  onClick={() => void removePassenger(p.passengerId)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {tab === "tickets" ? (
            <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
              <table className="gp-table w-full">
                <thead>
                  <tr>
                    <th>Passenger</th>
                    <th>PNR</th>
                    <th>Ticket Number</th>
                    <th>Ticket Flight Date</th>
                    <th>Ticket Document</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {paxRows.length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-xs text-[#64748B]">No passengers assigned yet.</td></tr>
                  ) : (
                    paxRows.map((p) => (
                      <tr key={p.passengerId}>
                        <td className="text-xs font-bold text-[#0F172A]">{p.fullName}</td>
                        <td className="font-mono text-xs">{p.pnrNumber || "—"}</td>
                        <td className="font-mono text-xs">{p.ticketNumber || "—"}</td>
                        <td className="text-xs">{p.ticketFlightDate ? fmtDateTime(p.ticketFlightDate) : "—"}</td>
                        <td>
                          <span className={`text-[11px] font-bold ${p.hasTicketDocument ? "text-emerald-700" : "text-amber-700"}`}>
                            {p.hasTicketDocument ? "Attached" : "Missing"}
                          </span>
                        </td>
                        <td>
                          <Link href="/travel/passengers" className="gp-btn gp-btn-ghost text-xs" title="Open existing Ticket Processing">
                            <ExternalLink className="h-3.5 w-3.5" /> Open in Passengers
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <p className="border-t border-[#E2E8F0] px-3 py-2 text-[11px] text-[#64748B]">
                Ticket details are read from the existing Passenger Ticket Processing. Nothing here overwrites PNR, ticket number or flight date.
              </p>
            </div>
          ) : null}

          {tab === "payments" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#475569]">
                  Flight outstanding: <span className={Number(metrics?.outstanding || 0) > 0 ? "text-rose-700" : "text-emerald-700"}>{moneyTk(metrics?.outstanding || 0)}</span>
                  {paxRows.some((p) => p.financials.invoiceCount === 0) ? (
                    <span className="ml-2 text-[11px] font-normal text-[#64748B]">
                      {paxRows.filter((p) => p.financials.invoiceCount === 0).length} passenger(s) have no linked invoice
                    </span>
                  ) : null}
                </p>
                <Link href="/travel/invoices" className="gp-btn gp-btn-ghost text-xs">
                  <ExternalLink className="h-3.5 w-3.5" /> Open Invoices
                </Link>
              </div>
              <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                <table className="gp-table w-full">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Passenger</th>
                      <th>Purpose</th>
                      <th>Date</th>
                      <th className="text-right">Total</th>
                      <th className="text-right">Paid</th>
                      <th className="text-right">Outstanding</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.invoices || []).length === 0 ? (
                      <tr><td colSpan={8} className="px-3 py-6 text-center text-xs text-[#64748B]">No linked invoices for these passengers.</td></tr>
                    ) : (
                      data.invoices.map((inv) => {
                        const pax = paxRows.find((p) => p.passengerId === String(inv.passengerId));
                        return (
                          <tr key={inv._id}>
                            <td className="font-mono text-xs font-bold">
                              <Link href={`/travel/invoices/${inv._id}`} className="text-[#0284C7] hover:underline">
                                {inv.invoiceNo}
                              </Link>
                            </td>
                            <td className="text-xs">{pax?.fullName || "—"}</td>
                            <td className="text-xs">{inv.purposeName}</td>
                            <td className="text-xs">{fmtDateTime(inv.invoiceDate)}</td>
                            <td className="gp-money text-right text-xs">{moneyTk(inv.totalAmount)}</td>
                            <td className="gp-money text-right text-xs text-emerald-700">{moneyTk(inv.paidAmount)}</td>
                            <td className={`gp-money text-right text-xs ${Number(inv.outstandingAmount) > 0 ? "text-rose-700" : ""}`}>{moneyTk(inv.outstandingAmount)}</td>
                            <td><PaymentBadge status={inv.paymentStatus} /></td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                <table className="gp-table w-full">
                  <thead>
                    <tr>
                      <th>Receipt</th>
                      <th>Passenger</th>
                      <th>Invoice</th>
                      <th>Type</th>
                      <th>Method</th>
                      <th>Date</th>
                      <th className="text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.payments || []).length === 0 ? (
                      <tr><td colSpan={7} className="px-3 py-6 text-center text-xs text-[#64748B]">No payments recorded for the linked invoices.</td></tr>
                    ) : (
                      data.payments.map((pay) => {
                        const pax = paxRows.find((p) => p.passengerId === String(pay.passengerId));
                        const inv = (data.invoices || []).find((i) => String(i._id) === String(pay.invoiceId));
                        return (
                          <tr key={pay._id}>
                            <td className="font-mono text-xs font-bold">{pay.receiptNo}</td>
                            <td className="text-xs">{pax?.fullName || "—"}</td>
                            <td className="font-mono text-xs">
                              {inv ? <Link href={`/travel/invoices/${inv._id}`} className="text-[#0284C7] hover:underline">{inv.invoiceNo}</Link> : "—"}
                            </td>
                            <td className="text-[11px] uppercase">
                              {pay.source === "agent_receipt" ? "Agent receipt" : pay.source === "agent_advance_application" ? "Advance applied" : "Receipt"}
                            </td>
                            <td className="text-xs uppercase">{pay.method}{pay.bankName ? ` · ${pay.bankName}` : ""}</td>
                            <td className="text-xs">{fmtDateTime(pay.paymentDate)}</td>
                            <td className="gp-money text-right text-xs text-emerald-700">{moneyTk(pay.amount)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-[#64748B]">
                Read-only view of the existing invoices and payments. Overdue totals include each passenger&apos;s full outstanding across invoices.
              </p>
            </div>
          ) : null}

          {tab === "documents" ? (
            <div className="space-y-3">
              {data.canManage ? (
                <label className="gp-btn gp-btn-primary cursor-pointer">
                  <Upload className="h-3.5 w-3.5" /> Attach document
                  <input
                    type="file"
                    className="hidden"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      e.target.value = "";
                      if (f) void uploadDocument(f);
                    }}
                  />
                </label>
              ) : null}
              {data.documents.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-3 py-6 text-center text-xs text-[#64748B]">
                  No flight-level documents attached yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {data.documents.map((doc) => (
                    <li key={doc._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-[#0284C7]" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#0F172A]">{doc.originalFileName}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {doc.mimeType} · {(Number(doc.fileSize) / 1024).toFixed(1)} KB · {doc.uploadedByName || "—"} · {fmtDateTime(doc.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {doc.dataUrl ? (
                          <a className="gp-btn gp-btn-ghost" href={doc.dataUrl} target="_blank" rel="noopener noreferrer" title="Preview">
                            <Eye className="h-3.5 w-3.5" /> Preview
                          </a>
                        ) : null}
                        {data.canManage ? (
                          <>
                            <label className="gp-btn gp-btn-ghost cursor-pointer" title="Replace">
                              <RefreshCw className="h-3.5 w-3.5" /> Replace
                              <input
                                type="file"
                                className="hidden"
                                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                                onChange={(e) => {
                                  const f = e.target.files?.[0] || null;
                                  e.target.value = "";
                                  if (f) void uploadDocument(f, doc._id);
                                }}
                              />
                            </label>
                            <button type="button" className="gp-btn gp-btn-ghost text-rose-700" disabled={busy} onClick={() => void removeDocument(doc._id, doc.originalFileName)}>
                              <Trash2 className="h-3.5 w-3.5" /> Remove
                            </button>
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          {tab === "history" ? (
            <div className="space-y-2">
              {data.history.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-3 py-6 text-center text-xs text-[#64748B]">
                  No activity recorded yet.
                </p>
              ) : (
                <ol className="relative space-y-2 border-l-2 border-[#E2E8F0] pl-4">
                  {data.history.map((h, i) => (
                    <li key={i} className="relative rounded-lg border border-[#E2E8F0] bg-white px-3 py-2">
                      <span className="absolute -left-[1.42rem] top-3 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#0EA5E9]" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-extrabold text-[#0F172A]">{h.action || "Activity"}</p>
                        <p className="text-[11px] text-[#64748B]">{fmtDateTime(h.changedAt)}</p>
                      </div>
                      <p className="mt-0.5 text-xs text-[#475569]">{h.summary || ""}</p>
                      {h.changedByName ? <p className="mt-0.5 text-[11px] text-[#94A3B8]">by {h.changedByName}</p> : null}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
