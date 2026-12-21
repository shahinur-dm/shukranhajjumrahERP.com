import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Sale } from "@/models";
import { PassengerTask, SalesTravelLink, TravelInvoice, WorkPurpose } from "@/models/travel";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { createTravelInvoiceAtomic } from "@/lib/travel/invoice-service";
import { validatePurposeDetails, type PurposeFieldDef } from "@/lib/travel/purpose-schema";
import { acquireOperationLock, releaseOperationLock } from "@/lib/travel/operation-locks";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { getTravelAccountingConfig } from "@/lib/travel/accounting";
import { roundMoney } from "@/lib/travel/money";

type Ctx = { params: Promise<{ saleId: string }> };

const PURPOSE_TASK_MAP: Record<string, string> = {
  air_ticket: "ticket",
  medical: "medical",
  ttc: "ttc",
  finger: "finger",
  clearance: "clearance",
};

/**
 * Accounting-side, read-only adapter for a confirmed Sales order.
 * It never mutates Sales & CRM documents. A separate SalesTravelLink stores the
 * accounting link; refunds, receipts and credit notes remain wholly in travel accounting.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:invoices.create");
  if (error || !session) return error!;
  await connectDB();
  const { saleId } = await ctx.params;
  const body = await req.json().catch(() => ({}));

  const lock = await acquireOperationLock(`sales-travel-link:${saleId}`, { waitMs: 5000, ttlMs: 60000 });
  if (!lock) return NextResponse.json({ error: "link_in_progress", message: "Another Sales link request is being processed. Retry shortly." }, { status: 409 });

  try {
    const sale = await Sale.findById(saleId).lean() as Record<string, unknown> | null;
    if (!sale) return NextResponse.json({ error: "sale_not_found" }, { status: 404 });
    if (String(sale.status || "") !== "final") {
      return NextResponse.json({ error: "sale_not_confirmed", message: "Confirm the Sales order before linking a travel invoice." }, { status: 400 });
    }

    const existingLink = await SalesTravelLink.findOne({ saleId }).lean();
    const existingInvoice = existingLink
      ? await TravelInvoice.findById(existingLink.travelInvoiceId).lean()
      : null;
    if (existingLink && existingInvoice) {
      const existingTask = existingLink.serviceTaskId ? await PassengerTask.findById(existingLink.serviceTaskId).lean() : null;
      return NextResponse.json({
        data: { sale, invoice: existingInvoice, link: existingLink, serviceTask: existingTask, deduplicated: true },
      });
    }
    const fallbackInvoice = await TravelInvoice.findOne({ salesOrderId: saleId }).lean();
    if (existingLink && !existingInvoice) {
      return NextResponse.json({ error: "sales_link_invoice_missing", message: "The Sales link exists but its Travel Invoice was not found. Investigate before relinking." }, { status: 409 });
    }

    const passengerId = String(body.passengerId || "").trim();
    const purposeId = String(body.purposeId || "").trim();
    if (!passengerId || !purposeId) {
      return NextResponse.json({ error: "passenger_and_purpose_required", message: "Select a passenger and travel service purpose." }, { status: 400 });
    }
    const purpose = await WorkPurpose.findById(purposeId).lean() as {
      _id: unknown;
      code: string;
      name: string;
      isActive?: boolean;
      formFields?: PurposeFieldDef[];
    } | null;
    if (!purpose) return NextResponse.json({ error: "purpose_not_found" }, { status: 404 });
    if (purpose.isActive === false) return NextResponse.json({ error: "purpose_inactive" }, { status: 400 });
    const detailsInput = (body.serviceDetails || {}) as Record<string, unknown>;
    const fieldErrors = validatePurposeDetails(
      (purpose.formFields || []) as PurposeFieldDef[],
      detailsInput,
      String(purpose.code || ""),
    );
    if (fieldErrors.length) {
      return NextResponse.json(
        { error: "purpose_field_validation", message: fieldErrors.map((e) => e.message).join(" "), fieldErrors },
        { status: 400 },
      );
    }

    const clientType = body.clientType === "agent" ? "agent" : body.clientType === "walk_in" ? "walk_in" : "direct";
    const agentId = clientType === "agent" ? String(body.agentId || "").trim() : undefined;
    if (clientType === "agent" && !agentId) {
      return NextResponse.json({ error: "agent_required" }, { status: 400 });
    }

    const taskType = PURPOSE_TASK_MAP[String(purpose.code || "")];
    if (taskType) {
      const task = await PassengerTask.findOne({ passengerId, taskType }).lean() as {
        _id: unknown;
        serviceInvoiceId?: unknown;
        ticketInvoiceId?: unknown;
      } | null;
      const linkedInvoiceId = task?.serviceInvoiceId || task?.ticketInvoiceId;
      if (task && linkedInvoiceId && String(linkedInvoiceId) !== String(fallbackInvoice?._id || "")) {
        return NextResponse.json(
          { error: "service_task_already_linked", message: `${taskType} service record for this passenger is already linked to another invoice.`, taskId: task._id },
          { status: 409 },
        );
      }
    }

    const salePaid = roundMoney(Number(sale.paidAmount || 0));
    const rawPayments = Array.isArray(sale.payments) ? sale.payments as Array<Record<string, unknown>> : [];
    const salePaymentLines = rawPayments
      .map((payment, index) => ({
        salePaymentIndex: index,
        method: String(payment.method || "cash"),
        amount: roundMoney(Number(payment.amount || 0)),
        paidAt: payment.paidAt ? new Date(String(payment.paidAt)) : undefined,
        reference: String(payment.reference || ""),
        note: String(payment.note || ""),
      }))
      .filter((payment) => payment.method !== "credit" && payment.amount > 0);
    const recordedPaymentTotal = roundMoney(salePaymentLines.reduce((sum, line) => sum + line.amount, 0));

    let carriedPayments: Array<Record<string, unknown>> = [];
    let approvalReference = "";
    let paymentTreatment: "none" | "carried_forward" = "none";
    if (salePaid > 0.005) {
      if (Math.abs(recordedPaymentTotal - salePaid) > 0.01) {
        return NextResponse.json(
          { error: "sale_payment_total_mismatch", message: `Sales paid amount is ${salePaid}, but non-credit payment lines total ${recordedPaymentTotal}. Resolve the historical payment records before linking.` },
          { status: 400 },
        );
      }
      approvalReference = String(body.historicalPaymentApprovalReference || "").trim();
      if (body.historicalPaymentApproved !== true || !approvalReference) {
        return NextResponse.json(
          {
            error: "historical_payment_approval_required",
            message: "This order already has recorded Sales payments. Linking requires explicit approval (historicalPaymentApproved=true) and a reference. Existing payments will be carried forward through the clearing account with NO new Cash/Bank receipt.",
          },
          { status: 400 },
        );
      }
      const config = await getTravelAccountingConfig();
      if (!config?.accounts?.salesPaymentClearing) {
        return NextResponse.json(
          { error: "sales_payment_clearing_mapping_required", message: "Map the Sales payment clearing account in Travel accounting before carrying historical Sales payments." },
          { status: 503 },
        );
      }
      carriedPayments = salePaymentLines;
      paymentTreatment = "carried_forward";
    }

    const items = Array.isArray(sale.items) ? (sale.items as Array<Record<string, unknown>>).map((item) => ({
      name: String(item.name || ""),
      sku: String(item.sku || ""),
      description: String(item.description || ""),
      unit: String(item.unit || ""),
      qty: Number(item.qty || 0),
      unitPrice: Number(item.unitPrice || 0),
      discount: Number(item.discount || 0),
      taxPercent: Number(item.taxPercent || 0),
      lineTotal: Number(item.lineTotal || 0),
    })) : [];
    const subtotal = roundMoney(Number(sale.grandTotal || 0) + Number(sale.discount || 0) - Number(sale.tax || 0));
    const serviceDetails = {
      ...detailsInput,
      salesOrderId: String(sale._id),
      salesInvoiceNo: sale.invoiceNo || "",
      salesOrderNo: sale.salesOrderNo || "",
      salesReferenceNo: sale.referenceNo || "",
      salesCustomerName: sale.customerName || "",
      salesCustomerId: sale.customerId ? String(sale.customerId) : "",
      salesItems: items,
    };

    const created = await createTravelInvoiceAtomic({
      purposeId,
      passengerId,
      clientType,
      agentId,
      umrahGroupId: body.umrahGroupId ? String(body.umrahGroupId) : undefined,
      hajjRegistrationId: body.hajjRegistrationId ? String(body.hajjRegistrationId) : undefined,
      salesOrderId: String(sale._id),
      salesReferenceNo: String(sale.invoiceNo || sale.salesOrderNo || sale.referenceNo || sale._id),
      serviceDetails,
      subtotal,
      discount: Number(sale.discount || 0),
      tax: Number(sale.tax || 0),
      invoiceDate: sale.saleDate ? new Date(String(sale.saleDate)).toISOString() : undefined,
      notes: `Accounting-side link to confirmed Sales invoice ${sale.invoiceNo || sale.salesOrderNo || sale.referenceNo || sale._id}`,
      idempotencyKey: `sale-travel-invoice:${String(sale._id)}`,
      initialPayment: undefined,
      carriedSalesPayments: carriedPayments.map((line) => ({
        method: String(line.method || "cash"),
        amount: Number(line.amount || 0),
        paidAt: line.paidAt instanceof Date ? line.paidAt.toISOString() : undefined,
        reference: String(line.reference || ""),
        note: String(line.note || ""),
        salePaymentIndex: Number(line.salePaymentIndex || 0),
      })),
      historicalPaymentApprovalReference: approvalReference || undefined,
      actorId: session.id,
      actorName: session.name,
    });
    const invoice = created.invoice as { _id: unknown; purposeCode?: string; invoiceNo?: string; passengerId?: unknown };

    let serviceTask: Record<string, unknown> | null = null;
    if (taskType) {
      const linkFields: Record<string, unknown> = { serviceInvoiceId: invoice._id };
      if (taskType === "ticket") linkFields.ticketInvoiceId = invoice._id;
      const updatedTask = await PassengerTask.findOneAndUpdate(
        { passengerId, taskType },
        {
          $set: linkFields,
          $setOnInsert: {
            passengerId,
            taskType,
            status: "pending",
            notes: `Created from confirmed Sales order ${sale.invoiceNo || sale.salesOrderNo || sale._id}`,
            createdBy: session.id,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
      serviceTask = updatedTask as Record<string, unknown> | null;
    }

    const linkPayload = {
      saleId: sale._id,
      saleInvoiceNo: sale.invoiceNo || "",
      saleOrderNo: sale.salesOrderNo || "",
      saleReferenceNo: sale.referenceNo || "",
      saleCustomerName: sale.customerName || "",
      saleTotalAmount: Number(sale.grandTotal || 0),
      salePaidAmount: salePaid,
      travelInvoiceId: invoice._id,
      passengerId,
      agentId: agentId || null,
      purposeId,
      clientType,
      serviceTaskId: serviceTask ? (serviceTask as { _id?: unknown })._id : null,
      paymentTreatment,
      carriedPayments: carriedPayments.map((line) => ({
        salePaymentIndex: line.salePaymentIndex,
        method: line.method,
        amount: line.amount,
        paidAt: line.paidAt,
        reference: line.reference,
        note: line.note,
        treatment: "carried_forward",
      })),
      historicalPaymentApprovalReference: approvalReference,
      linkedBy: session.id,
      linkedAt: new Date(),
      sourceSnapshot: {
        saleStatus: sale.status,
        saleDate: sale.saleDate,
        grandTotal: sale.grandTotal,
        paidAmount: sale.paidAmount,
        dueAmount: sale.dueAmount,
        paymentCount: rawPayments.length,
        items,
      },
    };
    let link;
    try {
      const linkResult = await SalesTravelLink.findOneAndUpdate(
        { saleId: sale._id },
        { $set: linkPayload },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
      link = linkResult;
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        link = await SalesTravelLink.findOne({ saleId }).lean();
        if (link) {
          const racerInvoice = await TravelInvoice.findById(link.travelInvoiceId).lean();
          return NextResponse.json({ data: { sale, invoice: racerInvoice, link, deduplicated: true } });
        }
      }
      throw err;
    }

    await recordTravelAudit({
      module: "sales_bridge",
      entityType: "SalesTravelLink",
      entityId: String(link?._id || sale._id),
      action: "link_confirmed_sales_order",
      summary: `Linked confirmed Sales order ${sale.invoiceNo || sale.salesOrderNo || sale._id} to Travel invoice ${invoice.invoiceNo || String(invoice._id)}${taskType ? ` and ${taskType} service record` : ""}`,
      meta: {
        saleId: String(sale._id),
        saleInvoiceNo: sale.invoiceNo || "",
        travelInvoiceId: String(invoice._id),
        travelInvoiceNo: invoice.invoiceNo || "",
        passengerId,
        purposeId,
        purposeCode: purpose.code,
        taskType: taskType || null,
        serviceTaskId: serviceTask ? String((serviceTask as { _id?: unknown })._id || "") : null,
        paymentTreatment,
        approvalReference,
        carriedPaymentCount: carriedPayments.length,
      },
      actorId: session.id,
      actorName: session.name,
    });

    return NextResponse.json(
      {
        data: {
          sale,
          invoice: await TravelInvoice.findById(invoice._id).lean(),
          link,
          serviceTask,
          deduplicated: Boolean(created.deduplicated),
        },
      },
      { status: 201 },
    );
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "error" }, { status: 400 });
  } finally {
    await releaseOperationLock(lock);
  }
}
