import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { buildCsvDocument, queryPendingWork } from "@/lib/travel/operations-queries";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:passengers.view");
  if (error || !session) return error!;
  await connectDB();

  const { searchParams } = new URL(req.url);
  const exportMode = searchParams.get("export");

  const result = await queryPendingWork({
    q: searchParams.get("q") || undefined,
    taskType: searchParams.get("taskType") || "all",
    status: searchParams.get("status") || "all_open",
    clientType: searchParams.get("clientType") || "all",
    agentId: searchParams.get("agentId") || "all",
    assignedStaff: searchParams.get("assignedStaff") || "all",
    country: searchParams.get("country") || "all",
    expiryStatus: searchParams.get("expiryStatus") || "all",
    sortBy: searchParams.get("sortBy") || "updatedAt",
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
        "Client / Agent",
        "Task Type",
        "Status",
        "Overdue",
        "Assigned Staff",
        "Due Date",
        "Mobile",
        "Notes",
      ],
      result.rows.map((r) => [
        r.paxCode,
        r.fullName,
        r.passportNumber,
        r.passportExpiryDate ? new Date(r.passportExpiryDate).toISOString().slice(0, 10) : "",
        r.destinationCountry,
        r.agentName,
        r.taskLabel,
        r.status,
        r.isOverdue ? "Yes" : "No",
        r.assignedStaffName || "Unassigned",
        r.dueDate ? new Date(r.dueDate).toISOString().slice(0, 10) : "",
        r.mobile,
        r.notes,
      ]),
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="shukran-pending-work.csv"',
      },
    });
  }

  return NextResponse.json({
    ...result,
    canEditTasks: hasTravelPermission(session.role, "travel:passengers.edit"),
  });
}
