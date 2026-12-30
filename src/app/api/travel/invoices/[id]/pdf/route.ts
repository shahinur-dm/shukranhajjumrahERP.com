import { NextRequest, NextResponse } from "next/server";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { connectDB } from "@/lib/db";
import { BRAND } from "@/lib/brand";
import { drawHorizontalDualLogosPdf } from "@/lib/pdf-brand";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { TravelInvoice, TravelPayment } from "@/models/travel";

function fmtTk(n: unknown) {
  return `BDT ${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDate(d: unknown) {
  if (!d) return "—";
  const dt = new Date(d as string | Date);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { error } = await requireTravelPermission("travel:invoices.view");
  if (error) return error;
  await connectDB();
  const { id } = await ctx.params;

  const inv = await TravelInvoice.findById(id)
    .populate("passengerId", "fullName passportNumber paxCode mobile address nationality")
    .populate("agentId", "name agentCode agentType phone")
    .lean() as Record<string, unknown> | null;
  if (!inv) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const payments = await TravelPayment.find({ invoiceId: id, isReversed: false })
    .sort({ paymentDate: 1 })
    .lean();

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const m = 14;

  // Header with horizontal dual logos: Shukran Air International | Separa Overseas (RL-2445)
  try {
    await drawHorizontalDualLogosPdf(doc, { x: m, y: 10.5, heightMm: 12.5 });
  } catch {
    /* optional */
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(48, 37, 27);
  doc.text("SHUKRAN AIR INTERNATIONAL", pageW - m, 16, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(140, 99, 24);
  doc.text(BRAND.documentTagline, pageW - m, 22, { align: "right" });

  doc.setDrawColor(201, 149, 54);
  doc.setLineWidth(0.9);
  doc.line(m, 30, pageW - m, 30);

  // Invoice Title & Meta
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(48, 37, 27);
  const approvalBadge =
    inv.approvalStatus && inv.approvalStatus !== "approved"
      ? ` [${String(inv.approvalStatus).replace(/_/g, " ").toUpperCase()}]`
      : "";
  doc.text(`SERVICE INVOICE — ${String(inv.purposeName || "").toUpperCase()}${approvalBadge}`, m, 39);

  const pax = (inv.passengerId || {}) as Record<string, unknown>;
  const agent = (inv.agentId || {}) as Record<string, unknown>;
  const clientLabel =
    inv.clientType === "agent"
      ? `${agent.name || "Agent"} (${agent.agentCode || ""})`
      : inv.clientType === "walk_in"
        ? "Walk-in Client"
        : "Direct Client";

  autoTable(doc, {
    startY: 43,
    margin: { left: m, right: m },
    theme: "grid",
    styles: { fontSize: 9, cellPadding: 2.5, textColor: [48, 37, 27], lineColor: [233, 225, 213] },
    headStyles: { fillColor: [245, 239, 229], textColor: [48, 37, 27], fontStyle: "bold" },
    body: [
      ["Invoice No", String(inv.invoiceNo || ""), "Invoice Date", fmtDate(inv.invoiceDate)],
      ["Passenger", `${pax.fullName || ""} (${pax.paxCode || ""})`, "Passport No", String(pax.passportNumber || "")],
      ["Mobile", String(pax.mobile || "—"), "Due Date", fmtDate(inv.dueDate)],
      ["Client / Agent", clientLabel, "Payment Status", String(inv.paymentStatus || "").toUpperCase()],
    ],
    columnStyles: {
      0: { fontStyle: "bold", fillColor: [245, 239, 229], cellWidth: 32 },
      2: { fontStyle: "bold", fillColor: [245, 239, 229], cellWidth: 32 },
    },
  });

  // Service Line Items (Client-facing only: zero vendor cost, profit, or commission)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let y = Number((doc as any).lastAutoTable?.finalY || 80) + 6;
  const serviceItems = Array.isArray(inv.serviceItems)
    ? (inv.serviceItems as Array<Record<string, unknown>>).filter(
        (item) => Number(item.clientPrice || 0) > 0 || String(item.serviceName || "").trim(),
      )
    : [];
  if (serviceItems.length) {
    autoTable(doc, {
      startY: y,
      margin: { left: m, right: m },
      head: [["#", "Service", "Description / Stage", "Net Price"]],
      body: serviceItems.map((item, idx) => [
        String(idx + 1),
        String(item.serviceName || item.serviceType || "Service"),
        String(item.description || item.serviceType || "—"),
        fmtTk(Math.max(0, Number(item.clientPrice || 0) - Number(item.discount || 0) + Number(item.tax || 0))),
      ]),
      theme: "grid",
      styles: { fontSize: 9, cellPadding: 2.4, textColor: [48, 37, 27], lineColor: [233, 225, 213] },
      headStyles: { fillColor: [48, 37, 27], textColor: [245, 239, 229], fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 10 }, 3: { halign: "right", fontStyle: "bold" } },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = Number((doc as any).lastAutoTable?.finalY || y) + 6;
  }

  // Service Details (never expose internal vendor/cost/profit/commission fields)
  const details = (inv.serviceDetails || {}) as Record<string, unknown>;
  const detailRows = Object.entries(details)
    .filter(([k, v]) => {
      if (v == null || v === "") return false;
      if (inv.purposeCode === "umrah" && (k === "country" || k === "visaCountry")) return false;
      const lower = k.toLowerCase();
      if (lower.includes("vendor") || lower.includes("profit") || lower.includes("commission") || lower.includes("cost")) {
        return false;
      }
      return true;
    })
    .map(([k, v]) => [k.replace(/([A-Z])/g, " $1").replace(/_/g, " ").toUpperCase(), String(v)]);

  if (detailRows.length) {
    autoTable(doc, {
      startY: y,
      margin: { left: m, right: m },
      head: [["Service Field", "Details"]],
      body: detailRows,
      theme: "grid",
      styles: { fontSize: 9, cellPadding: 2.4, textColor: [48, 37, 27], lineColor: [233, 225, 213] },
      headStyles: { fillColor: [48, 37, 27], textColor: [245, 239, 229], fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 55, fontStyle: "bold" } },
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    y = Number((doc as any).lastAutoTable?.finalY || y) + 6;
  }

  // Financial Summary
  autoTable(doc, {
    startY: y,
    margin: { left: m, right: m },
    head: [["Description", "Amount"]],
    body: [
      ["Subtotal", fmtTk(inv.subtotal)],
      ["Discount", fmtTk(inv.discount)],
      ["Tax", fmtTk(inv.tax)],
      ["Total Amount", fmtTk(inv.totalAmount)],
      ["Paid Amount", fmtTk(inv.paidAmount)],
      ["Outstanding Balance", fmtTk(inv.outstandingAmount)],
    ],
    theme: "grid",
    styles: { fontSize: 9.5, cellPadding: 2.5, textColor: [48, 37, 27], lineColor: [233, 225, 213] },
    headStyles: { fillColor: [233, 225, 213], textColor: [48, 37, 27], fontStyle: "bold" },
    columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  y = Number((doc as any).lastAutoTable?.finalY || y) + 6;

  if (payments.length) {
    autoTable(doc, {
      startY: y,
      margin: { left: m, right: m },
      head: [["Receipt No", "Date", "Method", "Reference / Bank", "Amount"]],
      body: payments.map((p) => [
        String(p.receiptNo || ""),
        fmtDate(p.paymentDate),
        String(p.method || "").toUpperCase(),
        [p.bankName, p.transactionRef].filter(Boolean).join(" / ") || "—",
        fmtTk(p.amount),
      ]),
      theme: "grid",
      styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [48, 37, 27], lineColor: [233, 225, 213] },
      headStyles: { fillColor: [245, 239, 229], textColor: [48, 37, 27], fontStyle: "bold" },
      columnStyles: { 4: { halign: "right" } },
    });
  }

  // Footer & Signature
  const pageH = doc.internal.pageSize.getHeight();
  doc.setFontSize(9);
  doc.setTextColor(48, 37, 27);
  doc.line(m, pageH - 26, m + 55, pageH - 26);
  doc.text("Customer / Agent Signature", m, pageH - 21);
  doc.line(pageW - m - 55, pageH - 26, pageW - m, pageH - 26);
  doc.text("Authorized Signature", pageW - m, pageH - 21, { align: "right" });

  doc.setFillColor(245, 239, 229);
  doc.rect(0, pageH - 12, pageW, 12, "F");
  doc.setFontSize(8);
  doc.setTextColor(117, 99, 79);
  doc.text("Shukran Air International — Official Computer Generated A4 Invoice", pageW / 2, pageH - 5, {
    align: "center",
  });

  const pdfBytes = doc.output("arraybuffer");
  return new NextResponse(pdfBytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${inv.invoiceNo || "invoice"}.pdf"`,
    },
  });
}
