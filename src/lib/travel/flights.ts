import mongoose from "mongoose";
import { roundMoney } from "@/lib/travel/money";
import { findFlightAirport } from "@/lib/travel/flight-airports";
import {
  BUSINESS_TIMEZONE,
  FLIGHT_SERVICE_TYPE_VALUES,
  FLIGHT_STATUS_VALUES,
  type FlightServiceType,
  type FlightStatus,
} from "@/lib/travel/flight-constants";
import {
  FlightPassenger,
  FlightSegment,
  HajjRegistration,
  HajjSeason,
  Passenger,
  PassengerTask,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  UmrahGroup,
  UmrahGroupMember,
} from "@/models/travel";

/* ------------------------------------------------------------------ */
/* Timezone helpers                                                    */
/* ------------------------------------------------------------------ */

function timezoneOffsetMs(date: Date, timeZone: string): number | null {
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const parts = dtf.formatToParts(date);
    const map: Record<string, string> = {};
    for (const part of parts) if (part.type !== "literal") map[part.type] = part.value;
    const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
    const asUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      hour,
      Number(map.minute),
      Number(map.second),
    );
    return asUtc - date.getTime();
  } catch {
    return null;
  }
}

/** Converts a local wall-clock string ("YYYY-MM-DDTHH:mm") in an IANA zone to a UTC Date. */
export function zonedDateTimeToUtc(local: string | undefined | null, timeZone: string): Date | null {
  const value = String(local || "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match;
  const guess = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  const offset = timezoneOffsetMs(new Date(guess), timeZone || BUSINESS_TIMEZONE);
  if (offset === null) return null;
  const utc = new Date(guess - offset);
  // Re-check offset at the resolved instant (handles DST boundaries better).
  const offset2 = timezoneOffsetMs(utc, timeZone || BUSINESS_TIMEZONE);
  if (offset2 !== null && offset2 !== offset) {
    return new Date(guess - offset2);
  }
  return utc;
}

/** UTC bounds [start, end) for a calendar day in the business timezone (Asia/Dhaka). */
export function businessDayBounds(dateStr: string, timeZone = BUSINESS_TIMEZONE) {
  const start = zonedDateTimeToUtc(`${dateStr}T00:00`, timeZone);
  if (!start) return null;
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start, end };
}

export function businessDateString(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function addDays(dateStr: string, days: number): string {
  const d = zonedDateTimeToUtc(`${dateStr}T00:00`, BUSINESS_TIMEZONE);
  if (!d) return dateStr;
  return businessDateString(new Date(d.getTime() + days * 86_400_000 + 12 * 3_600_000));
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export type FlightInput = {
  airlineName?: unknown;
  airlineVendorId?: unknown;
  flightNumber?: unknown;
  journeyType?: unknown;
  segmentType?: unknown;
  serviceType?: unknown;
  departureCountry?: unknown;
  departureAirport?: unknown;
  arrivalCountry?: unknown;
  arrivalAirport?: unknown;
  departureLocal?: unknown;
  arrivalLocal?: unknown;
  departureTimezone?: unknown;
  arrivalTimezone?: unknown;
  ticketVendorId?: unknown;
  umrahGroupId?: unknown;
  hajjSeasonId?: unknown;
  seatCapacity?: unknown;
  status?: unknown;
  notes?: unknown;
  // round trip return segment
  returnAirlineName?: unknown;
  returnFlightNumber?: unknown;
  returnDepartureLocal?: unknown;
  returnArrivalLocal?: unknown;
  returnDepartureAirport?: unknown;
  returnArrivalAirport?: unknown;
};

function clean(value: unknown, max = 160): string {
  return String(value ?? "").trim().slice(0, max);
}

function localDateTime(raw: unknown): string {
  const value = clean(raw, 32).replace(" ", "T");
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value);
  return match ? `${match[1]}T${match[2]}` : "";
}

export type NormalizedSegment = {
  airlineName: string;
  flightNumber: string;
  departureCountry: string;
  departureAirport: string;
  arrivalCountry: string;
  arrivalAirport: string;
  departureLocal: string;
  arrivalLocal: string;
  departureTimezone: string;
  arrivalTimezone: string;
  departureAt: Date | null;
  arrivalAt: Date | null;
  error?: string;
};

/** Builds a normalized segment (airport directory supplies country + timezone defaults). */
export function normalizeSegment(input: FlightInput): NormalizedSegment {
  const departureAirport = clean(input.departureAirport, 8).toUpperCase();
  const arrivalAirport = clean(input.arrivalAirport, 8).toUpperCase();
  const depInfo = findFlightAirport(departureAirport);
  const arrInfo = findFlightAirport(arrivalAirport);
  const departureTimezone = clean(input.departureTimezone, 64) || depInfo?.timezone || BUSINESS_TIMEZONE;
  const arrivalTimezone = clean(input.arrivalTimezone, 64) || arrInfo?.timezone || "Asia/Riyadh";
  const departureLocal = localDateTime(input.departureLocal);
  const arrivalLocal = localDateTime(input.arrivalLocal);
  const departureAt = departureLocal ? zonedDateTimeToUtc(departureLocal, departureTimezone) : null;
  const arrivalAt = arrivalLocal ? zonedDateTimeToUtc(arrivalLocal, arrivalTimezone) : null;

  let error: string | undefined;
  if (departureLocal && !departureAt) error = "Departure date/time or timezone is invalid.";
  else if (arrivalLocal && !arrivalAt) error = "Arrival date/time or timezone is invalid.";
  else if (departureAt && arrivalAt && arrivalAt.getTime() < departureAt.getTime()) {
    error = "Arrival must not be before departure.";
  }

  return {
    airlineName: clean(input.airlineName, 120),
    flightNumber: clean(input.flightNumber, 20).toUpperCase(),
    departureCountry: clean(input.departureCountry, 80) || depInfo?.country || "",
    departureAirport,
    arrivalCountry: clean(input.arrivalCountry, 80) || arrInfo?.country || "",
    arrivalAirport,
    departureLocal,
    arrivalLocal,
    departureTimezone,
    arrivalTimezone,
    departureAt,
    arrivalAt,
    error,
  };
}

export function validateSegmentForStatus(segment: NormalizedSegment, status: FlightStatus): string | null {
  if (segment.error) return segment.error;
  if (status === "draft") return null;
  if (!segment.flightNumber) return "Flight number is required before scheduling or confirming a flight.";
  if (!segment.airlineName) return "Airline is required before scheduling or confirming a flight.";
  if (!segment.departureAirport || !segment.arrivalAirport) {
    return "Departure and arrival airports are required before scheduling or confirming a flight.";
  }
  if (!segment.departureAt) return "Departure date and time are required before scheduling or confirming a flight.";
  return null;
}

export function parseFlightStatus(value: unknown): FlightStatus {
  const key = clean(value, 24).toLowerCase();
  return (FLIGHT_STATUS_VALUES.includes(key) ? key : "draft") as FlightStatus;
}

export function parseServiceType(value: unknown): FlightServiceType {
  const key = clean(value, 24).toLowerCase();
  return (FLIGHT_SERVICE_TYPE_VALUES.includes(key) ? key : "umrah") as FlightServiceType;
}

export function seatOccupancyFor(ageCategory: unknown): number {
  return clean(ageCategory, 12).toLowerCase() === "infant" ? 0 : 1;
}

/* ------------------------------------------------------------------ */
/* Passenger-level read model (existing authoritative data only)       */
/* ------------------------------------------------------------------ */

export type PassengerIssue =
  | "passport_expired"
  | "passport_expiring"
  | "ticket_missing"
  | "passport_copy_missing"
  | "photo_missing"
  | "processing_pending"
  | "invoice_missing";

export type PassengerFinancials = {
  invoiceCount: number;
  invoiceTotal: number;
  paidAmount: number;
  outstanding: number;
  paymentStatus: "paid" | "partial" | "unpaid" | "none";
  lastPaymentDate: Date | null;
  receiptCount: number;
};

export type PassengerFlightData = {
  passengerId: string;
  fullName: string;
  passportNumber: string;
  paxCode: string;
  mobile: string;
  nationality: string;
  ageCategory: string;
  passportExpiryDate: Date | null;
  hasPassportCopy: boolean;
  hasPhoto: boolean;
  agentId: string | null;
  clientType: string;
  pnrNumber: string;
  ticketNumber: string;
  ticketFlightDate: Date | null;
  hasTicketDocument: boolean;
  ticketDocumentId: string | null;
  financials: PassengerFinancials;
  processingPending: boolean;
};

export async function loadPassengerFlightData(passengerIds: string[]): Promise<Map<string, PassengerFlightData>> {
  const map = new Map<string, PassengerFlightData>();
  if (!passengerIds.length) return map;

  // Minimal projection: never load document blobs.
  const [paxDocs, taskDocs, invAgg, paymentAgg, receiptAgg] = await Promise.all([
    Passenger.find({ _id: { $in: passengerIds }, isDeleted: false })
      .select(
        "fullName passportNumber paxCode mobile nationality ageCategory passportExpiryDate agentId clientType photoName passportCopyName",
      )
      .lean(),
    PassengerTask.find({ passengerId: { $in: passengerIds } })
      .select("passengerId taskType status pnrNumber ticketNumber flightDate ticketDocumentId ticketDocumentMeta")
      .lean(),
    TravelInvoice.aggregate([
      {
        $match: {
          passengerId: { $in: passengerIds.map((id) => new mongoose.Types.ObjectId(id)) },
          isVoided: false,
        },
      },
      {
        $group: {
          _id: "$passengerId",
          invoiceCount: { $sum: 1 },
          invoiceTotal: { $sum: "$totalAmount" },
          paidAmount: { $sum: "$paidAmount" },
          outstanding: { $sum: "$outstandingAmount" },
        },
      },
    ]),
    TravelPayment.aggregate([
      {
        $match: {
          passengerId: { $in: passengerIds.map((id) => new mongoose.Types.ObjectId(id)) },
          isReversed: false,
        },
      },
      {
        $group: {
          _id: "$passengerId",
          lastPaymentDate: { $max: "$paymentDate" },
          receiptCount: { $sum: 1 },
        },
      },
    ]),
    TravelReceipt.aggregate([
      {
        $match: {
          status: "posted",
          "allocations.passengerId": { $in: passengerIds.map((id) => new mongoose.Types.ObjectId(id)) },
        },
      },
      { $unwind: "$allocations" },
      {
        $match: {
          "allocations.passengerId": { $in: passengerIds.map((id) => new mongoose.Types.ObjectId(id)) },
        },
      },
      {
        $group: {
          _id: "$allocations.passengerId",
          // Advance allocations become effective when applied, not when the cash was received.
          lastPaymentDate: {
            $max: {
              $cond: [
                { $eq: ["$allocations.source", "advance"] },
                "$allocations.appliedAt",
                "$paymentDate",
              ],
            },
          },
          receiptCount: { $sum: 1 },
        },
      },
    ]),
  ]);

  const invMap = new Map<string, { invoiceCount: number; invoiceTotal: number; paidAmount: number; outstanding: number }>();
  for (const row of invAgg) {
    invMap.set(String(row._id), {
      invoiceCount: Number(row.invoiceCount || 0),
      invoiceTotal: roundMoney(row.invoiceTotal || 0),
      paidAmount: roundMoney(row.paidAmount || 0),
      outstanding: roundMoney(row.outstanding || 0),
    });
  }
  const paymentMap = new Map<string, { lastPaymentDate: Date | null; receiptCount: number }>();
  for (const row of paymentAgg) {
    const prev = paymentMap.get(String(row._id)) || { lastPaymentDate: null, receiptCount: 0 };
    const rowDate = row.lastPaymentDate ? new Date(row.lastPaymentDate) : null;
    paymentMap.set(String(row._id), {
      lastPaymentDate: prev.lastPaymentDate && (!rowDate || prev.lastPaymentDate > rowDate) ? prev.lastPaymentDate : rowDate,
      receiptCount: prev.receiptCount + Number(row.receiptCount || 0),
    });
  }
  for (const row of receiptAgg) {
    const prev = paymentMap.get(String(row._id)) || { lastPaymentDate: null, receiptCount: 0 };
    const rowDate = row.lastPaymentDate ? new Date(row.lastPaymentDate) : null;
    paymentMap.set(String(row._id), {
      lastPaymentDate: prev.lastPaymentDate && (!rowDate || prev.lastPaymentDate > rowDate) ? prev.lastPaymentDate : rowDate,
      receiptCount: prev.receiptCount + Number(row.receiptCount || 0),
    });
  }

  const taskMap = new Map<string, Record<string, { status: string; pnrNumber: string; ticketNumber: string; flightDate: Date | null; hasDoc: boolean; docId: string | null }>>();
  for (const t of taskDocs) {
    const pid = String(t.passengerId);
    const cur = taskMap.get(pid) || {};
    cur[String(t.taskType)] = {
      status: String(t.status || "pending"),
      pnrNumber: String(t.pnrNumber || ""),
      ticketNumber: String(t.ticketNumber || ""),
      flightDate: (t.flightDate as Date) || null,
      hasDoc: Boolean(t.ticketDocumentId || t.ticketDocumentMeta?.fileName),
      docId: t.ticketDocumentId ? String(t.ticketDocumentId) : null,
    };
    taskMap.set(pid, cur);
  }

  for (const p of paxDocs) {
    const pid = String(p._id);
    const inv = invMap.get(pid);
    const tasks = taskMap.get(pid) || {};
    const ticket = tasks.ticket;
    const invoiceCount = inv?.invoiceCount || 0;
    const outstanding = inv?.outstanding || 0;
    const paidAmount = inv?.paidAmount || 0;
    const paymentInfo = paymentMap.get(pid) || { lastPaymentDate: null, receiptCount: 0 };
    const paymentStatus: PassengerFinancials["paymentStatus"] =
      invoiceCount === 0 ? "none" : outstanding <= 0 ? "paid" : paidAmount > 0 ? "partial" : "unpaid";
    const processingPending = ["medical", "ttc", "finger", "clearance"].some(
      (key) => tasks[key] && tasks[key].status !== "completed",
    );

    map.set(pid, {
      passengerId: pid,
      fullName: String(p.fullName || ""),
      passportNumber: String(p.passportNumber || ""),
      paxCode: String(p.paxCode || ""),
      mobile: String(p.mobile || ""),
      nationality: String(p.nationality || ""),
      ageCategory: String(p.ageCategory || "adult"),
      passportExpiryDate: (p.passportExpiryDate as Date) || null,
      hasPassportCopy: Boolean(p.passportCopyName),
      hasPhoto: Boolean(p.photoName),
      agentId: p.agentId ? String(p.agentId) : null,
      clientType: String(p.clientType || "direct"),
      pnrNumber: ticket?.pnrNumber || "",
      ticketNumber: ticket?.ticketNumber || "",
      ticketFlightDate: ticket?.flightDate || null,
      hasTicketDocument: Boolean(ticket?.hasDoc),
      ticketDocumentId: ticket?.docId || null,
      financials: {
        invoiceCount,
        invoiceTotal: inv?.invoiceTotal || 0,
        paidAmount,
        outstanding,
        paymentStatus,
        lastPaymentDate: paymentInfo.lastPaymentDate,
        receiptCount: paymentInfo.receiptCount,
      },
      processingPending,
    });
  }
  return map;
}

export function passengerIssues(p: PassengerFlightData, departureAt: Date | null): PassengerIssue[] {
  const issues: PassengerIssue[] = [];
  const travelAt = departureAt || new Date();
  const expiry = p.passportExpiryDate ? new Date(p.passportExpiryDate) : null;
  if (expiry) {
    if (expiry.getTime() <= travelAt.getTime()) issues.push("passport_expired");
    else {
      const sixMonths = new Date(travelAt.getTime());
      sixMonths.setMonth(sixMonths.getMonth() + 6);
      if (expiry.getTime() <= sixMonths.getTime()) issues.push("passport_expiring");
    }
  }
  if (!p.ticketNumber && !p.hasTicketDocument) issues.push("ticket_missing");
  if (!p.hasPassportCopy) issues.push("passport_copy_missing");
  if (!p.hasPhoto) issues.push("photo_missing");
  if (p.processingPending) issues.push("processing_pending");
  if (p.financials.invoiceCount === 0) issues.push("invoice_missing");
  return issues;
}

/* ------------------------------------------------------------------ */
/* Flight-level metrics                                                */
/* ------------------------------------------------------------------ */

export type FlightMetrics = {
  totalPax: number;
  adultCount: number;
  childCount: number;
  infantCount: number;
  seatsUsed: number;
  seatCapacity: number | null;
  availableSeats: number | null;
  outstanding: number;
  invoiceTotal: number;
  paidAmount: number;
  paymentStatus: "paid" | "partial" | "unpaid" | "none";
  invoiceCount: number;
  docPendingCount: number;
  docReadyCount: number;
  documentPending: boolean;
  pax: Array<PassengerFlightData & { issues: PassengerIssue[]; seatOccupancy: number }>;
};

export function computeFlightMetrics(
  flight: { _id: unknown; departureAt?: Date | null; seatCapacity?: number | null; status?: string },
  assignments: Array<{ passengerId: string; seatOccupancy?: number }>,
  paxData: Map<string, PassengerFlightData>,
): FlightMetrics {
  const pax: FlightMetrics["pax"] = [];
  let adult = 0;
  let child = 0;
  let infant = 0;
  let seats = 0;
  let outstanding = 0;
  let invoiceTotal = 0;
  let paid = 0;
  let invoiceCount = 0;
  let docPending = 0;

  for (const a of assignments) {
    const base = paxData.get(a.passengerId);
    if (!base) continue;
    const seat = Number.isFinite(Number(a.seatOccupancy)) ? Number(a.seatOccupancy) : seatOccupancyFor(base.ageCategory);
    const issues = passengerIssues(base, (flight.departureAt as Date) || null);
    pax.push({ ...base, issues, seatOccupancy: seat });
    if (base.ageCategory === "adult") adult += 1;
    else if (base.ageCategory === "child") child += 1;
    else if (base.ageCategory === "infant") infant += 1;
    seats += seat;
    outstanding += base.financials.outstanding;
    invoiceTotal += base.financials.invoiceTotal;
    paid += base.financials.paidAmount;
    invoiceCount += base.financials.invoiceCount;
    if (issues.some((i) => ["passport_expired", "passport_expiring", "ticket_missing", "passport_copy_missing", "photo_missing"].includes(i))) {
      docPending += 1;
    }
  }

  const capacity =
    flight.seatCapacity === null || flight.seatCapacity === undefined ? null : Number(flight.seatCapacity);
  const paymentStatus: FlightMetrics["paymentStatus"] =
    invoiceCount === 0 ? "none" : outstanding <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid";

  return {
    totalPax: pax.length,
    adultCount: adult,
    childCount: child,
    infantCount: infant,
    seatsUsed: seats,
    seatCapacity: capacity,
    availableSeats: capacity === null ? null : Math.max(0, capacity - seats),
    outstanding: roundMoney(outstanding),
    invoiceTotal: roundMoney(invoiceTotal),
    paidAmount: roundMoney(paid),
    paymentStatus,
    invoiceCount,
    docPendingCount: docPending,
    docReadyCount: pax.length - docPending,
    documentPending: docPending > 0,
    pax,
  };
}

/**
 * Loads assignments + passenger data + metrics for a set of flights in a few
 * batched queries (no per-flight N+1 lookups, no document blobs).
 */
export async function attachFlightMetrics(flights: Array<Record<string, unknown>>): Promise<Map<string, FlightMetrics>> {
  const result = new Map<string, FlightMetrics>();
  if (!flights.length) return result;

  const flightIds = flights.map((f) => f._id);
  const assignments = (await FlightPassenger.find({ flightId: { $in: flightIds } })
    .select("flightId passengerId seatOccupancy")
    .lean()) as Array<{ flightId: unknown; passengerId: unknown; seatOccupancy?: number }>;

  const byFlight = new Map<string, Array<{ passengerId: string; seatOccupancy?: number }>>();
  const passengerIds = new Set<string>();
  for (const a of assignments) {
    const fid = String(a.flightId);
    const pid = String(a.passengerId);
    passengerIds.add(pid);
    const arr = byFlight.get(fid) || [];
    arr.push({ passengerId: pid, seatOccupancy: a.seatOccupancy });
    byFlight.set(fid, arr);
  }

  const paxData = await loadPassengerFlightData([...passengerIds]);
  for (const flight of flights) {
    const fid = String(flight._id);
    result.set(
      fid,
      computeFlightMetrics(
        flight as { _id: unknown; departureAt?: Date | null; seatCapacity?: number | null; status?: string },
        byFlight.get(fid) || [],
        paxData,
      ),
    );
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* List filters + KPI aggregation                                      */
/* ------------------------------------------------------------------ */

export type FlightListFilters = {
  q?: string;
  scope?: string; // all | today | tomorrow | upcoming | next7 | next30 | returns | outstanding | documents | arrived | assigned
  from?: string;
  to?: string;
  segmentType?: string;
  airlineVendorId?: string;
  destinationCountry?: string;
  departureAirport?: string;
  arrivalAirport?: string;
  serviceType?: string;
  group?: string;
  ticketVendorId?: string;
  status?: string;
  payment?: string;
  docs?: string;
  sortBy?: string;
  sortDir?: string;
  page?: number;
  limit?: number;
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Translates list filters into a Mongo query for flight segments. */
export async function buildFlightQuery(filters: FlightListFilters): Promise<Record<string, unknown>> {
  const query: Record<string, unknown> = {};
  const now = new Date();
  const todayStr = businessDateString(now);

  if (filters.segmentType === "outbound" || filters.segmentType === "return") {
    query.segmentType = filters.segmentType;
  }
  if (filters.serviceType && FLIGHT_SERVICE_TYPE_VALUES.includes(filters.serviceType)) {
    query.serviceType = filters.serviceType;
  }
  if (filters.status && FLIGHT_STATUS_VALUES.includes(filters.status)) query.status = filters.status;
  if (filters.airlineVendorId) query.airlineVendorId = filters.airlineVendorId;
  if (filters.ticketVendorId) query.ticketVendorId = filters.ticketVendorId;
  if (filters.departureAirport) query.departureAirport = filters.departureAirport.toUpperCase();
  if (filters.arrivalAirport) query.arrivalAirport = filters.arrivalAirport.toUpperCase();
  if (filters.destinationCountry) query.arrivalCountry = filters.destinationCountry;
  if (filters.group) {
    if (filters.group.startsWith("umrah:")) query.umrahGroupId = filters.group.slice(6);
    else if (filters.group.startsWith("hajj:")) query.hajjSeasonId = filters.group.slice(5);
  }

  // Date scopes (business timezone, departure schedule — never createdAt).
  const scope = filters.scope || "";
  let dateFrom: Date | null = null;
  let dateTo: Date | null = null;
  const day = (dateStr: string) => businessDayBounds(dateStr);
  if (scope === "today") {
    const b = day(todayStr);
    if (b) [dateFrom, dateTo] = [b.start, b.end];
  } else if (scope === "tomorrow") {
    const b = day(addDays(todayStr, 1));
    if (b) [dateFrom, dateTo] = [b.start, b.end];
  } else if (scope === "upcoming") {
    dateFrom = now;
  } else if (scope === "next7") {
    const b = day(todayStr);
    if (b) [dateFrom, dateTo] = [b.start, new Date(b.start.getTime() + 7 * 86_400_000)];
  } else if (scope === "next30") {
    const b = day(todayStr);
    if (b) [dateFrom, dateTo] = [b.start, new Date(b.start.getTime() + 30 * 86_400_000)];
  }

  if (scope === "today" || scope === "tomorrow" || scope === "next7" || scope === "next30" || scope === "upcoming") {
    // Cancelled flights stay out of time-based operational scopes.
    if (!filters.status) query.status = { $ne: "cancelled" };
  }

  if (filters.from || filters.to) {
    const fromB = filters.from ? day(filters.from) : null;
    const toB = filters.to ? day(filters.to) : null;
    if (fromB) dateFrom = fromB.start;
    if (toB) dateTo = toB.end;
  }
  if (dateFrom || dateTo) {
    query.departureAt = {
      ...(dateFrom ? { $gte: dateFrom } : {}),
      ...(dateTo ? { $lt: dateTo } : {}),
    };
  }

  const q = String(filters.q || "").trim();
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: "i" };
    const or: Array<Record<string, unknown>> = [
      { flightNumber: rx },
      { flightReference: rx },
      { airlineName: rx },
      { departureAirport: rx },
      { arrivalAirport: rx },
      { departureCountry: rx },
      { arrivalCountry: rx },
    ];

    // Passenger-side search: PNR / ticket number come from the existing ticket task.
    const [matchingPax, matchingTasks] = await Promise.all([
      Passenger.find({
        isDeleted: false,
        $or: [{ fullName: rx }, { passportNumber: rx }, { paxCode: rx }, { mobile: rx }],
      })
        .select("_id")
        .limit(500)
        .lean(),
      PassengerTask.find({
        taskType: "ticket",
        $or: [{ pnrNumber: rx }, { ticketNumber: rx }],
      })
        .select("passengerId")
        .limit(500)
        .lean(),
    ]);
    const paxIds = new Set<string>();
    for (const p of matchingPax) paxIds.add(String(p._id));
    for (const t of matchingTasks) paxIds.add(String(t.passengerId));
    if (paxIds.size) {
      const flightIds = await FlightPassenger.distinct("flightId", { passengerId: { $in: [...paxIds] } });
      if (flightIds.length) or.push({ _id: { $in: flightIds } });
    }

    // Group search
    const groups = await UmrahGroup.find({
      isDeleted: false,
      $or: [{ groupName: rx }, { groupCode: rx }],
    })
      .select("_id")
      .limit(200)
      .lean();
    if (groups.length) or.push({ umrahGroupId: { $in: groups.map((g) => g._id) } });

    query.$or = or;
  }

  return query;
}

export type FlightKpis = {
  totalFlights: number;
  todaysDepartures: number;
  upcomingFlights: number;
  returnFlights: number;
  assignedPassengers: number;
  customerOutstanding: number;
  documentPending: number;
  arrivedFlights: number;
};

export async function computeFlightKpis(): Promise<FlightKpis> {
  const now = new Date();
  const today = businessDayBounds(businessDateString(now));

  const [totalFlights, todaysDepartures, upcomingFlights, returnFlights, arrivedFlights] = await Promise.all([
    FlightSegment.countDocuments({}),
    FlightSegment.countDocuments({
      status: { $ne: "cancelled" },
      ...(today ? { departureAt: { $gte: today.start, $lt: today.end } } : { departureAt: { $lt: new Date(0) } }),
    }),
    FlightSegment.countDocuments({ status: { $ne: "cancelled" }, departureAt: { $gt: now } }),
    FlightSegment.countDocuments({ segmentType: "return", status: { $ne: "cancelled" } }),
    FlightSegment.countDocuments({ status: "arrived" }),
  ]);

  // Passenger/financial aggregates over non-cancelled, non-arrived flights.
  const activeFlights = (await FlightSegment.find({ status: { $nin: ["cancelled"] } })
    .select("_id departureAt")
    .lean()) as Array<{ _id: unknown; departureAt?: Date | null }>;
  const activeIds = activeFlights.map((f) => f._id);
  const assignments = activeIds.length
    ? ((await FlightPassenger.find({ flightId: { $in: activeIds } })
        .select("flightId passengerId")
        .lean()) as Array<{ flightId: unknown; passengerId: unknown }>)
    : [];

  const distinctPassengers = new Set(assignments.map((a) => String(a.passengerId)));
  const paxData = await loadPassengerFlightData([...distinctPassengers]);

  // Outstanding: dedupe by passenger (an invoice is never counted twice across flights).
  let customerOutstanding = 0;
  for (const p of paxData.values()) customerOutstanding += p.financials.outstanding;

  // Document pending: distinct passengers missing any operational document on an active flight.
  const pendingPassengers = new Set<string>();
  for (const p of paxData.values()) {
    const issues = passengerIssues(p, null);
    if (
      issues.some((i) =>
        ["passport_expired", "passport_expiring", "ticket_missing", "passport_copy_missing", "photo_missing"].includes(i),
      )
    ) {
      pendingPassengers.add(p.passengerId);
    }
  }

  return {
    totalFlights,
    todaysDepartures,
    upcomingFlights,
    returnFlights,
    assignedPassengers: distinctPassengers.size,
    customerOutstanding: roundMoney(customerOutstanding),
    documentPending: pendingPassengers.size,
    arrivedFlights,
  };
}

/* ------------------------------------------------------------------ */
/* Reference helpers                                                   */
/* ------------------------------------------------------------------ */

export async function resolveFlightReferences() {
  const [umrahGroups, hajjSeasons, hajjRegistrations] = await Promise.all([
    UmrahGroup.find({ isDeleted: false }).select("groupCode groupName travelMonth packageName departureDate").sort({ departureDate: 1 }).lean(),
    HajjSeason.find({}).select("seasonCode seasonYear title packageName status").sort({ seasonYear: -1 }).lean(),
    HajjRegistration.find({}).select("seasonId passengerId groupName status").lean(),
  ]);
  return {
    umrahGroups: umrahGroups.map((g) => ({
      id: String(g._id),
      label: `${g.groupCode} · ${g.groupName}`,
      travelMonth: g.travelMonth || "",
    })),
    hajjSeasons: hajjSeasons.map((s) => ({
      id: String(s._id),
      label: `${s.seasonCode} · ${s.title}`,
      status: s.status || "",
    })),
    hajjRegistrations: hajjRegistrations.map((r) => ({
      seasonId: String(r.seasonId),
      passengerId: String(r.passengerId),
    })),
  };
}

export async function passengerIdsForUmrahGroup(groupId: string): Promise<string[]> {
  const members = await UmrahGroupMember.find({ groupId }).select("passengerId").lean();
  return members.map((m) => String(m.passengerId));
}

/** CSV cell sanitizer: prevents spreadsheet formula injection. */
export function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}
