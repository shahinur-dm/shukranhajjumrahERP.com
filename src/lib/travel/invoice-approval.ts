import mongoose, { type ClientSession } from "mongoose";
import { runInTransaction } from "@/lib/db";
import { nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus, roundMoney } from "@/lib/travel/money";
import { paymentAccountSnapshot, postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod, type TravelPaymentMethod } from "@/lib/travel/payment-methods";
import { getTravelAccountingConfig, postTravelJournal } from "@/lib/travel/accounting";
import { resolveRecognitionModeForPurpose } from "@/lib/travel/recognition-policy";
import { autoGenerateSettlementsForApprovedInvoice } from "@/lib/travel/settlement-service";
import {
  AgentLedgerEntry,
  Passenger,
  TravelInvoice,
  TravelVendor,
  VendorBill,
  VendorPayment,
  WorkPurpose,
} from "@/models/travel";

export type VendorAllocationDoc = {
  vendorId: unknown;
  vendorName?: string;
  serviceType?: string;
  description?: string;
  vendorRef?: string;
  totalCost: number;
  previouslyPaid?: number;
  initialPayAmount?: number;
  initialPayMethod?: string;
  initialBankAccountId?: unknown;
  initialPaymentDate?: Date | string;
  initialPaymentRef?: string;
  notes?: string;
  vendorBillId?: unknown;
};

/**
 * Creates (or reuses) a single authoritative VendorBill and optional payment for an
 * invoice or processing stage allocation inside an active DB transaction.
 */
export async function materializeVendorAllocation(params: {
  allocation: VendorAllocationDoc;
  index: number;
  invoiceId?: unknown;
  invoiceNo?: string;
  passengerId?: unknown;
  purposeCode: string;
  defaultDate: Date;
  actorId: string;
  actorName: string;
  session?: ClientSession;
  allowInitialPayment?: boolean;
}) {
  const { allocation, index, invoiceId, invoiceNo, passengerId, purposeCode, defaultDate, actorId, actorName, session } = params;
  const totalCost = roundMoney(allocation.totalCost || 0);
  if (!allocation.vendorId || totalCost <= 0) return { vendorBillId: allocation.vendorBillId || null, paidNow: 0 };

  let billDoc = allocation.vendorBillId
    ? await VendorBill.findOne({ _id: allocation.vendorBillId, isVoided: false }).session(session || null)
    : null;

  if (!billDoc) {
    const billNo = await nextTravelCode("travel_vendor_bill_no", "SHU-VB", session);
    const billState = calcBillStatus(totalCost, 0);
    const [createdBill] = await VendorBill.create(
      [
        {
          billNo,
          vendorId: allocation.vendorId,
          passengerId: passengerId || undefined,
          invoiceId: invoiceId || undefined,
          serviceType: allocation.serviceType || purposeCode,
          description: String(
            allocation.description ||
              `${allocation.serviceType || purposeCode} vendor cost${invoiceNo ? ` (${invoiceNo})` : ""}${allocation.vendorRef ? ` · Ref ${allocation.vendorRef}` : ""}`,
          ).trim(),
          totalCost: billState.totalCost,
          paidAmount: 0,
          outstandingAmount: billState.outstandingAmount,
          status: "unpaid",
          billDate: defaultDate,
          idempotencyKey: invoiceId ? `vb-${String(invoiceId)}-${index}` : undefined,
          createdBy: actorId,
        },
      ],
      session ? { session } : undefined,
    );
    billDoc = createdBill;

    await postTravelJournal({
      postingKey: `vendor_bill:${String(billDoc._id)}:issue`,
      action: "issue",
      sourceType: "VendorBill",
      sourceId: String(billDoc._id),
      sourceNo: billNo,
      entryDate: defaultDate,
      memo: `Vendor bill ${billNo}${invoiceNo ? ` for ${invoiceNo}` : ""}`,
      lines: [
        { role: "directCost", debit: billState.totalCost, memo: `${allocation.serviceType || purposeCode} vendor cost` },
        { role: "payable", credit: billState.totalCost, memo: `Vendor payable ${billNo}` },
      ],
      meta: {
        billNo,
        invoiceId: invoiceId ? String(invoiceId) : null,
        invoiceNo: invoiceNo || "",
        passengerId: passengerId ? String(passengerId) : null,
        vendorId: String(allocation.vendorId),
        serviceType: allocation.serviceType || purposeCode,
        purposeCode,
      },
      actorId,
      actorName,
      session,
      optional: true,
    });
  } else if (invoiceId && !billDoc.invoiceId) {
    billDoc.invoiceId = invoiceId as never;
    await billDoc.save(session ? { session } : undefined);
  }

  let paidNow = 0;
  const initialPayAmount = roundMoney(allocation.initialPayAmount || 0);
  if (params.allowInitialPayment !== false && initialPayAmount > 0 && billDoc) {
    const payIdem = invoiceId
      ? `vb-init-pay:${String(invoiceId)}:${String(billDoc._id)}:${index}`
      : `vb-init-pay:${String(billDoc._id)}:${Date.now()}:${index}`;
    const existingPay = await VendorPayment.findOne({ idempotencyKey: payIdem }).session(session || null).lean();
    if (!existingPay) {
      const currentOutstanding = roundMoney(billDoc.outstandingAmount || 0);
      const appliedBillAmount = roundMoney(Math.min(initialPayAmount, currentOutstanding));
      const excessAdvance = roundMoney(Math.max(0, initialPayAmount - appliedBillAmount));
      const nextState = calcBillStatus(billDoc.totalCost, roundMoney(billDoc.paidAmount || 0) + appliedBillAmount);
      billDoc.paidAmount = nextState.paidAmount;
      billDoc.outstandingAmount = nextState.outstandingAmount;
      billDoc.status = nextState.status;
      await billDoc.save(session ? { session } : undefined);

      if (excessAdvance > 0) {
        await TravelVendor.updateOne(
          { _id: billDoc.vendorId, isDeleted: false },
          { $inc: { advanceBalance: excessAdvance } },
          session ? { session } : undefined,
        );
      }

      const method = normalizeTravelPaymentMethod(allocation.initialPayMethod) as TravelPaymentMethod;
      const wallet = await resolvePaymentAccount({
        method,
        bankAccountId: method !== "cash" ? String(allocation.initialBankAccountId || "") : undefined,
        session,
      });
      const paymentNo = await nextTravelCode("travel_vendor_pay_no", "SHU-VP", session);
      const payDate = allocation.initialPaymentDate ? new Date(allocation.initialPaymentDate) : defaultDate;
      const walletSnap = method !== "cash" ? paymentAccountSnapshot(wallet) : null;
      const [payment] = await VendorPayment.create(
        [
          {
            paymentNo,
            vendorId: billDoc.vendorId,
            vendorBillId: billDoc._id,
            passengerId: billDoc.passengerId || undefined,
            paymentType: "bill_payment",
            amount: initialPayAmount,
            appliedBillAmount,
            advanceAmount: excessAdvance,
            method,
            bankAccountId: walletSnap?.bankAccountId,
            bankName: walletSnap?.bankName || "",
            bankAccount: walletSnap?.bankAccount || "",
            transactionRef: String(allocation.initialPaymentRef || "").trim(),
            paymentDate: payDate,
            note: String(allocation.notes || "").trim() || `Vendor payment for ${billDoc.billNo}`,
            idempotencyKey: payIdem,
            createdBy: actorId,
          },
        ],
        session ? { session } : undefined,
      );

      await postAccountMovement({
        account: wallet,
        direction: "out",
        amount: initialPayAmount,
        sourceType: "travel_vendor_payment",
        sourceId: payment._id,
        sourceNo: paymentNo,
        referenceType: "vendor_bill",
        referenceId: billDoc._id,
        referenceNo: billDoc.billNo,
        transactionRef: String(allocation.initialPaymentRef || "").trim(),
        entryDate: payDate,
        note: `Payment for ${billDoc.billNo}`,
        actorId,
        actorName,
        session,
      });

      const jLines: Array<{ role?: "payable" | "receivable"; walletId?: string; debit?: number; credit?: number; memo?: string }> = [];
      if (appliedBillAmount > 0) jLines.push({ role: "payable", debit: appliedBillAmount, memo: `Settle ${billDoc.billNo}` });
      if (excessAdvance > 0) jLines.push({ role: "receivable", debit: excessAdvance, memo: `Vendor advance ${paymentNo}` });
      jLines.push({ walletId: String(wallet._id), credit: initialPayAmount, memo: `Vendor payout ${paymentNo}` });

      await postTravelJournal({
        postingKey: `vendor_payment:${String(payment._id)}:payment`,
        action: "payment",
        sourceType: "VendorPayment",
        sourceId: String(payment._id),
        sourceNo: paymentNo,
        entryDate: payDate,
        memo: `Vendor payment ${paymentNo} for ${billDoc.billNo}`,
        lines: jLines,
        meta: { vendorBillId: String(billDoc._id), billNo: billDoc.billNo, vendorId: String(billDoc.vendorId), method, amount: initialPayAmount },
        actorId,
        actorName,
        session,
        optional: true,
      });

      paidNow = initialPayAmount;
    }
  }

  return { vendorBillId: billDoc._id, paidNow };
}

export async function submitTravelInvoiceForApprovalAtomic(params: {
  invoiceId: string;
  actorId: string;
  actorName: string;
}) {
  const inv = await TravelInvoice.findOne({ _id: params.invoiceId, isVoided: false });
  if (!inv) throw new Error("invoice_not_found");
  const cur = String(inv.approvalStatus || "approved");
  if (cur === "approved") return { invoice: inv.toObject(), deduplicated: true };
  if (cur === "rejected" || cur === "cancelled") throw new Error("invoice_cannot_submit");

  inv.approvalStatus = "pending_approval";
  inv.submittedAt = new Date();
  inv.submittedBy = params.actorId as never;
  await inv.save();

  await recordTravelAudit({
    module: "invoices",
    entityType: "TravelInvoice",
    entityId: String(inv._id),
    action: "submit_for_approval",
    summary: `Submitted invoice ${inv.invoiceNo} for administrative approval`,
    actorId: params.actorId,
    actorName: params.actorName,
  });

  return { invoice: inv.toObject(), deduplicated: false };
}

export async function approveTravelInvoiceAtomic(params: {
  invoiceId: string;
  actorId: string;
  actorName: string;
  commissionOverride?: { amount?: number; reason?: string };
}) {
  const result = await runInTransaction(async (session?: ClientSession) => {
    const inv = await TravelInvoice.findOne({ _id: params.invoiceId, isVoided: false }).session(session || null);
    if (!inv) throw new Error("invoice_not_found");

    const curStatus = String(inv.approvalStatus || "approved");
    if (curStatus === "approved") {
      return { invoice: inv.toObject(), deduplicated: true };
    }
    if (curStatus === "rejected" || curStatus === "cancelled") {
      throw new Error("invoice_cannot_approve");
    }

    const purpose = (await WorkPurpose.findById(inv.purposeId).session(session || null).lean()) as {
      code?: string;
      name?: string;
    } | null;
    const passenger = (await Passenger.findById(inv.passengerId).select("fullName").session(session || null).lean()) as {
      fullName?: string;
    } | null;
    const accountingConfig = await getTravelAccountingConfig();
    const recognitionMode = resolveRecognitionModeForPurpose(accountingConfig?.recognition, {
      code: purpose?.code || inv.purposeCode,
      name: purpose?.name || inv.purposeName,
    });

    const totalAmount = roundMoney(inv.totalAmount || 0);
    const subtotal = roundMoney(inv.subtotal || 0);
    const discount = roundMoney(inv.discount || 0);
    const tax = roundMoney(inv.tax || 0);
    const invoiceDate = inv.invoiceDate ? new Date(inv.invoiceDate) : new Date();

    // 1. Post client receivable & bill ledger (once, idempotently)
    if (totalAmount > 0) {
      await AgentLedgerEntry.updateOne(
        { idempotencyKey: `bill-${String(inv._id)}` },
        {
          $setOnInsert: {
            agentId: inv.clientType === "agent" ? inv.agentId || undefined : undefined,
            clientType: inv.clientType || "direct",
            passengerId: inv.passengerId,
            invoiceId: inv._id,
            entryType: "bill",
            debit: totalAmount,
            credit: 0,
            referenceNo: inv.invoiceNo,
            note: `${inv.purposeName} invoice for ${passenger?.fullName || "Passenger"}`,
            entryDate: invoiceDate,
            idempotencyKey: `bill-${String(inv._id)}`,
            createdBy: params.actorId,
          },
        },
        { upsert: true, ...(session ? { session } : {}) },
      );
    }

    await postTravelJournal({
      postingKey: `invoice:${String(inv._id)}:issue`,
      action: "issue",
      sourceType: "TravelInvoice",
      sourceId: String(inv._id),
      sourceNo: inv.invoiceNo,
      entryDate: invoiceDate,
      memo: `Approved invoice ${inv.invoiceNo} — ${inv.purposeName}`,
      lines:
        recognitionMode === "completion"
          ? [
              { role: "receivable", debit: totalAmount, memo: `Invoice due ${inv.invoiceNo}` },
              { role: "deferredRevenue", credit: roundMoney(subtotal - discount), memo: `Deferred revenue ${inv.invoiceNo}` },
              ...(tax > 0 ? [{ role: "taxPayable" as const, credit: tax, memo: "Invoice tax" }] : []),
            ]
          : [
              { role: "receivable", debit: totalAmount, memo: `Invoice due ${inv.invoiceNo}` },
              { role: inv.purposeCode === "air_ticket" ? "ticketRevenue" : "revenue", credit: subtotal, memo: `${inv.purposeName} revenue` },
              ...(discount > 0 ? [{ role: "discount" as const, debit: discount, memo: "Invoice discount" }] : []),
              ...(tax > 0 ? [{ role: "taxPayable" as const, credit: tax, memo: "Invoice tax" }] : []),
            ],
      meta: {
        invoiceNo: inv.invoiceNo,
        purposeCode: inv.purposeCode,
        passengerId: String(inv.passengerId),
        clientType: inv.clientType,
        agentId: inv.agentId ? String(inv.agentId) : null,
        totalAmount,
      },
      actorId: params.actorId,
      actorName: params.actorName,
      session,
      optional: true,
    });

    // 2. Allocate any pre-approval client advance receipts without moving Cash/Bank twice
    const advList = Array.isArray(inv.advancePayments) ? (inv.advancePayments as Array<Record<string, unknown>>) : [];
    for (let idx = 0; idx < advList.length; idx += 1) {
      const adv = advList[idx];
      if (adv.allocatedOnApproval) continue;
      const amt = roundMoney(Number(adv.amount || 0));
      if (amt <= 0) continue;
      const rcpNo = String(adv.receiptNo || `ADV-${idx + 1}`);
      const payId = adv.paymentId || new mongoose.Types.ObjectId();

      await AgentLedgerEntry.updateOne(
        { idempotencyKey: `pay-ledger-${String(payId)}` },
        {
          $setOnInsert: {
            agentId: inv.clientType === "agent" ? inv.agentId || undefined : undefined,
            clientType: inv.clientType || "direct",
            passengerId: inv.passengerId,
            invoiceId: inv._id,
            paymentId: payId,
            entryType: "payment",
            debit: 0,
            credit: amt,
            referenceNo: rcpNo,
            note: `Allocated pre-approval advance ${rcpNo}`,
            entryDate: adv.paymentDate ? new Date(String(adv.paymentDate)) : invoiceDate,
            idempotencyKey: `pay-ledger-${String(payId)}`,
            createdBy: params.actorId,
          },
        },
        { upsert: true, ...(session ? { session } : {}) },
      );

      await postTravelJournal({
        postingKey: `invoice:${String(inv._id)}:allocate_advance:${idx}`,
        action: "allocate_advance",
        sourceType: "TravelInvoice",
        sourceId: String(inv._id),
        sourceNo: rcpNo,
        entryDate: invoiceDate,
        memo: `Allocate advance ${rcpNo} to approved invoice ${inv.invoiceNo}`,
        lines: [
          { role: "advances", debit: amt, memo: `Clear client advance ${rcpNo}` },
          { role: "receivable", credit: amt, memo: `Reduce receivable ${inv.invoiceNo}` },
        ],
        meta: { invoiceId: String(inv._id), invoiceNo: inv.invoiceNo, receiptNo: rcpNo, amount: amt },
        actorId: params.actorId,
        actorName: params.actorName,
        session,
        optional: true,
      });

      adv.allocatedOnApproval = true;
    }
    inv.advancePayments = advList;

    // 3. Materialize vendor bills & initial vendor payments cleanly (skip already-created VendorBills)
    const allocations = Array.isArray(inv.vendorAllocations)
      ? (inv.vendorAllocations as VendorAllocationDoc[])
      : [];
    for (let idx = 0; idx < allocations.length; idx += 1) {
      const mat = await materializeVendorAllocation({
        allocation: allocations[idx],
        index: idx,
        invoiceId: inv._id,
        invoiceNo: inv.invoiceNo,
        passengerId: inv.passengerId,
        purposeCode: inv.purposeCode,
        defaultDate: invoiceDate,
        actorId: params.actorId,
        actorName: params.actorName,
        session,
        allowInitialPayment: true,
      });
      if (mat.vendorBillId) {
        allocations[idx].vendorBillId = mat.vendorBillId;
      }
    }
    inv.vendorAllocations = allocations;

    inv.approvalStatus = "approved";
    inv.approvedAt = new Date();
    inv.approvedBy = params.actorId as never;
    inv.approvedByName = params.actorName;
    await inv.save(session ? { session } : undefined);

    await recordTravelAudit({
      module: "invoices",
      entityType: "TravelInvoice",
      entityId: String(inv._id),
      action: "approve",
      summary: `Approved Smart Invoice ${inv.invoiceNo} (${totalAmount} BDT) and posted ledger entries`,
      meta: { invoiceNo: inv.invoiceNo, totalAmount, vendorCount: allocations.length },
      actorId: params.actorId,
      actorName: params.actorName,
      session,
    });

    return { invoice: inv.toObject(), deduplicated: false };
  });

  if (!result.deduplicated) {
    try {
      const { applyCommissionForCreatedInvoice } = await import("@/lib/travel/commission-apply");
      const plan = (result.invoice as { commissionPlan?: { amount?: number; overrideReason?: string } | null })?.commissionPlan;
      await applyCommissionForCreatedInvoice({
        invoice: result.invoice as never,
        override: params.commissionOverride || (plan?.amount !== undefined ? { amount: plan.amount, reason: plan.overrideReason } : undefined),
        actorId: params.actorId,
        actorName: params.actorName,
      });
    } catch (err) {
      console.error("[invoice approve] commission error", err);
    }

    try {
      await autoGenerateSettlementsForApprovedInvoice({
        invoiceId: String(result.invoice._id),
        actorId: params.actorId,
        actorName: params.actorName,
      });
    } catch (err) {
      console.error("[invoice approve] settlement draft error", err);
    }
  }

  return result;
}

export async function rejectOrCancelTravelInvoiceAtomic(params: {
  invoiceId: string;
  action: "reject" | "cancel";
  reason?: string;
  actorId: string;
  actorName: string;
}) {
  const inv = await TravelInvoice.findOne({ _id: params.invoiceId, isVoided: false });
  if (!inv) throw new Error("invoice_not_found");
  const curStatus = String(inv.approvalStatus || "approved");
  if (params.action === "reject" && curStatus === "approved") {
    throw new Error("cannot_reject_approved_invoice");
  }
  if (params.action === "cancel" && Number(inv.paidAmount || 0) > 0) {
    throw new Error("cannot_cancel_paid_invoice");
  }

  if (params.action === "reject") {
    inv.approvalStatus = "rejected";
    inv.rejectedAt = new Date();
    inv.rejectedBy = params.actorId as never;
    inv.rejectionReason = String(params.reason || "").trim();
  } else {
    inv.approvalStatus = "cancelled";
    inv.isVoided = true;
    inv.voidReason = String(params.reason || "").trim();
    inv.cancelledAt = new Date();
    inv.cancelledBy = params.actorId as never;
    inv.cancellationReason = String(params.reason || "").trim();
  }
  await inv.save();

  await recordTravelAudit({
    module: "invoices",
    entityType: "TravelInvoice",
    entityId: String(inv._id),
    action: params.action,
    summary: `${params.action === "reject" ? "Rejected" : "Cancelled"} invoice ${inv.invoiceNo}${params.reason ? `: ${params.reason}` : ""}`,
    actorId: params.actorId,
    actorName: params.actorName,
  });

  return inv.toObject();
}
