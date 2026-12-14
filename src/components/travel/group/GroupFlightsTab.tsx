"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell,
  CheckCircle2,
  Link2,
  Pencil,
  Plane,
  Plus,
  Printer,
  Search,
  Unlink,
  Users,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import FlightFormModal, { type GroupOption, type VendorLite } from "@/components/travel/flight/FlightFormModal";
import type { FlightRow } from "@/components/travel/flight/FlightUI";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";
import FlightSmsModal from "@/components/travel/FlightSmsModal";
import { BRAND } from "@/lib/brand";

type GroupMemberLite = { passengerId: string; fullName: string; paxCode?: string };
type FlightCard = Record<string, unknown> & {
  _id: string;
  flightReference?: string;
  flightNumber?: string;
  airlineName?: string;
  departureAirport?: string;
  arrivalAirport?: string;
  departureAt?: string;
  arrivalAt?: string;
  status?: string;
  segmentType?: string;
  seatCapacity?: number | null;
  assignedCount?: number;
  groupAssignedCount?: number;
  groupPassengerIds?: string[];
  linkedToGroup?: boolean;
};

type FlightDetailPax = {
  passengerId?: string;
  fullName?: string;
  passportNumber?: string;
  paxCode?: string;
  mobile?: string;
  ageCategory?: string;
  seatOccupancy?: number;
  paymentStatus?: string;
};

function esc(value: unknown): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fmtDhaka(value: unknown): string {
  if (!value) return "—";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(d);
}

function printHtml(html: string) {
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

export default function GroupFlightsTab({
  groupId,
  groupName,
  groupCode,
  members,
  flights,
  canManage,
  canViewSms,
  canManageSms,
  onRefresh,
  onMessage,
}: {
  groupId: string;
  groupName: string;
  groupCode: string;
  members: GroupMemberLite[];
  flights: Array<Record<string, unknown>>;
  canManage: boolean;
  canViewSms: boolean;
  canManageSms: boolean;
  onRefresh: () => Promise<void> | void;
  onMessage: (tone: "success" | "error", message: string) => void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [formInitial, setFormInitial] = useState<FlightRow | null>(null);
  const [options, setOptions] = useState<{ vendors: VendorLite[]; hajjSeasons: GroupOption[]; loaded: boolean }>({ vendors: [], hajjSeasons: [], loaded: false });
  const [optionsLoading, setOptionsLoading] = useState(false);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignQuery, setAssignQuery] = useState("");
  const [assignResults, setAssignResults] = useState<FlightRow[]>([]);
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignError, setAssignError] = useState("");
  const [linkingId, setLinkingId] = useState("");

  const [manageOpen, setManageOpen] = useState(false);
  const [manageFlight, setManageFlight] = useState<FlightCard | null>(null);
  const [manageLoading, setManageLoading] = useState(false);
  const [manageAssigned, setManageAssigned] = useState<string[]>([]);
  const [manageSelected, setManageSelected] = useState<Set<string>>(new Set());
  const [manageBusy, setManageBusy] = useState(false);
  const [manageError, setManageError] = useState("");

  const [manifestOpen, setManifestOpen] = useState(false);
  const [manifestTitle, setManifestTitle] = useState("");
  const [manifestPax, setManifestPax] = useState<FlightDetailPax[]>([]);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [manifestFlight, setManifestFlight] = useState<FlightCard | null>(null);

  const [smsOpen, setSmsOpen] = useState(false);
  const [unlinking, setUnlinking] = useState("");

  const flightsList = flights as FlightCard[];
  const memberIds = useMemo(() => members.map((m) => m.passengerId).filter(Boolean), [members]);
  const memberName = useMemo(() => new Map(members.map((m) => [m.passengerId, `${m.fullName}${m.paxCode ? ` · ${m.paxCode}` : ""}`])), [members]);



  async function loadOptions() {
    if (options.loaded || optionsLoading) return;
    setOptionsLoading(true);
    try {
      const [vRes, sRes] = await Promise.all([fetch("/api/travel/vendors", { cache: "no-store" }), fetch("/api/travel/hajj/seasons", { cache: "no-store" })]);
      const vJson = await vRes.json().catch(() => ({}));
      const sJson = await sRes.json().catch(() => ({}));
      setOptions({
        vendors: (vJson.data || []).map((v: { _id: string; name: string; category?: string }) => ({ _id: v._id, name: v.name, category: v.category })),
        hajjSeasons: (sJson.data || []).map((s: { _id: string; seasonCode?: string; title?: string; seasonYear?: number }) => ({ id: s._id, label: `${s.seasonYear || ""} · ${s.title || s.seasonCode || ""}`.trim() })),
        loaded: true,
      });
    } catch {
      onMessage("error", "Could not load airline/season reference data.");
    } finally {
      setOptionsLoading(false);
    }
  }

  function openCreate() {
    void loadOptions();
    setFormInitial({ _id: "", flightReference: "", status: "scheduled", segmentType: "outbound", serviceType: "umrah", umrahGroupId: groupId } as unknown as FlightRow);
    setFormOpen(true);
  }

  async function fetchFlightRow(flight: FlightCard): Promise<FlightRow | null> {
    const q = String(flight.flightNumber || flight.flightReference || "").trim();
    if (!q) return null;
    const res = await fetch(`/api/travel/flights?q=${encodeURIComponent(q)}&limit=50`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    const rows: FlightRow[] = json.data || [];
    return rows.find((r) => String(r._id) === String(flight._id)) || null;
  }

  async function openEdit(flight: FlightCard) {
    void loadOptions();
    const row = await fetchFlightRow(flight);
    if (!row) {
      onMessage("error", "This flight could not be loaded from the Flight List.");
      return;
    }
    setFormInitial(row);
    setFormOpen(true);
  }

  async function refreshAfterFlight() {
    await onRefresh();
  }

  const runAssignSearch = useCallback(async () => {
    const q = assignQuery.trim();
    if (q.length < 1) {
      setAssignResults([]);
      return;
    }
    setAssignLoading(true);
    setAssignError("");
    try {
      const res = await fetch(`/api/travel/flights?q=${encodeURIComponent(q)}&limit=8`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Flight search failed.");
      setAssignResults(json.data || []);
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : "Flight search failed.");
    } finally {
      setAssignLoading(false);
    }
  }, [assignQuery]);

  useEffect(() => {
    if (!assignOpen) return;
    const t = setTimeout(() => void runAssignSearch(), 320);
    return () => clearTimeout(t);
  }, [assignOpen, runAssignSearch]);

  async function linkFlight(flightId: string) {
    if (linkingId) return;
    setLinkingId(flightId);
    setAssignError("");
    try {
      const res = await fetch(`/api/travel/umrah/groups/${groupId}/flights`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ flightId }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not link flight.");
      onMessage("success", "Flight linked to this group. No passengers were assigned automatically.");
      setAssignOpen(false);
      setAssignQuery("");
      await refreshAfterFlight();
    } catch (err) {
      setAssignError(err instanceof Error ? err.message : "Could not link flight.");
    } finally {
      setLinkingId("");
    }
  }

  async function unlinkFlight(flight: FlightCard) {
    if (!flight.linkedToGroup) return;
    if (!window.confirm("Unlink this flight from the group? The flight and its passenger assignments will be preserved.")) return;
    setUnlinking(String(flight._id));
    try {
      const res = await fetch(`/api/travel/umrah/groups/${groupId}/flights?flightId=${encodeURIComponent(String(flight._id))}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not unlink flight.");
      onMessage("success", "Flight unlinked from the group (flight and assignments preserved).");
      await refreshAfterFlight();
    } catch (err) {
      onMessage("error", err instanceof Error ? err.message : "Could not unlink flight.");
    } finally {
      setUnlinking("");
    }
  }

  async function fetchFlightPassengers(flightId: string): Promise<{ pax: FlightDetailPax[]; card: FlightCard | null }> {
    const res = await fetch(`/api/travel/flights/${flightId}`, { cache: "no-store" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || json.error || "Could not load flight details.");
    const d = json.data || {};
    return { pax: d.passengers || [], card: (d.flight as FlightCard) || null };
  }

  async function openManage(flight: FlightCard) {
    setManageFlight(flight);
    setManageOpen(true);
    setManageLoading(true);
    setManageError("");
    setManageSelected(new Set());
    try {
      const { pax } = await fetchFlightPassengers(String(flight._id));
      setManageAssigned(pax.map((p) => String(p.passengerId || "")).filter(Boolean));
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "Could not load flight passengers.");
      setManageAssigned([]);
    } finally {
      setManageLoading(false);
    }
  }

  async function assignSelected() {
    if (!manageFlight || manageBusy) return;
    const ids = [...manageSelected].filter((id) => memberIds.includes(id));
    if (!ids.length) {
      setManageError("Select at least one group member to assign.");
      return;
    }
    setManageBusy(true);
    setManageError("");
    try {
      const res = await fetch(`/api/travel/flights/${String(manageFlight._id)}/passengers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passengerIds: ids }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not assign passengers.");
      onMessage("success", `${json.data?.assigned ?? ids.length} passenger(s) assigned to the flight.`);
      setManageSelected(new Set());
      const { pax } = await fetchFlightPassengers(String(manageFlight._id));
      setManageAssigned(pax.map((p) => String(p.passengerId || "")).filter(Boolean));
      await refreshAfterFlight();
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "Could not assign passengers.");
    } finally {
      setManageBusy(false);
    }
  }

  async function removeFromFlight(passengerId: string) {
    if (!manageFlight || manageBusy) return;
    setManageBusy(true);
    setManageError("");
    try {
      const res = await fetch(`/api/travel/flights/${String(manageFlight._id)}/passengers?passengerId=${encodeURIComponent(passengerId)}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not remove passenger.");
      onMessage("success", "Passenger removed from the flight (their invoice and passenger record remain intact).");
      const { pax } = await fetchFlightPassengers(String(manageFlight._id));
      setManageAssigned(pax.map((p) => String(p.passengerId || "")).filter(Boolean));
      await refreshAfterFlight();
    } catch (err) {
      setManageError(err instanceof Error ? err.message : "Could not remove passenger.");
    } finally {
      setManageBusy(false);
    }
  }

  async function openManifest(flight: FlightCard) {
    setManifestFlight(flight);
    setManifestOpen(true);
    setManifestLoading(true);
    setManifestPax([]);
    setManifestTitle(`${String(flight.flightNumber || flight.flightReference || "Flight")} — ${String(flight.departureAirport || "")} → ${String(flight.arrivalAirport || "")}`);
    try {
      const { pax } = await fetchFlightPassengers(String(flight._id));
      setManifestPax(pax);
    } catch {
      setManifestPax([]);
    } finally {
      setManifestLoading(false);
    }
  }

  async function printManifest(flight: FlightCard) {
    try {
      const { pax, card } = await fetchFlightPassengers(String(flight._id));
      const f = card || flight;
      const rows = pax
        .map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.fullName)}</td><td>${esc(p.paxCode || "")}</td><td>${esc(p.passportNumber || "")}</td><td>${esc(p.mobile || "")}</td><td style="text-align:center">${esc(p.seatOccupancy ?? "")}</td><td>${esc(p.paymentStatus || "")}</td></tr>`)
        .join("");
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>Flight Manifest — ${esc(f.flightNumber || "")}</title>
        <style>body{font-family:Arial;margin:18px;color:#0f172a}.head{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0b1120;padding-bottom:10px}h1{font-size:17px;margin:6px 0 2px}.sub{font-size:11px;color:#475569;margin-bottom:12px}table{width:100%;border-collapse:collapse;font-size:10px}th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}th{background:#f1f5f9}thead{display:table-header-group}tr{page-break-inside:avoid}@page{size:A4 portrait;margin:10mm}</style></head><body>
        <div class="head"><img src="${esc(BRAND.logoPath)}" style="height:52px" alt="logo"/><div style="text-align:right"><strong>${esc(BRAND.company)}</strong><br/><span>${esc(BRAND.documentTagline)}</span></div></div>
        <h1>Flight Manifest — ${esc(String(f.flightNumber || f.flightReference || ""))} · ${esc(String(f.airlineName || ""))}</h1>
        <p class="sub">${esc(String(f.departureAirport || ""))} → ${esc(String(f.arrivalAirport || ""))} · ${esc(fmtDhaka(f.departureAt))} → ${esc(fmtDhaka(f.arrivalAt))} · ${esc(String(f.segmentType || "").toUpperCase())} · ${esc(String(f.status || "").toUpperCase())} · Group ${esc(groupName)} (${esc(groupCode)}) · ${pax.length} passenger(s)</p>
        <table><thead><tr><th>#</th><th>Passenger</th><th>PAX Code</th><th>Passport</th><th>Mobile</th><th>Seat</th><th>Payment</th></tr></thead><tbody>${rows || '<tr><td colspan="7">No passengers assigned.</td></tr>'}</tbody></table>
        </body></html>`;
      printHtml(html);
    } catch (err) {
      onMessage("error", err instanceof Error ? err.message : "Could not print manifest.");
    }
  }

  const groupOption: GroupOption[] = [{ id: groupId, label: `${groupName} (${groupCode})` }];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-extrabold uppercase tracking-wider text-[#0284C7]">Group Flights</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {canViewSms ? (
            <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => setSmsOpen(true)}><Bell className="h-3.5 w-3.5" /> SMS Reminder Settings</button>
          ) : null}
          {canManage ? (
            <>
              <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => { setAssignOpen(true); setAssignQuery(""); setAssignResults([]); setAssignError(""); }}><Link2 className="h-3.5 w-3.5" /> Assign Existing Flight</button>
              <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={openCreate} disabled={optionsLoading}><Plus className="h-3.5 w-3.5" /> Create New Flight</button>
            </>
          ) : null}
        </div>
      </div>

      {flightsList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-white px-4 py-8">
          <EmptyState
            title="No flights linked to this group"
            message="Create a new flight (the group is preselected) or link an existing flight from the Flight List. Linking does not assign passengers automatically."
          />
          {canManage ? (
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button type="button" className="gp-btn gp-btn-primary" onClick={openCreate}><Plus className="h-4 w-4" /> Create New Flight</button>
              <button type="button" className="gp-btn gp-btn-ghost" onClick={() => { setAssignOpen(true); setAssignQuery(""); setAssignResults([]); setAssignError(""); }}><Link2 className="h-4 w-4" /> Assign Existing Flight</button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
          {flightsList.map((f) => {
            const isReturn = String(f.segmentType || "") === "return";
            const accent = isReturn ? "#B45309" : "#0369A1";
            const soft = isReturn ? "#FFFBEB" : "#F0F9FF";
            const border = isReturn ? "#FDE68A" : "#BAE6FD";
            return (
              <div key={String(f._id)} className="rounded-xl border bg-white p-3 shadow-sm" style={{ borderColor: border }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: soft }}>
                      <Plane className="h-4 w-4" style={{ color: accent }} />
                    </span>
                    <div>
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold text-[#0F172A]">
                        {String(f.flightNumber || "—")}
                        <span className="rounded-full border px-1.5 py-0.5 text-[9px] font-extrabold uppercase" style={{ borderColor: border, background: soft, color: accent }}>{isReturn ? "Return" : "Outbound"}</span>
                        {f.linkedToGroup ? <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-emerald-700">Linked</span> : <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-slate-500">Member flight</span>}
                      </p>
                      <p className="text-[11px] text-[#64748B]">{String(f.airlineName || "—")} · <span className="font-mono">{String(f.flightReference || "")}</span> · {String(f.status || "").toUpperCase()}</p>
                    </div>
                  </div>
                  <div className="text-right text-[10px] text-[#64748B]">
                    <p>{f.assignedCount ?? 0} / {f.seatCapacity ? String(f.seatCapacity) : "—"} seats</p>
                    <p>Group pax: <b className="text-[#0F172A]">{f.groupAssignedCount ?? 0}</b></p>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-xs">
                  <div>
                    <p className="font-extrabold text-[#0F172A]">{String(f.departureAirport || "—")}</p>
                    <p className="text-[10px] text-[#64748B]">{fmtDhaka(f.departureAt)}</p>
                  </div>
                  <Plane className="h-3.5 w-3.5 text-[#64748B]" />
                  <div className="text-right">
                    <p className="font-extrabold text-[#0F172A]">{String(f.arrivalAirport || "—")}</p>
                    <p className="text-[10px] text-[#64748B]">{fmtDhaka(f.arrivalAt)}</p>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void openManifest(f)}><Users className="h-3.5 w-3.5" /> View Manifest</button>
                  <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void printManifest(f)}><Printer className="h-3.5 w-3.5" /> Print</button>
                  {canManage ? (
                    <>
                      <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void openManage(f)}><Users className="h-3.5 w-3.5" /> Manage Passengers</button>
                      <button type="button" className="gp-btn gp-btn-ghost text-xs" onClick={() => void openEdit(f)}><Pencil className="h-3.5 w-3.5" /> Edit Flight</button>
                      {f.linkedToGroup ? (
                        <button type="button" className="gp-btn gp-btn-ghost text-xs" disabled={unlinking === String(f._id)} onClick={() => void unlinkFlight(f)}><Unlink className="h-3.5 w-3.5" /> {unlinking === String(f._id) ? "Unlinking..." : "Unlink"}</button>
                      ) : null}
                    </>
                  ) : null}
                </div>
                {f.linkedToGroup && (f.assignedCount ?? 0) > (f.groupAssignedCount ?? 0) ? (
                  <p className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">This flight also carries passengers outside this group — editing its schedule affects them too.</p>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[10px] text-[#64748B]">Flight records are shared with the existing Flight List. Linking a group does not assign passengers; use Manage Passengers (capacity and duplicate rules apply). Existing PNR/ticket data is never modified here.</p>

      {/* Create / Edit flight form (reused from Flight List) */}
      <FlightFormModal
        open={formOpen}
        initial={formInitial}
        vendors={options.vendors}
        umrahGroups={groupOption}
        hajjSeasons={options.hajjSeasons}
        onClose={() => setFormOpen(false)}
        onSaved={(msg) => {
          setFormOpen(false);
          onMessage("success", msg);
          void refreshAfterFlight();
        }}
      />

      {/* Assign existing flight */}
      <Modal open={assignOpen} title="Assign Existing Flight" onClose={() => setAssignOpen(false)} wide scrollBody>
        <div className="space-y-3">
          <p className="text-[11px] text-[#64748B]">Search the existing Flight List by flight number, airline, route or reference. Linking a flight to this group does not assign any passengers.</p>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input className="gp-input gp-input-icon-left" autoFocus value={assignQuery} onChange={(e) => setAssignQuery(e.target.value)} placeholder="Search flight number, airline or route..." aria-label="Search flights" />
          </div>
          {assignError ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{assignError}</p> : null}
          {assignLoading ? (
            <p className="px-2 py-4 text-center text-xs text-[#64748B]">Searching flights…</p>
          ) : assignResults.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-[#64748B]">{assignQuery.trim() ? "No flights found." : "Type to search the Flight List."}</p>
          ) : (
            <div className="space-y-1.5">
              {assignResults.map((r) => {
                const linked = r.umrahGroupId && typeof r.umrahGroupId === "object" ? r.umrahGroupId : null;
                const linkedHere = Boolean(linked && linked._id === groupId);
                const linkedOther = Boolean(linked && linked._id !== groupId);
                return (
                  <div key={r._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#0F172A]">{r.flightNumber} <span className="font-normal text-[#64748B]">· {r.airlineName}</span></p>
                      <p className="text-[11px] text-[#64748B]">
                        {r.flightReference} · {r.departureAirport} → {r.arrivalAirport} · {fmtDhaka(r.departureAt)} · {String(r.status || "").toUpperCase()} · {r.totalPax ?? 0}/{r.seatCapacity ?? "—"} pax
                      </p>
                      {linkedOther ? <p className="text-[10px] font-semibold text-amber-700">Linked to {linked?.groupName || "another group"} ({linked?.groupCode || ""}) — unlink it there first.</p> : null}
                      {linkedHere ? <p className="text-[10px] font-semibold text-emerald-700">Already linked to this group</p> : null}
                    </div>
                    <button type="button" className="gp-btn gp-btn-primary text-xs" disabled={Boolean(linked && !linkedHere) || linkingId === r._id || linkedHere} onClick={() => void linkFlight(r._id)}>
                      {linkedHere ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />} {linkingId === r._id ? "Linking..." : linkedHere ? "Linked" : "Link to Group"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Manage passengers */}
      <Modal open={manageOpen} title={manageFlight ? `Manage Passengers — ${String(manageFlight.flightNumber || "")}` : "Manage Passengers"} onClose={() => !manageBusy && setManageOpen(false)} wide scrollBody>
        {manageFlight ? (
          <div className="space-y-3">
            <p className="text-[11px] text-[#64748B]">Assign or remove <b>group members</b> on this flight. Only selected members are assigned; capacity, cancelled-flight and duplicate rules are enforced by the Flight List API.</p>
            {manageError ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs font-semibold text-rose-700">{manageError}</p> : null}
            {manageLoading ? (
              <p className="px-2 py-4 text-center text-xs text-[#64748B]">Loading members…</p>
            ) : (
              <>
                <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
                  <table className="gp-table w-full min-w-[620px]">
                    <thead><tr><th></th><th>Group Member</th><th>PAX</th><th>On This Flight</th><th></th></tr></thead>
                    <tbody>
                      {members.length === 0 ? (
                        <tr><td colSpan={5} className="px-3 py-5 text-center text-xs text-[#64748B]">This group has no members.</td></tr>
                      ) : (
                        members.map((m) => {
                          const assigned = manageAssigned.includes(m.passengerId);
                          return (
                            <tr key={m.passengerId}>
                              <td>
                                {!assigned ? (
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${m.fullName}`}
                                    checked={manageSelected.has(m.passengerId)}
                                    onChange={(e) => {
                                      const next = new Set(manageSelected);
                                      if (e.target.checked) next.add(m.passengerId);
                                      else next.delete(m.passengerId);
                                      setManageSelected(next);
                                    }}
                                    className="accent-[#0EA5E9]"
                                  />
                                ) : null}
                              </td>
                              <td className="text-xs font-bold">{m.fullName}</td>
                              <td className="text-xs">{m.paxCode || "—"}</td>
                              <td>
                                {assigned ? <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-emerald-700"><CheckCircle2 className="h-3 w-3" /> Assigned</span> : <span className="text-[10px] text-[#94A3B8]">Not assigned</span>}
                              </td>
                              <td>
                                {assigned ? (
                                  <button type="button" className="gp-btn gp-btn-ghost text-xs" disabled={manageBusy} onClick={() => void removeFromFlight(m.passengerId)}>Remove</button>
                                ) : null}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#64748B]">{manageSelected.size} selected · {manageAssigned.length} currently on this flight</span>
                  <button type="button" className="gp-btn gp-btn-primary text-xs" disabled={manageBusy || manageSelected.size === 0} onClick={() => void assignSelected()}>{manageBusy ? "Saving..." : "Assign Selected Members"}</button>
                </div>
              </>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Manifest view */}
      <Modal open={manifestOpen} title={`Manifest — ${manifestTitle}`} onClose={() => setManifestOpen(false)} wide scrollBody>
        <div className="space-y-2">
          {manifestFlight ? (
            <p className="text-[11px] text-[#64748B]">
              {String(manifestFlight.airlineName || "")} · {fmtDhaka(manifestFlight.departureAt)} → {fmtDhaka(manifestFlight.arrivalAt)} · {String(manifestFlight.status || "").toUpperCase()}
            </p>
          ) : null}
          <div className="overflow-auto rounded-xl border border-[#E2E8F0]">
            <table className="gp-table w-full min-w-[760px]">
              <thead><tr><th>#</th><th>Passenger</th><th>PAX Code</th><th>Passport</th><th>Mobile</th><th>Seat</th><th>Payment</th></tr></thead>
              <tbody>
                {manifestLoading ? (
                  <tr><td colSpan={7} className="px-3 py-5 text-center text-xs text-[#64748B]">Loading manifest…</td></tr>
                ) : manifestPax.length === 0 ? (
                  <tr><td colSpan={7} className="px-3 py-5 text-center text-xs text-[#64748B]">No passengers are assigned to this flight.</td></tr>
                ) : (
                  manifestPax.map((p, i) => (
                    <tr key={String(p.passengerId || i)}>
                      <td className="text-xs">{i + 1}</td>
                      <td className="text-xs font-bold">{p.fullName || "—"}</td>
                      <td className="text-xs">{p.paxCode || "—"}</td>
                      <td className="text-xs font-mono">{p.passportNumber || "—"}</td>
                      <td className="text-xs">{p.mobile || "—"}</td>
                      <td className="text-xs">{p.seatOccupancy ?? "—"}</td>
                      <td className="text-xs uppercase">{p.paymentStatus || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {manifestFlight ? (
            <div className="flex justify-end">
              <button type="button" className="gp-btn gp-btn-primary text-xs" onClick={() => void printManifest(manifestFlight)}><Printer className="h-3.5 w-3.5" /> Print Manifest</button>
            </div>
          ) : null}
        </div>
      </Modal>

      <FlightSmsModal open={smsOpen} onClose={() => setSmsOpen(false)} canView={canViewSms} canManage={canManageSms} />

    </div>
  );
}
