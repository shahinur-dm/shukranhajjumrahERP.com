import mongoose from "mongoose";
import { runInTransaction } from "@/lib/db";
import { ensureTravelDefaults, nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus, calcInvoiceAmounts, roundMoney } from "@/lib/travel/money";
import { paymentAccountSnapshot, postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod, type TravelPaymentMethod } from "@/lib/travel/payment-methods";
import { postTravelJournal } from "@/lib/travel/accounting";
import { createTravelInvoiceAtomic, type VendorCostRowInput } from "@/lib/travel/invoice-service";
import { materializeVendorAllocation } from "@/lib/travel/invoice-approval";
import {
  Passenger,
  PassengerTask,
  TravelInvoice,
  TravelPayment,
  TravelVendor,
  VendorBill,
  WorkPurpose,
} from "@/models/travel";

export type TaskBillingVendorInput = {
  vendorId: string;
  description?: string;
  vendorRef?: string;
  totalCost: number;
  newPayAmount?: number;
  paymentMethod?: TravelPaymentMethod;
  bankAccountId?: string;
  paymentDate?: string;
  transactionRef?: string;
  notes?: string;
  vendorBillId?: string;
};

export type TaskBillingInput = {
  clientPrice?: number;
  discount?: number;
  tax?: number;
  serviceDate?: string;
  clientPaidNow?: number;
  clientPaymentMethod?: TravelPaymentMethod;
  clientBankAccountId?: string;
  clientTransactionRef?: string;
  clientPaymentDate?: string;
  autoDraftInvoice?: boolean;
  notes?: string;
  vendorItems?: TaskBillingVendorInput[];
};

const TASK_TO_PURPOSE_CODE: Record<string, string> = {
  medical: "medical",
  ttc: "ttc",
  finger: "finger",
  clearance: "clearance",
  ticket: "air_ticket",
};

const TASK_DISPLAY_LABEL: Record<string, string> = {
  medical: "Medical Processing",
  ttc: "TTC Processing",
  finger: "Fingerprint / Biometric",
  clearance: "Clearance / BMET",
  ticket: "Air Ticket",
};

/**
 * Processes the centralized "Service Billing & Vendor Accounting" block for any
 * Passport/Pax stage (Medical, TTC, Finger, Clearance, Ticket), creating/updating
 * VendorBills & VendorPayments via the central accounting engine and optionally
 * generating/updating a Draft Smart Invoice for unbilled completed services.
 */
export async function applyTaskServiceBilling(params: {
  passengerId: string;
  taskId: string;
  taskType: string;
  taskStatus: string;
  billing?: TaskBillingInput | null;
  actorId: string;
  actorName: string;
}) {
  const { passengerId, taskId, taskType, taskStatus, billing, actorId, actorName } = params;
  if (!billing) return { syncedInvoice: null, vendorBillIds: [] as string[] };

  await ensureTravelDefaults();
  const task = await PassengerTask.findById(taskId);
  if (!task) throw new Error("task_not_found");

  const passenger = (await Passenger.findById(passengerId)
    .select("fullName paxCode clientType agentId")
    .lean()) as {
    _id: unknown;
    fullName: string;
    paxCode?: string;
    clientType?: "direct" | "walk_in" | "agent";
    agentId?: unknown;
  } | null;
  if (!passenger) throw new Error("passenger_not_found");

  const cleanVendors = (billing.vendorItems || []).filter(
    (v) => v.vendorId && mongoose.isValidObjectId(v.vendorId) && roundMoney(v.totalCost || 0) >= 0,
  );
  if (cleanVendors.length) {
    const vIds = Array.from(new Set(cleanVendors.map((v) => String(v.vendorId))));
    const found = await TravelVendor.find({ _id: { $in: vIds }, isDeleted: false }).select("name").lean();
    if (found.length !== vIds.length) throw new Error("vendor_not_found");
  }

  const vendorBillIds: string[] = [];
  const storedVendorItems: Array<Record<string, unknown>> = [];

  await runInTransaction(async (session) => {
    const baseDate = billing.serviceDate ? new Date(billing.serviceDate) : new Date();
    for (let idx = 0; idx < cleanVendors.length; idx += 1) {
      const v = cleanVendors[idx];
      const cost = roundMoney(v.totalCost || 0);
      const newPay = roundMoney(v.newPayAmount || 0);

      if (v.vendorBillId && mongoose.isValidObjectId(v.vendorBillId)) {
        const existingBill = await VendorBill.findOne({ _id: v.vendorBillId, isVoided: false }).session(session || null);
        if (existingBill) {
          if (cost > 0 && cost !== roundMoney(existingBill.totalCost || 0) && existingBill.paidAmount === 0) {
            const st = calcBillStatus(cost, 0);
            existingBill.totalCost = st.totalCost;
            existingBill.outstandingAmount = st.outstandingAmount;
            await existingBill.save(session ? { session } : undefined);
          }
          const mat = await materializeVendorAllocation({
            allocation: {
              vendorId: v.vendorId,
              serviceType: TASK_TO_PURPOSE_CODE[taskType] || taskType,
              description: v.description || `${TASK_DISPLAY_LABEL[taskType] || taskType} — ${passenger.fullName}`,
              vendorRef: v.vendorRef,
              totalCost: cost,
              initialPayAmount: newPay,
              initialPayMethod: v.paymentMethod || "cash",
              initialBankAccountId: v.bankAccountId,
              initialPaymentDate: v.paymentDate,
              initialPaymentRef: v.transactionRef,
              notes: v.notes,
              vendorBillId: existingBill._id,
            },
            index: idx,
            invoiceId: task.serviceInvoiceId || task.ticketInvoiceId || undefined,
            passengerId,
            purposeCode: TASK_TO_PURPOSE_CODE[taskType] || taskType,
            defaultDate: baseDate,
            actorId,
            actorName,
            session,
            allowInitialPayment: newPay > 0,
          });
          if (mat.vendorBillId) vendorBillIds.push(String(mat.vendorBillId));
          storedVendorItems.push({ ...v, vendorBillId: mat.vendorBillId || existingBill._id, totalCost: cost });
          continue;
        }
      }

      if (cost > 0) {
        const mat = await materializeVendorAllocation({
          allocation: {
            vendorId: v.vendorId,
            serviceType: TASK_TO_PURPOSE_CODE[taskType] || taskType,
            description: v.description || `${TASK_DISPLAY_LABEL[taskType] || taskType} — ${passenger.fullName}`,
            vendorRef: v.vendorRef,
            totalCost: cost,
            initialPayAmount: newPay,
            initialPayMethod: v.paymentMethod || "cash",
            initialBankAccountId: v.bankAccountId,
            initialPaymentDate: v.paymentDate,
            initialPaymentRef: v.transactionRef,
            notes: v.notes,
          },
          index: idx,
          invoiceId: task.serviceInvoiceId || task.ticketInvoiceId || undefined,
          passengerId,
          purposeCode: TASK_TO_PURPOSE_CODE[taskType] || taskType,
          defaultDate: baseDate,
          actorId,
          actorName,
          session,
          allowInitialPayment: newPay > 0,
        });
        if (mat.vendorBillId) {
          vendorBillIds.push(String(mat.vendorBillId));
          storedVendorItems.push({ ...v, vendorBillId: mat.vendorBillId, totalCost: cost });
          continue;
        }
      }

      storedVendorItems.push({ ...v, totalCost: cost });
    }
  });

  const existingIds = Array.isArray(task.vendorBillIds) ? task.vendorBillIds.map((x: unknown) => String(x)) : [];
  const mergedBillIds = Array.from(new Set([...existingIds, ...vendorBillIds])).filter((x) => mongoose.isValidObjectId(x));
  task.vendorBillIds = mergedBillIds as never;
  if (taskType === "medical" && mergedBillIds[0] && !task.medicalVendorBillId) {
    task.medicalVendorBillId = mergedBillIds[0] as never;
  }
  if (taskType === "ticket" && mergedBillIds[0] && !task.ticketVendorBillId) {
    task.ticketVendorBillId = mergedBillIds[0] as never;
  }

  const prevPaidClient = roundMoney(Number(task.serviceBilling?.clientPaidNow || 0));
  const nextClientPaidNow = roundMoney(Number(billing.clientPaidNow || 0));
  const clientPrice = roundMoney(Number(billing.clientPrice || 0));
  const discount = roundMoney(Number(billing.discount || 0));
  const tax = roundMoney(Number(billing.tax || 0));

  task.serviceBilling = {
    clientPrice,
    discount,
    tax,
    serviceDate: billing.serviceDate ? new Date(billing.serviceDate) : task.processingDate || new Date(),
    clientPaidNow: Math.max(prevPaidClient, nextClientPaidNow),
    clientPaymentMethod: billing.clientPaymentMethod || "cash",
    clientBankAccountId: billing.clientBankAccountId && mongoose.isValidObjectId(billing.clientBankAccountId)
      ? billing.clientBankAccountId
      : null,
    clientTransactionRef: String(billing.clientTransactionRef || "").trim(),
    clientPaymentDate: billing.clientPaymentDate ? new Date(billing.clientPaymentDate) : new Date(),
    vendorItems: storedVendorItems,
    autoDraftInvoice: billing.autoDraftInvoice !== false,
    notes: String(billing.notes || "").trim(),
  };
  await task.save();

  const shouldAutoDraft =
    billing.autoDraftInvoice !== false &&
    (clientPrice > 0 || mergedBillIds.length > 0 || taskStatus === "completed");

  let syncedInvoice: Record<string, unknown> | null = null;
  if (shouldAutoDraft && (clientPrice > 0 || mergedBillIds.length > 0)) {
    syncedInvoice = await syncAutoDraftInvoiceForPassenger({
      passengerId,
      extraClientPayment:
        nextClientPaidNow > prevPaidClient
          ? {
              amount: roundMoney(nextClientPaidNow - prevPaidClient),
              method: billing.clientPaymentMethod || "cash",
              bankAccountId: billing.clientBankAccountId,
              transactionRef: billing.clientTransactionRef,
              paymentDate: billing.clientPaymentDate,
            }
          : undefined,
      actorId,
      actorName,
    });
  }

  return { syncedInvoice, vendorBillIds: mergedBillIds };
}

/**
 * Finds all billable/completed unbilled PassengerTasks for a passenger and
 * either updates an existing `pax_auto` Draft Smart Invoice or creates a new
 * Draft Smart Invoice (never silently editing an already-approved invoice).
 */
export async function syncAutoDraftInvoiceForPassenger(params: {
  passengerId: string;
  extraClientPayment?: {
    amount: number;
    method: TravelPaymentMethod;
    bankAccountId?: string;
    transactionRef?: string;
    paymentDate?: string;
  };
  actorId: string;
  actorName: string;
}) {
  const { passengerId, actorId, actorName } = params;
  await ensureTravelDefaults();

  const passenger = (await Passenger.findById(passengerId)
    .select("fullName paxCode clientType agentId")
    .lean()) as {
    _id: unknown;
    fullName: string;
    paxCode?: string;
    clientType?: "direct" | "walk_in" | "agent";
    agentId?: unknown;
  } | null;
  if (!passenger) return null;

  const tasks = (await PassengerTask.find({ passengerId }).lean()) as Array<{
    _id: unknown;
    taskType: string;
    status: string;
    serviceInvoiceId?: unknown;
    ticketInvoiceId?: unknown;
    vendorBillIds?: unknown[];
    serviceBilling?: {
      clientPrice?: number;
      discount?: number;
      tax?: number;
      serviceDate?: Date | string;
      notes?: string;
      vendorItems?: Array<Record<string, unknown>>;
    };
  }>;

  // Approved invoices are immutable — collect IDs already approved so we exclude those tasks from new drafts
  const approvedInvoices = (await TravelInvoice.find({
    passengerId,
    isVoided: false,
    $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }],
  })
    .select("_id")
    .lean()) as Array<{ _id: unknown }>;
  const approvedIdSet = new Set(approvedInvoices.map((i) => String(i._id)));

  const billableTasks = tasks.filter((t) => {
    const linkedInvId = String(t.serviceInvoiceId || t.ticketInvoiceId || "");
    if (linkedInvId && approvedIdSet.has(linkedInvId)) return false;
    const price = roundMoney(t.serviceBilling?.clientPrice || 0);
    const hasVendors = Array.isArray(t.serviceBilling?.vendorItems) && t.serviceBilling!.vendorItems!.length > 0;
    return price > 0 || (t.status === "completed" && hasVendors);
  });

  if (!billableTasks.length) return null;

  const serviceItems = billableTasks.map((t) => {
    const unitPrice = roundMoney(t.serviceBilling?.clientPrice || 0);
    const discount = roundMoney(t.serviceBilling?.discount || 0);
    const tax = roundMoney(t.serviceBilling?.tax || 0);
    const netAmount = roundMoney(Math.max(0, unitPrice - discount + tax));
    return {
      sourceTaskId: t._id,
      serviceType: TASK_TO_PURPOSE_CODE[t.taskType] || t.taskType,
      description: `${TASK_DISPLAY_LABEL[t.taskType] || t.taskType} — ${passenger.fullName}`,
      quantity: 1,
      unitPrice,
      discount,
      tax,
      netAmount,
      serviceDate: t.serviceBilling?.serviceDate ? new Date(t.serviceBilling.serviceDate) : new Date(),
    };
  });

  const vendorEntries: VendorCostRowInput[] = [];
  for (const t of billableTasks) {
    for (const v of t.serviceBilling?.vendorItems || []) {
      const vid = String(v.vendorId || "");
      const cost = roundMoney(Number(v.totalCost || 0));
      if (!vid || cost <= 0) continue;
      vendorEntries.push({
        vendorId: vid,
        serviceType: TASK_TO_PURPOSE_CODE[t.taskType] || t.taskType,
        description: String(v.description || `${TASK_DISPLAY_LABEL[t.taskType] || t.taskType} vendor cost`),
        vendorRef: String(v.vendorRef || ""),
        totalCost: cost,
        existingVendorBillId: v.vendorBillId ? String(v.vendorBillId) : undefined,
        notes: String(v.notes || ""),
      });
    }
  }

  const subtotal = roundMoney(serviceItems.reduce((s, i) => s + i.unitPrice, 0));
  const discount = roundMoney(serviceItems.reduce((s, i) => s + i.discount, 0));
  const tax = roundMoney(serviceItems.reduce((s, i) => s + i.tax, 0));

  // Existing mutable draft auto-invoice?
  const existingDraft = await TravelInvoice.findOne({
    passengerId,
    isVoided: false,
    approvalStatus: "draft",
    source: "pax_auto",
  }).sort({ createdAt: -1 });

  const purposeCode =
    billableTasks.length === 1
      ? TASK_TO_PURPOSE_CODE[billableTasks[0].taskType] || "multi_service"
      : "multi_service";
  const purpose =
    (await WorkPurpose.findOne({ code: purposeCode }).lean()) ||
    (await WorkPurpose.findOne({ code: "multi_service" }).lean()) ||
    (await WorkPurpose.findOne({ isActive: true }).lean());
  if (!purpose) return null;

  if (existingDraft) {
    let paidAmount = roundMoney(existingDraft.paidAmount || 0);
    if (params.extraClientPayment && roundMoney(params.extraClientPayment.amount) > 0) {
      const extraAmt = roundMoney(params.extraClientPayment.amount);
      await runInTransaction(async (session) => {
        const payMethod = normalizeTravelPaymentMethod(params.extraClientPayment!.method);
        const wallet = await resolvePaymentAccount({
          method: payMethod,
          bankAccountId: params.extraClientPayment!.bankAccountId,
          session,
        });
        const receiptNo = await nextTravelCode("travel_receipt_no", "SHU-RCP", session);
        const walletSnap = payMethod !== "cash" ? paymentAccountSnapshot(wallet) : null;
        const payDate = params.extraClientPayment!.paymentDate
          ? new Date(params.extraClientPayment!.paymentDate)
          : new Date();

        const [payDoc] = await TravelPayment.create(
          [
            {
              receiptNo,
              invoiceId: existingDraft._id,
              passengerId: passenger._id,
              clientType: passenger.clientType || "direct",
              agentId: passenger.clientType === "agent" ? passenger.agentId : undefined,
              amount: extraAmt,
              method: payMethod,
              bankAccountId: walletSnap?.bankAccountId,
              bankName: walletSnap?.bankName || "",
              bankAccount: walletSnap?.bankAccount || "",
              transactionRef: params.extraClientPayment!.transactionRef || "",
              paymentDate: payDate,
              note: "Pre-approval payment from Passport/Pax stage",
              createdBy: actorId,
            },
          ],
          session ? { session } : undefined,
        );

        await postAccountMovement({
          account: wallet,
          direction: "in",
          amount: extraAmt,
          sourceType: "travel_invoice_payment",
          sourceId: payDoc._id,
          sourceNo: receiptNo,
          referenceType: "invoice",
          referenceId: existingDraft._id,
          referenceNo: existingDraft.invoiceNo,
          transactionRef: params.extraClientPayment!.transactionRef || "",
          entryDate: payDate,
          note: `Pre-approval client advance (${existingDraft.invoiceNo})`,
          actorId,
          actorName,
          session,
        });

        await postTravelJournal({
          postingKey: `payment:${String(payDoc._id)}:advance_receipt`,
          action: "advance_receipt",
          sourceType: "TravelPayment",
          sourceId: String(payDoc._id),
          sourceNo: receiptNo,
          entryDate: payDate,
          memo: `Client advance ${receiptNo} (${existingDraft.invoiceNo})`,
          lines: [
            { walletId: String(wallet._id), debit: extraAmt, memo: `Advance receipt ${receiptNo}` },
            { role: "advances", credit: extraAmt, memo: `Client advance ${existingDraft.invoiceNo}` },
          ],
          meta: { invoiceId: String(existingDraft._id), invoiceNo: existingDraft.invoiceNo, amount: extraAmt },
          actorId,
          actorName,
          session,
          optional: true,
        });

        const existingAdv = Array.isArray(existingDraft.advancePayments)
          ? (existingDraft.advancePayments as Array<Record<string, unknown>>)
          : [];
        existingAdv.push({
          receiptNo,
          amount: extraAmt,
          method: payMethod,
          bankAccountId: walletSnap?.bankAccountId || null,
          bankName: walletSnap?.bankName || "",
          bankAccount: walletSnap?.bankAccount || "",
          transactionRef: params.extraClientPayment!.transactionRef || "",
          paymentDate: payDate,
          paymentId: payDoc._id,
          allocatedOnApproval: false,
        });
        existingDraft.advancePayments = existingAdv;
        paidAmount = roundMoney(paidAmount + extraAmt);
      });
    }

    const calc = calcInvoiceAmounts({ subtotal, discount, tax, paidAmount: Math.min(paidAmount, Math.max(0, subtotal - discount + tax)) });
    existingDraft.purposeId = purpose._id as never;
    existingDraft.purposeCode = String((purpose as { code: string }).code);
    existingDraft.purposeName =
      billableTasks.length > 1
        ? `Combined Services (${billableTasks.map((t) => t.taskType.toUpperCase()).join(", ")})`
        : String((purpose as { name: string }).name);
    existingDraft.serviceItems = serviceItems;
    existingDraft.vendorAllocations = vendorEntries.map((v) => ({
      vendorId: v.vendorId,
      serviceType: v.serviceType,
      description: v.description,
      vendorRef: v.vendorRef || "",
      totalCost: roundMoney(v.totalCost),
      vendorBillId: v.existingVendorBillId || null,
      notes: v.notes || "",
    }));
    existingDraft.subtotal = calc.subtotal;
    existingDraft.discount = calc.discount;
    existingDraft.tax = calc.tax;
    existingDraft.totalAmount = calc.totalAmount;
    existingDraft.paidAmount = calc.paidAmount;
    existingDraft.outstandingAmount = calc.outstandingAmount;
    existingDraft.paymentStatus = calc.paymentStatus;
    await existingDraft.save();

    await PassengerTask.updateMany(
      { _id: { $in: billableTasks.map((t) => t._id) } },
      { $set: { serviceInvoiceId: existingDraft._id } },
    );

    return existingDraft.toObject();
  }

  // Create new Draft Smart Invoice
  const created = await createTravelInvoiceAtomic({
    purposeId: String(purpose._id),
    passengerId: String(passenger._id),
    clientType: passenger.clientType || "direct",
    agentId: passenger.clientType === "agent" && passenger.agentId ? String(passenger.agentId) : undefined,
    subtotal,
    discount,
    tax,
    serviceDetails: {},
    serviceItems: serviceItems.map((i) => ({
      sourceTaskId: String(i.sourceTaskId),
      serviceType: i.serviceType,
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discount: i.discount,
      tax: i.tax,
      serviceDate: i.serviceDate.toISOString().slice(0, 10),
    })),
    vendorEntries,
    initialPayment:
      params.extraClientPayment && roundMoney(params.extraClientPayment.amount) > 0
        ? {
            amount: roundMoney(params.extraClientPayment.amount),
            method: params.extraClientPayment.method,
            bankAccountId: params.extraClientPayment.bankAccountId,
            transactionRef: params.extraClientPayment.transactionRef,
            paymentDate: params.extraClientPayment.paymentDate,
            note: "Initial payment recorded from Passport/Pax stage",
          }
        : undefined,
    approvalStatus: "draft",
    source: "pax_auto",
    notes: `Auto-generated draft invoice from Passport/Pax (${billableTasks.map((t) => t.taskType.toUpperCase()).join(", ")})`,
    actorId,
    actorName,
  });

  const invObj = created.invoice as { _id: unknown };
  await PassengerTask.updateMany(
    { _id: { $in: billableTasks.map((t) => t._id) } },
    { $set: { serviceInvoiceId: invObj._id } },
  );

  return invObj;
}
