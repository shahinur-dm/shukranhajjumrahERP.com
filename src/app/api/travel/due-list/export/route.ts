import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { connectDB } from "@/lib/db";
import { parseDueQuery, buildDueList } from "@/lib/travel/due-list";
import { requireTravelPermission } from "@/lib/travel/rbac";

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

function isoDate(value: unknown): string {
  if (!value) return "";
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:invoices.view");
  if (error) return error;
  await connectDB();

  const sp = req.nextUrl.searchParams;
  const format = sp.get("format") === "xlsx" ? "xlsx" : "csv";
  const report = sp.get("report") || "list";

  const payload = await buildDueList({ ...parseDueQuery(sp), all: true, limit: 200, page: 1 });

  let header: string[] = [];
  let rows: Array<Array<string | number>> = [];

  if (report === "service") {
    header = ["Service Category", "Debtors", "Invoices", "Total Billed", "Total Received", "Outstanding", "Percent of Total"];
    rows = payload.kpis.byCategory.map((c) => [
      c.label,
      c.debtorCount,
      payload.data.filter((r) => r.category === c.key).length,
      payload.data.filter((r) => r.category === c.key).reduce((s, r) => s + r.totalAmount, 0),
      payload.data.filter((r) => r.category === c.key).reduce((s, r) => s + r.paidAmount, 0),
      c.outstanding,
      `${c.percent}%`,
    ]);
    rows.push([
      "TOTAL",
      payload.kpis.totalDebtors,
      payload.kpis.totalInvoices,
      payload.data.reduce((s, r) => s + r.totalAmount, 0),
      payload.data.reduce((s, r) => s + r.paidAmount, 0),
      payload.kpis.totalOutstanding,
      "100%",
    ]);
  } else if (report === "agent") {
    header = ["Debtor Type", "Debtor", "Code", "Debtors", "Invoices", "Total Billed", "Total Received", "Outstanding"];
    rows = (payload.groups.agent || []).map((g) => [
      g.key === "direct" ? "Direct Passengers" : "Agent",
      g.label,
      g.code,
      g.debtorCount,
      g.invoiceCount,
      g.totalBilled,
      g.totalPaid,
      g.outstanding,
    ]);
  } else {
    header = [
      "Invoice No",
      "Service Category",
      "Service",
      "Debtor Type",
      "Debtor",
      "Debtor Code",
      "Agent",
      "Passenger",
      "Passport",
      "PAX Code",
      "Group / Hajj Season",
      "Total Billed",
      "Total Received",
      "Outstanding",
      "Due Date",
      "Days Overdue",
      "Aging",
      "Next Departure",
      "Payment Status",
    ];
    rows = payload.data.map((r) => [
      r.invoiceNo,
      r.categoryLabel,
      r.purposeName,
      r.debtorType === "agent" ? "Agent" : "Direct",
      r.debtorName,
      r.debtorCode,
      r.agentName,
      r.passengerName,
      r.passportNumber,
      r.paxCode,
      r.groupName,
      r.totalAmount,
      r.paidAmount,
      r.outstandingAmount,
      isoDate(r.dueDate),
      r.daysOverdue ?? "",
      r.agingLabel,
      isoDate(r.nextDepartureAt),
      r.paymentStatus,
    ]);
  }

  const stamp = new Date().toISOString().slice(0, 10);

  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    wb.creator = "Shukran Air International ERP";
    const ws = wb.addWorksheet(report === "service" ? "Service Summary" : report === "agent" ? "Agent Summary" : "Due List");
    ws.addRow([`Shukran Air International — Master Due List${report === "service" ? " (Service Summary)" : report === "agent" ? " (Grouped by Agent)" : ""}`]);
    ws.addRow([`As of ${payload.reconciliation.businessDate} · Source: ${payload.reconciliation.source}`]);
    ws.addRow([]);
    ws.addRow(header);
    ws.getRow(4).font = { bold: true };
    for (const row of rows) ws.addRow(row);
    ws.columns.forEach((col, idx) => {
      col.width = idx === 0 ? 26 : idx === header.length - 1 ? 16 : 16;
    });
    const buffer = await wb.xlsx.writeBuffer();
    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="master-due-list-${report}-${stamp}.xlsx"`,
      },
    });
  }

  const csv = "\uFEFF" + [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="master-due-list-${report}-${stamp}.csv"`,
    },
  });
}
