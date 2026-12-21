import { runInTransaction } from "@/lib/db";
import { nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { postAccountMovement, paymentAccountSnapshot, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { getTravelAccountingConfig, getJournalBySource, postTravelJournal, reverseTravelJournal } from "@/lib/travel/accounting";
import { getInvoiceEligibility } from "@/lib/travel/profit-eligibility";
import { Account, JournalEntry } from "@/models";
import {
  TravelAgent,
  TravelCommission,
  TravelCommissionPayout,
  TravelInvoice,
} from "@/models/travel";

async function requirePostingConfig() {
  const config = await getTravelAccountingConfig();
  if (!config) throw new Error("accounting_not_configured");
  return config;
}

export async function createTravelCommission(input: {
  agentId: string;
  invoiceId: string;
  amount: number;
  note?: string;
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
}) {
  await requirePostingConfig();
  if (input.idempotencyKey) {
    const existing = await TravelCommission.findOne({ idempotencyKey: input.idempotencyKey }).lean();
    if (existing) return { commission: existing, deduplicated: true };
  }
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("invalid_amount");
  const agent = await TravelAgent.findOne({ _id: input.agentId, isDeleted: false }).lean();
  if (!agent) throw new Error("agent_not_found");
  const invoice = await TravelInvoice.findOne({ _id: input.invoiceId, isVoided: false }).lean();
  if (!invoice) throw new Error("invoice_not_found");
  if (invoice.clientType !== "agent") throw new Error("commission_requires_agent_invoice");
  if (String(invoice.agentId || "") !== String(input.agentId)) throw new Error("commission_agent_invoice_mismatch");
  if (!["umrah", "hajj"].includes(String(invoice.purposeCode))) {
    throw new Error("commission_requires_hajj_or_umrah_invoice");
  }
  if (amount > roundMoney(invoice.totalAmount)) throw new Error("commission_exceeds_invoice");

  const commissionNo = await nextTravelCode("travel_commission_no", "SHU-COM");
  const commission = await TravelCommission.create({
    commissionNo,
    agentId: agent._id,
    passengerId: invoice.passengerId,
    invoiceId: invoice._id,
    purposeCode: invoice.purposeCode,
    serviceType: invoice.purposeCode,
    basisAmount: roundMoney(invoice.totalAmount),
    amount,
    approvalStatus: "pending",
    status: "pending",
    paidAmount: 0,
    outstandingAmount: amount,
    note: String(input.note || "").trim(),
    idempotencyKey: input.idempotencyKey || undefined,
    createdBy: input.actorId,
  });
  await recordTravelAudit({
    module: "commissions",
    entityType: "TravelCommission",
    entityId: String(commission._id),
    action: "create",
    summary: `Recorded pending commission ${commissionNo} for agent ${(agent as { name?: string }).name || input.agentId} (${amount} BDT)`,
    meta: { commissionNo, agentId: input.agentId, invoiceId: input.invoiceId, amount, status: "pending" },
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return { commission: commission.toObject(), deduplicated: false };
}

export async function approveTravelCommission(input: {
  commissionId: string;
  actorId: string;
  actorName: string;
}) {
  await requirePostingConfig();
  const initial = await TravelCommission.findById(input.commissionId).lean();
  if (!initial) throw new Error("commission_not_found");
  if (initial.approvalStatus === "approved") {
    return { commission: initial, alreadyApproved: true, payable: ["payable", "partially_paid", "paid"].includes(String(initial.status)) };
  }
  if (initial.approvalStatus !== "pending") throw new Error("commission_not_pending_approval");
  const eligibility = await getInvoiceEligibility(String(initial.invoiceId));
  const payableNow = Boolean(eligibility?.eligible);

  const result = await runInTransaction(async (session) => {
    const commission = await TravelCommission.findOne({ _id: input.commissionId, approvalStatus: "pending" }).session(session || null);
    if (!commission) throw new Error("commission_not_pending_approval");
    commission.approvalStatus = "approved";
    commission.approvedBy = input.actorId as never;
    commission.approvedAt = new Date();
    if (payableNow) {
      commission.status = "payable";
      commission.accrualPostedAt = commission.accrualPostedAt || new Date();
      await postTravelJournal({
        postingKey: `commission:${String(commission._id)}:accrual`,
        action: "accrual",
        sourceType: "TravelCommission",
        sourceId: String(commission._id),
        sourceNo: commission.commissionNo,
        entryDate: eligibility?.eligibilityDate || new Date(),
        memo: `Commission ${commission.commissionNo} — ${commission.invoiceId}`,
        lines: [
          { role: "commissionExpense", debit: commission.amount, memo: `Commission ${commission.commissionNo}` },
          { role: "commissionPayable", credit: commission.amount, memo: `Commission payable ${commission.commissionNo}` },
        ],
        meta: {
          commissionNo: commission.commissionNo,
          agentId: String(commission.agentId),
          passengerId: String(commission.passengerId),
          invoiceId: String(commission.invoiceId),
          amount: commission.amount,
          eligibilityDate: eligibility?.eligibilityDate ? new Date(eligibility.eligibilityDate).toISOString() : null,
          completionSource: eligibility?.completionSource || null,
        },
        actorId: input.actorId,
        actorName: input.actorName,
        session,
        optional: false,
      });
    }
    await commission.save(session ? { session } : undefined);
    await recordTravelAudit({
      module: "commissions",
      entityType: "TravelCommission",
      entityId: String(commission._id),
      action: payableNow ? "approve_and_accrue" : "approve_pending_eligibility",
      summary: payableNow
        ? `Approved commission ${commission.commissionNo} and posted payable (${commission.amount} BDT)`
        : `Approved commission ${commission.commissionNo}; awaiting package completion/full settlement`,
      meta: { commissionNo: commission.commissionNo, status: commission.status, amount: commission.amount },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return commission.toObject();
  });
  return { commission: result, alreadyApproved: false, payable: payableNow };
}

export async function rejectTravelCommission(input: {
  commissionId: string;
  reason: string;
  actorId: string;
  actorName: string;
}) {
  const commission = await TravelCommission.findById(input.commissionId);
  if (!commission) throw new Error("commission_not_found");
  if (commission.approvalStatus !== "pending") throw new Error("commission_not_pending_approval");
  commission.approvalStatus = "rejected";
  commission.status = "rejected";
  commission.rejectedBy = input.actorId as never;
  commission.rejectedAt = new Date();
  commission.rejectionReason = String(input.reason || "").trim();
  await commission.save();
  await recordTravelAudit({
    module: "commissions",
    entityType: "TravelCommission",
    entityId: String(commission._id),
    action: "reject",
    summary: `Rejected commission ${commission.commissionNo}: ${commission.rejectionReason || "no reason"}`,
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return { commission: commission.toObject() };
}

/** Move approved commissions to payable once the invoice becomes fully settled/completed. */
export async function syncCommissionsForInvoice(invoiceId: string) {
  const eligibility = await getInvoiceEligibility(invoiceId);
  if (!eligibility?.eligible) return [];
  const pending = await TravelCommission.find({
    invoiceId,
    approvalStatus: "approved",
    status: "pending",
  }).lean();
  const posted: Array<{ commissionId: string; commissionNo: string; amount: number }> = [];
  for (const c of pending) {
    const accrualVersion = Number((c as { accrualVersion?: number }).accrualVersion || 0);
    const postingKey = accrualVersion > 0
      ? `commission:${String(c._id)}:accrual:v${accrualVersion}`
      : `commission:${String(c._id)}:accrual`;
    await runInTransaction(async (session) => {
      await postTravelJournal({
        postingKey,
        action: "accrual",
        sourceType: "TravelCommission",
        sourceId: String(c._id),
        sourceNo: c.commissionNo,
        entryDate: eligibility.eligibilityDate || new Date(),
        memo: `Commission ${c.commissionNo} — invoice ${c.invoiceId}`,
        lines: [
          { role: "commissionExpense", debit: c.amount, memo: `Commission ${c.commissionNo}` },
          { role: "commissionPayable", credit: c.amount, memo: `Commission payable ${c.commissionNo}` },
        ],
        meta: {
          commissionNo: c.commissionNo,
          agentId: String(c.agentId),
          passengerId: String(c.passengerId),
          invoiceId: String(c.invoiceId),
          amount: c.amount,
          eligibilityDate: eligibility.eligibilityDate ? new Date(eligibility.eligibilityDate).toISOString() : null,
          completionSource: eligibility.completionSource,
        },
        actorId: String(c.createdBy || "") || undefined,
        actorName: "Commission eligibility sync",
        session,
        optional: false,
      });
      const updated = await TravelCommission.findOneAndUpdate(
        { _id: c._id, approvalStatus: "approved", status: "pending" },
        {
          $set: {
            status: "payable",
            accrualPostedAt: new Date(),
            outstandingAmount: roundMoney(Number(c.amount || 0) - Number(c.paidAmount || 0)),
          },
        },
        { new: true, session },
      );
      if (updated) {
        await recordTravelAudit({
          module: "commissions",
          entityType: "TravelCommission",
          entityId: String(c._id),
          action: "accrue_when_eligible",
          summary: `Commission ${c.commissionNo} became payable (${c.amount} BDT) after completion + full settlement`,
          meta: { commissionNo: c.commissionNo, invoiceId: String(c.invoiceId), amount: c.amount },
          actorId: String(c.createdBy || "") || undefined,
          actorName: "Commission eligibility sync",
          session,
        });
        posted.push({ commissionId: String(c._id), commissionNo: c.commissionNo, amount: c.amount });
      }
    });
  }
  return posted;
}

/**
 * Called inside a customer refund/credit-note transaction when the invoice becomes
 * (or remains) unpaid. Reverses unpaid approved commission accruals and returns them to
 * pending; a later settlement can accrue a fresh version. Paid/partially paid
 * commissions block the adjustment because cash payouts must be reversed first.
 */
export async function reverseCommissionAccrualsForInvoice(input: {
  invoiceId: string;
  reason: string;
  actorId?: string;
  actorName?: string;
  session?: import("mongoose").ClientSession;
}) {
  const commissions = await TravelCommission.find({
    invoiceId: input.invoiceId,
    approvalStatus: "approved",
    status: { $in: ["payable", "partially_paid", "paid"] },
  }).session(input.session || null);
  const paidCommissions = commissions.filter((c) => c.status !== "payable" || Number(c.paidAmount || 0) > 0);
  if (paidCommissions.length) throw new Error("commission_reversal_payout_pending");
  const reversed: Array<{ commissionId: string; commissionNo: string; amount: number }> = [];
  for (const c of commissions) {
    const version = Number((c as { accrualVersion?: number }).accrualVersion || 0);
    const postingKey = version > 0
      ? `commission:${String(c._id)}:accrual:v${version}`
      : `commission:${String(c._id)}:accrual`;
    const journal = await JournalEntry.findOne({ postingKey }).session(input.session || null).lean();
    if (!journal) throw new Error("commission_accrual_journal_missing");
    await reverseTravelJournal({
      journal: journal as Record<string, unknown>,
      reason: `Commission ${c.commissionNo} reversal: ${input.reason}`,
      actorId: input.actorId,
      actorName: input.actorName,
      session: input.session,
      optional: false,
    });
    await TravelCommission.updateOne(
      { _id: c._id, status: "payable" },
      { $set: { status: "pending", accrualPostedAt: null, outstandingAmount: 0, accrualVersion: version + 1 } },
      input.session ? { session: input.session } : undefined,
    );
    await recordTravelAudit({
      module: "commissions",
      entityType: "TravelCommission",
      entityId: String(c._id),
      action: "reverse_when_ineligible",
      summary: `Commission ${c.commissionNo} accrual reversed (${c.amount} BDT): ${input.reason}`,
      meta: {
        commissionNo: c.commissionNo,
        invoiceId: input.invoiceId,
        amount: c.amount,
        priorAccrualVersion: version,
        newAccrualVersion: version + 1,
      },
      actorId: input.actorId,
      actorName: input.actorName || "Commission eligibility sync",
      session: input.session,
    });
    reversed.push({ commissionId: String(c._id), commissionNo: c.commissionNo, amount: c.amount });
  }
  return reversed;
}

export async function createCommissionPayout(input: {
  commissionId: string;
  amount: number;
  method: "cash" | "bank";
  bankAccountId?: string;
  paymentDate?: string;
  transactionRef?: string;
  note?: string;
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
}) {
  await requirePostingConfig();
  if (input.idempotencyKey) {
    const existing = await TravelCommissionPayout.findOne({ idempotencyKey: input.idempotencyKey }).lean();
    if (existing) return { payout: existing, commission: null, deduplicated: true };
  }
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("invalid_amount");
  const initial = await TravelCommission.findById(input.commissionId).lean();
  if (!initial) throw new Error("commission_not_found");
  if (initial.approvalStatus !== "approved" || !["payable", "partially_paid"].includes(String(initial.status))) {
    throw new Error("commission_not_payable");
  }
  if (amount > roundMoney(initial.outstandingAmount) + 0.005) throw new Error("payout_exceeds_payable");

  const result = await runInTransaction(async (session) => {
    const commission = await TravelCommission.findOne({ _id: input.commissionId, status: { $in: ["payable", "partially_paid"] } }).session(session || null);
    if (!commission) throw new Error("commission_not_payable");
    if (amount > roundMoney(commission.outstandingAmount) + 0.005) throw new Error("payout_exceeds_payable");
    const wallet = await resolvePaymentAccount({
      method: input.method,
      bankAccountId: input.method === "bank" ? String(input.bankAccountId || "") : undefined,
      session,
    });
    const walletSnap = input.method === "bank" ? paymentAccountSnapshot(wallet) : null;
    const payoutNo = await nextTravelCode("travel_commission_payout_no", "SHU-CPO", session);
    const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
    const [payout] = await TravelCommissionPayout.create(
      [
        {
          payoutNo,
          commissionId: commission._id,
          agentId: commission.agentId,
          amount,
          method: input.method,
          walletAccountId: wallet._id,
          bankAccountId: walletSnap?.bankAccountId,
          bankName: walletSnap?.bankName || "",
          bankAccount: walletSnap?.bankAccount || "",
          transactionRef: String(input.transactionRef || "").trim(),
          note: String(input.note || "").trim(),
          paymentDate,
          idempotencyKey: input.idempotencyKey || undefined,
          createdBy: input.actorId,
        },
      ],
      session ? { session } : undefined,
    );
    await postAccountMovement({
      account: wallet,
      direction: "out",
      amount,
      sourceType: "travel_commission_payout",
      sourceId: payout._id,
      sourceNo: payoutNo,
      referenceType: "payout",
      referenceId: commission._id,
      referenceNo: commission.commissionNo,
      transactionRef: String(input.transactionRef || "").trim(),
      entryDate: paymentDate,
      note: String(input.note || "").trim() || `Commission payout ${payoutNo}`,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    await postTravelJournal({
      postingKey: `commission_payout:${String(payout._id)}:payment`,
      action: "payment",
      sourceType: "TravelCommissionPayout",
      sourceId: String(payout._id),
      sourceNo: payoutNo,
      entryDate: paymentDate,
      memo: `Commission payout ${payoutNo} for ${commission.commissionNo}`,
      lines: [
        { role: "commissionPayable", debit: amount, memo: `Payout ${commission.commissionNo}` },
        { walletId: String(wallet._id), credit: amount, memo: `Commission payout ${payoutNo}` },
      ],
      meta: {
        payoutNo,
        commissionId: String(commission._id),
        commissionNo: commission.commissionNo,
        agentId: String(commission.agentId),
        amount,
        method: input.method,
      },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
      optional: false,
    });
    const paidAmount = roundMoney(Number(commission.paidAmount || 0) + amount);
    const outstandingAmount = roundMoney(Math.max(0, Number(commission.amount || 0) - paidAmount));
    commission.paidAmount = paidAmount;
    commission.outstandingAmount = outstandingAmount;
    commission.status = outstandingAmount <= 0.005 ? "paid" : "partially_paid";
    await commission.save(session ? { session } : undefined);
    await recordTravelAudit({
      module: "commissions",
      entityType: "TravelCommissionPayout",
      entityId: String(payout._id),
      action: "payout",
      summary: `Commission payout ${payoutNo} (${amount} BDT) for ${commission.commissionNo}; no new commission expense posted`,
      meta: { commissionId: String(commission._id), amount, method: input.method, outstandingAfter: outstandingAmount },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return { payout: payout.toObject(), commission: commission.toObject() };
  });
  return { ...result, deduplicated: false };
}

export async function reverseCommissionPayout(input: {
  payoutId: string;
  reason: string;
  actorId: string;
  actorName: string;
}) {
  await requirePostingConfig();
  const existing = await TravelCommissionPayout.findById(input.payoutId).lean();
  if (!existing) throw new Error("payout_not_found");
  if (existing.status === "reversed") return { payout: existing, commission: null, alreadyReversed: true };
  const result = await runInTransaction(async (session) => {
    const payout = await TravelCommissionPayout.findOne({ _id: input.payoutId, status: "posted" }).session(session || null);
    if (!payout) throw new Error("payout_not_reversed_state");
    const commission = await TravelCommission.findById(payout.commissionId).session(session || null);
    if (!commission) throw new Error("commission_not_found");
    const walletId = payout.walletAccountId;
    if (!walletId) throw new Error("accounting_mapping_incomplete:payout_wallet");
    const wallet = await Account.findById(walletId).session(session || null).lean();
    if (!wallet) throw new Error("account_not_found");
    await postAccountMovement({
      account: wallet as never,
      direction: "in",
      amount: payout.amount,
      sourceType: "payment_reversal",
      sourceId: payout._id,
      sourceNo: `REV-${payout.payoutNo}`,
      referenceType: "payout",
      referenceId: payout._id,
      referenceNo: payout.payoutNo,
      transactionRef: payout.transactionRef || "",
      entryDate: new Date(),
      note: `Reversal of commission payout ${payout.payoutNo}: ${input.reason}`,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    const originalJournal = await getJournalBySource("TravelCommissionPayout", payout._id, "payment");
    if (!originalJournal) throw new Error("journal_not_found");
    await reverseTravelJournal({
      journal: originalJournal,
      reason: `Payout reversal ${payout.payoutNo}: ${input.reason}`,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
      optional: false,
    });
    payout.status = "reversed";
    payout.reversedAt = new Date();
    payout.reversedBy = input.actorId as never;
    payout.reversalReason = String(input.reason || "").trim();
    await payout.save(session ? { session } : undefined);
    const paidAmount = roundMoney(Math.max(0, Number(commission.paidAmount || 0) - Number(payout.amount || 0)));
    const outstandingAmount = roundMoney(Math.max(0, Number(commission.amount || 0) - paidAmount));
    commission.paidAmount = paidAmount;
    commission.outstandingAmount = outstandingAmount;
    commission.status = outstandingAmount <= 0.005 ? "paid" : paidAmount > 0 ? "partially_paid" : "payable";
    await commission.save(session ? { session } : undefined);
    await recordTravelAudit({
      module: "commissions",
      entityType: "TravelCommissionPayout",
      entityId: String(payout._id),
      action: "payout_reverse",
      summary: `Reversed commission payout ${payout.payoutNo} (${payout.amount} BDT): ${input.reason}`,
      meta: { commissionId: String(commission._id), amount: payout.amount, outstandingAfter: outstandingAmount },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return { payout: payout.toObject(), commission: commission.toObject(), alreadyReversed: false };
  });
  return result;
}

export async function getAgentCommissionSummary(agentId: string) {
  const rows = await TravelCommission.find({ agentId, approvalStatus: "approved", status: { $in: ["payable", "partially_paid"] } })
    .select("amount paidAmount outstandingAmount")
    .lean();
  return {
    payable: roundMoney(rows.reduce((s, r) => s + Number(r.outstandingAmount || 0), 0)),
    paid: roundMoney(rows.reduce((s, r) => s + Number(r.paidAmount || 0), 0)),
    count: rows.length,
  };
}

/** Mark this module as the source of truth for future UI endpoints. */
export { getInvoiceEligibility };
