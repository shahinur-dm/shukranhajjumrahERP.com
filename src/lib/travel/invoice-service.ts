import mongoose, { type ClientSession } from "mongoose";
import { runInTransaction } from "@/lib/db";
import { nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcBillStatus, calcInvoiceAmounts, roundMoney } from "@/lib/travel/money";
import { paymentAccountSnapshot, postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import {
  AgentLedgerEntry,
  HajjRegistration,
  Passenger,
  TravelAgent,
  TravelInvoice,
  TravelPayment,
  TravelVendor,
  UmrahGroup,
  UmrahGroupMember,
  VendorBill,
  WorkPurpose,
} from "@/models/travel";

export type CreateInvoiceInput = {
  purposeId: string;
  passengerId: string;
  clientType?: "agent" | "direct" | "walk_in";
  agentId?: string;
  umrahGroupId?: string;
  hajjRegistrationId?: string;
  serviceDetails?: Record<string, unknown>;
  subtotal: number;
  discount?: number;
  tax?: number;
  invoiceDate?: string;
  dueDate?: string;
  notes?: string;
  idempotencyKey?: string;
  initialPayment?: {
    amount: number;
    method: "cash" | "bank";
    bankAccountId?: string;
    bankName?: string;
    bankAccount?: string;
    transactionRef?: string;
    paymentDate?: string;
    note?: string;
  };
  vendorCostEntry?: {
    vendorId: string;
    totalCost: number;
    description?: string;
    dueDate?: string;
  };
  actorId: string;
  actorName: string;
};

export function sanitizeServiceDetails(purposeCode: string, raw: Record<string, unknown> = {}) {
  const details = { ...raw };
  // SRS requirement: Country field must be hidden and omitted for Umrah invoices
  if (purposeCode === "umrah") {
    delete details.country;
    delete details.visaCountry;
  }
  return details;
}

export async function createTravelInvoiceAtomic(input: CreateInvoiceInput) {
  if (input.idempotencyKey) {
    const existing = await TravelInvoice.findOne({ idempotencyKey: input.idempotencyKey }).lean();
    if (existing) {
      return { invoice: existing, deduplicated: true };
    }
  }

  const purpose = await WorkPurpose.findById(input.purposeId).lean() as {
    _id: mongoose.Types.ObjectId;
    code: string;
    name: string;
    isActive: boolean;
  } | null;
  if (!purpose) throw new Error("purpose_not_found");
  if (!purpose.isActive) throw new Error("purpose_inactive");

  const passenger = await Passenger.findOne({ _id: input.passengerId, isDeleted: false }).lean() as {
    _id: mongoose.Types.ObjectId;
    fullName: string;
    clientType?: "agent" | "direct" | "walk_in";
    agentId?: mongoose.Types.ObjectId;
  } | null;
  if (!passenger) throw new Error("passenger_not_found");

  const clientType = input.clientType || passenger.clientType || "direct";
  let resolvedAgentId: string | undefined = undefined;
  if (clientType === "agent") {
    const targetAgentId = input.agentId || (passenger.agentId ? String(passenger.agentId) : "");
    if (!targetAgentId) throw new Error("agent_required");
    const agent = await TravelAgent.findOne({ _id: targetAgentId, isDeleted: false }).lean();
    if (!agent) throw new Error("agent_not_found");
    resolvedAgentId = String(targetAgentId);
  }

  const details = sanitizeServiceDetails(purpose.code, input.serviceDetails || {});
  const initialPaid = Math.max(0, roundMoney(input.initialPayment?.amount || 0));
  const calc = calcInvoiceAmounts({
    subtotal: input.subtotal,
    discount: input.discount,
    tax: input.tax,
    paidAmount: initialPaid,
  });

  if (initialPaid > calc.totalAmount) {
    throw new Error("payment_exceeds_total");
  }

  if (input.vendorCostEntry && roundMoney(input.vendorCostEntry.totalCost) > 0) {
    const vendor = await TravelVendor.findOne({
      _id: input.vendorCostEntry.vendorId,
      isDeleted: false,
    }).lean();
    if (!vendor) throw new Error("vendor_not_found");
  }

  const result = await runInTransaction(async (session?: ClientSession) => {
    const invoiceNo = await nextTravelCode("travel_invoice_no", "SHU-INV", session);
    const invoiceDate = input.invoiceDate ? new Date(input.invoiceDate) : new Date();
    const dueDate = input.dueDate ? new Date(input.dueDate) : undefined;

    const [created] = await TravelInvoice.create(
      [
        {
          invoiceNo,
          purposeId: purpose._id,
          purposeCode: purpose.code,
          purposeName: purpose.name,
          passengerId: passenger._id,
          clientType,
          agentId: resolvedAgentId || undefined,
          umrahGroupId: input.umrahGroupId || undefined,
          hajjRegistrationId: input.hajjRegistrationId || undefined,
          serviceDetails: details,
          subtotal: calc.subtotal,
          discount: calc.discount,
          tax: calc.tax,
          totalAmount: calc.totalAmount,
          paidAmount: calc.paidAmount,
          outstandingAmount: calc.outstandingAmount,
          paymentStatus: calc.paymentStatus,
          invoiceDate,
          dueDate,
          notes: input.notes || "",
          idempotencyKey: input.idempotencyKey || undefined,
          createdBy: input.actorId,
        },
      ],
      session ? { session } : undefined,
    );

    if (calc.totalAmount > 0) {
      await AgentLedgerEntry.create(
        [
          {
            agentId: resolvedAgentId || undefined,
            clientType,
            passengerId: passenger._id,
            invoiceId: created._id,
            entryType: "bill",
            debit: calc.totalAmount,
            credit: 0,
            referenceNo: invoiceNo,
            note: `${purpose.name} invoice for ${passenger.fullName}`,
            entryDate: invoiceDate,
            idempotencyKey: `bill-${created._id}`,
            createdBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );
    }

    if (calc.paidAmount > 0 && input.initialPayment) {
      const receiptNo = await nextTravelCode("travel_receipt_no", "SHU-RCP", session);
      const payDate = input.initialPayment.paymentDate
        ? new Date(input.initialPayment.paymentDate)
        : invoiceDate;
      const payMethod = input.initialPayment.method || "cash";
      const wallet = await resolvePaymentAccount({
        method: payMethod,
        bankAccountId: input.initialPayment.bankAccountId,
        session,
      });
      const walletSnap = payMethod === "bank" ? paymentAccountSnapshot(wallet) : null;
      const [payDoc] = await TravelPayment.create(
        [
          {
            receiptNo,
            invoiceId: created._id,
            passengerId: passenger._id,
            clientType,
            agentId: resolvedAgentId || undefined,
            amount: calc.paidAmount,
            method: payMethod,
            bankAccountId: walletSnap?.bankAccountId,
            bankName: walletSnap?.bankName || "",
            bankAccount: walletSnap?.bankAccount || "",
            transactionRef: input.initialPayment.transactionRef || "",
            paymentDate: payDate,
            note: input.initialPayment.note || "",
            idempotencyKey: `init-pay-${created._id}`,
            createdBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );
      await postAccountMovement({
        account: wallet,
        direction: "in",
        amount: calc.paidAmount,
        sourceType: "travel_invoice_payment",
        sourceId: payDoc._id,
        sourceNo: receiptNo,
        referenceType: "invoice",
        referenceId: created._id,
        referenceNo: invoiceNo,
        transactionRef: input.initialPayment.transactionRef || "",
        entryDate: payDate,
        note: input.initialPayment.note || `Payment for ${invoiceNo}`,
        actorId: input.actorId,
        actorName: input.actorName,
        session,
      });

      await AgentLedgerEntry.create(
        [
          {
            agentId: resolvedAgentId || undefined,
            clientType,
            passengerId: passenger._id,
            invoiceId: created._id,
            paymentId: payDoc._id,
            entryType: "payment",
            debit: 0,
            credit: calc.paidAmount,
            referenceNo: receiptNo,
            note: `Payment via ${payDoc.method}`,
            entryDate: payDate,
            idempotencyKey: `pay-ledger-${payDoc._id}`,
            createdBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );
    }

    if (input.vendorCostEntry && roundMoney(input.vendorCostEntry.totalCost) > 0) {
      const billNo = await nextTravelCode("travel_vendor_bill_no", "SHU-VB", session);
      const billState = calcBillStatus(input.vendorCostEntry.totalCost, 0);
      await VendorBill.create(
        [
          {
            billNo,
            vendorId: input.vendorCostEntry.vendorId,
            passengerId: passenger._id,
            invoiceId: created._id,
            serviceType: purpose.code,
            description:
              input.vendorCostEntry.description || `${purpose.name} vendor cost (${invoiceNo})`,
            totalCost: billState.totalCost,
            paidAmount: 0,
            outstandingAmount: billState.outstandingAmount,
            status: "unpaid",
            billDate: invoiceDate,
            dueDate: input.vendorCostEntry.dueDate
              ? new Date(input.vendorCostEntry.dueDate)
              : undefined,
            idempotencyKey: `vb-${created._id}`,
            createdBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );
    }

    await recordTravelAudit({
      module: "invoices",
      entityType: "TravelInvoice",
      entityId: String(created._id),
      action: "create",
      summary: `Created ${purpose.name} invoice ${invoiceNo} (${calc.totalAmount} BDT)`,
      meta: { invoiceNo, totalAmount: calc.totalAmount, paidAmount: calc.paidAmount },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    return { invoice: created.toObject(), deduplicated: false };
  });

  return result;
}

export async function recordTravelPaymentAtomic(input: {
  invoiceId: string;
  amount: number;
  method: "cash" | "bank";
  bankAccountId?: string;
  bankName?: string;
  bankAccount?: string;
  transactionRef?: string;
  paymentDate?: string;
  note?: string;
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
}) {
  if (input.idempotencyKey) {
    const existing = await TravelPayment.findOne({ idempotencyKey: input.idempotencyKey }).lean();
    if (existing) return { payment: existing, deduplicated: true };
  }

  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("invalid_amount");

  try {
    return await runInTransaction(async (session?: ClientSession) => {
      const existingInv = await TravelInvoice.findOne({ _id: input.invoiceId, isVoided: false })
        .session(session || null)
        .lean() as {
        _id: unknown;
        invoiceNo: string;
        passengerId: unknown;
        clientType: "direct" | "agent" | "walk_in";
        agentId?: unknown;
        hajjRegistrationId?: unknown;
        subtotal: number;
        discount: number;
        tax: number;
        paidAmount: number;
        outstandingAmount: number;
      } | null;
      if (!existingInv) throw new Error("invoice_not_found");

      const nextCalc = calcInvoiceAmounts({
        subtotal: existingInv.subtotal,
        discount: existingInv.discount,
        tax: existingInv.tax,
        paidAmount: roundMoney(existingInv.paidAmount) + amount,
      });

      // Atomic outstanding check & update prevents over-collection under concurrent submissions
      const invoice = await TravelInvoice.findOneAndUpdate(
        {
          _id: input.invoiceId,
          isVoided: false,
          outstandingAmount: { $gte: roundMoney(amount - 0.005) },
        },
        {
          $set: {
            paidAmount: nextCalc.paidAmount,
            outstandingAmount: nextCalc.outstandingAmount,
            paymentStatus: nextCalc.paymentStatus,
          },
        },
        { new: true, session },
      );
      if (!invoice) throw new Error("payment_exceeds_outstanding");

      const wallet = await resolvePaymentAccount({
        method: input.method,
        bankAccountId: input.bankAccountId,
        session,
      });
      const receiptNo = await nextTravelCode("travel_receipt_no", "SHU-RCP", session);
      const payDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
      const walletSnap = input.method === "bank" ? paymentAccountSnapshot(wallet) : null;

      const [payment] = await TravelPayment.create(
        [
          {
            receiptNo,
            invoiceId: invoice._id,
            passengerId: invoice.passengerId,
            clientType: invoice.clientType,
            agentId: invoice.agentId || undefined,
            amount,
            method: input.method,
            bankAccountId: walletSnap?.bankAccountId,
            bankName: walletSnap?.bankName || "",
            bankAccount: walletSnap?.bankAccount || "",
            transactionRef: String(input.transactionRef || "").trim(),
            paymentDate: payDate,
            note: input.note || "",
            idempotencyKey: input.idempotencyKey || undefined,
            createdBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );

      await postAccountMovement({
        account: wallet,
        direction: "in",
        amount,
        sourceType: "travel_invoice_payment",
        sourceId: payment._id,
        sourceNo: receiptNo,
        referenceType: "invoice",
        referenceId: invoice._id,
        referenceNo: invoice.invoiceNo,
        transactionRef: String(input.transactionRef || "").trim(),
        entryDate: payDate,
        note: input.note || `Payment for ${invoice.invoiceNo}`,
        actorId: input.actorId,
        actorName: input.actorName,
        session,
      });

      await AgentLedgerEntry.create(
        [
          {
            agentId: invoice.agentId || undefined,
            clientType: invoice.clientType,
            passengerId: invoice.passengerId,
            invoiceId: invoice._id,
            paymentId: payment._id,
            entryType: "payment",
            debit: 0,
            credit: amount,
            referenceNo: receiptNo,
            note: input.note || `Payment via ${input.method}`,
            entryDate: payDate,
            idempotencyKey: `pay-ledger-${payment._id}`,
            createdBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );

      if (invoice.hajjRegistrationId) {
        const reg = await HajjRegistration.findById(invoice.hajjRegistrationId).session(session || null);
        if (reg) {
          await applyPaymentToHajjInstallments(reg, amount, receiptNo, payDate, session);
        }
      }

      await recordTravelAudit({
        module: "payments",
        entityType: "TravelPayment",
        entityId: String(payment._id),
        action: "create",
        summary: `Recorded ${amount} BDT payment (${receiptNo}) for ${invoice.invoiceNo}`,
        meta: { invoiceId: String(invoice._id), amount, method: input.method, accountId: String(wallet._id) },
        actorId: input.actorId,
        actorName: input.actorName,
        session,
      });

      return { payment: payment.toObject(), invoice: invoice.toObject(), deduplicated: false };
    });
  } catch (err: unknown) {
    if (input.idempotencyKey && (err as { code?: number })?.code === 11000) {
      const winner = await TravelPayment.findOne({ idempotencyKey: input.idempotencyKey }).lean();
      if (winner) return { payment: winner, deduplicated: true };
    }
    throw err;
  }
}

export async function applyPaymentToHajjInstallments(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  reg: any,
  amount: number,
  paymentRef: string,
  paidAt: Date,
  session?: ClientSession,
) {
  let remainingToAllocate = roundMoney(amount);
  for (const inst of reg.installments) {
    if (remainingToAllocate <= 0) break;
    const due = roundMoney(inst.amountDue - inst.amountPaid);
    if (due <= 0) continue;
    const take = Math.min(due, remainingToAllocate);
    inst.amountPaid = roundMoney(inst.amountPaid + take);
    inst.paidAt = paidAt;
    inst.paymentRef = paymentRef;
    inst.status =
      inst.amountPaid >= inst.amountDue
        ? "paid"
        : inst.amountPaid > 0
          ? "partial"
          : "unpaid";
    remainingToAllocate = roundMoney(remainingToAllocate - take);
  }
  reg.paidAmount = roundMoney(
    Math.min(reg.totalPackagePrice, roundMoney(reg.paidAmount) + roundMoney(amount)),
  );
  reg.remainingAmount = Math.max(0, roundMoney(reg.totalPackagePrice - reg.paidAmount));
  reg.status =
    reg.remainingAmount <= 0 ? "paid" : reg.paidAmount > 0 ? "partial" : "unpaid";
  await reg.save(session ? { session } : undefined);
}

export async function assignPassengerToUmrahGroupAtomic(input: {
  groupId: string;
  passengerId: string;
  packageSubOption?: string;
  agreedPrice?: number;
  notes?: string;
  actorId: string;
  actorName: string;
}) {
  const group = await UmrahGroup.findOne({ _id: input.groupId, isDeleted: false }).lean() as {
    _id: mongoose.Types.ObjectId;
    groupName: string;
    groupCode: string;
    packageName: string;
    packagePrice: number;
    paxLimit: number;
    departureDate?: Date;
  } | null;
  if (!group) throw new Error("group_not_found");

  const passenger = await Passenger.findOne({ _id: input.passengerId, isDeleted: false }).lean() as {
    _id: mongoose.Types.ObjectId;
    fullName: string;
    clientType?: "agent" | "direct" | "walk_in";
    agentId?: mongoose.Types.ObjectId;
  } | null;
  if (!passenger) throw new Error("passenger_not_found");

  const dup = await UmrahGroupMember.findOne({
    groupId: group._id,
    passengerId: passenger._id,
  }).lean();
  if (dup) throw new Error("duplicate_group_member");

  const occupied = await UmrahGroupMember.countDocuments({ groupId: group._id });
  if (occupied >= Number(group.paxLimit || 0)) {
    throw new Error("group_capacity_exceeded");
  }

  const umrahPurpose = await WorkPurpose.findOne({ code: "umrah" }).lean() as {
    _id: mongoose.Types.ObjectId;
    name: string;
  } | null;
  if (!umrahPurpose) throw new Error("umrah_purpose_missing");

  const price = roundMoney(
    input.agreedPrice != null ? input.agreedPrice : group.packagePrice,
  );
  const idempotencyKey = `umrah-grp-${group._id}-pax-${passenger._id}`;

  // Create/reuse idempotent invoice first or inside transaction
  const invResult = await createTravelInvoiceAtomic({
    purposeId: String(umrahPurpose._id),
    passengerId: String(passenger._id),
    clientType: passenger.clientType || "direct",
    agentId: passenger.agentId ? String(passenger.agentId) : undefined,
    umrahGroupId: String(group._id),
    serviceDetails: {
      umrahPackage: group.packageName,
      packageSubOption: input.packageSubOption || "",
      groupName: group.groupName,
      groupCode: group.groupCode,
      travelDate: group.departureDate
        ? new Date(group.departureDate).toISOString().slice(0, 10)
        : "",
    },
    subtotal: price,
    notes: `Auto-generated for Umrah group ${group.groupCode} (${group.groupName})`,
    idempotencyKey,
    actorId: input.actorId,
    actorName: input.actorName,
  });

  const member = await UmrahGroupMember.create({
    groupId: group._id,
    passengerId: passenger._id,
    packageSubOption: input.packageSubOption || "",
    agreedPrice: price,
    invoiceId: (invResult.invoice as { _id: mongoose.Types.ObjectId })._id,
    notes: input.notes || "",
    assignedBy: input.actorId,
  });

  const newOccupied = occupied + 1;
  if (newOccupied >= group.paxLimit) {
    await UmrahGroup.updateOne({ _id: group._id }, { $set: { status: "full" } });
  }

  await recordTravelAudit({
    module: "umrah",
    entityType: "UmrahGroupMember",
    entityId: String(member._id),
    action: "assign",
    summary: `Assigned ${passenger.fullName} to ${group.groupCode} (Invoice linked)`,
    meta: { groupId: String(group._id), passengerId: String(passenger._id), price },
    actorId: input.actorId,
    actorName: input.actorName,
  });

  return { member: member.toObject(), invoice: invResult.invoice };
}
