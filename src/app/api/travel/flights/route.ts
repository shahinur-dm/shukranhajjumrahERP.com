import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { nextTravelCode } from "@/lib/travel/defaults";
import {
  attachFlightMetrics,
  buildFlightQuery,
  computeFlightKpis,
  normalizeSegment,
  parseFlightStatus,
  parseServiceType,
  validateSegmentForStatus,
  type FlightInput,
  type FlightListFilters,
} from "@/lib/travel/flights";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { FlightSegment, HajjSeason, TravelVendor, UmrahGroup } from "@/models/travel";

const VALID_PAYMENT = new Set(["paid", "partial", "unpaid", "outstanding", "none"]);
const VALID_DOCS = new Set(["pending", "ready"]);

function parseListFilters(sp: URLSearchParams): FlightListFilters {
  return {
    q: sp.get("q") || "",
    scope: sp.get("scope") || "",
    from: sp.get("from") || "",
    to: sp.get("to") || "",
    segmentType: sp.get("segmentType") || "",
    airlineVendorId: sp.get("airlineVendorId") || "",
    destinationCountry: sp.get("destinationCountry") || "",
    departureAirport: sp.get("departureAirport") || "",
    arrivalAirport: sp.get("arrivalAirport") || "",
    serviceType: sp.get("serviceType") || "",
    group: sp.get("group") || "",
    ticketVendorId: sp.get("ticketVendorId") || "",
    status: sp.get("status") || "",
    payment: sp.get("payment") || "",
    docs: sp.get("docs") || "",
    sortBy: sp.get("sortBy") || "departure",
    sortDir: sp.get("sortDir") === "asc" ? "asc" : "desc",
  };
}

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:passengers.view");
  if (error || !session) return error!;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const filters = parseListFilters(sp);
  const page = Math.max(1, Number(sp.get("page") || 1));
  const limit = Math.min(50, Math.max(1, Number(sp.get("limit") || 15)));

  const query = await buildFlightQuery(filters);
  const flights = (await FlightSegment.find(query)
    .populate("ticketVendorId", "name vendorCode")
    .populate("airlineVendorId", "name vendorCode")
    .populate("umrahGroupId", "groupCode groupName")
    .populate("hajjSeasonId", "seasonCode title")
    .lean()) as Array<Record<string, unknown>>;

  const metrics = await attachFlightMetrics(flights);

  let rows: Array<Record<string, unknown>> = flights.map((f) => {
    const m = metrics.get(String(f._id));
    const rest: Record<string, unknown> = m ? { ...(m as unknown as Record<string, unknown>) } : {};
    delete rest.pax;
    return { ...f, ...rest } as Record<string, unknown>;
  });

  // Payment / document readiness filters need the computed metrics.
  if (filters.payment && VALID_PAYMENT.has(filters.payment)) {
    rows = rows.filter((r) => {
      const status = String(r.paymentStatus || "none");
      if (filters.payment === "outstanding") return Number(r.outstanding || 0) > 0;
      return status === filters.payment;
    });
  }
  if (filters.docs && VALID_DOCS.has(filters.docs)) {
    rows = rows.filter((r) => {
      const pending = Number(r.docPendingCount || 0) > 0;
      if (filters.docs === "pending") return pending;
      return Number(r.totalPax || 0) > 0 && !pending;
    });
  }
  if (filters.scope === "outstanding") {
    rows = rows.filter((r) => Number(r.outstanding || 0) > 0);
  } else if (filters.scope === "documents") {
    rows = rows.filter((r) => Number(r.docPendingCount || 0) > 0);
  } else if (filters.scope === "returns") {
    rows = rows.filter((r) => String(r.segmentType) === "return");
  } else if (filters.scope === "arrived") {
    rows = rows.filter((r) => String(r.status) === "arrived");
  } else if (filters.scope === "assigned") {
    rows = rows.filter((r) => Number(r.totalPax || 0) > 0);
  }

  // Sorting
  const dir = filters.sortDir === "asc" ? 1 : -1;
  const sortBy = filters.sortBy || "departure";
  rows.sort((a, b) => {
    if (sortBy === "pax") return (Number(a.totalPax || 0) - Number(b.totalPax || 0)) * dir;
    if (sortBy === "outstanding") return (Number(a.outstanding || 0) - Number(b.outstanding || 0)) * dir;
    if (sortBy === "updated") {
      return (new Date(String(a.updatedAt || 0)).getTime() - new Date(String(b.updatedAt || 0)).getTime()) * dir;
    }
    if (sortBy === "flight") return String(a.flightNumber || "").localeCompare(String(b.flightNumber || "")) * dir;
    return (new Date(String(a.departureAt || 0)).getTime() - new Date(String(b.departureAt || 0)).getTime()) * dir;
  });

  const total = rows.length;
  const start = (page - 1) * limit;
  const paged = rows.slice(start, start + limit);
  const kpis = await computeFlightKpis();

  return NextResponse.json({
    data: paged,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    kpis,
    canManage: hasTravelPermission(session.role, "travel:passengers.edit"),
  });
}

async function validateReferences(input: {
  airlineVendorId?: string;
  ticketVendorId?: string;
  umrahGroupId?: string;
  hajjSeasonId?: string;
}): Promise<string | null> {
  for (const id of [input.airlineVendorId, input.ticketVendorId]) {
    if (!id) continue;
    if (!mongoose.isValidObjectId(id)) return "Selected vendor is invalid.";
    const found = await TravelVendor.exists({ _id: id, isDeleted: false });
    if (!found) return "Selected vendor was not found.";
  }
  if (input.umrahGroupId) {
    if (!mongoose.isValidObjectId(input.umrahGroupId)) return "Selected Umrah group is invalid.";
    const found = await UmrahGroup.exists({ _id: input.umrahGroupId, isDeleted: false });
    if (!found) return "Selected Umrah group was not found.";
  }
  if (input.hajjSeasonId) {
    if (!mongoose.isValidObjectId(input.hajjSeasonId)) return "Selected Hajj season is invalid.";
    const found = await HajjSeason.exists({ _id: input.hajjSeasonId });
    if (!found) return "Selected Hajj season was not found.";
  }
  return null;
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();

  const body = (await req.json()) as FlightInput & Record<string, unknown>;
  const status = parseFlightStatus(body.status);
  const serviceType = parseServiceType(body.serviceType);
  const journeyType = body.journeyType === "round_trip" ? "round_trip" : "one_way";

  const segment = normalizeSegment(body);
  if (segment.error) {
    return NextResponse.json({ error: "validation_error", message: segment.error }, { status: 400 });
  }
  const invalid = validateSegmentForStatus(segment, status);
  if (invalid) {
    return NextResponse.json({ error: "validation_error", message: invalid }, { status: 400 });
  }

  const refError = await validateReferences({
    airlineVendorId: String(body.airlineVendorId || ""),
    ticketVendorId: String(body.ticketVendorId || ""),
    umrahGroupId: String(body.umrahGroupId || ""),
    hajjSeasonId: String(body.hajjSeasonId || ""),
  });
  if (refError) return NextResponse.json({ error: "validation_error", message: refError }, { status: 400 });

  let returnSegment: ReturnType<typeof normalizeSegment> | null = null;
  if (journeyType === "round_trip") {
    returnSegment = normalizeSegment({
      airlineName: body.returnAirlineName || body.airlineName,
      flightNumber: body.returnFlightNumber,
      departureAirport: body.returnDepartureAirport || body.arrivalAirport,
      arrivalAirport: body.returnArrivalAirport || body.departureAirport,
      departureLocal: body.returnDepartureLocal,
      arrivalLocal: body.returnArrivalLocal,
      departureTimezone: body.arrivalTimezone,
      arrivalTimezone: body.departureTimezone,
    });
    if (returnSegment.error) {
      return NextResponse.json({ error: "validation_error", message: `Return flight: ${returnSegment.error}` }, { status: 400 });
    }
    const invalidReturn = validateSegmentForStatus(returnSegment, status);
    if (invalidReturn) {
      return NextResponse.json({ error: "validation_error", message: `Return flight: ${invalidReturn}` }, { status: 400 });
    }
  }

  const capacityRaw = body.seatCapacity;
  let seatCapacity: number | null = null;
  if (capacityRaw !== undefined && capacityRaw !== null && String(capacityRaw).trim() !== "") {
    const cap = Number(capacityRaw);
    if (!Number.isFinite(cap) || cap < 0) {
      return NextResponse.json({ error: "validation_error", message: "Seat capacity must be zero or a positive number." }, { status: 400 });
    }
    seatCapacity = Math.floor(cap);
  }

  const journeyId = `JRN-${randomUUID()}`;
  const actor = { changedBy: session.id, changedByName: session.name };

  const outboundReference = await nextTravelCode("travel_flight_no", "FLT");
  const returnReference = returnSegment ? await nextTravelCode("travel_flight_no", "FLT") : null;

  const common = {
    journeyId,
    journeyType,
    serviceType,
    airlineVendorId: body.airlineVendorId || null,
    ticketVendorId: body.ticketVendorId || null,
    umrahGroupId: body.umrahGroupId || null,
    hajjSeasonId: body.hajjSeasonId || null,
    seatCapacity,
    notes: String(body.notes || "").trim().slice(0, 2000),
    status,
    createdBy: session.id,
    updatedBy: session.id,
  };

  let createdId = "";
  try {
    const outbound = await FlightSegment.create({
      ...common,
      flightReference: outboundReference,
      segmentType: "outbound",
      airlineName: segment.airlineName,
      flightNumber: segment.flightNumber,
      departureCountry: segment.departureCountry,
      departureAirport: segment.departureAirport,
      arrivalCountry: segment.arrivalCountry,
      arrivalAirport: segment.arrivalAirport,
      departureLocal: segment.departureLocal,
      arrivalLocal: segment.arrivalLocal,
      departureTimezone: segment.departureTimezone,
      arrivalTimezone: segment.arrivalTimezone,
      departureAt: segment.departureAt,
      arrivalAt: segment.arrivalAt,
      history: [
        {
          action: "Flight created",
          summary: `Created ${segment.flightNumber || "draft"} ${segment.departureAirport} → ${segment.arrivalAirport || "?"}`,
          ...actor,
        },
      ],
    });
    createdId = String(outbound._id);

    if (returnSegment && returnReference) {
      await FlightSegment.create({
        ...common,
        flightReference: returnReference,
        segmentType: "return",
        airlineName: returnSegment.airlineName,
        flightNumber: returnSegment.flightNumber,
        departureCountry: returnSegment.departureCountry,
        departureAirport: returnSegment.departureAirport,
        arrivalCountry: returnSegment.arrivalCountry,
        arrivalAirport: returnSegment.arrivalAirport,
        departureLocal: returnSegment.departureLocal,
        arrivalLocal: returnSegment.arrivalLocal,
        departureTimezone: returnSegment.departureTimezone,
        arrivalTimezone: returnSegment.arrivalTimezone,
        departureAt: returnSegment.departureAt,
        arrivalAt: returnSegment.arrivalAt,
        history: [
          {
            action: "Flight created",
            summary: `Created return ${returnSegment.flightNumber || "draft"} ${returnSegment.departureAirport} → ${returnSegment.arrivalAirport || "?"}`,
            ...actor,
          },
        ],
      });
    }
  } catch (err) {
    if (createdId) await FlightSegment.deleteOne({ _id: createdId }).catch(() => undefined);
    throw err;
  }

  return NextResponse.json({ data: { journeyId, outboundReference, returnReference } }, { status: 201 });
}
