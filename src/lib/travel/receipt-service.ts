import mongoose from "mongoose";
import { runInTransaction } from "@/lib/db";
import { nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { calcInvoiceAmounts, roundMoney } from "@/lib/travel/money";
import {
  paymentAccountSnapshot,
  postAccountMovement,
  resolvePaymentAccount,
} from "@/lib/travel/payment-accounts";
import {
  getTravelAccountingConfig,
  postTravelJournal,
  reverseTravelJournal,
} from "@/lib/travel/accounting";
import { applyPaymentToHajjInstallments } from "@/lib/travel/invoice-service";
import { normalizeTravelPaymentMethod, type TravelPaymentMethod } from "@/lib/travel/payment-methods";
import { syncCommissionsForInvoice } from "@/lib/travel/commission-service";
import { Account, JournalEntry } from "@/models";
import {
  AgentLedgerEntry,
  HajjRegistration,
  TravelAgent,
  TravelInvoice,
  TravelReceipt,
} from "@/models/travel";

type AllocationInput = { invoiceId: string; amount: number };

async function requirePostingConfig() {
  const config = await getTravelAccountingConfig();
  if (!config) throw new Error("accounting_not_configured");
  return config;
}

function normalizeAllocations(raw: unknown): AllocationInput[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: AllocationInput[] = [];
  for (const item of raw) {
    const invoiceId = String((item as { invoiceId?: unknown }).invoiceId || "");
    const amount = roundMoney(Number((item as { amount?: unknown }).amount || 0));
    if (!invoiceId || amount <= 0) throw new Error("invalid_allocation");
    if (seen.has(invoiceId)) throw new Error("duplicate_invoice_allocation");
    seen.add(invoiceId);
    out.push({ invoiceId, amount });
  }
  return out;
}

async function allocateToInvoice(params: {
  invoice: Record<string, unknown> & {
    _id: unknown;
    invoiceNo?: string;
    passengerId?: unknown;
    clientType?: string;
    agentId?: unknown;
    hajjRegistrationId?: unknown;
    subtotal?: number;
    discount?: number;
    tax?: number;
    paidAmount?: number;
    outstandingAmount?: number;
  };
  amount: number;
  receiptId: unknown;
  receiptNo: string;
  source: "receipt" | "advance";
  appliedAt: Date;
  actorId: string;
  allocationIdempotencySuffix: string;
  session?: import("mongoose").ClientSession;
}) {
  const { invoice, amount, receiptId, receiptNo, source, appliedAt, actorId, session } = params;
  if (amount > roundMoney(Number(invoice.outstandingAmount || 0)) + 0.005) throw new Error("payment_exceeds_outstanding");
  if (invoice.clientType === undefined) throw new Error("invalid_invoice");
  const nextCalc = calcInvoiceAmounts({
    subtotal: Number(invoice.subtotal || 0),
    discount: Number(invoice.discount || 0),
    tax: Number(invoice.tax || 0),
    paidAmount: roundMoney(Number(invoice.paidAmount || 0) + amount),
  });
  const updated = await TravelInvoice.findOneAndUpdate(
    {
      _id: invoice._id,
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
    { new: true, session: session || null },
  );
  if (!updated) throw new Error("payment_exceeds_outstanding");

  if (invoice.hajjRegistrationId) {
    const reg = await HajjRegistration.findById(invoice.hajjRegistrationId).session(session || null);
    if (reg) await applyPaymentToHajjInstallments(reg, amount, receiptNo, appliedAt, session);
  }

  const agentId = invoice.clientType === "agent" ? invoice.agentId : undefined;
  await AgentLedgerEntry.create(
    [
      {
        agentId: agentId || undefined,
        clientType: invoice.clientType,
        passengerId: invoice.passengerId,
        invoiceId: invoice._id,
        receiptId,
        entryType: "payment",
        debit: 0,
        credit: amount,
        referenceNo: receiptNo,
        note: `${source === "advance" ? "Advance applied" : "Agent receipt"} ${receiptNo} to ${invoice.invoiceNo || "invoice"}`,
        entryDate: appliedAt,
        idempotencyKey: `receipt-alloc-${String(receiptId)}-${String(invoice._id)}-${params.allocationIdempotencySuffix}`,
        createdBy: actorId,
      },
    ],
    session ? { session } : undefined,
  );
}

export async function createAgentReceipt(input: {
  agentId?: string;
  payerType?: "agent" | "direct" | "walk_in" | "other";
  payerName?: string;
  amount: number;
  method: TravelPaymentMethod;
  bankAccountId?: string;
  transactionRef?: string;
  paymentDate?: string;
  note?: string;
  allocations?: AllocationInput[];
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
}) {
  await requirePostingConfig();
  if (input.idempotencyKey) {
    const existing = await TravelReceipt.findOne({ idempotencyKey: input.idempotencyKey }).lean();
    if (existing) return { receipt: existing, deduplicated: true };
  }
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("invalid_amount");
  const method = normalizeTravelPaymentMethod(input.method);
  if (method !== "cash" && !String(input.bankAccountId || "").trim()) throw new Error("bank_account_required");
  const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
  if (Number.isNaN(paymentDate.getTime())) throw new Error("invalid_payment_date");
  const allocations = normalizeAllocations(input.allocations || []);
  const allocatedTotal = roundMoney(allocations.reduce((s, a) => s + a.amount, 0));
  if (allocatedTotal > amount + 0.005) throw new Error("allocation_exceeds_receipt");
  const unallocated = roundMoney(Math.max(0, amount - allocatedTotal));
  const payerType = input.agentId ? "agent" : input.payerType || "other";
  let agentName = String(input.payerName || "").trim();
  if (input.agentId) {
    const agent = await TravelAgent.findOne({ _id: input.agentId, isDeleted: false }).lean() as { name?: string } | null;
    if (!agent) throw new Error("agent_not_found");
    agentName = agentName || agent.name || "";
  }

  const result = await runInTransaction(async (session) => {
    const invoiceRows = new Map<string, Record<string, unknown>>();
    for (const alloc of allocations) {
      if (!mongoose.isValidObjectId(alloc.invoiceId)) throw new Error("invoice_not_found");
      const invoice = await TravelInvoice.findOne({ _id: alloc.invoiceId, isVoided: false }).session(session || null).lean() as Record<string, unknown> | null;
      if (!invoice) throw new Error("invoice_not_found");
      if (alloc.amount > roundMoney(Number(invoice.outstandingAmount || 0)) + 0.005) throw new Error("payment_exceeds_outstanding");
      invoiceRows.set(alloc.invoiceId, invoice);
    }
    const wallet = await resolvePaymentAccount({
      method,
      bankAccountId: method !== "cash" ? String(input.bankAccountId || "") : undefined,
      session,
    });
    const walletSnap = method !== "cash" ? paymentAccountSnapshot(wallet) : null;
    const receiptNo = await nextTravelCode("travel_agent_receipt_no", "SHU-ARCP", session);
    const [receipt] = await TravelReceipt.create(
      [
        {
          receiptNo,
          agentId: input.agentId || undefined,
          payerType,
          payerName: agentName,
          amount,
          method,
          walletAccountId: wallet._id,
          bankAccountId: walletSnap?.bankAccountId,
          bankName: walletSnap?.bankName || "",
          bankAccount: walletSnap?.bankAccount || "",
          transactionRef: String(input.transactionRef || "").trim(),
          note: String(input.note || "").trim(),
          paymentDate,
          allocations: allocations.map((a) => ({
            invoiceId: a.invoiceId,
            passengerId: (invoiceRows.get(a.invoiceId) as { passengerId?: unknown })?.passengerId,
            amount: a.amount,
            source: "receipt",
            appliedAt: paymentDate,
          })),
          unallocatedAmount: unallocated,
          status: "posted",
          idempotencyKey: input.idempotencyKey || undefined,
          createdBy: input.actorId,
        },
      ],
      session ? { session } : undefined,
    );

    for (const alloc of allocations) {
      const invoice = invoiceRows.get(alloc.invoiceId)!;
      await allocateToInvoice({
        invoice: invoice as never,
        amount: alloc.amount,
        receiptId: receipt._id,
        receiptNo,
        source: "receipt",
        appliedAt: paymentDate,
        actorId: input.actorId,
        allocationIdempotencySuffix: "receipt",
        session,
      });
    }

    await postAccountMovement({
      account: wallet,
      direction: "in",
      amount,
      sourceType: "travel_agent_receipt",
      sourceId: receipt._id,
      sourceNo: receiptNo,
      referenceType: "receipt",
      referenceId: receipt._id,
      referenceNo: receiptNo,
      transactionRef: String(input.transactionRef || "").trim(),
      entryDate: paymentDate,
      note: String(input.note || "").trim() || `Agent receipt ${receiptNo}`,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    await postTravelJournal({
      postingKey: `receipt:${String(receipt._id)}:issue`,
      action: "receipt",
      sourceType: "TravelReceipt",
      sourceId: String(receipt._id),
      sourceNo: receiptNo,
      entryDate: paymentDate,
      memo: `Agent receipt ${receiptNo}`,
      lines: [
        { walletId: String(wallet._id), debit: amount, memo: `Agent receipt ${receiptNo}` },
        ...(allocatedTotal > 0 ? [{ role: "receivable" as const, credit: allocatedTotal, memo: `Invoice allocations ${receiptNo}` }] : []),
        ...(unallocated > 0 ? [{ role: "advances" as const, credit: unallocated, memo: `Unallocated advance ${receiptNo}` }] : []),
      ],
      meta: {
        receiptNo,
        agentId: input.agentId || null,
        payerType,
        payerName: agentName,
        allocations: allocations,
        unallocatedAmount: unallocated,
        method,
      },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
      optional: false,
    });

    await recordTravelAudit({
      module: "agent_receipts",
      entityType: "TravelReceipt",
      entityId: String(receipt._id),
      action: "create",
      summary: `Agent receipt ${receiptNo} ${amount} BDT; allocated ${allocatedTotal}, advance ${unallocated}`,
      meta: { receiptNo, agentId: input.agentId || null, amount, allocations, unallocatedAmount: unallocated, method },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return receipt.toObject() as unknown as Record<string, unknown>;
  });

  for (const alloc of allocations) await syncCommissionsForInvoice(alloc.invoiceId);
  return { receipt: result, deduplicated: false };
}

export async function applyAgentReceiptAdvance(input: {
  receiptId: string;
  allocations: AllocationInput[];
  applicationDate?: string;
  idempotencyKey?: string;
  actorId: string;
  actorName: string;
}) {
  await requirePostingConfig();
  const initial = await TravelReceipt.findById(input.receiptId).lean() as {
    status?: string; unallocatedAmount?: number; advanceApplicationKeys?: string[];
  } | null;
  if (!initial) throw new Error("receipt_not_found");
  if (initial.status !== "posted") throw new Error("receipt_reversed");
  const key = String(input.idempotencyKey || `apply-${input.receiptId}-${Date.now()}`).trim();
  if ((initial.advanceApplicationKeys || []).includes(key)) {
    return { receipt: await TravelReceipt.findById(input.receiptId).lean(), deduplicated: true };
  }
  const allocations = normalizeAllocations(input.allocations);
  if (!allocations.length) throw new Error("invalid_allocation");
  const total = roundMoney(allocations.reduce((s, a) => s + a.amount, 0));
  if (total > roundMoney(initial.unallocatedAmount || 0) + 0.005) throw new Error("advance_exceeds_unallocated");
  const appliedAt = input.applicationDate ? new Date(input.applicationDate) : new Date();
  if (Number.isNaN(appliedAt.getTime())) throw new Error("invalid_application_date");

  const result = await runInTransaction(async (session) => {
    const receipt = await TravelReceipt.findOne({ _id: input.receiptId, status: "posted" }).session(session || null);
    if (!receipt) throw new Error("receipt_reversed");
    if ((receipt.advanceApplicationKeys || []).includes(key)) return receipt.toObject() as unknown as Record<string, unknown>;
    if (total > roundMoney(receipt.unallocatedAmount || 0) + 0.005) throw new Error("advance_exceeds_unallocated");
    const invoices = new Map<string, Record<string, unknown>>();
    for (const alloc of allocations) {
      const invoice = await TravelInvoice.findOne({ _id: alloc.invoiceId, isVoided: false }).session(session || null).lean() as Record<string, unknown> | null;
      if (!invoice) throw new Error("invoice_not_found");
      if (alloc.amount > roundMoney(Number(invoice.outstandingAmount || 0)) + 0.005) throw new Error("payment_exceeds_outstanding");
      invoices.set(alloc.invoiceId, invoice);
    }
    for (const alloc of allocations) {
      await allocateToInvoice({
        invoice: invoices.get(alloc.invoiceId)! as never,
        amount: alloc.amount,
        receiptId: receipt._id,
        receiptNo: receipt.receiptNo,
        source: "advance",
        appliedAt,
        actorId: input.actorId,
        allocationIdempotencySuffix: key,
        session,
      });
    }
    const newUnallocated = roundMoney(Math.max(0, Number(receipt.unallocatedAmount || 0) - total));
    receipt.allocations.push(...allocations.map((a) => ({
      invoiceId: new mongoose.Types.ObjectId(a.invoiceId),
      passengerId: (invoices.get(a.invoiceId) as { passengerId?: unknown })?.passengerId,
      amount: a.amount,
      source: "advance" as const,
      appliedAt,
    })));
    receipt.unallocatedAmount = newUnallocated;
    receipt.advanceApplicationKeys = [...(receipt.advanceApplicationKeys || []), key];
    await receipt.save(session ? { session } : undefined);

    await postTravelJournal({
      postingKey: `receipt:${String(receipt._id)}:advance:${key}`,
      action: "advance_apply",
      sourceType: "TravelReceipt",
      sourceId: String(receipt._id),
      sourceNo: receipt.receiptNo,
      entryDate: appliedAt,
      memo: `Advance applied from agent receipt ${receipt.receiptNo}`,
      lines: [
        { role: "advances", debit: total, memo: `Advance applied ${receipt.receiptNo}` },
        { role: "receivable", credit: total, memo: `Advance applied to invoices ${receipt.receiptNo}` },
      ],
      meta: { receiptNo: receipt.receiptNo, allocations, applicationKey: key, agentId: receipt.agentId ? String(receipt.agentId) : null },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
      optional: false,
    });
    await recordTravelAudit({
      module: "agent_receipts",
      entityType: "TravelReceipt",
      entityId: String(receipt._id),
      action: "advance_apply",
      summary: `Applied ${total} BDT advance from receipt ${receipt.receiptNo} (no new cash movement)`,
      meta: { receiptNo: receipt.receiptNo, allocations, unallocatedAfter: newUnallocated },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return receipt.toObject() as unknown as Record<string, unknown>;
  });

  for (const alloc of allocations) await syncCommissionsForInvoice(alloc.invoiceId);
  return { receipt: result, deduplicated: false };
}

export async function reverseAgentReceipt(input: {
  receiptId: string;
  reason: string;
  actorId: string;
  actorName: string;
}) {
  await requirePostingConfig();
  const initial = await TravelReceipt.findById(input.receiptId).lean() as { status?: string } | null;
  if (!initial) throw new Error("receipt_not_found");
  if (initial.status === "reversed") return { receipt: initial, alreadyReversed: true };

  const result = await runInTransaction(async (session) => {
    const receipt = await TravelReceipt.findOne({ _id: input.receiptId, status: "posted" }).session(session || null);
    if (!receipt) throw new Error("receipt_not_found");
    const allocations = [...(receipt.allocations || [])];
    for (const alloc of allocations) {
      const invoice = await TravelInvoice.findById(alloc.invoiceId).session(session || null);
      if (!invoice) throw new Error("invoice_not_found");
      if (invoice.isVoided) throw new Error("invoice_voided_receipt_reversal");
      if (invoice.hajjRegistrationId) throw new Error("receipt_reversal_hajj_pending_policy");
      if (Number(invoice.paidAmount || 0) + 0.005 < Number(alloc.amount || 0)) throw new Error("invoice_payment_conflict");
      const nextCalc = calcInvoiceAmounts({
        subtotal: Number(invoice.subtotal || 0),
        discount: Number(invoice.discount || 0),
        tax: Number(invoice.tax || 0),
        paidAmount: roundMoney(Number(invoice.paidAmount || 0) - Number(alloc.amount || 0)),
      });
      invoice.paidAmount = nextCalc.paidAmount;
      invoice.outstandingAmount = nextCalc.outstandingAmount;
      invoice.paymentStatus = nextCalc.paymentStatus;
      await invoice.save(session ? { session } : undefined);
      await AgentLedgerEntry.updateMany(
        { receiptId: receipt._id, invoiceId: alloc.invoiceId, isReversed: { $ne: true } },
        { $set: { isReversed: true, reversedAt: new Date(), reversedBy: input.actorId } },
        session ? { session } : undefined,
      );
    }

    const walletId = receipt.walletAccountId;
    if (!walletId) throw new Error("accounting_mapping_incomplete:receipt_wallet");
    const wallet = await Account.findById(walletId).session(session || null).lean();
    if (!wallet) throw new Error("account_not_found");
    await postAccountMovement({
      account: wallet as never,
      direction: "out",
      amount: receipt.amount,
      sourceType: "payment_reversal",
      sourceId: receipt._id,
      sourceNo: `REV-${receipt.receiptNo}`,
      referenceType: "receipt",
      referenceId: receipt._id,
      referenceNo: receipt.receiptNo,
      transactionRef: receipt.transactionRef || "",
      entryDate: new Date(),
      note: `Reversal of agent receipt ${receipt.receiptNo}: ${input.reason}`,
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    const journals = await JournalEntry.find({
      sourceType: "TravelReceipt",
      sourceId: String(receipt._id),
      isReversal: false,
      reversedBy: null,
    }).session(session || null).lean();
    for (const journal of journals) {
      await reverseTravelJournal({
        journal: journal as unknown as Record<string, unknown>,
        reason: `Receipt reversal ${receipt.receiptNo}: ${input.reason}`,
        actorId: input.actorId,
        actorName: input.actorName,
        session,
        optional: false,
      });
    }

    receipt.status = "reversed";
    receipt.reversedAt = new Date();
    receipt.reversedBy = input.actorId as never;
    receipt.reversalReason = String(input.reason || "").trim();
    await receipt.save(session ? { session } : undefined);
    await recordTravelAudit({
      module: "agent_receipts",
      entityType: "TravelReceipt",
      entityId: String(receipt._id),
      action: "reverse",
      summary: `Reversed agent receipt ${receipt.receiptNo} (${receipt.amount} BDT): ${input.reason}`,
      meta: { receiptNo: receipt.receiptNo, amount: receipt.amount, reason: input.reason },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });
    return receipt.toObject() as unknown as Record<string, unknown>;
  });
  return { receipt: result, alreadyReversed: false };
}

export async function getAgentUnallocatedAdvance(agentId: string) {
  const rows = await TravelReceipt.find({ agentId, status: "posted", unallocatedAmount: { $gt: 0 } })
    .select("unallocatedAmount")
    .lean();
  return roundMoney(rows.reduce((s, r) => s + Number(r.unallocatedAmount || 0), 0));
}
