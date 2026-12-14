import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import {
  attachFlightMetrics,
  buildFlightQuery,
  csvCell,
  type FlightListFilters,
} from "@/lib/travel/flights";
import { flightServiceLabel, flightStatusLabel } from "@/lib/travel/flight-constants";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { FlightSegment } from "@/models/travel";

function formatBdt(value: unknown): string {
  return String(Math.round(Number(value || 0) * 100) / 100);
}

function dateIso(value: unknown): string {
  if (!value) return "";
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:passengers.view");
  if (error) return error;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const filters: FlightListFilters = {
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
  const report = sp.get("report") || "flights";

  const query = await buildFlightQuery(filters);
  const flights = (await FlightSegment.find(query)
    .populate("ticketVendorId", "name")
    .populate("airlineVendorId", "name")
    .populate("umrahGroupId", "groupCode groupName")
    .populate("hajjSeasonId", "seasonCode title")
    .sort({ departureAt: filters.sortDir === "asc" ? 1 : -1 })
    .lean()) as Array<Record<string, unknown>>;
  const metrics = await attachFlightMetrics(flights);

  let header: string[] = [];
  const lines: string[][] = [];

  if (report === "outstanding") {
    header = [
      "Flight Reference",
      "Flight Number",
      "Airline",
      "Route",
      "Departure (UTC)",
      "Passenger",
      "PAX Code",
      "Passport Number",
      "Invoice Count",
      "Invoice Total (BDT)",
      "Paid (BDT)",
      "Outstanding (BDT)",
      "Payment Status",
    ];
    for (const f of flights) {
      const m = metrics.get(String(f._id));
      if (!m) continue;
      for (const p of m.pax) {
        if (p.financials.outstanding <= 0) continue;
        lines.push([
          String(f.flightReference || ""),
          String(f.flightNumber || ""),
          String(f.airlineName || ""),
          `${f.departureAirport || ""}-${f.arrivalAirport || ""}`,
          dateIso(f.departureAt),
          p.fullName,
          p.paxCode,
          p.passportNumber,
          String(p.financials.invoiceCount),
          formatBdt(p.financials.invoiceTotal),
          formatBdt(p.financials.paidAmount),
          formatBdt(p.financials.outstanding),
          p.financials.paymentStatus,
        ]);
      }
    }
  } else if (report === "documents") {
    header = [
      "Flight Reference",
      "Flight Number",
      "Airline",
      "Route",
      "Departure (UTC)",
      "Passenger",
      "PAX Code",
      "Passport Number",
      "Missing / Pending",
    ];
    const label: Record<string, string> = {
      passport_expired: "Passport Expired",
      passport_expiring: "Passport Expiring Soon",
      ticket_missing: "Ticket Missing",
      passport_copy_missing: "Passport Copy Missing",
      photo_missing: "Photo Missing",
      processing_pending: "Processing Pending",
      invoice_missing: "No Linked Invoice",
    };
    for (const f of flights) {
      const m = metrics.get(String(f._id));
      if (!m) continue;
      for (const p of m.pax) {
        const issues = p.issues.filter((i) =>
          ["passport_expired", "passport_expiring", "ticket_missing", "passport_copy_missing", "photo_missing"].includes(i),
        );
        if (!issues.length) continue;
        lines.push([
          String(f.flightReference || ""),
          String(f.flightNumber || ""),
          String(f.airlineName || ""),
          `${f.departureAirport || ""}-${f.arrivalAirport || ""}`,
          dateIso(f.departureAt),
          p.fullName,
          p.paxCode,
          p.passportNumber,
          issues.map((i) => label[i] || i).join("; "),
        ]);
      }
    }
  } else {
    header = [
      "Flight Reference",
      "Airline",
      "Flight Number",
      "Route",
      "Departure (UTC)",
      "Arrival (UTC)",
      "Journey Type",
      "Segment",
      "Service Type",
      "Group",
      "Ticket Vendor",
      "Passengers",
      "Adults",
      "Children",
      "Infants",
      "Seats Used",
      "Seat Capacity",
      "Available Seats",
      "Documents Pending",
      "Outstanding (BDT)",
      "Payment Status",
      "Status",
    ];
    for (const f of flights) {
      const m = metrics.get(String(f._id));
      const group = f.umrahGroupId as { groupName?: string } | null;
      const hajj = f.hajjSeasonId as { title?: string } | null;
      const vendor = f.ticketVendorId as { name?: string } | null;
      lines.push([
        String(f.flightReference || ""),
        String(f.airlineName || ""),
        String(f.flightNumber || ""),
        `${f.departureAirport || ""}-${f.arrivalAirport || ""}`,
        dateIso(f.departureAt),
        dateIso(f.arrivalAt),
        String(f.journeyType || ""),
        String(f.segmentType || ""),
        flightServiceLabel(f.serviceType),
        group?.groupName || hajj?.title || "-",
        vendor?.name || "-",
        String(m?.totalPax ?? 0),
        String(m?.adultCount ?? 0),
        String(m?.childCount ?? 0),
        String(m?.infantCount ?? 0),
        String(m?.seatsUsed ?? 0),
        m?.seatCapacity === null || m?.seatCapacity === undefined ? "Not Set" : String(m.seatCapacity),
        m?.availableSeats === null || m?.availableSeats === undefined ? "Not Set" : String(m.availableSeats),
        String(m?.docPendingCount ?? 0),
        formatBdt(m?.outstanding || 0),
        String(m?.paymentStatus || "none"),
        flightStatusLabel(f.status),
      ]);
    }
  }

  const csv =
    "\uFEFF" +
    [header, ...lines]
      .map((row) => row.map((cell) => csvCell(cell)).join(","))
      .join("\r\n");

  const filename =
    report === "outstanding"
      ? "flight-outstanding-payments.csv"
      : report === "documents"
        ? "flight-document-pending.csv"
        : "flight-list.csv";

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
