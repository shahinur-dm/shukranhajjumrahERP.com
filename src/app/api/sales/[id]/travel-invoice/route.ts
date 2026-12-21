import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Sale } from "@/models";
import { PassengerTask, TravelInvoice, WorkPurpose } from "@/models/travel";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { createTravelInvoiceAtomic } from "@/lib/travel/invoice-service";
import { validatePurposeDetails, type PurposeFieldDef } from "@/lib/travel/purpose-schema";
import { acquireOperationLock, releaseOperationLock } from "@/lib/travel/operation-locks";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";

type Ctx = { params: Promise<{ id: string }> };

const PURPOSE_TASK_MAP: Record<string, string> = {
  air_ticket: "ticket",
  medical: "medical",
  ttc: "ttc",
  finger: "finger",
  clearance: "clearance",
};

/**
 * Link a confirmed (final) Sales order to one TravelInvoice and, where the
 * purpose maps to a Passport/Pax processing stage, one PassengerTask.
 * The operation is serialized per order and idempotent: repeated/concurrent
 * confirmation returns the same invoice and service record.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { session, error } = await requireTravelPermission("travel:invoices.create");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));

  const lock = await acquireOperationLock(`sales-travel-link:${id}`, { waitMs: 5000, ttlMs: 60000 });
  if (!lock) return NextResponse.json({ error: "link_in_progress", message: "Another confirmation/link request is in progress. Retry shortly." }, { status: 409 });

  try {
    const sale = await Sale.findById(id);
    if (!sale) return NextResponse.json({ error: "sale_not_found" }, { status: 404 });
    if (sale.status !== "final") {
      return NextResponse.json({ error: "sale_not_confirmed", message: "Confirm the sales order before linking a travel invoice." }, { status: 400 });
    }

    const existingLinkedInvoice = sale.travelInvoiceId ? await TravelInvoice.findById(sale.travelInvoiceId).lean() : null;
    const linkedTaskType = existingLinkedInvoice
      ? PURPOSE_TASK_MAP[String(existingLinkedInvoice.purposeCode || "")]
      : PURPOSE_TASK_MAP[String(body.purposeId || "")];
    const existingTask = linkedTaskType && (existingLinkedInvoice || sale.travelPassengerId)
      ? await PassengerTask.findOne({
          passengerId: existingLinkedInvoice?.passengerId || sale.travelPassengerId,
          taskType: linkedTaskType,
        }).lean()
      : null;

    if (existingLinkedInvoice) {
      return NextResponse.json({
        data: { sale: sale.toObject(), invoice: existingLinkedInvoice, serviceTask: existingTask, deduplicated: true },
      });
    }

    if (Number(sale.paidAmount || 0) > 0.005) {
      return NextResponse.json(
        {
          error: "sale_payment_bridge_pending",
          message: "This confirmed sales order already has recorded Sales payments. Migrating those payments into travel receipts is pending an approved bridge policy; link an unpaid order or reverse the Sales payments first.",
        },
        { status: 400 },
      );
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
        {
          error: "purpose_field_validation",
          message: fieldErrors.map((e) => e.message).join(" "),
          fieldErrors,
        },
        { status: 400 },
      );
    }

    const clientType = body.clientType === "agent" ? "agent" : body.clientType === "walk_in" ? "walk_in" : "direct";
    const agentId = clientType === "agent" ? String(body.agentId || "").trim() : undefined;
    if (clientType === "agent" && !agentId) {
      return NextResponse.json({ error: "agent_required" }, { status: 400 });
    }
    if (detailsInput && ["umrah", "hajj"].includes(purpose.code) && !body.umrahGroupId && !body.hajjRegistrationId) {
      // The package/group link is optional at invoice creation; eligibility reports flag it.
    }

    const taskType = PURPOSE_TASK_MAP[String(purpose.code || "")];
    const preExistingTask = taskType ? await PassengerTask.findOne({ passengerId, taskType }).lean() as {
      _id: unknown;
      serviceInvoiceId?: unknown;
      ticketInvoiceId?: unknown;
    } | null : null;
    if (preExistingTask?.serviceInvoiceId || preExistingTask?.ticketInvoiceId) {
      return NextResponse.json(
        {
          error: "service_task_already_linked",
          message: `${taskType} service record for this passenger is already linked to an invoice. Link that invoice or update the service record instead.`,
          taskId: preExistingTask._id,
        },
        { status: 409 },
      );
    }

    const items = (sale.items || []).map((item: {
      name?: string;
      sku?: string;
      description?: string;
      unit?: string;
      qty?: number;
      unitPrice?: number;
      discount?: number;
      taxPercent?: number;
      lineTotal?: number;
    }) => ({
      name: item.name || "",
      sku: item.sku || "",
      description: item.description || "",
      unit: item.unit || "",
      qty: Number(item.qty || 0),
      unitPrice: Number(item.unitPrice || 0),
      discount: Number(item.discount || 0),
      taxPercent: Number(item.taxPercent || 0),
      lineTotal: Number(item.lineTotal || 0),
    }));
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
      serviceDetails,
      subtotal,
      discount: Number(sale.discount || 0),
      tax: Number(sale.tax || 0),
      invoiceDate: sale.saleDate ? new Date(sale.saleDate).toISOString() : undefined,
      notes: `Linked to confirmed Sales invoice ${sale.invoiceNo || sale.salesOrderNo || sale.referenceNo || sale._id}`,
      idempotencyKey: `sale-travel-invoice:${String(sale._id)}`,
      actorId: session.id,
      actorName: session.name,
    });
    const invoice = created.invoice as { _id: unknown; purposeCode?: string; invoiceNo?: string; passengerId?: unknown };

    const taskTypeResolved = taskType;
    let serviceTask: Record<string, unknown> | null = existingTask as Record<string, unknown> | null;
    if (taskTypeResolved) {
      const taskExisting = await PassengerTask.findOne({ passengerId, taskType: taskTypeResolved });
      const existingInvoiceLink = (taskExisting as { serviceInvoiceId?: unknown; ticketInvoiceId?: unknown } | null)?.serviceInvoiceId
        || (taskExisting as { serviceInvoiceId?: unknown; ticketInvoiceId?: unknown } | null)?.ticketInvoiceId;
      const alreadyLinkedToAnother = taskExisting &&
        String(existingInvoiceLink || "") !== "" &&
        String(existingInvoiceLink) !== String(invoice._id);
      if (alreadyLinkedToAnother) {
        return NextResponse.json(
          { error: "service_task_already_linked", message: `Passenger already has a ${taskTypeResolved} service record linked to another invoice.`, taskId: taskExisting._id },
          { status: 409 },
        );
      }
      const linkFields: Record<string, unknown> = { serviceInvoiceId: invoice._id };
      if (taskTypeResolved === "ticket") linkFields.ticketInvoiceId = invoice._id;
      const updatedTask = await PassengerTask.findOneAndUpdate(
        { passengerId, taskType: taskTypeResolved },
        {
          $set: linkFields,
          $setOnInsert: {
            passengerId,
            taskType: taskTypeResolved,
            status: "pending",
            notes: `Created from confirmed Sales order ${sale.invoiceNo || sale.salesOrderNo || sale._id}`,
            createdBy: session.id,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ).lean();
      serviceTask = updatedTask as Record<string, unknown> | null;
    }

    await Sale.updateOne(
      { _id: sale._id },
      {
        $set: {
          travelInvoiceId: invoice._id,
          travelPassengerId: passengerId,
          travelAgentId: agentId || null,
          travelPurposeId: purposeId,
          travelClientType: clientType,
          travelLinkedAt: new Date(),
        },
      },
    );

    await recordTravelAudit({
      module: "sales",
      entityType: "Sale",
      entityId: String(sale._id),
      action: "travel_invoice_link",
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
      },
      actorId: session.id,
      actorName: session.name,
    });

    return NextResponse.json(
      {
        data: {
          sale: await Sale.findById(sale._id).lean(),
          invoice: await TravelInvoice.findById(invoice._id).lean(),
          serviceTask,
          deduplicated: Boolean(created.deduplicated),
        },
      },
      { status: 201 },
    );
  } catch (err: unknown) {
    const code = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: code }, { status: 400 });
  } finally {
    await releaseOperationLock(lock);
  }
}
