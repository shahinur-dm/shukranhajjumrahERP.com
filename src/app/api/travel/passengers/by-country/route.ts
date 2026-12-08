import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { buildCsvDocument, queryPassengersByCountry } from "@/lib/travel/operations-queries";
import { requireTravelPermission } from "@/lib/travel/rbac";

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:passengers.view");
  if (error || !session) return error!;
  await connectDB();

  const { searchParams } = new URL(req.url);
  const exportMode = searchParams.get("export");

  const result = await queryPassengersByCountry({
    country: searchParams.get("country") || "all",
    q: searchParams.get("q") || undefined,
    nationality: searchParams.get("nationality") || "all",
    expiryStatus: searchParams.get("expiryStatus") || "all",
    clientType: searchParams.get("clientType") || "all",
    agentId: searchParams.get("agentId") || "all",
    taskStatus: searchParams.get("taskStatus") || "all",
    serviceType: searchParams.get("serviceType") || "all",
    taskStage: searchParams.get("taskStage") || "all",
    sortBy: searchParams.get("sortBy") || "createdAt",
    sortDir: searchParams.get("sortDir") === "asc" ? "asc" : "desc",
    page: Number(searchParams.get("page") || 1),
    limit: Number(searchParams.get("limit") || 25),
    all: exportMode === "csv" || searchParams.get("all") === "true",
  });

  if (exportMode === "csv") {
    const csv = buildCsvDocument(
      [
        "PAX Code",
        "Passenger Name",
        "Passport Number",
        "Passport Expiry",
        "Destination Country",
        "Nationality",
        "Services",
        "Open Pending Tasks",
        "Client / Agent",
        "Mobile",
      ],
      result.rows.map((r) => [
        r.paxCode,
        r.fullName,
        r.passportNumber,
        r.passportExpiryDate ? new Date(r.passportExpiryDate).toISOString().slice(0, 10) : "",
        r.destinations.map((d) => d.countryName).join(" | "),
        r.nationality,
        r.services.join(" | "),
        r.openTaskCount,
        r.agentName,
        r.mobile,
      ]),
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="shukran-passengers-by-country.csv"',
      },
    });
  }

  return NextResponse.json(result);
}
