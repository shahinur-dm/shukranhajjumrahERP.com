import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import {
  attachFlightMetrics,
  businessDateString,
  computeFlightMetrics,
  loadPassengerFlightData,
  normalizeSegment,
  parseFlightStatus,
  parseServiceType,
  validateSegmentForStatus,
  type FlightInput,
} from "@/lib/travel/flights";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import {
  FlightDocument,
  FlightPassenger,
  FlightSegment,
  HajjSeason,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  TravelVendor,
  UmrahGroup,
} from "@/models/travel";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.view");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const flight = await FlightSegment.findById(id)
    .populate("ticketVendorId", "name vendorCode category")
    .populate("airlineVendorId", "name vendorCode category")
    .populate("umrahGroupId", "groupCode groupName travelMonth")
    .populate("hajjSeasonId", "seasonCode seasonYear title")
    .lean();
  if (!flight) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const assignments = (await FlightPassenger.find({ flightId: id })
    .select("passengerId seatOccupancy assignedByName createdAt")
    .sort({ createdAt: 1 })
    .lean()) as Array<{ passengerId: unknown; seatOccupancy?: number; assignedByName?: string; createdAt?: Date }>;

  const paxData = await loadPassengerFlightData(assignments.map((a) => String(a.passengerId)));
  const metrics = computeFlightMetrics(
    flight as { _id: unknown; departureAt?: Date | null; seatCapacity?: number | null; status?: string },
    assignments.map((a) => ({ passengerId: String(a.passengerId), seatOccupancy: a.seatOccupancy })),
    paxData,
  );

  const passengerIds = assignments.map((a) => String(a.passengerId));
  const invoices = passengerIds.length
    ? await TravelInvoice.find({ passengerId: { $in: passengerIds }, isVoided: false })
        .select("invoiceNo purposeName totalAmount paidAmount outstandingAmount paymentStatus invoiceDate passengerId")
        .sort({ invoiceDate: -1 })
        .lean()
    : [];
  const invoiceIds = invoices.map((i) => i._id);
  const [paymentRows, receiptDocs] = await Promise.all([
    invoiceIds.length
      ? TravelPayment.find({ invoiceId: { $in: invoiceIds }, isReversed: false })
          .select("receiptNo amount method paymentDate invoiceId passengerId transactionRef")
          .sort({ paymentDate: -1 })
          .limit(300)
          .lean()
      : Promise.resolve([]),
    passengerIds.length
      ? TravelReceipt.find({ status: "posted", "allocations.passengerId": { $in: passengerIds } })
          .select("receiptNo amount method paymentDate transactionRef allocations")
          .sort({ paymentDate: -1 })
          .limit(300)
          .lean()
      : Promise.resolve([]),
  ]);
  const receiptPayments = (receiptDocs as Array<{
    _id: unknown;
    receiptNo: string;
    method: string;
    transactionRef?: string;
    paymentDate?: Date;
    allocations?: Array<{ passengerId?: unknown; invoiceId?: unknown; amount?: number; source?: string; appliedAt?: Date }>;
  }>).flatMap((receipt) =>
    (receipt.allocations || [])
      .filter((a) => passengerIds.includes(String(a.passengerId)) && invoiceIds.some((id) => String(id) === String(a.invoiceId)))
      .map((a) => ({
        _id: `${String(receipt._id)}-${String(a.invoiceId)}-${a.source || "receipt"}`,
        receiptNo: receipt.receiptNo,
        amount: a.amount,
        method: receipt.method,
        bankName: "",
        transactionRef: receipt.transactionRef || "",
        paymentDate: a.source === "advance" && a.appliedAt ? a.appliedAt : receipt.paymentDate,
        invoiceId: a.invoiceId,
        passengerId: a.passengerId,
        source: a.source === "advance" ? "agent_advance_application" : "agent_receipt",
      })),
  );
  const payments = [...(paymentRows as Array<Record<string, unknown>>), ...receiptPayments].sort((a, b) => {
    const ad = new Date((a.paymentDate as Date | string) || 0).getTime();
    const bd = new Date((b.paymentDate as Date | string) || 0).getTime();
    return bd - ad;
  });
  const documents = await FlightDocument.find({ flightId: id })
    .select("originalFileName mimeType fileSize uploadedByName createdAt dataUrl")
    .sort({ createdAt: -1 })
    .lean();

  return NextResponse.json({
    data: {
      flight,
      metrics,
      passengers: metrics.pax.map((p) => ({
        ...p,
        assignedByName: assignments.find((a) => String(a.passengerId) === p.passengerId)?.assignedByName || "",
        assignedAt: assignments.find((a) => String(a.passengerId) === p.passengerId)?.createdAt || null,
      })),
      invoices,
      payments,
      documents,
      history: [...((flight.history as Array<Record<string, unknown>>) || [])].reverse(),
      canManage: hasTravelPermission(session.role, "travel:passengers.edit"),
      businessDate: businessDateString(),
    },
  });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  if (!mongoose.isValidObjectId(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const flight = await FlightSegment.findById(id);
  if (!flight) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = (await req.json()) as FlightInput & Record<string, unknown>;
  const status = body.status !== undefined ? parseFlightStatus(body.status) : parseFlightStatus(flight.status);
  const serviceType = parseServiceType(body.serviceType !== undefined ? body.serviceType : flight.serviceType);

  const merged: FlightInput = {
    airlineName: body.airlineName !== undefined ? body.airlineName : flight.airlineName,
    flightNumber: body.flightNumber !== undefined ? body.flightNumber : flight.flightNumber,
    departureAirport: body.departureAirport !== undefined ? body.departureAirport : flight.departureAirport,
    arrivalAirport: body.arrivalAirport !== undefined ? body.arrivalAirport : flight.arrivalAirport,
    departureCountry: body.departureCountry !== undefined ? body.departureCountry : flight.departureCountry,
    arrivalCountry: body.arrivalCountry !== undefined ? body.arrivalCountry : flight.arrivalCountry,
    departureLocal: body.departureLocal !== undefined ? body.departureLocal : flight.departureLocal,
    arrivalLocal: body.arrivalLocal !== undefined ? body.arrivalLocal : flight.arrivalLocal,
    departureTimezone: body.departureTimezone !== undefined ? body.departureTimezone : flight.departureTimezone,
    arrivalTimezone: body.arrivalTimezone !== undefined ? body.arrivalTimezone : flight.arrivalTimezone,
    airlineVendorId: body.airlineVendorId !== undefined ? body.airlineVendorId : flight.airlineVendorId,
    ticketVendorId: body.ticketVendorId !== undefined ? body.ticketVendorId : flight.ticketVendorId,
    umrahGroupId: body.umrahGroupId !== undefined ? body.umrahGroupId : flight.umrahGroupId,
    hajjSeasonId: body.hajjSeasonId !== undefined ? body.hajjSeasonId : flight.hajjSeasonId,
    notes: body.notes !== undefined ? body.notes : flight.notes,
  };

  const segment = normalizeSegment(merged);
  const invalid = validateSegmentForStatus(segment, status);
  if (invalid) return NextResponse.json({ error: "validation_error", message: invalid }, { status: 400 });

  for (const vendorId of [String(body.airlineVendorId || ""), String(body.ticketVendorId || "")]) {
    if (!vendorId) continue;
    if (!mongoose.isValidObjectId(vendorId)) {
      return NextResponse.json({ error: "validation_error", message: "Selected vendor is invalid." }, { status: 400 });
    }
    if (!(await TravelVendor.exists({ _id: vendorId, isDeleted: false }))) {
      return NextResponse.json({ error: "validation_error", message: "Selected vendor was not found." }, { status: 400 });
    }
  }
  if (body.umrahGroupId && !(await UmrahGroup.exists({ _id: body.umrahGroupId, isDeleted: false }))) {
    return NextResponse.json({ error: "validation_error", message: "Selected Umrah group was not found." }, { status: 400 });
  }
  if (body.hajjSeasonId && !(await HajjSeason.exists({ _id: body.hajjSeasonId }))) {
    return NextResponse.json({ error: "validation_error", message: "Selected Hajj season was not found." }, { status: 400 });
  }

  let seatCapacity: number | null = flight.seatCapacity ?? null;
  if (body.seatCapacity !== undefined) {
    if (body.seatCapacity === null || String(body.seatCapacity).trim() === "") {
      seatCapacity = null;
    } else {
      const cap = Number(body.seatCapacity);
      if (!Number.isFinite(cap) || cap < 0) {
        return NextResponse.json({ error: "validation_error", message: "Seat capacity must be zero or a positive number." }, { status: 400 });
      }
      seatCapacity = Math.floor(cap);
    }
  }

  const prevStatus = String(flight.status);
  const oldDeparture = flight.departureAt ? new Date(flight.departureAt).toISOString() : "";
  const newDeparture = segment.departureAt ? segment.departureAt.toISOString() : "";
  const oldArrival = flight.arrivalAt ? new Date(flight.arrivalAt).toISOString() : "";
  const newArrival = segment.arrivalAt ? segment.arrivalAt.toISOString() : "";
  const scheduleChanged = oldDeparture !== newDeparture || oldArrival !== newArrival;
  const identityChanged =
    String(flight.flightNumber || "") !== segment.flightNumber ||
    String(flight.airlineName || "") !== segment.airlineName ||
    String(flight.departureAirport || "") !== segment.departureAirport ||
    String(flight.arrivalAirport || "") !== segment.arrivalAirport;
  const statusChanged = String(flight.status) !== status;

  const actor = { changedBy: session.id, changedByName: session.name };
  const changedFields: string[] = [];
  const track = (key: string, before: unknown, after: unknown) => {
    if (String(before ?? "") !== String(after ?? "")) changedFields.push(key);
  };
  track("airline", flight.airlineName, segment.airlineName);
  track("flight number", flight.flightNumber, segment.flightNumber);
  track("route", `${flight.departureAirport}-${flight.arrivalAirport}`, `${segment.departureAirport}-${segment.arrivalAirport}`);
  track("departure", flight.departureLocal, segment.departureLocal);
  track("arrival", flight.arrivalLocal, segment.arrivalLocal);
  track("service type", flight.serviceType, serviceType);
  track("seat capacity", flight.seatCapacity ?? "", seatCapacity ?? "");
  track("notes", flight.notes, String(body.notes ?? flight.notes));
  track("vendor", flight.ticketVendorId, body.ticketVendorId ?? flight.ticketVendorId);
  track("group", flight.umrahGroupId, body.umrahGroupId ?? flight.umrahGroupId);
  track("hajj season", flight.hajjSeasonId, body.hajjSeasonId ?? flight.hajjSeasonId);
  track("airline vendor", flight.airlineVendorId, body.airlineVendorId ?? flight.airlineVendorId);

  const paxCount = await FlightPassenger.countDocuments({ flightId: id });

  flight.airlineName = segment.airlineName;
  flight.flightNumber = segment.flightNumber;
  flight.departureCountry = segment.departureCountry;
  flight.departureAirport = segment.departureAirport;
  flight.arrivalCountry = segment.arrivalCountry;
  flight.arrivalAirport = segment.arrivalAirport;
  flight.departureLocal = segment.departureLocal;
  flight.arrivalLocal = segment.arrivalLocal;
  flight.departureTimezone = segment.departureTimezone;
  flight.arrivalTimezone = segment.arrivalTimezone;
  flight.departureAt = segment.departureAt;
  flight.arrivalAt = segment.arrivalAt;
  flight.serviceType = serviceType;
  flight.seatCapacity = seatCapacity;
  flight.notes = String(body.notes ?? flight.notes ?? "").trim().slice(0, 2000);
  if (body.airlineVendorId !== undefined) flight.airlineVendorId = body.airlineVendorId || null;
  if (body.ticketVendorId !== undefined) flight.ticketVendorId = body.ticketVendorId || null;
  if (body.umrahGroupId !== undefined) flight.umrahGroupId = body.umrahGroupId || null;
  if (body.hajjSeasonId !== undefined) flight.hajjSeasonId = body.hajjSeasonId || null;
  flight.status = status;
  flight.updatedBy = session.id as never;

  if (changedFields.length) {
    flight.history.push({
      action: "Flight updated",
      summary: `Updated ${changedFields.join(", ")}`,
      ...actor,
    } as never);
  }
  if (scheduleChanged || identityChanged) {
    flight.history.push({
      action: "Schedule changed",
      summary: `${oldDeparture || "—"} → ${newDeparture || "—"}; ${paxCount} assigned passenger(s) affected`,
      ...actor,
      meta: { oldDeparture, newDeparture, oldArrival, newArrival, affectedPassengers: paxCount },
    } as never);
  }
  if (statusChanged) {
    flight.history.push({
      action: "Status updated",
      summary: `Status changed: ${prevStatus} → ${status}`,
      ...actor,
      meta: { from: prevStatus, to: status },
    } as never);
  }

  await flight.save();
  try {
    const { reconcileFlightReminderJobs } = await import("@/lib/travel/sms");
    await reconcileFlightReminderJobs();
  } catch {
    /* reminder reconciliation must never block flight editing */
  }

  const metrics = await attachFlightMetrics([flight.toObject() as unknown as Record<string, unknown>]);
  const m = metrics.get(String(flight._id));
  const summary: Record<string, unknown> = m ? { ...(m as unknown as Record<string, unknown>) } : {};
  delete summary.pax;
  return NextResponse.json({ data: { ...flight.toObject(), ...summary } });
}
