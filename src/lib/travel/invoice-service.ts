import mongoose, { type ClientSession } from "mongoose";
import { runInTransaction } from "@/lib/db";
import { nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { acquireOperationLock, releaseOperationLock } from "@/lib/travel/operation-locks";
import { ActiveMembershipError, findActiveUmrahMemberships } from "@/lib/travel/umrah-membership";
import { calcBillStatus, calcInvoiceAmounts, roundMoney } from "@/lib/travel/money";
import { paymentAccountSnapshot, postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod, type TravelPaymentMethod } from "@/lib/travel/payment-methods";
import {
  applyShareAllocations,
  assertShareTotalsMatchParent,
  resolveShareAllocations,
  type RequestedShareAllocation,
  type ShareAllocation,
  type ShareLike,
} from "@/lib/travel/passenger-shares";
import { getTravelAccountingConfig, postTravelJournal } from "@/lib/travel/accounting";
import { assertAccountingPeriodOpen } from "@/lib/travel/period-lock";
import { validatePurposeDetails, type PurposeFieldDef } from "@/lib/travel/purpose-schema";
import { resolveRecognitionModeForPurpose } from "@/lib/travel/recognition-policy";
import { JournalEntry } from "@/models";
import {
  AgentLedgerEntry,
  HajjRegistration,
  Passenger,
  TravelAgent,
  TravelCompletionRecord,
  TravelCreditNote,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  TravelRefund,
  TravelVendor,
  UmrahGroup,
  UmrahGroupMember,
  VendorBill,
  VendorPayment,
  WorkPurpose,
} from "@/models/travel";

export type ServiceItemInput = {
  sourceTaskId?: string;
  serviceType: string;
  description?: string;
  quantity?: number;
  unitPrice: number;
  discount?: number;
  tax?: number;
  serviceDate?: string;
};

export type VendorCostRowInput = {
  vendorId: string;
  serviceType?: string;
  description?: string;
  vendorRef?: string;
  totalCost: number;
  previouslyPaid?: number;
  newPayAmount?: number;
  paymentMethod?: TravelPaymentMethod;
  bankAccountId?: string;
  paymentDate?: string;
  transactionRef?: string;
  notes?: string;
  dueDate?: string;
  existingVendorBillId?: string;
};

export type PassengerShareInput = {
  passengerId: string;
  packageRate?: number;
  items?: Array<{
    description?: string;
    serviceType?: string;
    quantity?: number;
    unitPrice?: number;
    amount?: number;
    discount?: number;
  }>;
  subtotal?: number;
  discount?: number;
  tax?: number;
  note?: string;
};

export type CreateInvoiceInput = {
  purposeId: string;
  passengerId: string;
  /** When provided, the invoice is a consolidated multi-passenger invoice. */
  passengerShares?: PassengerShareInput[];
  clientType?: "agent" | "direct" | "walk_in";
  agentId?: string;
  umrahGroupId?: string;
  hajjRegistrationId?: string;
  /** Originating confirmed sales order, when the invoice is created through the Sales bridge. */
  salesOrderId?: string;
  salesReferenceNo?: string;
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
    method: TravelPaymentMethod;
    bankAccountId?: string;
    bankName?: string;
    bankAccount?: string;
    transactionRef?: string;
    paymentDate?: string;
    note?: string;
    payerAgentId?: string;
    passengerAllocations?: RequestedShareAllocation[];
  };
  /** Historical Sales payments carried into the invoice as already settled; no cash/bank movement is posted. */
  carriedSalesPayments?: Array<{
    method?: string;
    amount: number;
    paidAt?: string;
    reference?: string;
    note?: string;
    salePaymentIndex?: number;
  }>;
  historicalPaymentApprovalReference?: string;
  vendorCostEntry?: {
    vendorId: string;
    totalCost: number;
    description?: string;
    dueDate?: string;
  };
  vendorEntries?: VendorCostRowInput[];
  serviceItems?: ServiceItemInput[];
  approvalStatus?: "draft" | "pending_approval" | "approved";
  source?: "manual" | "pax_auto" | "umrah_group" | "hajj" | "sales_bridge";
  actorId: string;
  actorName: string;
  commissionOverride?: { amount?: number; reason?: string };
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

/**
 * A payment can record an independent paying agent separately from the invoice's
 * billed agent. This only stores the payer; it never creates an agent receivable.
 */
async function resolvePayerAgentId(raw: unknown): Promise<string | undefined> {
  const value = String(raw || "").trim();
  if (!value) return undefined;
  if (!mongoose.isValidObjectId(value)) throw new Error("payer_agent_not_found");
  const agent = await TravelAgent.findOne({ _id: value, isDeleted: false }).select("_id").lean();
  if (!agent) throw new Error("payer_agent_not_found");
  return String(agent._id);
}

function normalizeShareItems(rawItems: PassengerShareInput["items"]) {
  return (rawItems || [])
    .map((item) => {
      const quantity = Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 1;
      const unitPrice = roundMoney(Number(item.unitPrice || 0));
      const amount = roundMoney(item.amount !== undefined ? Number(item.amount || 0) : quantity * unitPrice);
      return {
        description: String(item.description || "").trim(),
        serviceType: String(item.serviceType || "").trim(),
        quantity,
        unitPrice,
        amount,
        discount: roundMoney(Number(item.discount || 0)),
      };
    })
    .filter((item) => item.amount > 0 || item.description);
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
    paxCode?: string;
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
  const carriedLines = (input.carriedSalesPayments || [])
    .map((line, index) => ({
      method: String(line.method || "cash"),
      amount: roundMoney(line.amount || 0),
      paidAt: line.paidAt ? new Date(line.paidAt) : undefined,
      reference: String(line.reference || ""),
      note: String(line.note || ""),
      salePaymentIndex: Number.isFinite(Number(line.salePaymentIndex)) ? Number(line.salePaymentIndex) : index,
    }))
    .filter((line) => line.amount > 0);
  const carriedTotal = roundMoney(carriedLines.reduce((sum, line) => sum + line.amount, 0));
  if (carriedLines.some((line) => !Number.isFinite(line.amount) || line.amount <= 0)) throw new Error("invalid_carried_payment");
  if (carriedTotal > 0) {
    const config = await getTravelAccountingConfig();
    if (!config?.accounts?.salesPaymentClearing) throw new Error("sales_payment_clearing_mapping_required");
    if (!String(input.historicalPaymentApprovalReference || "").trim()) throw new Error("historical_payment_approval_required");
  }
  const accountingConfig = await getTravelAccountingConfig();
  // Per-service policy (fallback: legacy global mode; no approvedAt = invoice issue).
  const recognitionMode: "invoice_issue" | "completion" = resolveRecognitionModeForPurpose(
    accountingConfig?.recognition,
    { code: purpose.code, name: purpose.name },
  );

  // Multi-passenger invoice shares. When shares exist, every parent total is derived from
  // the sum of shares so the consolidated invoice can never drift from passenger balances.
  const shareDocs: Array<Record<string, unknown>> = [];
  let initialShareAllocations: ShareAllocation[] = [];
  if (Array.isArray(input.passengerShares) && input.passengerShares.length > 0) {
    if (carriedTotal > 0) throw new Error("carried_payment_not_supported_for_shared_invoice");
    const shareInputs = input.passengerShares;
    const requestedPassengerIds = shareInputs.map((share) => String(share.passengerId || "").trim());
    if (requestedPassengerIds.some((id) => !mongoose.isValidObjectId(id))) throw new Error("passenger_not_found");
    if (new Set(requestedPassengerIds).size !== requestedPassengerIds.length) throw new Error("duplicate_passenger_share");
    if (requestedPassengerIds[0] !== String(input.passengerId)) {
      throw new Error("primary_passenger_must_be_first_share");
    }
    const paxRows = await Passenger.find({
      _id: { $in: requestedPassengerIds },
      isDeleted: false,
    })
      .select("fullName paxCode")
      .lean() as Array<{ _id: mongoose.Types.ObjectId; fullName?: string; paxCode?: string }>;
    if (paxRows.length !== requestedPassengerIds.length) throw new Error("passenger_not_found");
    const paxMap = new Map(paxRows.map((row) => [String(row._id), row]));

    for (let index = 0; index < shareInputs.length; index += 1) {
      const share = shareInputs[index];
      const pax = paxMap.get(requestedPassengerIds[index]);
      if (!pax) throw new Error("passenger_not_found");
      const items = normalizeShareItems(share.items);
      const itemSubtotal = roundMoney(items.reduce((sum, item) => sum + item.amount, 0));
      const itemDiscount = roundMoney(items.reduce((sum, item) => sum + item.discount, 0));
      const explicitSubtotal = share.subtotal !== undefined && share.subtotal !== null ? roundMoney(Number(share.subtotal || 0)) : null;
      let subtotal = explicitSubtotal ?? (items.length ? itemSubtotal : roundMoney(Number(share.packageRate || 0)));
      if (explicitSubtotal === null && items.length === 0 && !Number(share.packageRate || 0)) {
        throw new Error("share_subtotal_required");
      }
      const discount = share.discount !== undefined && share.discount !== null ? roundMoney(Number(share.discount || 0)) : itemDiscount;
      const tax = roundMoney(Number(share.tax || 0));
      if (!Number.isFinite(subtotal) || subtotal < 0 || discount < 0 || tax < 0) throw new Error("invalid_share_amount");
      subtotal = roundMoney(subtotal);
      const shareCalc = calcInvoiceAmounts({ subtotal, discount, tax, paidAmount: 0 });
      shareDocs.push({
        _id: new mongoose.Types.ObjectId(),
        passengerId: pax._id,
        passengerName: String(pax.fullName || ""),
        paxCode: String(pax.paxCode || ""),
        packageRate: roundMoney(Number(share.packageRate || subtotal)),
        items,
        subtotal: shareCalc.subtotal,
        discount: shareCalc.discount,
        tax: shareCalc.tax,
        totalAmount: shareCalc.totalAmount,
        paidAmount: 0,
        outstandingAmount: shareCalc.totalAmount,
        paymentStatus: "unpaid",
        note: String(share.note || ""),
        sortOrder: index,
      });
    }

    if (initialPaid > 0) {
      const resolvedInitial = resolveShareAllocations(
        shareDocs as unknown as ShareLike[],
        initialPaid,
        "payment",
        input.initialPayment?.passengerAllocations,
      );
      applyShareAllocations(shareDocs as unknown as ShareLike[], resolvedInitial.allocations, "payment");
      initialShareAllocations = resolvedInitial.allocations;
    }
  }

  const derivedSubtotal = shareDocs.length
    ? roundMoney(shareDocs.reduce((sum, share) => sum + Number(share.subtotal || 0), 0))
    : input.subtotal;
  const derivedDiscount = shareDocs.length
    ? roundMoney(shareDocs.reduce((sum, share) => sum + Number(share.discount || 0), 0))
    : input.discount;
  const derivedTax = shareDocs.length
    ? roundMoney(shareDocs.reduce((sum, share) => sum + Number(share.tax || 0), 0))
    : input.tax;
  if (shareDocs.length) {
    if (Number(input.subtotal || 0) > 0 && Math.abs(roundMoney(Number(input.subtotal)) - derivedSubtotal) > 0.01) {
      throw new Error("invoice_total_mismatch");
    }
    if (Number(input.discount || 0) > 0 && Math.abs(roundMoney(Number(input.discount)) - roundMoney(Number(derivedDiscount || 0))) > 0.01) {
      throw new Error("invoice_total_mismatch");
    }
    if (Number(input.tax || 0) > 0 && Math.abs(roundMoney(Number(input.tax)) - roundMoney(Number(derivedTax || 0))) > 0.01) {
      throw new Error("invoice_total_mismatch");
    }
  }
  const calc = calcInvoiceAmounts({
    subtotal: derivedSubtotal,
    discount: derivedDiscount,
    tax: derivedTax,
    paidAmount: roundMoney(initialPaid + carriedTotal),
  });

  if (roundMoney(initialPaid + carriedTotal) > calc.totalAmount) {
    throw new Error("payment_exceeds_total");
  }
  if (shareDocs.length) {
    assertShareTotalsMatchParent(
      {
        subtotal: calc.subtotal,
        discount: calc.discount,
        tax: calc.tax,
        totalAmount: calc.totalAmount,
        paidAmount: calc.paidAmount,
        outstandingAmount: calc.outstandingAmount,
      },
      shareDocs as unknown as ShareLike[],
    );
  }
  const initialPayerAgentId = await resolvePayerAgentId(input.initialPayment?.payerAgentId);

  const normalizedVendors: VendorCostRowInput[] = (
    Array.isArray(input.vendorEntries) && input.vendorEntries.length > 0
      ? input.vendorEntries
      : input.vendorCostEntry && roundMoney(input.vendorCostEntry.totalCost) > 0
        ? [{ vendorId: input.vendorCostEntry.vendorId, totalCost: input.vendorCostEntry.totalCost, description: input.vendorCostEntry.description, dueDate: input.vendorCostEntry.dueDate, serviceType: purpose.code }]
        : []
  ).filter((v) => v.vendorId && roundMoney(v.totalCost) > 0);

  const vendorNameMap = new Map<string, string>();
  if (normalizedVendors.length > 0) {
    const vIds = Array.from(new Set(normalizedVendors.map((v) => String(v.vendorId))));
    const foundVendors = await TravelVendor.find({ _id: { $in: vIds }, isDeleted: false }).select("name").lean() as Array<{ _id: unknown; name?: string }>;
    if (foundVendors.length !== vIds.length) throw new Error("vendor_not_found");
    for (const fv of foundVendors) vendorNameMap.set(String(fv._id), String(fv.name || ""));
  }

  const targetApproval: "draft" | "pending_approval" | "approved" =
    input.approvalStatus === "draft" || input.approvalStatus === "pending_approval"
      ? input.approvalStatus
      : "approved";

  const normalizedServiceItems = (input.serviceItems || []).map((item) => {
    const qty = Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0 ? Number(item.quantity) : 1;
    const unitPrice = roundMoney(item.unitPrice || 0);
    const disc = roundMoney(item.discount || 0);
    const tx = roundMoney(item.tax || 0);
    const net = roundMoney(Math.max(0, qty * unitPrice - disc + tx));
    return {
      sourceTaskId: item.sourceTaskId && mongoose.isValidObjectId(item.sourceTaskId) ? item.sourceTaskId : undefined,
      serviceType: String(item.serviceType || purpose.code),
      description: String(item.description || "").trim(),
      quantity: qty,
      unitPrice,
      discount: disc,
      tax: tx,
      netAmount: net,
      serviceDate: item.serviceDate ? new Date(item.serviceDate) : undefined,
    };
  });

  try {
    const result = await runInTransaction(async (session?: ClientSession) => {
      const invoiceNo = await nextTravelCode("travel_invoice_no", "SHU-INV", session);
      const invoiceDate = input.invoiceDate ? new Date(input.invoiceDate) : new Date();
      const dueDate = input.dueDate ? new Date(input.dueDate) : undefined;

      const vendorAllocationDocs = normalizedVendors.map((v) => ({
        vendorId: v.vendorId,
        vendorName: vendorNameMap.get(String(v.vendorId)) || "",
        serviceType: v.serviceType || purpose.code,
        description: String(v.description || `${purpose.name} vendor cost (${invoiceNo})`).trim(),
        vendorRef: String(v.vendorRef || "").trim(),
        totalCost: roundMoney(v.totalCost),
        previouslyPaid: roundMoney(v.previouslyPaid || 0),
        initialPayAmount: roundMoney(v.newPayAmount || 0),
        initialPayMethod: v.paymentMethod || "cash",
        initialBankAccountId: v.bankAccountId || null,
        initialPaymentDate: v.paymentDate ? new Date(v.paymentDate) : invoiceDate,
        initialPaymentRef: String(v.transactionRef || "").trim(),
        notes: String(v.notes || "").trim(),
        vendorBillId: v.existingVendorBillId && mongoose.isValidObjectId(v.existingVendorBillId) ? v.existingVendorBillId : null,
      }));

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
            salesOrderId: input.salesOrderId || undefined,
            serviceDetails: details,
            ...(shareDocs.length ? { passengerShares: shareDocs } : {}),
            approvalStatus: targetApproval,
            source: input.source || "manual",
            submittedAt: targetApproval === "pending_approval" ? new Date() : null,
            submittedBy: targetApproval === "pending_approval" ? input.actorId : null,
            approvedAt: targetApproval === "approved" ? new Date() : null,
            approvedBy: targetApproval === "approved" ? input.actorId : null,
            approvedByName: targetApproval === "approved" ? input.actorName : "",
            serviceItems: normalizedServiceItems,
            vendorAllocations: vendorAllocationDocs,
            commissionPlan: input.commissionOverride
              ? { amount: Number(input.commissionOverride.amount || 0), overrideReason: input.commissionOverride.reason || "", commissionType: "manual" }
              : null,
            subtotal: calc.subtotal,
            discount: calc.discount,
            tax: calc.tax,
            totalAmount: calc.totalAmount,
            paidAmount: calc.paidAmount,
            outstandingAmount: calc.outstandingAmount,
            paymentStatus: calc.paymentStatus,
            revenueRecognitionMode: recognitionMode,
            deferredRevenueAmount: recognitionMode === "completion" ? roundMoney(calc.subtotal - calc.discount) : 0,
            invoiceDate,
            dueDate,
            notes: input.notes || "",
            idempotencyKey: input.idempotencyKey || undefined,
            createdBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );

      if (targetApproval === "approved" && calc.totalAmount > 0) {
        if (shareDocs.length) {
          const billEntries = shareDocs
            .filter((share) => Number(share.totalAmount || 0) > 0)
            .map((share) => ({
              agentId: resolvedAgentId || undefined,
              clientType,
              passengerId: share.passengerId,
              invoiceId: created._id,
              entryType: "bill",
              debit: roundMoney(Number(share.totalAmount || 0)),
              credit: 0,
              referenceNo: invoiceNo,
              note: `${purpose.name} invoice share for ${String(share.passengerName || passenger.fullName)}`,
              entryDate: invoiceDate,
              idempotencyKey: `bill-${String(created._id)}-${String(share._id)}`,
              createdBy: input.actorId,
            }));
          if (billEntries.length) {
            await AgentLedgerEntry.create(billEntries, session ? { session, ordered: true } : undefined);
          }
        } else {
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
      }

      if (targetApproval === "approved") {
        await postTravelJournal({
          postingKey: `invoice:${String(created._id)}:issue`,
          action: "issue",
          sourceType: "TravelInvoice",
          sourceId: String(created._id),
          sourceNo: invoiceNo,
          entryDate: invoiceDate,
          memo: `Invoice ${invoiceNo} — ${purpose.name}`,
          lines: recognitionMode === "completion"
            ? [
                { role: "receivable", debit: calc.totalAmount, memo: `Invoice due ${invoiceNo}` },
                { role: "deferredRevenue", credit: roundMoney(calc.subtotal - calc.discount), memo: `Deferred revenue ${invoiceNo}` },
                ...(calc.tax > 0 ? [{ role: "taxPayable" as const, credit: calc.tax, memo: "Invoice tax" }] : []),
              ]
            : [
                { role: "receivable", debit: calc.totalAmount, memo: `Invoice due ${invoiceNo}` },
                { role: purpose.code === "air_ticket" ? "ticketRevenue" : "revenue", credit: calc.subtotal, memo: `${purpose.name} revenue` },
                ...(calc.discount > 0 ? [{ role: "discount" as const, debit: calc.discount, memo: "Invoice discount" }] : []),
                ...(calc.tax > 0 ? [{ role: "taxPayable" as const, credit: calc.tax, memo: "Invoice tax" }] : []),
              ],
          meta: {
            invoiceNo,
            purposeCode: purpose.code,
            purposeName: purpose.name,
            passengerId: String(passenger._id),
            clientType,
            agentId: resolvedAgentId || null,
            subtotal: calc.subtotal,
            discount: calc.discount,
            tax: calc.tax,
            totalAmount: calc.totalAmount,
            umrahGroupId: input.umrahGroupId || null,
            hajjRegistrationId: input.hajjRegistrationId || null,
          },
          actorId: input.actorId,
          actorName: input.actorName,
          session,
          optional: true,
        });
      }

      if (initialPaid > 0 && input.initialPayment) {
        const receiptNo = await nextTravelCode("travel_receipt_no", "SHU-RCP", session);
        const payDate = input.initialPayment.paymentDate
          ? new Date(input.initialPayment.paymentDate)
          : invoiceDate;
        const payMethod = normalizeTravelPaymentMethod(input.initialPayment.method);
        const wallet = await resolvePaymentAccount({
          method: payMethod,
          bankAccountId: input.initialPayment.bankAccountId,
          session,
        });
        const walletSnap = payMethod !== "cash" ? paymentAccountSnapshot(wallet) : null;
        const [payDoc] = await TravelPayment.create(
          [
            {
              receiptNo,
              invoiceId: created._id,
              passengerId: passenger._id,
              clientType,
              agentId: resolvedAgentId || undefined,
              payerAgentId: initialPayerAgentId,
              amount: initialPaid,
              method: payMethod,
              ...(initialShareAllocations.length
                ? {
                    passengerAllocations: initialShareAllocations,
                    passengerAllocationPolicy: input.initialPayment?.passengerAllocations?.length ? "manual" : "auto_share_order",
                  }
                : {}),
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
          amount: initialPaid,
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

        if (targetApproval === "approved") {
          const initialLedgerEntries = initialShareAllocations.length
            ? initialShareAllocations.map((allocation) => ({
                agentId: resolvedAgentId || undefined,
                clientType,
                passengerId: allocation.passengerId,
                invoiceId: created._id,
                paymentId: payDoc._id,
                entryType: "payment",
                debit: 0,
                credit: allocation.amount,
                referenceNo: receiptNo,
                note: `Payment via ${payDoc.method} (${allocation.passengerName || "passenger share"})`,
                entryDate: payDate,
                idempotencyKey: `pay-ledger-${String(payDoc._id)}-${allocation.shareId}`,
                createdBy: input.actorId,
              }))
            : [
                {
                  agentId: resolvedAgentId || undefined,
                  clientType,
                  passengerId: passenger._id,
                  invoiceId: created._id,
                  paymentId: payDoc._id,
                  entryType: "payment",
                  debit: 0,
                  credit: initialPaid,
                  referenceNo: receiptNo,
                  note: `Payment via ${payDoc.method}`,
                  entryDate: payDate,
                  idempotencyKey: `pay-ledger-${String(payDoc._id)}`,
                  createdBy: input.actorId,
                },
              ];
          if (initialLedgerEntries.length) {
            await AgentLedgerEntry.create(initialLedgerEntries, session ? { session, ordered: true } : undefined);
          }

          await postTravelJournal({
            postingKey: `payment:${String(payDoc._id)}:receipt`,
            action: "receipt",
            sourceType: "TravelPayment",
            sourceId: String(payDoc._id),
            sourceNo: receiptNo,
            entryDate: payDate,
            memo: `Receipt ${receiptNo} for invoice ${invoiceNo}`,
            lines: [
              { walletId: String(wallet._id), debit: initialPaid, memo: `Receipt ${receiptNo}` },
              { role: "receivable", credit: initialPaid, memo: `Invoice ${invoiceNo} settled` },
            ],
            meta: {
              invoiceId: String(created._id),
              invoiceNo,
              passengerId: String(passenger._id),
              payerAgentId: initialPayerAgentId || null,
              method: payMethod,
            },
            actorId: input.actorId,
            actorName: input.actorName,
            session,
            optional: true,
          });
        } else {
          // Pre-approval cash/bank receipt goes into Client Advances until invoice approval
          created.advancePayments = [
            {
              receiptNo,
              amount: initialPaid,
              method: payMethod,
              bankAccountId: walletSnap?.bankAccountId || null,
              bankName: walletSnap?.bankName || "",
              bankAccount: walletSnap?.bankAccount || "",
              transactionRef: input.initialPayment.transactionRef || "",
              paymentDate: payDate,
              payerAgentId: initialPayerAgentId || null,
              note: input.initialPayment.note || "",
              paymentId: payDoc._id,
              allocatedOnApproval: false,
            },
          ];
          await created.save(session ? { session } : undefined);

          await postTravelJournal({
            postingKey: `payment:${String(payDoc._id)}:advance_receipt`,
            action: "advance_receipt",
            sourceType: "TravelPayment",
            sourceId: String(payDoc._id),
            sourceNo: receiptNo,
            entryDate: payDate,
            memo: `Pre-approval advance receipt ${receiptNo} (${invoiceNo})`,
            lines: [
              { walletId: String(wallet._id), debit: initialPaid, memo: `Advance receipt ${receiptNo}` },
              { role: "advances", credit: initialPaid, memo: `Client advance for ${invoiceNo}` },
            ],
            meta: {
              invoiceId: String(created._id),
              invoiceNo,
              passengerId: String(passenger._id),
              method: payMethod,
            },
            actorId: input.actorId,
            actorName: input.actorName,
            session,
            optional: true,
          });
        }
      }

    for (let index = 0; index < carriedLines.length; index += 1) {
      const line = carriedLines[index];
      const paidAt = line.paidAt && !Number.isNaN(line.paidAt.getTime()) ? line.paidAt : invoiceDate;
      const salePaymentRef = `${input.salesReferenceNo || input.salesOrderId || invoiceNo}-P${line.salePaymentIndex + 1}`;
      await AgentLedgerEntry.create(
        [
          {
            agentId: resolvedAgentId || undefined,
            clientType,
            passengerId: passenger._id,
            invoiceId: created._id,
            entryType: "payment",
            debit: 0,
            credit: line.amount,
            referenceNo: salePaymentRef,
            note: `Historical Sales payment carry-forward (${line.method})${line.reference ? ` ref ${line.reference}` : ""}`,
            entryDate: paidAt,
            idempotencyKey: `sales-carry-ledger:${String(created._id)}:${index}`,
            createdBy: input.actorId,
          },
        ],
        session ? { session } : undefined,
      );
      await postTravelJournal({
        postingKey: `sales_payment_carry:${String(created._id)}:${index}`,
        action: "sales_payment_carry",
        sourceType: "TravelInvoice",
        sourceId: String(created._id),
        sourceNo: invoiceNo,
        entryDate: paidAt,
        memo: `Historical Sales payment carried into invoice ${invoiceNo} - no new cash movement`,
        lines: [
          { role: "salesPaymentClearing", debit: line.amount, memo: "Previous Sales receipt carried forward" },
          { role: "receivable", credit: line.amount, memo: `Invoice ${invoiceNo} settled from Sales record` },
        ],
        meta: {
          invoiceId: String(created._id),
          invoiceNo,
          salesOrderId: input.salesOrderId || null,
          salesReferenceNo: input.salesReferenceNo || "",
          salePaymentIndex: line.salePaymentIndex,
          method: line.method,
          reference: line.reference,
          referenceNote: line.note,
          approvalReference: input.historicalPaymentApprovalReference || "",
          amount: line.amount,
        },
        actorId: input.actorId,
        actorName: input.actorName,
        session,
        optional: false,
      });
    }

      // Materialize vendor bills & payments right away ONLY when approved immediately, OR
      // for unapproved drafts whenever the user explicitly recorded an upfront vendor payout.
      const materializedAllocs = [...vendorAllocationDocs];
      if (targetApproval === "approved") {
        const { materializeVendorAllocation } = await import("@/lib/travel/invoice-approval");
        for (let idx = 0; idx < materializedAllocs.length; idx += 1) {
          const mat = await materializeVendorAllocation({
            allocation: materializedAllocs[idx],
            index: idx,
            invoiceId: created._id,
            invoiceNo,
            passengerId: passenger._id,
            purposeCode: purpose.code,
            defaultDate: invoiceDate,
            actorId: input.actorId,
            actorName: input.actorName,
            session,
            allowInitialPayment: true,
          });
          if (mat.vendorBillId) materializedAllocs[idx].vendorBillId = mat.vendorBillId as never;
        }
        if (materializedAllocs.length) {
          created.vendorAllocations = materializedAllocs;
          await created.save(session ? { session } : undefined);
        }
      } else {
        const { materializeVendorAllocation } = await import("@/lib/travel/invoice-approval");
        let touched = false;
        for (let idx = 0; idx < materializedAllocs.length; idx += 1) {
          if (roundMoney(materializedAllocs[idx].initialPayAmount || 0) > 0 || materializedAllocs[idx].vendorBillId) {
            const mat = await materializeVendorAllocation({
              allocation: materializedAllocs[idx],
              index: idx,
              invoiceId: created._id,
              invoiceNo,
              passengerId: passenger._id,
              purposeCode: purpose.code,
              defaultDate: invoiceDate,
              actorId: input.actorId,
              actorName: input.actorName,
              session,
              allowInitialPayment: true,
            });
            if (mat.vendorBillId) {
              materializedAllocs[idx].vendorBillId = mat.vendorBillId as never;
              touched = true;
            }
          }
        }
        if (touched) {
          created.vendorAllocations = materializedAllocs;
          await created.save(session ? { session } : undefined);
        }
      }

      await recordTravelAudit({
        module: "invoices",
        entityType: "TravelInvoice",
        entityId: String(created._id),
        action: "create",
        summary: `Created ${purpose.name} invoice ${invoiceNo} (${calc.totalAmount} BDT, status: ${targetApproval})`,
        meta: { invoiceNo, totalAmount: calc.totalAmount, paidAmount: calc.paidAmount, approvalStatus: targetApproval, vendorCount: materializedAllocs.length },
        actorId: input.actorId,
        actorName: input.actorName,
        session,
      });

      return { invoice: created.toObject(), deduplicated: false };
    });

    if (!result.deduplicated && String((result.invoice as { approvalStatus?: string })?.approvalStatus || "approved") === "approved") {
      try {
        const { applyCommissionForCreatedInvoice } = await import("@/lib/travel/commission-apply");
        await applyCommissionForCreatedInvoice({
          invoice: result.invoice as { _id: unknown; clientType?: string; agentId?: unknown; purposeCode?: string; subtotal?: number; discount?: number; tax?: number; totalAmount?: number; umrahGroupId?: unknown; serviceDetails?: Record<string, unknown> },
          override: input.commissionOverride,
          actorId: input.actorId,
          actorName: input.actorName,
        });
      } catch (commissionErr) {
        console.error("[invoice] commission snapshot failed", commissionErr);
      }
      try {
        const { autoGenerateSettlementsForApprovedInvoice } = await import("@/lib/travel/settlement-service");
        await autoGenerateSettlementsForApprovedInvoice({
          invoiceId: String((result.invoice as { _id: unknown })._id),
          actorId: input.actorId,
          actorName: input.actorName,
        });
      } catch (settleErr) {
        console.error("[invoice] auto settlement draft failed", settleErr);
      }
    }
    return result;
  } catch (err: unknown) {
    // Concurrent retries with the same idempotency key: return the winning invoice.
    if (input.idempotencyKey && (err as { code?: number })?.code === 11000) {
      const winner = await TravelInvoice.findOne({ idempotencyKey: input.idempotencyKey }).lean();
      if (winner) return { invoice: winner, deduplicated: true };
    }
    throw err;
  }
}

export async function recordTravelPaymentAtomic(input: {
  invoiceId: string;
  amount: number;
  method: TravelPaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  bankAccount?: string;
  transactionRef?: string;
  paymentDate?: string;
  note?: string;
  payerAgentId?: string;
  passengerAllocations?: RequestedShareAllocation[];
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
  const payerAgentId = await resolvePayerAgentId(input.payerAgentId);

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
        approvalStatus?: string;
        passengerShares?: ShareLike[];
      } | null;
      if (!existingInv) throw new Error("invoice_not_found");
      if (existingInv.approvalStatus === "rejected" || existingInv.approvalStatus === "cancelled") {
        throw new Error("invoice_rejected_or_cancelled");
      }
      if (existingInv.approvalStatus === "draft" || existingInv.approvalStatus === "pending_approval") {
        throw new Error("invoice_approval_required");
      }

      const existingShares = Array.isArray(existingInv.passengerShares) ? existingInv.passengerShares : [];
      let shareAllocations: ShareAllocation[] = [];
      let sharePolicy: "invoice_single" | "manual" | "auto_share_order" = "invoice_single";
      let updatedShares: ShareLike[] = existingShares;
      if (existingShares.length) {
        const resolvedShares = resolveShareAllocations(existingShares, amount, "payment", input.passengerAllocations);
        shareAllocations = resolvedShares.allocations;
        sharePolicy = resolvedShares.policy;
        updatedShares = applyShareAllocations(
          existingShares.map((share) => ({ ...share })) as ShareLike[],
          shareAllocations,
          "payment",
        );
      }
      const nextCalc = calcInvoiceAmounts({
        subtotal: existingInv.subtotal,
        discount: existingInv.discount,
        tax: existingInv.tax,
        paidAmount: roundMoney(existingInv.paidAmount) + amount,
      });
      if (existingShares.length) {
        assertShareTotalsMatchParent(
          {
            subtotal: nextCalc.subtotal,
            discount: nextCalc.discount,
            tax: nextCalc.tax,
            totalAmount: nextCalc.totalAmount,
            paidAmount: nextCalc.paidAmount,
            outstandingAmount: nextCalc.outstandingAmount,
          },
          updatedShares,
        );
      }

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
            ...(existingShares.length ? { passengerShares: updatedShares } : {}),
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
      const walletSnap = input.method !== "cash" ? paymentAccountSnapshot(wallet) : null;

      const [payment] = await TravelPayment.create(
        [
          {
            receiptNo,
            invoiceId: invoice._id,
            passengerId: invoice.passengerId,
            clientType: invoice.clientType,
            agentId: invoice.agentId || undefined,
            payerAgentId,
            amount,
            method: input.method,
            ...(shareAllocations.length
              ? {
                  passengerAllocations: shareAllocations,
                  passengerAllocationPolicy: sharePolicy,
                }
              : {}),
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

      const singlePaymentLedgerEntries = shareAllocations.length
        ? shareAllocations.map((allocation) => ({
            agentId: invoice.agentId || undefined,
            clientType: invoice.clientType,
            passengerId: allocation.passengerId,
            invoiceId: invoice._id,
            paymentId: payment._id,
            entryType: "payment",
            debit: 0,
            credit: allocation.amount,
            referenceNo: receiptNo,
            note: input.note || `Payment via ${input.method} (${allocation.passengerName || "passenger share"})`,
            entryDate: payDate,
            idempotencyKey: `pay-ledger-${String(payment._id)}-${allocation.shareId}`,
            createdBy: input.actorId,
          }))
        : [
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
              idempotencyKey: `pay-ledger-${String(payment._id)}`,
              createdBy: input.actorId,
            },
          ];
      if (singlePaymentLedgerEntries.length) {
        await AgentLedgerEntry.create(singlePaymentLedgerEntries, session ? { session, ordered: true } : undefined);
      }

      const postedJournal = await postTravelJournal({
        postingKey: `payment:${String(payment._id)}:receipt`,
        action: "receipt",
        sourceType: "TravelPayment",
        sourceId: String(payment._id),
        sourceNo: receiptNo,
        entryDate: payDate,
        memo: `Receipt ${receiptNo} for invoice ${invoice.invoiceNo}`,
        lines: [
          { walletId: String(wallet._id), debit: amount, memo: `Receipt ${receiptNo}` },
          { role: "receivable", credit: amount, memo: `Invoice ${invoice.invoiceNo} settled` },
        ],
        meta: {
          invoiceId: String(invoice._id),
          invoiceNo: invoice.invoiceNo,
          passengerId: String(invoice.passengerId),
          payerAgentId: payerAgentId || null,
          method: input.method,
        },
        actorId: input.actorId,
        actorName: input.actorName,
        session,
        optional: true,
      });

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

      return {
        payment: payment.toObject(),
        invoice: invoice.toObject(),
        glPosted: Boolean(postedJournal?.entry),
        deduplicated: false,
      };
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

export type PaymentLineInput = {
  method: TravelPaymentMethod;
  amount: number;
  bankAccountId?: string;
  transactionRef?: string;
};

export type DiscountInput = {
  type: "fixed" | "percent";
  value: number;
  reason?: string;
};

/**
 * Records one logical payment operation: one or more Cash/Bank allocations and
 * optionally an authorised discount, all inside a single transaction.
 * Emits ONE receipt with per-account ledger movements (one per allocation) so
 * Cash in Hand and the selected bank account are credited correctly.
 */
export async function recordTravelPaymentOperationAtomic(input: {
  invoiceId: string;
  payments: PaymentLineInput[];
  discount?: DiscountInput | null;
  paymentDate?: string;
  note?: string;
  payerAgentId?: string;
  passengerAllocations?: RequestedShareAllocation[];
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
}) {
  if (input.idempotencyKey) {
    const existing = await TravelPayment.findOne({ idempotencyKey: input.idempotencyKey }).lean() as {
      _id: unknown;
      invoiceId: unknown;
    } | null;
    if (existing) {
      const [existingInv, existingJe] = await Promise.all([
        TravelInvoice.findById(existing.invoiceId).lean(),
        JournalEntry.findOne({ postingKey: `payment:${String(existing._id)}:receipt` }).select("_id").lean(),
      ]);
      return {
        payment: existing,
        invoice: existingInv || null,
        discountApplied: 0,
        glPosted: Boolean(existingJe),
        deduplicated: true,
      };
    }
  }

  const lines = (input.payments || [])
    .map((line) => ({
      method: normalizeTravelPaymentMethod(line.method),
      amount: roundMoney(line.amount),
      bankAccountId: line.bankAccountId ? String(line.bankAccountId) : "",
      transactionRef: String(line.transactionRef || "").trim(),
    }))
    .filter((line) => line.amount > 0);
  for (const line of lines) {
    if (!Number.isFinite(line.amount) || line.amount <= 0) throw new Error("invalid_amount");
    if (line.method !== "cash" && !line.bankAccountId) throw new Error("bank_account_required");
  }
  const paymentsTotal = roundMoney(lines.reduce((sum, line) => sum + line.amount, 0));

  const discountReq = input.discount && Number(input.discount.value || 0) > 0 ? input.discount : null;
  if (discountReq) {
    const v = roundMoney(discountReq.value);
    if (!Number.isFinite(v) || v <= 0) throw new Error("invalid_discount");
    if (discountReq.type === "percent" && v > 100) throw new Error("invalid_discount");
    if (!String(discountReq.reason || "").trim()) throw new Error("discount_reason_required");
  }
  if (paymentsTotal <= 0 && !discountReq) throw new Error("invalid_amount");

  const payerAgentId = await resolvePayerAgentId(input.payerAgentId);
  const payDate = input.paymentDate ? new Date(input.paymentDate) : new Date();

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
        approvalStatus?: string;
        passengerShares?: ShareLike[];
      } | null;
      if (!existingInv) throw new Error("invoice_not_found");
      if (existingInv.approvalStatus === "rejected" || existingInv.approvalStatus === "cancelled") {
        throw new Error("invoice_rejected_or_cancelled");
      }
      if (existingInv.approvalStatus === "draft" || existingInv.approvalStatus === "pending_approval") {
        throw new Error("invoice_approval_required");
      }

      const outstanding = roundMoney(existingInv.outstandingAmount);
      let discountAmount = 0;
      if (discountReq) {
        const raw =
          discountReq.type === "percent"
            ? roundMoney((outstanding * Number(discountReq.value)) / 100)
            : roundMoney(Number(discountReq.value));
        if (raw > roundMoney(outstanding + 0.005)) throw new Error("discount_exceeds_outstanding");
        discountAmount = Math.max(0, raw);
        if (discountAmount <= 0) throw new Error("invalid_discount");
      }

      if (roundMoney(paymentsTotal + discountAmount) > roundMoney(outstanding + 0.005)) {
        throw new Error("payment_exceeds_outstanding");
      }
      // A discount without any payment line must settle the remaining balance.
      if (paymentsTotal <= 0 && roundMoney(outstanding - discountAmount) > 0.005) {
        throw new Error("payment_required");
      }

      const existingShares = Array.isArray(existingInv.passengerShares) ? existingInv.passengerShares : [];
      let updatedShares: ShareLike[] = existingShares;
      let shareAllocations: ShareAllocation[] = [];
      let shareAllocationPolicy: "invoice_single" | "manual" | "auto_share_order" = "invoice_single";
      if (existingShares.length) {
        if (discountAmount > 0) throw new Error("shared_invoice_discount_not_supported");
        const resolvedShares = resolveShareAllocations(existingShares, paymentsTotal, "payment", input.passengerAllocations);
        shareAllocations = resolvedShares.allocations;
        shareAllocationPolicy = resolvedShares.policy;
        updatedShares = applyShareAllocations(
          existingShares.map((share) => ({ ...share })) as ShareLike[],
          shareAllocations,
          "payment",
        );
      }

      const nextCalc = calcInvoiceAmounts({
        subtotal: existingInv.subtotal,
        discount: roundMoney(Number(existingInv.discount || 0) + discountAmount),
        tax: existingInv.tax,
        paidAmount: roundMoney(Number(existingInv.paidAmount || 0) + paymentsTotal),
      });

      if (existingShares.length) {
        assertShareTotalsMatchParent(
          {
            subtotal: nextCalc.subtotal,
            discount: nextCalc.discount,
            tax: nextCalc.tax,
            totalAmount: nextCalc.totalAmount,
            paidAmount: nextCalc.paidAmount,
            outstandingAmount: nextCalc.outstandingAmount,
          },
          updatedShares,
        );
      }

      const discountEntry = discountReq
        ? {
            type: discountReq.type,
            value: Number(discountReq.value),
            amount: discountAmount,
            reason: String(discountReq.reason || "").trim(),
            appliedBy: input.actorId,
            appliedByName: input.actorName,
            appliedAt: payDate,
          }
        : null;

      const invoiceDoc = await TravelInvoice.findOneAndUpdate(
        {
          _id: input.invoiceId,
          isVoided: false,
          outstandingAmount: { $gte: roundMoney(paymentsTotal + discountAmount - 0.005) },
        },
        {
          $set: {
            totalAmount: nextCalc.totalAmount,
            discount: nextCalc.discount,
            paidAmount: nextCalc.paidAmount,
            outstandingAmount: nextCalc.outstandingAmount,
            paymentStatus: nextCalc.paymentStatus,
            ...(existingShares.length ? { passengerShares: updatedShares } : {}),
          },
          ...(discountEntry ? { $push: { discountHistory: discountEntry } } : {}),
        },
        { new: true, session },
      );
      if (!invoiceDoc) throw new Error("payment_exceeds_outstanding");
      const invoice = invoiceDoc as unknown as {
        _id: unknown;
        invoiceNo: string;
        passengerId: unknown;
        clientType: "direct" | "agent" | "walk_in";
        agentId?: unknown;
        hajjRegistrationId?: unknown;
      };

      let payment: Record<string, unknown> | null = null;
      let receiptNo = "";
      let postedJournal: { entry: Record<string, unknown> } | null = null;

      if (paymentsTotal > 0) {
        const resolved: Array<{
          method: TravelPaymentMethod;
          amount: number;
          bankAccountId: string;
          transactionRef: string;
          wallet: Awaited<ReturnType<typeof resolvePaymentAccount>>;
        }> = [];
        for (const line of lines) {
          const wallet = await resolvePaymentAccount({
            method: line.method,
            bankAccountId: line.method !== "cash" ? line.bankAccountId : undefined,
            session,
          });
          resolved.push({ ...line, wallet });
        }

        receiptNo = await nextTravelCode("travel_receipt_no", "SHU-RCP", session);
        const single = resolved.length === 1;
        const operationId = input.idempotencyKey || `op-${receiptNo}`;
        const allocations = resolved.map((line) => {
          const snap = line.method !== "cash" ? paymentAccountSnapshot(line.wallet) : null;
          return {
            lineId: new mongoose.Types.ObjectId(),
            method: line.method,
            amount: line.amount,
            bankAccountId: snap?.bankAccountId || null,
            bankName: snap?.bankName || "",
            bankAccount: snap?.bankAccount || "",
            transactionRef: line.transactionRef,
          };
        });

        const [created] = await TravelPayment.create(
          [
            {
              receiptNo,
              invoiceId: invoice._id,
              passengerId: invoice.passengerId,
              clientType: invoice.clientType,
              agentId: invoice.agentId || undefined,
              payerAgentId,
              amount: paymentsTotal,
              method: single ? allocations[0].method : "split",
              operationId,
              allocations: allocations as never,
              ...(shareAllocations.length
                ? {
                    passengerAllocations: shareAllocations,
                    passengerAllocationPolicy: shareAllocationPolicy,
                  }
                : {}),
              bankAccountId: single && allocations[0].method !== "cash" ? allocations[0].bankAccountId : undefined,
              bankName: single ? allocations[0].bankName : "",
              bankAccount: single ? allocations[0].bankAccount : "",
              transactionRef: single
                ? allocations[0].transactionRef
                : allocations.map((a) => a.transactionRef).filter(Boolean).join(" | "),
              paymentDate: payDate,
              note: input.note || "",
              idempotencyKey: input.idempotencyKey || undefined,
              createdBy: input.actorId,
            },
          ],
          session ? { session } : undefined,
        );
        payment = created.toObject() as unknown as Record<string, unknown>;

        for (let i = 0; i < resolved.length; i += 1) {
          const line = resolved[i];
          const allocation = allocations[i];
          await postAccountMovement({
            account: line.wallet,
            direction: "in",
            amount: line.amount,
            sourceType: "travel_invoice_payment",
            sourceId: single ? created._id : allocation.lineId,
            sourceNo: receiptNo,
            referenceType: "invoice",
            referenceId: invoice._id,
            referenceNo: invoice.invoiceNo,
            transactionRef: line.transactionRef,
            entryDate: payDate,
            note: input.note || `Payment for ${invoice.invoiceNo}`,
            actorId: input.actorId,
            actorName: input.actorName,
            session,
          });
        }

        const paymentLedgerEntries = shareAllocations.length
          ? shareAllocations.map((allocation) => ({
              agentId: invoice.agentId || undefined,
              clientType: invoice.clientType,
              passengerId: allocation.passengerId,
              invoiceId: invoice._id,
              paymentId: created._id,
              entryType: "payment",
              debit: 0,
              credit: allocation.amount,
              referenceNo: receiptNo,
              note: input.note || `Payment via ${single ? resolved[0].method : "split"} (${allocation.passengerName || "passenger share"})`,
              entryDate: payDate,
              idempotencyKey: `pay-ledger-${String(created._id)}-${allocation.shareId}`,
              createdBy: input.actorId,
            }))
          : [
              {
                agentId: invoice.agentId || undefined,
                clientType: invoice.clientType,
                passengerId: invoice.passengerId,
                invoiceId: invoice._id,
                paymentId: created._id,
                entryType: "payment",
                debit: 0,
                credit: paymentsTotal,
                referenceNo: receiptNo,
                note: input.note || `Payment via ${single ? resolved[0].method : "split"}`,
                entryDate: payDate,
                idempotencyKey: `pay-ledger-${String(created._id)}`,
                createdBy: input.actorId,
              },
            ];
        if (paymentLedgerEntries.length) {
          await AgentLedgerEntry.create(paymentLedgerEntries, session ? { session, ordered: true } : undefined);
        }

        postedJournal = await postTravelJournal({
          postingKey: `payment:${String(created._id)}:receipt`,
          action: "receipt",
          sourceType: "TravelPayment",
          sourceId: String(created._id),
          sourceNo: receiptNo,
          entryDate: payDate,
          memo: `Receipt ${receiptNo} for invoice ${invoice.invoiceNo}`,
          lines: [
            ...resolved.map((line) => ({
              walletId: String(line.wallet._id),
              debit: line.amount,
              memo: `Receipt ${receiptNo} (${line.method})`,
            })),
            ...(discountAmount > 0
              ? [{ role: "discount" as const, debit: discountAmount, memo: `Discount on invoice ${invoice.invoiceNo}` }]
              : []),
            {
              role: "receivable" as const,
              credit: roundMoney(paymentsTotal + discountAmount),
              memo: `Invoice ${invoice.invoiceNo} settled`,
            },
          ],
          meta: {
            invoiceId: String(invoice._id),
            invoiceNo: invoice.invoiceNo,
            passengerId: String(invoice.passengerId),
            payerAgentId: payerAgentId || null,
            method: single ? resolved[0].method : "split",
            paymentsTotal,
            discountAmount,
          },
          actorId: input.actorId,
          actorName: input.actorName,
          session,
          optional: true,
        });

        if (invoice.hajjRegistrationId) {
          const reg = await HajjRegistration.findById(invoice.hajjRegistrationId).session(session || null);
          if (reg) await applyPaymentToHajjInstallments(reg, paymentsTotal, receiptNo, payDate, session);
        }

        await recordTravelAudit({
          module: "payments",
          entityType: "TravelPayment",
          entityId: String(created._id),
          action: "create",
          summary: `Recorded ${paymentsTotal} BDT payment (${receiptNo}) for ${invoice.invoiceNo}${resolved.length > 1 ? ` via ${resolved.length} methods` : ""}`,
          meta: {
            invoiceId: String(invoice._id),
            amount: paymentsTotal,
            allocations: resolved.map((line) => ({ method: line.method, amount: line.amount, accountId: String(line.wallet._id) })),
          },
          actorId: input.actorId,
          actorName: input.actorName,
          session,
        });
      }

      if (discountEntry) {
        const operationKey = input.idempotencyKey || `disc-${String(invoice._id)}-${String(receiptNo || payDate.getTime())}`;
        await AgentLedgerEntry.create(
          [
            {
              agentId: invoice.agentId || undefined,
              clientType: invoice.clientType,
              passengerId: invoice.passengerId,
              invoiceId: invoice._id,
              entryType: "adjustment",
              debit: 0,
              credit: discountAmount,
              referenceNo: receiptNo || invoice.invoiceNo,
              note: `Discount: ${discountEntry.reason}`,
              entryDate: payDate,
              idempotencyKey: `disc-ledger-${operationKey}`,
              createdBy: input.actorId,
            },
          ],
          session ? { session } : undefined,
        );

        if (!payment) {
          postedJournal = await postTravelJournal({
            postingKey: `invoice:${String(invoice._id)}:discount:${operationKey}`,
            action: "discount",
            sourceType: "TravelInvoice",
            sourceId: String(invoice._id),
            sourceNo: invoice.invoiceNo,
            entryDate: payDate,
            memo: `Discount on invoice ${invoice.invoiceNo}: ${discountEntry.reason}`,
            lines: [
              { role: "discount", debit: discountAmount, memo: `Discount: ${discountEntry.reason}` },
              { role: "receivable", credit: discountAmount, memo: `Invoice ${invoice.invoiceNo} discount` },
            ],
            meta: {
              invoiceId: String(invoice._id),
              invoiceNo: invoice.invoiceNo,
              discountAmount,
              reason: discountEntry.reason,
            },
            actorId: input.actorId,
            actorName: input.actorName,
            session,
            optional: true,
          });
        }

        if (invoice.hajjRegistrationId) {
          const reg = await HajjRegistration.findById(invoice.hajjRegistrationId).session(session || null);
          if (reg) {
            reg.remainingAmount = Math.max(0, roundMoney(Number(reg.remainingAmount || 0) - discountAmount));
            reg.status = reg.remainingAmount <= 0 ? "paid" : reg.paidAmount > 0 ? "partial" : "unpaid";
            await reg.save(session ? { session } : undefined);
          }
        }

        await recordTravelAudit({
          module: "payments",
          entityType: "TravelInvoice",
          entityId: String(invoice._id),
          action: "discount",
          summary: `Applied discount ${discountAmount} BDT on ${invoice.invoiceNo} (${discountEntry.type} ${discountEntry.value}${discountEntry.type === "percent" ? "%" : " BDT"}) — ${discountEntry.reason}`,
          meta: { invoiceId: String(invoice._id), discountAmount, reason: discountEntry.reason, type: discountEntry.type, value: discountEntry.value },
          actorId: input.actorId,
          actorName: input.actorName,
          session,
        });
      }

      return {
        payment,
        invoice: invoiceDoc.toObject(),
        discountApplied: discountAmount,
        paymentsTotal,
        glPosted: Boolean(postedJournal?.entry),
        deduplicated: false,
      };
    });
  } catch (err: unknown) {
    if (input.idempotencyKey && (err as { code?: number })?.code === 11000) {
      const winner = await TravelPayment.findOne({ idempotencyKey: input.idempotencyKey }).lean() as {
        _id: unknown;
        invoiceId: unknown;
      } | null;
      if (winner) {
        const [winnerInv, winnerJe] = await Promise.all([
          TravelInvoice.findById(winner.invoiceId).lean(),
          JournalEntry.findOne({ postingKey: `payment:${String(winner._id)}:receipt` }).select("_id").lean(),
        ]);
        return {
          payment: winner,
          invoice: winnerInv || null,
          discountApplied: 0,
          glPosted: Boolean(winnerJe),
          deduplicated: true,
        };
      }
    }
    throw err;
  }
}

export async function getInvoiceEditState(invoiceId: string) {
  const invoice = await TravelInvoice.findById(invoiceId).lean() as {
    _id: unknown;
    isVoided?: boolean;
    paidAmount?: number;
    approvalStatus?: string;
    umrahGroupId?: unknown;
    hajjRegistrationId?: unknown;
    passengerShares?: unknown[];
    invoiceDate?: Date;
  } | null;
  if (!invoice || invoice.isVoided || invoice.approvalStatus === "rejected" || invoice.approvalStatus === "cancelled") {
    return {
      isDraftEligible: false,
      hasReceipts: false,
      hasPostedJournal: false,
      hasCreditNotes: false,
      hasRefunds: false,
      isGroupAgreed: false,
      periodLocked: false,
    };
  }
  const [hasPaymentRow, hasReceiptAlloc, hasCreditNote, hasRefund, hasPostedJournal, hasCompletion] = await Promise.all([
    TravelPayment.exists({ invoiceId, isReversed: false }),
    TravelReceipt.exists({ status: "posted", "allocations.invoiceId": invoiceId }),
    TravelCreditNote.exists({ invoiceId, creditType: "customer", approvalStatus: "approved" }),
    TravelRefund.exists({ invoiceId, refundType: "customer_refund" }),
    JournalEntry.exists({ sourceType: "TravelInvoice", sourceId: invoiceId, isReversal: false, reversedBy: null }),
    TravelCompletionRecord.exists({ invoiceId, status: "confirmed" }),
  ]);

  const hasReceipts = roundMoney(invoice.paidAmount || 0) > 0 || Boolean(hasPaymentRow) || Boolean(hasReceiptAlloc);
  const isGroupAgreed = Boolean(
    invoice.umrahGroupId || invoice.hajjRegistrationId || (invoice.passengerShares || []).length > 0,
  );
  let periodLocked = false;
  try {
    await assertAccountingPeriodOpen(invoice.invoiceDate || new Date());
  } catch {
    periodLocked = true;
  }

  return {
    isDraftEligible:
      !hasReceipts &&
      !hasCreditNote &&
      !hasRefund &&
      !hasPostedJournal &&
      !hasCompletion &&
      !isGroupAgreed,
    hasReceipts,
    hasPostedJournal: Boolean(hasPostedJournal),
    hasCreditNotes: Boolean(hasCreditNote),
    hasRefunds: Boolean(hasRefund),
    isGroupAgreed,
    periodLocked,
  };
}

export async function editTravelInvoiceAtomic(input: {
  invoiceId: string;
  subtotal?: number;
  discount?: number;
  tax?: number;
  dueDate?: string | null;
  notes?: string;
  serviceDetails?: Record<string, unknown>;
  actorId: string;
  actorName: string;
}) {
  if (!mongoose.isValidObjectId(input.invoiceId)) throw new Error("invoice_not_found");

  return runInTransaction(async (session?: ClientSession) => {
    const invoice = await TravelInvoice.findOne({ _id: input.invoiceId, isVoided: false }).session(session || null);
    if (!invoice) throw new Error("invoice_not_found");
    if (invoice.approvalStatus === "rejected" || invoice.approvalStatus === "cancelled") {
      throw new Error("invoice_rejected_or_cancelled");
    }

    await assertAccountingPeriodOpen(invoice.invoiceDate || new Date(), session);

    const [hasPaymentRow, hasReceiptAlloc, hasCreditNote, hasRefund, hasPostedJournal, hasCompletion, purpose] =
      await Promise.all([
        TravelPayment.exists({ invoiceId: invoice._id, isReversed: false }).session(session || null),
        TravelReceipt.exists({ status: "posted", "allocations.invoiceId": invoice._id }).session(session || null),
        TravelCreditNote.exists({ invoiceId: invoice._id, creditType: "customer", approvalStatus: "approved" }).session(session || null),
        TravelRefund.exists({ invoiceId: invoice._id, refundType: "customer_refund" }).session(session || null),
        JournalEntry.exists({ sourceType: "TravelInvoice", sourceId: String(invoice._id), isReversal: false, reversedBy: null }).session(session || null),
        TravelCompletionRecord.exists({ invoiceId: invoice._id, status: "confirmed" }).session(session || null),
        WorkPurpose.findById(invoice.purposeId).session(session || null).lean() as Promise<{
          code?: string;
          formFields?: unknown[];
        } | null>,
      ]);

    const hasReceipts = roundMoney(invoice.paidAmount || 0) > 0 || Boolean(hasPaymentRow) || Boolean(hasReceiptAlloc);
    const isGroupAgreed = Boolean(
      invoice.umrahGroupId || invoice.hajjRegistrationId || (invoice.passengerShares || []).length > 0,
    );
    const isDraftEligible =
      !hasReceipts &&
      !hasCreditNote &&
      !hasRefund &&
      !hasPostedJournal &&
      !hasCompletion &&
      !isGroupAgreed;

    const prevSubtotal = roundMoney(invoice.subtotal || 0);
    const prevDiscount = roundMoney(invoice.discount || 0);
    const prevTax = roundMoney(invoice.tax || 0);

    const reqSubtotal = input.subtotal !== undefined ? roundMoney(Number(input.subtotal)) : prevSubtotal;
    const reqDiscount = input.discount !== undefined ? roundMoney(Number(input.discount)) : prevDiscount;
    const reqTax = input.tax !== undefined ? roundMoney(Number(input.tax)) : prevTax;

    const monetaryChanged =
      Math.abs(reqSubtotal - prevSubtotal) > 0.005 ||
      Math.abs(reqDiscount - prevDiscount) > 0.005 ||
      Math.abs(reqTax - prevTax) > 0.005;

    if (monetaryChanged && !isDraftEligible) {
      throw new Error("posted_invoice_monetary_locked");
    }

    const changes: string[] = [];
    if (monetaryChanged) {
      if (!Number.isFinite(reqSubtotal) || reqSubtotal < 0 || !Number.isFinite(reqDiscount) || reqDiscount < 0 || !Number.isFinite(reqTax) || reqTax < 0) {
        throw new Error("invalid_amount");
      }
      const nextCalc = calcInvoiceAmounts({
        subtotal: reqSubtotal,
        discount: reqDiscount,
        tax: reqTax,
        paidAmount: 0,
      });
      invoice.subtotal = nextCalc.subtotal;
      invoice.discount = nextCalc.discount;
      invoice.tax = nextCalc.tax;
      invoice.totalAmount = nextCalc.totalAmount;
      invoice.outstandingAmount = nextCalc.outstandingAmount;
      invoice.paymentStatus = nextCalc.paymentStatus;
      if (invoice.revenueRecognitionMode === "completion") {
        invoice.deferredRevenueAmount = roundMoney(nextCalc.subtotal - nextCalc.discount);
      }

      await AgentLedgerEntry.updateOne(
        { invoiceId: invoice._id, entryType: "bill", isReversed: false },
        { $set: { debit: nextCalc.totalAmount } },
        session ? { session } : undefined,
      );
      changes.push(`total ${roundMoney(prevSubtotal - prevDiscount + prevTax)} -> ${nextCalc.totalAmount}`);
    }

    if (input.dueDate !== undefined) {
      if (!input.dueDate) {
        invoice.dueDate = undefined;
        changes.push("dueDate cleared");
      } else {
        const dt = new Date(input.dueDate);
        if (Number.isNaN(dt.getTime())) throw new Error("invalid_payment_date");
        invoice.dueDate = dt;
        changes.push(`dueDate -> ${dt.toISOString().slice(0, 10)}`);
      }
    }

    if (input.notes !== undefined) {
      invoice.notes = String(input.notes || "").trim();
      changes.push("notes updated");
    }

    if (input.serviceDetails !== undefined) {
      const sanitized = sanitizeServiceDetails(String(invoice.purposeCode || ""), input.serviceDetails || {});
      if (purpose?.formFields?.length) {
        const errs = validatePurposeDetails(
          purpose.formFields as unknown as PurposeFieldDef[],
          sanitized,
          String(invoice.purposeCode || ""),
        );
        if (errs.length) {
          throw new Error(`purpose_field_validation:${errs.map((e) => e.message).join(" ")}`);
        }
      }
      invoice.serviceDetails = sanitized;
      changes.push("service details updated");
    }

    await invoice.save(session ? { session } : undefined);

    await recordTravelAudit({
      module: "invoices",
      entityType: "TravelInvoice",
      entityId: String(invoice._id),
      action: "edit",
      summary: `Edited invoice ${invoice.invoiceNo} (${changes.join(", ") || "no field changes"})`,
      meta: { isDraftEligible, changes },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    return { invoice: invoice.toObject(), isDraftEligible };
  });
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
  const group = (await UmrahGroup.findOne({ _id: input.groupId, isDeleted: false }).lean()) as {
    _id: mongoose.Types.ObjectId;
    groupName: string;
    groupCode: string;
    packageName: string;
    packagePrice: number;
    paxLimit: number;
    departureDate?: Date;
  } | null;
  if (!group) throw new Error("group_not_found");

  const passenger = (await Passenger.findOne({ _id: input.passengerId, isDeleted: false }).lean()) as {
    _id: mongoose.Types.ObjectId;
    fullName: string;
    clientType?: "agent" | "direct" | "walk_in";
    agentId?: mongoose.Types.ObjectId;
  } | null;
  if (!passenger) throw new Error("passenger_not_found");

  // A passenger may hold only one live membership across active Umrah groups.
  const existing = (await findActiveUmrahMemberships([String(passenger._id)], String(group._id)))[0];
  if (existing) throw new ActiveMembershipError(existing);

  // Serialize membership + capacity checks per group and per passenger.
  const groupLock = await acquireOperationLock(`umrah:group:${String(group._id)}`, { waitMs: 4000 });
  if (!groupLock) throw new Error("membership_busy");
  const paxLock = await acquireOperationLock(`umrah:passenger:${String(passenger._id)}`, { waitMs: 4000 });
  if (!paxLock) {
    await releaseOperationLock(groupLock);
    throw new Error("membership_busy");
  }

  try {
    // Re-validate under locks (concurrency-safe).
    const conflict = (await findActiveUmrahMemberships([String(passenger._id)], String(group._id)))[0];
    if (conflict) throw new ActiveMembershipError(conflict);

    const dup = await UmrahGroupMember.findOne({
      groupId: group._id,
      passengerId: passenger._id,
    }).lean();
    if (dup) throw new Error("duplicate_group_member");

    const occupied = await UmrahGroupMember.countDocuments({ groupId: group._id });
    if (occupied >= Number(group.paxLimit || 0)) {
      throw new Error("group_capacity_exceeded");
    }

    const umrahPurpose = (await WorkPurpose.findOne({ code: "umrah" }).lean()) as {
      _id: mongoose.Types.ObjectId;
      name: string;
    } | null;
    if (!umrahPurpose) throw new Error("umrah_purpose_missing");

    const price = roundMoney(input.agreedPrice != null ? input.agreedPrice : group.packagePrice);
    const idempotencyKey = `umrah-grp-${group._id}-pax-${passenger._id}`;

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
        travelDate: group.departureDate ? new Date(group.departureDate).toISOString().slice(0, 10) : "",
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
  } finally {
    await releaseOperationLock(paxLock);
    await releaseOperationLock(groupLock);
  }
}
