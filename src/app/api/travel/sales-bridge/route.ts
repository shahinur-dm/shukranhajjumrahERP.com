import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Sale } from "@/models";
import { PassengerTask, SalesTravelLink, TravelInvoice } from "@/models/travel";
import { hasTravelPermission, requireTravelPermission } from "@/lib/travel/rbac";
import { calcDueAmount } from "@/lib/sale-finance";
import { roundMoney } from "@/lib/travel/money";

/**
 * Accounting-side, read-only list of Sales orders for the Sales -> Travel bridge.
 * This GET never writes to Sales, SalesTravelLink or TravelInvoice. The separate
 * POST /api/travel/sales-bridge/[saleId] route is the only place a link/invoice
 * is created.
 */

const SALE_STATUSES = new Set(["draft", "proposal", "quotation", "final", "suspended", "returned", "voided"]);
const PAYMENT_STATES = new Set(["unpaid", "partial", "paid"]);
const LINK_STATES = new Set(["linked", "unlinked", "missing_invoice"]);
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 200;
const MONEY_EPSILON = 0.005;

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function safeIso(value: unknown): string | null {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Same balance semantics as Sales: Total - Paid, never negative, rounded to cents. */
function paymentStateOf(grandTotal: number, paidAmount: number): "unpaid" | "partial" | "paid" {
  const due = calcDueAmount(grandTotal, paidAmount);
  if (due <= MONEY_EPSILON) return "paid";
  if (paidAmount <= MONEY_EPSILON) return "unpaid";
  return "partial";
}

/**
 * Aggregation-expression equivalent of calcDueAmount so payment-state filters
 * operate on the same computed balance that is returned to the client.
 */
const DUE_EXPR = {
  $cond: [
    {
      $gt: [
        { $round: [{ $subtract: [{ $ifNull: ["$grandTotal", 0] }, { $ifNull: ["$paidAmount", 0] }] }, 2] },
        0,
      ],
    },
    { $round: [{ $subtract: [{ $ifNull: ["$grandTotal", 0] }, { $ifNull: ["$paidAmount", 0] }] }, 2] },
    0,
  ],
};

function paymentFilter(paymentState: string): Record<string, unknown> | null {
  if (paymentState === "paid") {
    return { $expr: { $lte: [DUE_EXPR, MONEY_EPSILON] } };
  }
  if (paymentState === "unpaid") {
    return {
      $expr: {
        $and: [
          { $lte: [{ $ifNull: ["$paidAmount", 0] }, MONEY_EPSILON] },
          { $gt: [DUE_EXPR, MONEY_EPSILON] },
        ],
      },
    };
  }
  if (paymentState === "partial") {
    return {
      $expr: {
        $and: [
          { $gt: [{ $ifNull: ["$paidAmount", 0] }, MONEY_EPSILON] },
          { $gt: [DUE_EXPR, MONEY_EPSILON] },
        ],
      },
    };
  }
  return null;
}

/**
 * A Sales order is:
 *  - linked: a SalesTravelLink exists and its TravelInvoice exists
 *  - missing_invoice: a SalesTravelLink exists but its TravelInvoice is gone
 *  - unlinked: no SalesTravelLink exists
 */
async function linkStateFilter(linkState: string): Promise<Record<string, unknown> | null> {
  if (linkState === "unlinked") {
    const linkedSaleIds = await SalesTravelLink.distinct("saleId");
    return { _id: { $nin: linkedSaleIds } };
  }
  if (linkState === "linked" || linkState === "missing_invoice") {
    const rows = await SalesTravelLink.aggregate([
      {
        $lookup: {
          from: TravelInvoice.collection.name,
          localField: "travelInvoiceId",
          foreignField: "_id",
          as: "linkedInvoice",
        },
      },
      {
        $match:
          linkState === "linked"
            ? { "linkedInvoice.0": { $exists: true } }
            : { "linkedInvoice.0": { $exists: false } },
      },
      { $project: { _id: 0, saleId: 1 } },
    ]);
    const saleIds = rows.map((row) => row.saleId).filter(Boolean);
    return { _id: { $in: saleIds } };
  }
  return null;
}

export async function GET(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.view");
  if (error || !session) return error!;

  try {
    await connectDB();

    const sp = req.nextUrl.searchParams;
    const q = (sp.get("q") || "").trim().slice(0, 120);
    const requestedStatus = (sp.get("status") || "final").trim().toLowerCase();
    const status = requestedStatus === "all" || SALE_STATUSES.has(requestedStatus) ? requestedStatus : "final";
    const requestedPaymentState = (sp.get("paymentState") || "").trim().toLowerCase();
    const paymentState = PAYMENT_STATES.has(requestedPaymentState) ? requestedPaymentState : "";
    const requestedLinkState = (sp.get("linkState") || "").trim().toLowerCase();
    const linkState = LINK_STATES.has(requestedLinkState) ? requestedLinkState : "";

    const rawPage = Number(sp.get("page") || 1);
    const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
    const rawLimit = Number(sp.get("limit") || DEFAULT_LIMIT);
    const limit = Number.isFinite(rawLimit)
      ? Math.min(MAX_LIMIT, Math.max(1, Math.floor(rawLimit)))
      : DEFAULT_LIMIT;

    const qFilter = q
      ? {
          $or: [
            { invoiceNo: { $regex: escapeRegex(q), $options: "i" } },
            { salesOrderNo: { $regex: escapeRegex(q), $options: "i" } },
            { referenceNo: { $regex: escapeRegex(q), $options: "i" } },
            { customerName: { $regex: escapeRegex(q), $options: "i" } },
          ],
        }
      : {};

    // Lists default to confirmed (final) orders, the only status the link POST accepts.
    // status=all or a specific Sales status is available for read-only context.
    const statusFilter = status === "all" ? {} : { status };
    const baseFilter: Record<string, unknown> = { ...statusFilter, ...qFilter };

    // Dashboard counts always describe confirmed (final) Sales orders matching q.
    const summaryFilter: Record<string, unknown> = { status: "final", ...qFilter };
    const summaryPipeline = [
      { $match: summaryFilter },
      {
        $lookup: {
          from: SalesTravelLink.collection.name,
          localField: "_id",
          foreignField: "saleId",
          as: "salesLinks",
        },
      },
      {
        $lookup: {
          from: TravelInvoice.collection.name,
          localField: "salesLinks.travelInvoiceId",
          foreignField: "_id",
          as: "linkedInvoices",
        },
      },
      {
        $project: {
          due: DUE_EXPR,
          paid: { $ifNull: ["$paidAmount", 0] },
          linkCount: { $size: "$salesLinks" },
          invoiceCount: { $size: "$linkedInvoices" },
        },
      },
      {
        $group: {
          _id: null,
          confirmed: { $sum: 1 },
          unpaid: {
            $sum: {
              $cond: [
                { $and: [{ $lte: ["$paid", MONEY_EPSILON] }, { $gt: ["$due", MONEY_EPSILON] }] },
                1,
                0,
              ],
            },
          },
          partial: {
            $sum: {
              $cond: [
                { $and: [{ $gt: ["$paid", MONEY_EPSILON] }, { $gt: ["$due", MONEY_EPSILON] }] },
                1,
                0,
              ],
            },
          },
          paid: {
            $sum: {
              $cond: [{ $lte: ["$due", MONEY_EPSILON] }, 1, 0],
            },
          },
          linked: {
            $sum: {
              $cond: [
                { $and: [{ $gt: ["$linkCount", 0] }, { $gt: ["$invoiceCount", 0] }] },
                1,
                0,
              ],
            },
          },
          unlinked: {
            $sum: {
              $cond: [{ $eq: ["$linkCount", 0] }, 1, 0],
            },
          },
          missingInvoice: {
            $sum: {
              $cond: [
                { $and: [{ $gt: ["$linkCount", 0] }, { $eq: ["$invoiceCount", 0] }] },
                1,
                0,
              ],
            },
          },
        },
      },
    ];

    const [summaryRows, requestedLinkFilter] = await Promise.all([
      Sale.aggregate(summaryPipeline),
      linkStateFilter(linkState),
    ]);

    const agg = (summaryRows[0] || {}) as Record<string, unknown>;
    const summary = {
      confirmed: Number(agg.confirmed || 0),
      unpaid: Number(agg.unpaid || 0),
      partial: Number(agg.partial || 0),
      paid: Number(agg.paid || 0),
      linked: Number(agg.linked || 0),
      unlinked: Number(agg.unlinked || 0),
      missingInvoice: Number(agg.missingInvoice || 0),
    };

    const listFilter: Record<string, unknown> = { ...baseFilter };
    const paymentMatch = paymentFilter(paymentState);
    if (paymentMatch) Object.assign(listFilter, paymentMatch);
    if (requestedLinkFilter) Object.assign(listFilter, requestedLinkFilter);

    const [total, salesRaw] = await Promise.all([
      Sale.countDocuments(listFilter),
      Sale.find(listFilter)
        // Deliberately exclude items, contact details, notes, audit/user fields and all other
        // unrelated Sales data. payments is read only to derive paymentCount and is not returned.
        .select("invoiceNo salesOrderNo referenceNo customerName status grandTotal paidAmount dueAmount saleDate payments")
        .sort({ saleDate: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    const sales = salesRaw as Array<Record<string, unknown>>;

    const saleIds = sales.map((sale) => sale._id).filter(Boolean);
    const linksRaw = saleIds.length
      ? await SalesTravelLink.find({ saleId: { $in: saleIds } })
          .select(
            "saleId travelInvoiceId passengerId agentId purposeId clientType paymentTreatment carriedPayments historicalPaymentApprovalReference linkedAt serviceTaskId",
          )
          .lean()
      : [];
    const links = linksRaw as Array<Record<string, unknown>>;

    const invoiceIds = links.map((link) => link.travelInvoiceId).filter(Boolean);
    const invoicesRaw = invoiceIds.length
      ? await TravelInvoice.find({ _id: { $in: invoiceIds } })
          .select("invoiceNo totalAmount paidAmount outstandingAmount paymentStatus isVoided invoiceDate")
          .lean()
      : [];
    const invoices = invoicesRaw as Array<Record<string, unknown>>;

    const taskIds = links.map((link) => link.serviceTaskId).filter(Boolean);
    const tasksRaw = taskIds.length
      ? await PassengerTask.find({ _id: { $in: taskIds } })
          .select("taskType status")
          .lean()
      : [];
    const tasks = tasksRaw as Array<Record<string, unknown>>;

    const linkBySale = new Map<string, Record<string, unknown>>();
    for (const link of links) {
      if (link.saleId) linkBySale.set(String(link.saleId), link);
    }
    const invoiceById = new Map<string, Record<string, unknown>>();
    for (const invoice of invoices) {
      if (invoice._id) invoiceById.set(String(invoice._id), invoice);
    }
    const taskById = new Map<string, Record<string, unknown>>();
    for (const task of tasks) {
      if (task._id) taskById.set(String(task._id), task);
    }

    const data = sales.map((sale) => {
      const grandTotal = roundMoney(Number(sale.grandTotal || 0));
      const paidAmount = roundMoney(Number(sale.paidAmount || 0));
      const dueAmount = calcDueAmount(grandTotal, paidAmount);
      const saleStatus = String(sale.status || "");
      const paymentCount = Array.isArray(sale.payments) ? sale.payments.length : 0;

      const link = linkBySale.get(String(sale._id)) || null;
      const invoice = link?.travelInvoiceId ? invoiceById.get(String(link.travelInvoiceId)) || null : null;
      const serviceTask = link?.serviceTaskId ? taskById.get(String(link.serviceTaskId)) || null : null;
      const linkStateValue = !link ? "unlinked" : invoice ? "linked" : "missing_invoice";
      const paymentTreatment = link ? String(link.paymentTreatment || "none") : "none";
      const approvalReference = link ? String(link.historicalPaymentApprovalReference || "") : "";
      const carriedPayments = link && Array.isArray(link.carriedPayments)
        ? (link.carriedPayments as Array<Record<string, unknown>>)
        : [];
      const carriedPaymentTotal = roundMoney(
        carriedPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0),
      );

      return {
        id: String(sale._id),
        invoiceNo: String(sale.invoiceNo || ""),
        salesOrderNo: String(sale.salesOrderNo || ""),
        referenceNo: String(sale.referenceNo || ""),
        customerName: String(sale.customerName || ""),
        status: saleStatus,
        grandTotal,
        paidAmount,
        dueAmount,
        saleDate: safeIso(sale.saleDate),
        paymentCount,
        paymentState: paymentStateOf(grandTotal, paidAmount),
        linkState: linkStateValue,
        // Only final, not-yet-linked orders can be posted to the link route.
        linkable: saleStatus === "final" && linkStateValue === "unlinked",
        paymentTreatment,
        historicalPaymentApprovalReference: approvalReference,
        link: link
          ? {
              id: String(link._id),
              travelInvoiceId: link.travelInvoiceId ? String(link.travelInvoiceId) : null,
              passengerId: link.passengerId ? String(link.passengerId) : null,
              agentId: link.agentId ? String(link.agentId) : null,
              purposeId: link.purposeId ? String(link.purposeId) : null,
              clientType: String(link.clientType || "direct"),
              paymentTreatment,
              historicalPaymentApprovalReference: approvalReference,
              carriedPaymentCount: carriedPayments.length,
              carriedPaymentTotal,
              linkedAt: safeIso(link.linkedAt),
              serviceTaskId: link.serviceTaskId ? String(link.serviceTaskId) : null,
            }
          : null,
        invoice: invoice
          ? {
              id: String(invoice._id),
              invoiceNo: String(invoice.invoiceNo || ""),
              total: roundMoney(Number(invoice.totalAmount || 0)),
              paid: roundMoney(Number(invoice.paidAmount || 0)),
              outstanding: roundMoney(Number(invoice.outstandingAmount || 0)),
              paymentStatus: String(invoice.paymentStatus || "unpaid"),
              isVoided: Boolean(invoice.isVoided),
              status: invoice.isVoided ? "voided" : String(invoice.paymentStatus || "unpaid"),
              invoiceDate: safeIso(invoice.invoiceDate),
            }
          : null,
        serviceTask: serviceTask
          ? {
              id: String(serviceTask._id),
              taskType: String(serviceTask.taskType || ""),
              status: String(serviceTask.status || "pending"),
            }
          : null,
      };
    });

    return NextResponse.json({
      data,
      summary,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      filters: { q, status, paymentState, linkState },
      capabilities: {
        // The POST route requires travel:invoices.create. finance.manage is informational.
        canLink: hasTravelPermission(session.role, "travel:invoices.create"),
        canManageFinance: hasTravelPermission(session.role, "travel:finance.manage"),
        canViewInvoices: hasTravelPermission(session.role, "travel:invoices.view"),
      },
    });
  } catch (err) {
    console.error("GET /api/travel/sales-bridge", err);
    return NextResponse.json(
      { error: "sales_bridge_list_failed", message: "Unable to load the Sales bridge list." },
      { status: 500 },
    );
  }
}
