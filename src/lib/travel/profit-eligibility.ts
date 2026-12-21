import {
  HajjRegistration,
  HajjSeason,
  PassengerTask,
  SalesTravelLink,
  TravelCompletionRecord,
  TravelCreditNote,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  TravelRefund,
  UmrahGroup,
} from "@/models/travel";

/**
 * PROVISIONAL management-report eligibility rules (pending client approval):
 *  - eligibility = later of package/ticket completion (or actual delivery) and full settlement;
 *  - package eligibility is assessed in the invoice's passenger/passenger-share context;
 *  - Umrah completion event = UmrahGroup.status === "completed" (effective date returnDate or last update);
 *  - Hajj completion is not defined in legacy data, so Hajj package eligibility stays unconfirmed;
 *  - standalone ticket requires a linked ticket task with ticketDeliveredAt; package-included
 *    tickets are linked to the package invoice and are not treated as standalone sales.
 */
export type InvoiceEligibility = {
  invoiceId: string;
  invoiceNo: string;
  passengerId: string;
  purposeCode: string;
  settlementDate: Date | null;
  completionDate: Date | null;
  eligibilityDate: Date | null;
  eligible: boolean;
  reasons: string[];
  completionSource: "ticket_delivery" | "umrah_group_completed" | "hajj_undefined" | "manual_completion" | "not_applicable";
};

function later(a: Date | null, b: Date | null): Date | null {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

export async function getInvoiceSettlementDate(invoiceId: string): Promise<Date | null> {
  const invoice = await TravelInvoice.findById(invoiceId).lean() as {
    isVoided?: boolean;
    outstandingAmount?: number;
    updatedAt?: Date;
  } | null;
  if (!invoice || invoice.isVoided) return null;
  if (Number(invoice.outstandingAmount || 0) > 0.005) return null;

  const [payments, receipts, creditNotes, reversedRefunds, salesLinks] = await Promise.all([
    TravelPayment.find({ invoiceId, isReversed: false }).select("paymentDate createdAt").lean(),
    TravelReceipt.find({ status: "posted", "allocations.invoiceId": invoiceId }).select("paymentDate allocations").lean(),
    TravelCreditNote.find({ invoiceId, creditType: "customer", approvalStatus: "approved" })
      .select("issueDate createdAt")
      .lean(),
    TravelRefund.find({ invoiceId, refundType: "customer_refund", status: "reversed" })
      .select("reversedAt")
      .lean(),
    SalesTravelLink.find({ travelInvoiceId: invoiceId }).select("carriedPayments").lean(),
  ]);
  const dates: Date[] = [];
  for (const link of salesLinks) {
    for (const payment of (link as { carriedPayments?: Array<{ paidAt?: Date | string }> }).carriedPayments || []) {
      const d = payment.paidAt ? new Date(payment.paidAt) : null;
      if (d && !Number.isNaN(d.getTime())) dates.push(d);
    }
  }
  for (const note of creditNotes) {
    const noteDate = new Date((note as { issueDate?: Date | string }).issueDate || (note as { createdAt?: Date | string }).createdAt || Date.now());
    if (!Number.isNaN(noteDate.getTime())) dates.push(noteDate);
  }
  for (const refund of reversedRefunds) {
    const restoredAt = (refund as { reversedAt?: Date | string }).reversedAt;
    const d = restoredAt ? new Date(restoredAt) : null;
    if (d && !Number.isNaN(d.getTime())) dates.push(d);
  }
  for (const p of payments) {
    const d = new Date((p as { paymentDate?: Date | string }).paymentDate || Date.now());
    if (!Number.isNaN(d.getTime())) dates.push(d);
  }
  for (const r of receipts) {
    const receiptDate = new Date((r as { paymentDate?: Date | string }).paymentDate || Date.now());
    if (Number.isNaN(receiptDate.getTime())) continue;
    for (const a of ((r as { allocations?: Array<{ invoiceId?: unknown; source?: string; appliedAt?: Date | string }> }).allocations || [])) {
      if (String(a.invoiceId) !== String(invoiceId)) continue;
      // Advance allocations become effective when applied, not when the cash was originally received.
      const appliedDate = a.source === "advance" && a.appliedAt ? new Date(a.appliedAt) : receiptDate;
      if (!Number.isNaN(appliedDate.getTime())) dates.push(appliedDate);
    }
  }
  if (dates.length) return new Date(Math.max(...dates.map((d) => d.getTime())));
  // Paid legacy invoices may predate the payment-ledger rows. Use the invoice update timestamp as a provisional fallback.
  const fallback = new Date((invoice as { updatedAt?: Date }).updatedAt || Date.now());
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export async function getInvoiceCompletion(
  invoice: {
    _id?: unknown;
    purposeCode?: string;
    umrahGroupId?: unknown;
    hajjRegistrationId?: unknown;
  },
): Promise<{ date: Date | null; source: InvoiceEligibility["completionSource"]; reason?: string }> {
  const purposeCode = String(invoice.purposeCode || "");
  const manualCompletion = await TravelCompletionRecord.findOne({ invoiceId: invoice._id, status: "confirmed" })
    .select("completionDate")
    .lean() as { completionDate?: Date | string } | null;
  if (manualCompletion?.completionDate) {
    const date = new Date(manualCompletion.completionDate);
    if (!Number.isNaN(date.getTime())) return { date, source: "manual_completion" };
  }
  if (purposeCode === "air_ticket") {
    const task = await PassengerTask.findOne({ ticketInvoiceId: invoice._id, ticketMode: "standalone" })
      .select("ticketDeliveredAt completionDate ticketMode ticketInvoiceId")
      .lean() as { ticketDeliveredAt?: Date | string | null } | null;
    if (!task) return { date: null, source: "ticket_delivery", reason: "Standalone ticket task is not linked to this invoice." };
    const delivered = task.ticketDeliveredAt ? new Date(task.ticketDeliveredAt) : null;
    if (!delivered || Number.isNaN(delivered.getTime())) {
      return { date: null, source: "ticket_delivery", reason: "Ticket actual delivery date is not recorded yet." };
    }
    return { date: delivered, source: "ticket_delivery" };
  }

  if (purposeCode === "umrah") {
    if (!invoice.umrahGroupId) return { date: null, source: "umrah_group_completed", reason: "Umrah invoice is not linked to a group." };
    const group = await UmrahGroup.findById(invoice.umrahGroupId)
      .select("status returnDate updatedAt")
      .lean() as { status?: string; returnDate?: Date | string | null; updatedAt?: Date } | null;
    if (!group) return { date: null, source: "umrah_group_completed", reason: "Umrah group not found." };
    if (group.status !== "completed") {
      return { date: null, source: "umrah_group_completed", reason: `Umrah group is ${group.status || "not completed"} (provisional completion event: status completed).` };
    }
    const effective = group.returnDate ? new Date(group.returnDate) : new Date(group.updatedAt || Date.now());
    if (Number.isNaN(effective.getTime())) return { date: null, source: "umrah_group_completed", reason: "Umrah group completion date is not available." };
    return { date: effective, source: "umrah_group_completed" };
  }

  if (purposeCode === "hajj") {
    // Legacy HajjRegistration has no per-passenger completion date/status. Do not invent one.
    if (invoice.hajjRegistrationId) {
      const reg = await HajjRegistration.findById(invoice.hajjRegistrationId).select("seasonId status").lean() as { seasonId?: unknown; status?: string } | null;
      const season = reg?.seasonId ? await HajjSeason.findById(reg.seasonId).select("status updatedAt").lean() as { status?: string; updatedAt?: Date } | null : null;
      return {
        date: null,
        source: "hajj_undefined",
        reason: `Hajj package completion event is not defined for ${reg?.status || "registration"} / season ${season?.status || "unknown"} (requires client approval).`,
      };
    }
    return { date: null, source: "hajj_undefined", reason: "Hajj invoice is not linked to a registration." };
  }

  return { date: null, source: "not_applicable", reason: "Completion/delivery eligibility is defined only for tickets and Umrah/Hajj packages." };
}

export async function getInvoiceEligibility(invoiceId: string): Promise<InvoiceEligibility | null> {
  const invoice = await TravelInvoice.findById(invoiceId)
    .select("invoiceNo passengerId purposeCode updatedAt isVoided outstandingAmount totalAmount umrahGroupId hajjRegistrationId")
    .lean() as {
      _id: unknown;
      invoiceNo: string;
      passengerId: unknown;
      purposeCode: string;
      isVoided?: boolean;
      outstandingAmount?: number;
      updatedAt?: Date;
      umrahGroupId?: unknown;
      hajjRegistrationId?: unknown;
    } | null;
  if (!invoice) return null;
  const reasons: string[] = [];
  if (invoice.isVoided) reasons.push("Invoice is voided.");
  const settlementDate = await getInvoiceSettlementDate(invoiceId);
  if (!settlementDate) reasons.push("Invoice is not fully settled.");
  const completion = await getInvoiceCompletion({ _id: invoice._id, purposeCode: invoice.purposeCode, umrahGroupId: invoice.umrahGroupId, hajjRegistrationId: invoice.hajjRegistrationId });
  if (completion.reason) reasons.push(completion.reason);
  const eligibilityDate = later(settlementDate, completion.date);
  return {
    invoiceId: String(invoice._id),
    invoiceNo: invoice.invoiceNo,
    passengerId: String(invoice.passengerId),
    purposeCode: invoice.purposeCode,
    settlementDate,
    completionDate: completion.date,
    eligibilityDate,
    eligible: Boolean(eligibilityDate) && reasons.length === 0,
    reasons,
    completionSource: completion.source,
  };
}
