import mongoose from "mongoose";
import { computeAgentReceivablesMap } from "@/lib/travel/agent-balance";
import { businessDateString } from "@/lib/travel/flights";
import { roundMoney } from "@/lib/travel/money";
import { AirTicket } from "@/models/air-tickets";
import {
  FlightPassenger,
  FlightSegment,
  Passenger,
  PassengerTask,
  TravelAgent,
  TravelInvoice,
} from "@/models/travel";

export type FlightSheetSource = "flight_segment" | "air_ticket" | "ticket_task";

export type FlightSheetRow = {
  id: string;
  source: FlightSheetSource;
  flightSegmentId: string | null;
  airTicketId: string | null;
  ticketCode: string;
  flightReference: string;
  passengerId: string;
  passengerName: string;
  paxCode: string;
  passportNumber: string;
  mobile: string;
  flightDate: string | null;
  dateKey: string;
  monthKey: string;
  route: string;
  airline: string;
  flightNumber: string;
  gdsPnr: string;
  airlinesPnr: string;
  ticketNumber: string;
  clientType: string;
  agentId: string | null;
  agentName: string;
  agentCode: string;
  flightStatus: string;
  processingPending: boolean;
  isHold: boolean;
  /** Passenger-level billed, collected, and due across TravelInvoices + standalone AirTickets */
  passengerBilled: number;
  passengerPaid: number;
  passengerDue: number;
  passengerInvoiceDue: number;
  passengerAirTicketDue: number;
  paymentStatus: "paid" | "partial" | "unpaid" | "none";
  /** Linked agent's authoritative total receivable across opening + ledger invoices + standalone tickets */
  agentDue: number | null;
  agentInvoiceDue: number;
  agentAirTicketDue: number;
  issuedBy: string;
  primaryInvoiceId: string | null;
  primaryInvoiceNo: string;
  openInvoiceOutstanding: number;
};

export type FlightSheetMonthTab = {
  monthKey: string;
  label: string;
  rowCount: number;
  passengerCount: number;
  passengerDue: number;
};

export type FlightSheetSummary = {
  totalRows: number;
  distinctPassengers: number;
  holdCount: number;
  paidCount: number;
  totalBilled: number;
  totalCollected: number;
  totalPassengerDue: number;
  directDue: number;
  agentBilledDue: number;
  linkedAgentsCount: number;
  linkedAgentsTotalDue: number;
};

export type FlightSheetFilters = {
  q?: string;
  month?: string;
  from?: string;
  to?: string;
  agentId?: string;
  dueState?: string; // "" | "due" | "hold" | "paid"
  source?: string;
  sortDir?: "asc" | "desc";
};

function monthLabel(monthKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return "Unscheduled";
  const [y, m] = monthKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

function dateKeyOf(dt: Date | string | null | undefined): string {
  if (!dt) return "";
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return "";
  return businessDateString(d);
}

export async function buildAutomatedFlightSheet(filters: FlightSheetFilters = {}) {
  const [segments, assignments, airTickets, ticketTasks] = await Promise.all([
    FlightSegment.find({ status: { $ne: "cancelled" } })
      .populate("ticketVendorId", "name")
      .populate("airlineVendorId", "name")
      .select(
        "flightReference airlineName airlineVendorId flightNumber departureAirport arrivalAirport departureAt departureLocal status ticketVendorId",
      )
      .lean() as Promise<Array<Record<string, unknown>>>,
    FlightPassenger.find({})
      .select("flightId passengerId gdsPnr airlinesPnr issuedBy")
      .lean() as Promise<Array<Record<string, unknown>>>,
    AirTicket.find({ isDeleted: false, status: { $nin: ["cancelled", "refunded"] } })
      .select(
        "ticketCode passengerId passengerName passportNumber paxCode clientType agentId agentName departureAirport destinationAirport route airline flightNumber flightDate pnr gdsPnr airlinesPnr issuedBy ticketNumber vendorName flightSegmentId billingMode linkedInvoiceId linkedInvoiceNo customerTotalAmount customerPaidAmount customerRefundedAmount customerDueAmount status",
      )
      .lean() as Promise<Array<Record<string, unknown>>>,
    PassengerTask.find({
      taskType: "ticket",
      $or: [{ flightDate: { $ne: null } }, { pnrNumber: { $nin: ["", null] } }],
    })
      .select("passengerId status pnrNumber gdsPnr airlinesPnr issuedBy ticketNumber flightDate ticketInvoiceId")
      .lean() as Promise<Array<Record<string, unknown>>>,
  ]);

  const segMap = new Map<string, Record<string, unknown>>(segments.map((s) => [String(s._id), s]));

  // Collect all passenger IDs across all 3 sources
  const paxIdSet = new Set<string>();
  for (const a of assignments) if (a.passengerId) paxIdSet.add(String(a.passengerId));
  for (const t of airTickets) if (t.passengerId) paxIdSet.add(String(t.passengerId));
  for (const tt of ticketTasks) if (tt.passengerId) paxIdSet.add(String(tt.passengerId));
  const passengerIds = Array.from(paxIdSet).filter((id) => mongoose.isValidObjectId(id));
  const paxObjectIds = passengerIds.map((id) => new mongoose.Types.ObjectId(id));

  const [passengers, allTasks, invoices, standaloneTicketsAgg] = await Promise.all([
    paxObjectIds.length
      ? (Passenger.find({ _id: { $in: paxObjectIds }, isDeleted: false })
          .select("fullName passportNumber paxCode mobile clientType agentId")
          .lean() as Promise<Array<Record<string, unknown>>>)
      : [],
    paxObjectIds.length
      ? (PassengerTask.find({
          passengerId: { $in: paxObjectIds },
          taskType: { $in: ["medical", "ttc", "finger", "clearance", "ticket"] },
        })
          .select("passengerId taskType status pnrNumber gdsPnr airlinesPnr issuedBy ticketNumber flightDate")
          .lean() as Promise<Array<Record<string, unknown>>>)
      : [],
    paxObjectIds.length
      ? (TravelInvoice.find({
          isVoided: false,
          $or: [
            { passengerId: { $in: paxObjectIds } },
            { "passengerShares.passengerId": { $in: paxObjectIds } },
          ],
        })
          .select(
            "invoiceNo passengerId clientType agentId totalAmount paidAmount outstandingAmount paymentStatus invoiceDate passengerShares",
          )
          .sort({ invoiceDate: -1 })
          .lean() as Promise<Array<Record<string, unknown>>>)
      : [],
    paxObjectIds.length
      ? (AirTicket.aggregate([
          {
            $match: {
              isDeleted: false,
              passengerId: { $in: paxObjectIds },
              billingMode: { $ne: "package_included" },
              status: { $nin: ["cancelled", "refunded"] },
            },
          },
          {
            $group: {
              _id: "$passengerId",
              total: { $sum: "$customerTotalAmount" },
              paid: { $sum: "$customerPaidAmount" },
              refunded: { $sum: "$customerRefundedAmount" },
              due: { $sum: "$customerDueAmount" },
            },
          },
        ]) as Promise<Array<Record<string, unknown>>>)
      : [],
  ]);

  const paxMap = new Map<string, Record<string, unknown>>(passengers.map((p) => [String(p._id), p]));

  // Processing status + ticket metadata per passenger
  const pendingByPax = new Map<string, boolean>();
  const ticketTaskByPax = new Map<string, Record<string, unknown>>();
  for (const t of allTasks) {
    const pid = String(t.passengerId);
    const kind = String(t.taskType || "");
    if (["medical", "ttc", "finger", "clearance"].includes(kind) && String(t.status) !== "completed") {
      pendingByPax.set(pid, true);
    }
    if (kind === "ticket") {
      ticketTaskByPax.set(pid, t);
    }
  }

  // Authoritative passenger-level invoice totals (handles both single-passenger & shared invoices)
  const paxInvMap = new Map<
    string,
    {
      billed: number;
      paid: number;
      due: number;
      primaryInvoiceId: string | null;
      primaryInvoiceNo: string;
      primaryInvoiceDue: number;
    }
  >();
  for (const inv of invoices) {
    const shares = Array.isArray(inv.passengerShares) ? (inv.passengerShares as Array<Record<string, unknown>>) : [];
    if (shares.length > 0) {
      for (const sh of shares) {
        const pid = String(sh.passengerId || "");
        if (!paxMap.has(pid)) continue;
        const cur = paxInvMap.get(pid) || {
          billed: 0,
          paid: 0,
          due: 0,
          primaryInvoiceId: null,
          primaryInvoiceNo: "",
          primaryInvoiceDue: 0,
        };
        const shareOut = roundMoney(Number(sh.outstandingAmount || 0));
        cur.billed = roundMoney(cur.billed + Number(sh.totalAmount || 0));
        cur.paid = roundMoney(cur.paid + Number(sh.paidAmount || 0));
        cur.due = roundMoney(cur.due + shareOut);
        if (!cur.primaryInvoiceId || (cur.primaryInvoiceDue <= 0 && shareOut > 0)) {
          cur.primaryInvoiceId = String(inv._id);
          cur.primaryInvoiceNo = String(inv.invoiceNo || "");
          cur.primaryInvoiceDue = shareOut;
        }
        paxInvMap.set(pid, cur);
      }
    } else {
      const pid = String(inv.passengerId || "");
      if (!paxMap.has(pid)) continue;
      const cur = paxInvMap.get(pid) || {
        billed: 0,
        paid: 0,
        due: 0,
        primaryInvoiceId: null,
        primaryInvoiceNo: "",
        primaryInvoiceDue: 0,
      };
      const invOut = roundMoney(Number(inv.outstandingAmount || 0));
      cur.billed = roundMoney(cur.billed + Number(inv.totalAmount || 0));
      cur.paid = roundMoney(cur.paid + Number(inv.paidAmount || 0));
      cur.due = roundMoney(cur.due + invOut);
      if (!cur.primaryInvoiceId || (cur.primaryInvoiceDue <= 0 && invOut > 0)) {
        cur.primaryInvoiceId = String(inv._id);
        cur.primaryInvoiceNo = String(inv.invoiceNo || "");
        cur.primaryInvoiceDue = invOut;
      }
      paxInvMap.set(pid, cur);
    }
  }

  const paxTicketFinMap = new Map<string, { total: number; paid: number; due: number }>();
  for (const row of standaloneTicketsAgg) {
    paxTicketFinMap.set(String(row._id), {
      total: roundMoney(Number(row.total || 0)),
      paid: roundMoney(Math.max(0, Number(row.paid || 0) - Number(row.refunded || 0))),
      due: roundMoney(Number(row.due || 0)),
    });
  }

  // Collect all agentIds referenced by passengers or airTickets
  const agentIdSet = new Set<string>();
  for (const p of passengers) if (p.agentId) agentIdSet.add(String(p.agentId));
  for (const t of airTickets) if (t.agentId) agentIdSet.add(String(t.agentId));
  const agentIds = Array.from(agentIdSet);

  const [agentDocs, agentReceivables] = await Promise.all([
    agentIds.length
      ? (TravelAgent.find({ _id: { $in: agentIds }, isDeleted: false })
          .select("_id name agentCode")
          .lean() as Promise<Array<{ _id: unknown; name?: string; agentCode?: string }>>)
      : [],
    computeAgentReceivablesMap(agentIds),
  ]);
  const agentNameMap = new Map(agentDocs.map((a) => [String(a._id), { name: String(a.name || ""), code: String(a.agentCode || "") }]));

  // Build unified deduplicated rows
  type DraftRow = {
    key: string;
    source: FlightSheetSource;
    flightSegmentId: string | null;
    airTicketId: string | null;
    ticketCode: string;
    flightReference: string;
    passengerId: string;
    flightDate: string | null;
    dateKey: string;
    route: string;
    airline: string;
    flightNumber: string;
    gdsPnr: string;
    airlinesPnr: string;
    ticketNumber: string;
    agentId: string | null;
    flightStatus: string;
    issuedBy: string;
  };

  const rowsByKey = new Map<string, DraftRow>();
  const rowsByPaxDate = new Map<string, string>();
  const rowsByPaxPnr = new Map<string, string>();

  // 1) From FlightSegment + FlightPassenger
  for (const a of assignments) {
    const pid = String(a.passengerId || "");
    const fid = String(a.flightId || "");
    const seg = segMap.get(fid);
    const pax = paxMap.get(pid);
    if (!seg || !pax) continue;

    const dt = seg.departureAt ? new Date(String(seg.departureAt)) : null;
    const dKey = dateKeyOf(dt);
    const tTask = ticketTaskByPax.get(pid);
    const gdsPnr = String(a.gdsPnr || tTask?.gdsPnr || "").trim().toUpperCase();
    const airlinesPnr = String(a.airlinesPnr || tTask?.airlinesPnr || tTask?.pnrNumber || "").trim().toUpperCase();
    const vendorObj = seg.ticketVendorId as { name?: string } | null;
    const airlineObj = seg.airlineVendorId as { name?: string } | null;
    const depAp = String(seg.departureAirport || "").trim().toUpperCase();
    const arrAp = String(seg.arrivalAirport || "").trim().toUpperCase();
    const rowKey = `seg:${fid}:${pid}`;

    rowsByKey.set(rowKey, {
      key: rowKey,
      source: "flight_segment",
      flightSegmentId: fid,
      airTicketId: null,
      ticketCode: "",
      flightReference: String(seg.flightReference || ""),
      passengerId: pid,
      flightDate: dt ? dt.toISOString() : null,
      dateKey: dKey,
      route: depAp && arrAp ? `${depAp}-${arrAp}` : depAp || arrAp || "—",
      airline: String(seg.airlineName || airlineObj?.name || ""),
      flightNumber: String(seg.flightNumber || ""),
      gdsPnr,
      airlinesPnr,
      ticketNumber: String(tTask?.ticketNumber || ""),
      agentId: pax.agentId ? String(pax.agentId) : null,
      flightStatus: String(seg.status || "scheduled"),
      issuedBy: String(a.issuedBy || vendorObj?.name || tTask?.issuedBy || ""),
    });
    if (dKey) rowsByPaxDate.set(`${pid}:${dKey}`, rowKey);
    if (airlinesPnr) rowsByPaxPnr.set(`${pid}:${airlinesPnr}`, rowKey);
  }

  // 2) From AirTickets (merge with linked or matching FlightSegment row, else create automatically)
  for (const t of airTickets) {
    const pid = String(t.passengerId || "");
    const pax = paxMap.get(pid);
    if (!pax) continue;
    const dt = t.flightDate ? new Date(String(t.flightDate)) : null;
    const dKey = dateKeyOf(dt);
    const airlinesPnr = String(t.airlinesPnr || t.pnr || "").trim().toUpperCase();
    const gdsPnr = String(t.gdsPnr || "").trim().toUpperCase();
    const segId = t.flightSegmentId ? String(t.flightSegmentId) : "";

    const existingKey =
      (segId && rowsByKey.has(`seg:${segId}:${pid}`) ? `seg:${segId}:${pid}` : "") ||
      (dKey ? rowsByPaxDate.get(`${pid}:${dKey}`) || "" : "") ||
      (airlinesPnr ? rowsByPaxPnr.get(`${pid}:${airlinesPnr}`) || "" : "");

    if (existingKey && rowsByKey.has(existingKey)) {
      const existing = rowsByKey.get(existingKey)!;
      existing.airTicketId = String(t._id);
      existing.ticketCode = String(t.ticketCode || "");
      if (gdsPnr) existing.gdsPnr = gdsPnr;
      if (airlinesPnr) existing.airlinesPnr = airlinesPnr;
      if (t.ticketNumber) existing.ticketNumber = String(t.ticketNumber);
      if (t.issuedBy || t.vendorName) existing.issuedBy = String(t.issuedBy || t.vendorName);
      if (t.route && existing.route === "—") existing.route = String(t.route);
      if (t.agentId) existing.agentId = String(t.agentId);
      continue;
    }

    const rowKey = `tkt:${String(t._id)}`;
    const depAp = String(t.departureAirport || "").trim().toUpperCase();
    const arrAp = String(t.destinationAirport || "").trim().toUpperCase();
    const route = String(t.route || (depAp && arrAp ? `${depAp}-${arrAp}` : "")).replace(/\s*→\s*/g, "-");
    rowsByKey.set(rowKey, {
      key: rowKey,
      source: "air_ticket",
      flightSegmentId: segId || null,
      airTicketId: String(t._id),
      ticketCode: String(t.ticketCode || ""),
      flightReference: String(t.ticketCode || ""),
      passengerId: pid,
      flightDate: dt ? dt.toISOString() : null,
      dateKey: dKey,
      route: route || "—",
      airline: String(t.airline || ""),
      flightNumber: String(t.flightNumber || ""),
      gdsPnr,
      airlinesPnr,
      ticketNumber: String(t.ticketNumber || ""),
      agentId: t.agentId ? String(t.agentId) : pax.agentId ? String(pax.agentId) : null,
      flightStatus: String(t.status || "booked"),
      issuedBy: String(t.issuedBy || t.vendorName || ""),
    });
    if (dKey) rowsByPaxDate.set(`${pid}:${dKey}`, rowKey);
    if (airlinesPnr) rowsByPaxPnr.set(`${pid}:${airlinesPnr}`, rowKey);
  }

  // 3) Fallback from Ticket Processing task (when PassengerTask has flightDate or PNR but no segment/ticket row)
  for (const tt of ticketTasks) {
    const pid = String(tt.passengerId || "");
    const pax = paxMap.get(pid);
    if (!pax) continue;
    const dt = tt.flightDate ? new Date(String(tt.flightDate)) : null;
    const dKey = dateKeyOf(dt);
    const airlinesPnr = String(tt.airlinesPnr || tt.pnrNumber || "").trim().toUpperCase();
    const gdsPnr = String(tt.gdsPnr || "").trim().toUpperCase();

    if (
      (dKey && rowsByPaxDate.has(`${pid}:${dKey}`)) ||
      (airlinesPnr && rowsByPaxPnr.has(`${pid}:${airlinesPnr}`))
    ) {
      continue;
    }

    const rowKey = `tsk:${String(tt._id)}`;
    rowsByKey.set(rowKey, {
      key: rowKey,
      source: "ticket_task",
      flightSegmentId: null,
      airTicketId: null,
      ticketCode: "",
      flightReference: "",
      passengerId: pid,
      flightDate: dt ? dt.toISOString() : null,
      dateKey: dKey,
      route: "—",
      airline: "",
      flightNumber: "",
      gdsPnr,
      airlinesPnr,
      ticketNumber: String(tt.ticketNumber || ""),
      agentId: pax.agentId ? String(pax.agentId) : null,
      flightStatus: String(tt.status || "pending"),
      issuedBy: String(tt.issuedBy || ""),
    });
  }

  // Materialize full FlightSheetRows
  const allSheetRows: FlightSheetRow[] = [];
  for (const d of rowsByKey.values()) {
    const pax = paxMap.get(d.passengerId);
    if (!pax) continue;
    const inv = paxInvMap.get(d.passengerId);
    const tktFin = paxTicketFinMap.get(d.passengerId);
    const passengerInvoiceDue = inv?.due || 0;
    const passengerAirTicketDue = tktFin?.due || 0;
    const passengerBilled = roundMoney((inv?.billed || 0) + (tktFin?.total || 0));
    const passengerPaid = roundMoney((inv?.paid || 0) + (tktFin?.paid || 0));
    const passengerDue = roundMoney(passengerInvoiceDue + passengerAirTicketDue);
    const paymentStatus: FlightSheetRow["paymentStatus"] =
      passengerBilled <= 0
        ? "none"
        : passengerDue <= 0.004
          ? "paid"
          : passengerPaid > 0
            ? "partial"
            : "unpaid";

    const agentSnap = d.agentId ? agentReceivables.get(d.agentId) : undefined;
    const agInfo = d.agentId ? agentNameMap.get(d.agentId) : undefined;
    const processingPending = Boolean(pendingByPax.get(d.passengerId));
    const monthKey = d.dateKey ? d.dateKey.slice(0, 7) : "";

    allSheetRows.push({
      id: d.key,
      source: d.source,
      flightSegmentId: d.flightSegmentId,
      airTicketId: d.airTicketId,
      ticketCode: d.ticketCode,
      flightReference: d.flightReference,
      passengerId: d.passengerId,
      passengerName: String(pax.fullName || ""),
      paxCode: String(pax.paxCode || ""),
      passportNumber: String(pax.passportNumber || ""),
      mobile: String(pax.mobile || ""),
      flightDate: d.flightDate,
      dateKey: d.dateKey,
      monthKey,
      route: d.route,
      airline: d.airline,
      flightNumber: d.flightNumber,
      gdsPnr: d.gdsPnr,
      airlinesPnr: d.airlinesPnr,
      ticketNumber: d.ticketNumber,
      clientType: d.agentId ? "agent" : String(pax.clientType || "direct"),
      agentId: d.agentId,
      agentName: d.agentId ? agInfo?.name || agentSnap?.name || "Agent" : "Direct Client",
      agentCode: agInfo?.code || agentSnap?.agentCode || "",
      flightStatus: d.flightStatus,
      processingPending,
      isHold: passengerDue > 0.004 || processingPending,
      passengerBilled,
      passengerPaid,
      passengerDue,
      passengerInvoiceDue,
      passengerAirTicketDue,
      paymentStatus,
      agentDue: d.agentId ? (agentSnap?.outstandingBalance ?? 0) : null,
      agentInvoiceDue: agentSnap?.invoiceReceivable ?? 0,
      agentAirTicketDue: agentSnap?.airTicketDue ?? 0,
      issuedBy: d.issuedBy,
      primaryInvoiceId: inv?.primaryInvoiceId || null,
      primaryInvoiceNo: inv?.primaryInvoiceNo || "",
      openInvoiceOutstanding: inv?.primaryInvoiceDue || 0,
    });
  }

  // Month tabs built before applying month/other filters so users can switch months freely
  const monthBuckets = new Map<string, { paxIds: Set<string>; rowCount: number; passengerDue: number }>();
  for (const r of allSheetRows) {
    const mk = r.monthKey || "unscheduled";
    const b = monthBuckets.get(mk) || { paxIds: new Set<string>(), rowCount: 0, passengerDue: 0 };
    b.rowCount += 1;
    if (!b.paxIds.has(r.passengerId)) {
      b.paxIds.add(r.passengerId);
      b.passengerDue = roundMoney(b.passengerDue + r.passengerDue);
    }
    monthBuckets.set(mk, b);
  }
  const months: FlightSheetMonthTab[] = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => {
      if (a === "unscheduled") return 1;
      if (b === "unscheduled") return -1;
      return b.localeCompare(a);
    })
    .map(([mk, b]) => ({
      monthKey: mk,
      label: monthLabel(mk),
      rowCount: b.rowCount,
      passengerCount: b.paxIds.size,
      passengerDue: b.passengerDue,
    }));

  // Apply filters
  const q = String(filters.q || "").trim().toLowerCase();
  const monthFilter = String(filters.month || "").trim();
  const fromFilter = String(filters.from || "").trim();
  const toFilter = String(filters.to || "").trim();
  const agentFilter = String(filters.agentId || "").trim();
  const dueStateFilter = String(filters.dueState || "").trim().toLowerCase();
  const sourceFilter = String(filters.source || "").trim();

  const filtered = allSheetRows.filter((r) => {
    if (monthFilter) {
      if (monthFilter === "unscheduled") {
        if (r.monthKey) return false;
      } else if (r.monthKey !== monthFilter) {
        return false;
      }
    }
    if (fromFilter && (!r.dateKey || r.dateKey < fromFilter)) return false;
    if (toFilter && (!r.dateKey || r.dateKey > toFilter)) return false;
    if (agentFilter) {
      if (agentFilter === "direct") {
        if (r.agentId) return false;
      } else if (r.agentId !== agentFilter) {
        return false;
      }
    }
    if (sourceFilter && r.source !== sourceFilter) return false;
    if (dueStateFilter === "due" && r.passengerDue <= 0.004) return false;
    if (dueStateFilter === "hold" && !r.isHold) return false;
    if (dueStateFilter === "paid" && !(r.passengerDue <= 0.004 && r.passengerBilled > 0)) return false;
    if (q) {
      const hay = [
        r.passengerName,
        r.passportNumber,
        r.paxCode,
        r.route,
        r.airline,
        r.flightNumber,
        r.gdsPnr,
        r.airlinesPnr,
        r.ticketNumber,
        r.agentName,
        r.agentCode,
        r.issuedBy,
        r.ticketCode,
        r.primaryInvoiceNo,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Sort by date (default newest/upcoming descending matching user's Google Sheet: Jan -> Dec -> Nov -> Oct)
  const dir = filters.sortDir === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    const da = a.dateKey || (dir === 1 ? "9999-99-99" : "0000-00-00");
    const db = b.dateKey || (dir === 1 ? "9999-99-99" : "0000-00-00");
    if (da !== db) return da.localeCompare(db) * dir;
    return a.passengerName.localeCompare(b.passengerName);
  });

  // Deduplicated summary across unique passengers and unique agents in filtered rows
  const seenPax = new Set<string>();
  const seenAgents = new Map<string, number>();
  let holdCount = 0;
  let paidCount = 0;
  let totalBilled = 0;
  let totalCollected = 0;
  let totalPassengerDue = 0;
  let directDue = 0;
  let agentBilledDue = 0;

  for (const r of filtered) {
    if (!seenPax.has(r.passengerId)) {
      seenPax.add(r.passengerId);
      totalBilled = roundMoney(totalBilled + r.passengerBilled);
      totalCollected = roundMoney(totalCollected + r.passengerPaid);
      totalPassengerDue = roundMoney(totalPassengerDue + r.passengerDue);
      if (r.agentId) {
        agentBilledDue = roundMoney(agentBilledDue + r.passengerDue);
      } else {
        directDue = roundMoney(directDue + r.passengerDue);
      }
      if (r.passengerDue > 0.004) holdCount += 1;
      else if (r.passengerBilled > 0) paidCount += 1;
    }
    if (r.agentId && r.agentDue !== null && !seenAgents.has(r.agentId)) {
      seenAgents.set(r.agentId, r.agentDue);
    }
  }

  let linkedAgentsTotalDue = 0;
  for (const amt of seenAgents.values()) {
    linkedAgentsTotalDue = roundMoney(linkedAgentsTotalDue + amt);
  }

  const summary: FlightSheetSummary = {
    totalRows: filtered.length,
    distinctPassengers: seenPax.size,
    holdCount,
    paidCount,
    totalBilled,
    totalCollected,
    totalPassengerDue,
    directDue,
    agentBilledDue,
    linkedAgentsCount: seenAgents.size,
    linkedAgentsTotalDue,
  };

  const agentsFilterOptions = Array.from(agentNameMap.entries())
    .map(([id, info]) => ({ id, name: info.name, code: info.code }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    rows: filtered,
    months,
    summary,
    agents: agentsFilterOptions,
  };
}
