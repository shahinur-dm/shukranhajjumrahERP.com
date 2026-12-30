import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import {
  sanitizeMedicalCenterDisplayName,
  upsertMedicalCenter,
} from "@/lib/travel/medical-centers";
import {
  validateMedicalDocumentInput,
  type MedicalDocumentKind,
} from "@/lib/travel/medical-documents";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { validateTicketDocumentInput } from "@/lib/travel/ticket-documents";
import { applyTaskServiceBilling, type TaskBillingInput } from "@/lib/travel/service-billing-engine";
import { MedicalDocument, PassengerTask, TicketDocument, TravelInvoice, TravelVendor, VendorBill } from "@/models/travel";

const VALID_TASKS = new Set(["medical", "ttc", "finger", "clearance", "ticket"]);
const VALID_STATUSES = new Set(["pending", "in_progress", "completed", "rejected"]);

/**
 * Medical reuses the four task states, labelled in the UI as:
 * pending -> "Pending", in_progress -> "Pending in Medical",
 * completed -> "Complete", rejected -> "Incomplete".
 */
const MEDICAL_SLOT_BY_KIND = {
  slip: "medicalSlip",
  certificate: "medicalCertificate",
  report: "medicalReport",
} as const;

type MedicalSlot = (typeof MEDICAL_SLOT_BY_KIND)[keyof typeof MEDICAL_SLOT_BY_KIND];

type DocumentMeta = {
  documentId: unknown;
  fileName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: Date | null;
};

function emptyMeta(): DocumentMeta {
  return { documentId: null, fileName: "", mimeType: "", fileSize: 0, uploadedAt: null };
}

function parseOptionalDate(value: unknown): Date | null | undefined {
  if (value === null || value === "" || value === undefined) return null;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export async function PUT(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const { session, error } = await requireTravelPermission("travel:passengers.edit");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = await req.json();

  const taskType = String(body.taskType || "");
  const status = String(body.status || "");

  if (!VALID_TASKS.has(taskType) || !VALID_STATUSES.has(status)) {
    return NextResponse.json({ error: "invalid_task_or_status" }, { status: 400 });
  }

  let task = await PassengerTask.findOne({ passengerId: id, taskType });
  if (!task) {
    task = new PassengerTask({ passengerId: id, taskType, status: "pending" });
  }

  const prevStatus = task.status;
  task.status = status;
  if (body.assignedStaffName !== undefined) {
    task.assignedStaffName = String(body.assignedStaffName || "").trim();
  }
  if (body.assignedStaffId) {
    task.assignedStaffId = body.assignedStaffId;
  }

  // Dates and notes first, so stage validation can see them.
  if (body.processingDate === null || body.processingDate === "") {
    task.processingDate = undefined;
  } else if (body.processingDate) {
    const parsedProc = new Date(body.processingDate);
    if (Number.isNaN(parsedProc.getTime())) {
      return NextResponse.json({ error: "invalid_processing_date" }, { status: 400 });
    }
    task.processingDate = parsedProc;
  }
  if (body.completionDate) {
    task.completionDate = new Date(body.completionDate);
  } else if (status === "completed" && !task.completionDate) {
    task.completionDate = new Date();
  }
  if (body.dueDate === null || body.dueDate === "") {
    task.dueDate = undefined;
  } else if (body.dueDate) {
    const parsedDue = new Date(body.dueDate);
    if (!Number.isNaN(parsedDue.getTime())) task.dueDate = parsedDue;
  }
  if (body.notes !== undefined) {
    task.notes = String(body.notes || "").trim();
  }

  const createdDocIds: string[] = [];
  const docsToDelete: string[] = [];

  const cleanupCreated = async () => {
    if (!createdDocIds.length) return;
    await MedicalDocument.deleteMany({ _id: { $in: createdDocIds } }).catch(() => undefined);
    await TicketDocument.deleteMany({ _id: { $in: createdDocIds } }).catch(() => undefined);
  };

  const rejectWithCleanup = async (payload: Record<string, unknown>, httpStatus = 400) => {
    await cleanupCreated();
    return NextResponse.json(payload, { status: httpStatus });
  };

  let savedMedicalCenter = null;

  if (taskType === "medical") {
    if (body.medicalCenterName !== undefined) {
      const cleanedName = sanitizeMedicalCenterDisplayName(body.medicalCenterName);
      if (cleanedName) {
        const upserted = await upsertMedicalCenter({
          name: cleanedName,
          userId: session.id,
          userName: session.name,
        });
        if (upserted) {
          savedMedicalCenter = upserted.record;
          task.medicalCenterId = upserted.record._id;
          task.medicalCenterName = upserted.record.name;
        }
      } else {
        task.medicalCenterId = null;
        task.medicalCenterName = "";
      }
    }

    if (body.medicalVendorId !== undefined) {
      const vendorId = String(body.medicalVendorId || "").trim();
      if (vendorId) {
        const vendor = (await TravelVendor.findOne({ _id: vendorId, isDeleted: false })
          .select("name")
          .lean()) as { name?: string } | null;
        if (!vendor) {
          return NextResponse.json(
            { error: "vendor_not_found", message: "The selected vendor could not be found." },
            { status: 404 },
          );
        }
        task.medicalVendorId = vendorId;
        task.medicalVendorName = String(vendor.name || "");
      } else {
        task.medicalVendorId = null;
        task.medicalVendorName = "";
      }
    }

    if (body.medicalFee !== undefined) {
      const fee = Number(body.medicalFee || 0);
      if (!Number.isFinite(fee) || fee < 0) {
        return NextResponse.json(
          {
            error: "invalid_medical_fee",
            message: "Medical fee must be zero or a positive amount.",
          },
          { status: 400 },
        );
      }
      task.medicalFee = Math.round(fee * 100) / 100;
    }

    if (body.medicalExpiryDate !== undefined) {
      const expiry = parseOptionalDate(body.medicalExpiryDate);
      if (expiry === undefined) {
        return NextResponse.json(
          { error: "invalid_expiry_date", message: "Please provide a valid medical expiry date." },
          { status: 400 },
        );
      }
      task.medicalExpiryDate = expiry;
    }

    if (body.medicalIncompleteReason !== undefined) {
      task.medicalIncompleteReason = String(body.medicalIncompleteReason || "").trim().slice(0, 500);
    }

    // Slip (sent to medical) / certificate (complete) / report (incomplete) uploads
    const docPayload = body.medicalDocument as
      | {
          kind?: unknown;
          action?: unknown;
          fileName?: unknown;
          claimedMime?: unknown;
          dataUrl?: unknown;
        }
      | undefined;

    if (docPayload?.kind) {
      const kind = String(docPayload.kind).toLowerCase() as MedicalDocumentKind;
      if (!(kind in MEDICAL_SLOT_BY_KIND)) {
        return NextResponse.json({ error: "invalid_document_kind" }, { status: 400 });
      }
      const slot: MedicalSlot = MEDICAL_SLOT_BY_KIND[kind];
      const currentMeta = task.get(slot) as DocumentMeta | undefined;

      if (docPayload.action === "remove") {
        if (currentMeta?.documentId) docsToDelete.push(String(currentMeta.documentId));
        task.set(slot, emptyMeta());
      } else if (docPayload.dataUrl) {
        let validated;
        try {
          validated = validateMedicalDocumentInput({
            kind,
            fileName: docPayload.fileName,
            claimedMime: docPayload.claimedMime,
            dataUrl: docPayload.dataUrl,
          });
        } catch (err) {
          return NextResponse.json(
            {
              error: "invalid_document",
              message: err instanceof Error ? err.message : "Invalid medical document.",
            },
            { status: 400 },
          );
        }

        const created = await MedicalDocument.create({
          passengerId: id,
          taskId: task._id,
          kind: validated.kind,
          originalFileName: validated.originalFileName,
          privateStorageKey: `medical-docs/${id}/${validated.kind}-${Date.now()}`,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          dataUrl: validated.dataUrl,
          uploadedBy: session.id,
          uploadedByName: session.name,
        });
        createdDocIds.push(String(created._id));
        if (currentMeta?.documentId) docsToDelete.push(String(currentMeta.documentId));
        task.set(slot, {
          documentId: created._id,
          fileName: validated.originalFileName,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          uploadedAt: new Date(),
        });
      }
    }

    // Stage rules
    if (status === "in_progress") {
      if (!task.medicalCenterName) {
        return rejectWithCleanup({
          error: "medical_center_required",
          message: "Select the medical centre before marking Pending in Medical.",
        });
      }
      if (!task.medicalVendorId) {
        return rejectWithCleanup({
          error: "medical_vendor_required",
          message:
            "Select the vendor arranging this medical before marking Pending in Medical.",
        });
      }
      if (!task.processingDate) {
        return rejectWithCleanup({
          error: "medical_date_required",
          message: "Enter the date the medical was done.",
        });
      }
    }

    if (status === "completed") {
      if (!task.medicalExpiryDate) {
        return rejectWithCleanup({
          error: "medical_expiry_required",
          message: "Enter the medical expiry date to mark this as Complete.",
        });
      }
      if (!(task.get("medicalCertificate") as DocumentMeta | undefined)?.documentId) {
        return rejectWithCleanup({
          error: "medical_certificate_required",
          message: "Upload the final medical certificate to mark this as Complete.",
        });
      }
      if (!task.completionDate) task.completionDate = new Date();
    }

    if (status === "rejected" && !task.medicalIncompleteReason) {
      return rejectWithCleanup({
        error: "medical_reason_required",
        message: "Write the reason why the medical is Incomplete.",
      });
    }
  }

  if (taskType === "ticket") {
    if (body.pnrNumber !== undefined) {
      task.pnrNumber = String(body.pnrNumber || "").trim().slice(0, 80);
    }
    if (body.ticketNumber !== undefined) {
      task.ticketNumber = String(body.ticketNumber || "").trim().slice(0, 80);
    }
    if (body.flightDate === null || body.flightDate === "") {
      task.flightDate = null;
    } else if (body.flightDate !== undefined) {
      const parsedFlight = new Date(body.flightDate);
      if (Number.isNaN(parsedFlight.getTime())) {
        return NextResponse.json(
          { error: "invalid_flight_date", message: "Please provide a valid flight date." },
          { status: 400 },
        );
      }
      task.flightDate = parsedFlight;
    }
    if (body.ticketDeliveredAt === null || body.ticketDeliveredAt === "") {
      task.ticketDeliveredAt = null;
    } else if (body.ticketDeliveredAt !== undefined) {
      const delivered = new Date(body.ticketDeliveredAt);
      if (Number.isNaN(delivered.getTime())) {
        return NextResponse.json(
          { error: "invalid_ticket_delivered_at", message: "Please provide a valid ticket delivery date." },
          { status: 400 },
        );
      }
      task.ticketDeliveredAt = delivered;
    }

    // Explicit ticket mode and purchase/sale linkage. Legacy tasks without a mode are not
    // forced through this validation.
    if (body.ticketMode !== undefined) {
      const rawMode = body.ticketMode === null || body.ticketMode === "" ? null : String(body.ticketMode);
      if (rawMode !== null && !["standalone", "package_included"].includes(rawMode)) {
        return NextResponse.json({ error: "invalid_ticket_mode" }, { status: 400 });
      }
      task.ticketMode = rawMode;
    }
    if (body.ticketInvoiceId !== undefined) {
      const raw = String(body.ticketInvoiceId || "").trim();
      if (!raw) task.ticketInvoiceId = null;
      else {
        if (!mongoose.isValidObjectId(raw)) return NextResponse.json({ error: "invalid_ticket_invoice" }, { status: 400 });
        const invoice = await TravelInvoice.findOne({ _id: raw, passengerId: id, isVoided: false }).select("purposeCode passengerId agentId").lean();
        if (!invoice) return NextResponse.json({ error: "ticket_invoice_not_found" }, { status: 400 });
        task.ticketInvoiceId = invoice._id as never;
      }
    }
    if (body.ticketVendorBillId !== undefined) {
      const raw = String(body.ticketVendorBillId || "").trim();
      if (!raw) task.ticketVendorBillId = null;
      else {
        if (!mongoose.isValidObjectId(raw)) return NextResponse.json({ error: "invalid_ticket_vendor_bill" }, { status: 400 });
        const bill = await VendorBill.findOne({ _id: raw, passengerId: id, isVoided: false }).select("invoiceId serviceType").lean();
        if (!bill) return NextResponse.json({ error: "ticket_vendor_bill_not_found" }, { status: 400 });
        task.ticketVendorBillId = bill._id as never;
      }
    }
    if (task.ticketMode) {
      if (!task.ticketInvoiceId || !task.ticketVendorBillId) {
        return NextResponse.json(
          { error: "ticket_links_required", message: "Select both the sale/package invoice and the purchase vendor bill for the ticket mode." },
          { status: 400 },
        );
      }
      const linkedInvoice = await TravelInvoice.findById(task.ticketInvoiceId).select("purposeCode passengerId").lean();
      const linkedBill = await VendorBill.findById(task.ticketVendorBillId).select("invoiceId passengerId").lean();
      if (!linkedInvoice || !linkedBill) return NextResponse.json({ error: "ticket_links_required" }, { status: 400 });
      if (task.ticketMode === "standalone" && linkedInvoice.purposeCode !== "air_ticket") {
        return NextResponse.json({ error: "standalone_ticket_requires_air_ticket_invoice" }, { status: 400 });
      }
      if (task.ticketMode === "package_included" && !["umrah", "hajj"].includes(String(linkedInvoice.purposeCode))) {
        return NextResponse.json({ error: "package_ticket_requires_package_invoice" }, { status: 400 });
      }
      if (linkedBill.invoiceId && String(linkedBill.invoiceId) !== String(linkedInvoice._id)) {
        return NextResponse.json({ error: "ticket_vendor_bill_invoice_mismatch" }, { status: 400 });
      }
    }

    const ticketAction = String(body.ticketAction || "");
    if (ticketAction === "remove") {
      if (task.ticketDocumentId) {
        docsToDelete.push(String(task.ticketDocumentId));
      }
      task.ticketDocumentId = null;
      task.ticketDocumentMeta = { fileName: "", mimeType: "", fileSize: 0, uploadedAt: null };
    } else if (
      (ticketAction === "attach" || ticketAction === "replace" || body.ticketDocument?.dataUrl) &&
      body.ticketDocument
    ) {
      try {
        const validated = await validateTicketDocumentInput({
          fileName: body.ticketDocument.fileName,
          claimedMime: body.ticketDocument.claimedMime,
          dataUrl: body.ticketDocument.dataUrl,
        });
        const newDoc = await TicketDocument.create({
          passengerId: id,
          taskId: task._id,
          originalFileName: validated.originalFileName,
          privateStorageKey: `ticket-docs/${id}/${Date.now()}-${validated.originalFileName.replace(/[^a-zA-Z0-9._-]/g, "_")}`,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          dataUrl: validated.dataUrl,
          uploadedBy: session.id,
          uploadedByName: session.name,
        });
        createdDocIds.push(String(newDoc._id));
        if (task.ticketDocumentId) {
          docsToDelete.push(String(task.ticketDocumentId));
        }
        task.ticketDocumentId = newDoc._id;
        task.ticketDocumentMeta = {
          fileName: validated.originalFileName,
          mimeType: validated.mimeType,
          fileSize: validated.fileSize,
          uploadedAt: new Date(),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : "Invalid ticket document.";
        return rejectWithCleanup({ error: "invalid_document", message });
      }
    }
  }

  task.history.push({
    fromStatus: prevStatus,
    toStatus: status,
    changedBy: session.id,
    changedByName: session.name,
    note: String(body.notes || "").trim(),
    changedAt: new Date(),
  });

  try {
    await task.save();
  } catch (saveErr) {
    await cleanupCreated();
    throw saveErr;
  }

  if (docsToDelete.length) {
    await MedicalDocument.deleteMany({ _id: { $in: docsToDelete }, passengerId: id }).catch(
      () => undefined,
    );
    await TicketDocument.deleteMany({ _id: { $in: docsToDelete }, passengerId: id }).catch(
      () => undefined,
    );
  }

  await recordTravelAudit({
    module: "passengers",
    entityType: "PassengerTask",
    entityId: String(task._id),
    action: "status_update",
    summary: `Updated ${taskType.toUpperCase()} status (${prevStatus} → ${status})`,
    meta: {
      passengerId: id,
      taskType,
      prevStatus,
      status,
      ...(savedMedicalCenter
        ? { medicalCenterId: savedMedicalCenter._id, medicalCenterName: savedMedicalCenter.name }
        : {}),
      ...(taskType === "medical" && task.medicalVendorName
        ? { medicalVendorName: task.medicalVendorName, medicalFee: task.medicalFee }
        : {}),
      ...(createdDocIds.length ? { documentIds: createdDocIds } : {}),
    },
    actorId: session.id,
    actorName: session.name,
  });

  let serviceBillingResult: unknown = null;
  if (body.serviceBilling && typeof body.serviceBilling === "object") {
    try {
      serviceBillingResult = await applyTaskServiceBilling({
        passengerId: id,
        taskId: String(task._id),
        taskType,
        taskStatus: status,
        billing: body.serviceBilling as TaskBillingInput,
        actorId: session.id,
        actorName: session.name,
      });
    } catch (billingErr) {
      const code = billingErr instanceof Error ? billingErr.message : "service_billing_failed";
      return NextResponse.json({ error: code, message: code }, { status: 400 });
    }
  }

  return NextResponse.json({ data: task, medicalCenter: savedMedicalCenter, serviceBillingResult });
}
