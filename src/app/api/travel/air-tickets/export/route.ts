import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireAirTicketAccess } from "@/lib/travel/air-ticket-auth";
import { queryAirTicketRegistry } from "@/lib/travel/air-ticket-queries";
import { buildCsvDocument } from "@/lib/travel/operations-queries";

export async function GET(req: NextRequest) {
  const { error } = await requireAirTicketAccess("export");
  if (error) return error;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const payload = await queryAirTicketRegistry({
    q: sp.get("q") || undefined,
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
    airline: sp.get("airline") || undefined,
    vendorId: sp.get("vendorId") || undefined,
    agentId: sp.get("agentId") || undefined,
    status: sp.get("status") || undefined,
    unsettledDueOnly: sp.get("unsettledDueOnly") === "1" || sp.get("unsettledDueOnly") === "true",
    sortBy: sp.get("sortBy") || "flightDate",
    sortDir: sp.get("sortDir") === "desc" ? "desc" : "asc",
    all: true,
  });

  const csv = buildCsvDocument(
    [
      "Ticket Code",
      "Passenger Name",
      "Passport No",
      "Contact",
      "Nationality",
      "Route",
      "Trip Type",
      "Airline",
      "Flight No",
      "Travel Class",
      "Flight Date",
      "Departure Time",
      "PNR",
      "Ticket Number",
      "Vendor",
      "Sub-Agent",
      "Sale Price (BDT)",
      "Service Charge (BDT)",
      "Additional Charges (BDT)",
      "Discount (BDT)",
      "Customer Total (BDT)",
      "Customer Paid (BDT)",
      "Customer Due (BDT)",
      "Vendor Purchase (BDT)",
      "Vendor Paid (BDT)",
      "Vendor Due (BDT)",
      "Gross Profit (BDT)",
      "Status",
    ],
    payload.rows.map((r) => [
      r.ticketCode,
      r.passengerName,
      r.passportNumber,
      r.contactNumber,
      r.nationality,
      r.route,
      r.tripType,
      r.airline,
      r.flightNumber,
      r.travelClass,
      r.flightDate ? r.flightDate.slice(0, 10) : "",
      r.departureTime,
      r.pnr,
      r.ticketNumber,
      r.vendorName,
      r.agentName,
      r.salePrice,
      r.serviceCharge,
      r.additionalCharges,
      r.discount,
      r.customerTotalAmount,
      r.customerPaidAmount,
      r.customerDueAmount,
      r.vendorTotalPayable,
      r.vendorPaidAmount,
      r.vendorDueAmount,
      r.grossProfit,
      r.status,
    ]),
  );

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="shukran-air-tickets-manifest.csv"',
    },
  });
}
