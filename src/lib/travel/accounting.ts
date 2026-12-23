import mongoose, { type ClientSession } from "mongoose";
import { connectDB } from "@/lib/db";
import { toPaisa, fromPaisa } from "@/lib/travel/payment-accounts";
import { JournalEntry, LedgerAccount, nextSeq } from "@/models";
import { TravelAccountingConfig } from "@/models/travel";
import { assertAccountingPeriodOpen } from "@/lib/travel/period-lock";
import type { RecognitionMode, RecognitionServiceKey } from "@/lib/travel/recognition-policy";

export const TRAVEL_ACCOUNT_ROLES = [
  "receivable",
  "advances",
  "payable",
  "revenue",
  "ticketRevenue",
  "discount",
  "taxPayable",
  "directCost",
  "commissionExpense",
  "commissionPayable",
  "commissionRecoveryReceivable",
  "openingEquity",
  /** Clearing account for historical Sales payments carried into a travel invoice without a new cash movement. */
  "salesPaymentClearing",
  /** Payroll and office-expense integration roles (read-only HR/Expense adapters). */
  "salaryExpense",
  "salaryPayable",
  "employeeAdvances",
  "otherDeductionsPayable",
  "officeExpense",
  /** Revenue deferred until an authorized completion confirmation (optional recognition mode). */
  "deferredRevenue",
] as const;

export type TravelAccountRole = (typeof TRAVEL_ACCOUNT_ROLES)[number];

export type TravelAccountingConfigDoc = {
  _id: unknown;
  key: string;
  enabled: boolean;
  accounts: Partial<Record<TravelAccountRole, unknown>>;
  wallets: Array<{ walletId: unknown; ledgerAccountId: unknown }>;
  recognition?: {
    mode?: RecognitionMode;
    services?: Partial<Record<RecognitionServiceKey, RecognitionMode>>;
    approvedAt?: Date | string | null;
    approvedBy?: unknown;
    approvalReference?: string | null;
    note?: string;
  };
  updatedAt?: Date;
};

export type TravelJournalLineInput = {
  role?: TravelAccountRole;
  walletId?: string;
  debit?: number;
  credit?: number;
  memo?: string;
};

export type TravelJournalInput = {
  postingKey: string;
  action: string;
  sourceType: string;
  sourceId: string;
  sourceNo?: string;
  entryDate?: Date | string;
  memo: string;
  lines: TravelJournalLineInput[];
  meta?: Record<string, unknown>;
  actorId?: string;
  actorName?: string;
  session?: ClientSession;
  /** Legacy flows leave this true so an unconfigured production DB keeps working without GL posting. */
  optional?: boolean;
};

export type PostedJournal = {
  entry: Record<string, unknown>;
  deduplicated: boolean;
};

export async function getTravelAccountingConfig(): Promise<TravelAccountingConfigDoc | null> {
  if (mongoose.connection.readyState !== 1) await connectDB();
  const doc = (await TravelAccountingConfig.findOne({ key: "default" }).lean()) as TravelAccountingConfigDoc | null;
  if (!doc || !doc.enabled) return null;
  return doc;
}

function requireRoleAccountId(config: TravelAccountingConfigDoc, role: TravelAccountRole): string {
  const id = config.accounts?.[role];
  if (!id) throw new Error(`accounting_mapping_incomplete:${role}`);
  return String(id);
}

export function walletAccountIdFromConfig(config: TravelAccountingConfigDoc, walletId: unknown): string {
  const found = (config.wallets || []).find((w) => String(w.walletId) === String(walletId));
  if (!found?.ledgerAccountId) throw new Error(`accounting_mapping_incomplete:wallet:${String(walletId)}`);
  return String(found.ledgerAccountId);
}

export function mappedAccountId(config: TravelAccountingConfigDoc, role: TravelAccountRole): string {
  return requireRoleAccountId(config, role);
}

function accountName(account: { name?: string; code?: string } | null | undefined, fallback: string) {
  return [account?.code, account?.name].filter(Boolean).join(" ") || fallback;
}

/**
 * The one server-side entry point for balanced travel double-entry posting.
 * Optional postings (legacy invoice/payment flows) silently skip when no approved
 * mapping is active; required postings fail closed.
 */
export async function postTravelJournal(input: TravelJournalInput): Promise<PostedJournal | null> {
  if (mongoose.connection.readyState !== 1) await connectDB();
  const config = await getTravelAccountingConfig();
  if (!config) {
    if (input.optional) return null;
    throw new Error("accounting_not_configured");
  }

  const existing = await JournalEntry.findOne({ postingKey: input.postingKey }).lean();
  if (existing) return { entry: existing as Record<string, unknown>, deduplicated: true };

  await assertAccountingPeriodOpen(input.entryDate || new Date(), input.session);

  const resolved: Array<{ accountId: string; debit: number; credit: number; memo: string }> = [];
  for (const line of input.lines || []) {
    const debit = Math.max(0, fromPaisa(toPaisa(line.debit || 0)));
    const credit = Math.max(0, fromPaisa(toPaisa(line.credit || 0)));
    if (debit <= 0 && credit <= 0) continue;
    const accountId = line.walletId
      ? walletAccountIdFromConfig(config, line.walletId)
      : line.role
        ? requireRoleAccountId(config, line.role)
        : "";
    if (!accountId) {
      throw new Error(
        line.walletId
          ? `accounting_mapping_incomplete:wallet:${line.walletId}`
          : `accounting_mapping_incomplete:role:${line.role || "unknown"}`,
      );
    }
    resolved.push({ accountId, debit, credit, memo: line.memo || "" });
  }
  if (resolved.length < 2) throw new Error("accounting_not_balanced");

  const accountIds = [...new Set(resolved.map((l) => l.accountId))];
  if (accountIds.some((id) => !mongoose.isValidObjectId(id))) throw new Error("accounting_mapping_incomplete:account");
  const accounts = await LedgerAccount.find({ _id: { $in: accountIds } }).lean();
  const accountMap = new Map(accounts.map((a) => [String(a._id), a]));
  for (const id of accountIds) {
    const account = accountMap.get(id);
    if (!account) throw new Error("accounting_mapping_incomplete:account");
    if (account.isActive === false) throw new Error("accounting_mapping_incomplete:inactive_account");
    if (account.allowPosting === false) throw new Error("accounting_mapping_incomplete:posting_not_allowed");
  }

  const totalDebitPaisa = resolved.reduce((s, l) => s + toPaisa(l.debit), 0);
  const totalCreditPaisa = resolved.reduce((s, l) => s + toPaisa(l.credit), 0);
  if (totalDebitPaisa !== totalCreditPaisa) throw new Error("accounting_not_balanced");

  const journalLines = resolved.map((l) => {
    const account = accountMap.get(l.accountId);
    return {
      accountId: account?._id,
      accountName: accountName(account, l.accountId),
      debit: l.debit,
      credit: l.credit,
      memo: l.memo,
    };
  });

  const seq = await nextSeq("travel_journal_entry");
  const session = input.session;
  try {
    const [created] = await JournalEntry.create(
      [
        {
          entryNo: `TV-JE-${String(seq).padStart(6, "0")}`,
          entryDate: input.entryDate ? new Date(input.entryDate) : new Date(),
          memo: input.memo,
          status: "posted",
          lines: journalLines,
          totalDebit: fromPaisa(totalDebitPaisa),
          totalCredit: fromPaisa(totalCreditPaisa),
          createdBy: input.actorId || undefined,
          postedAt: new Date(),
          sourceModule: "travel",
          sourceType: input.sourceType,
          sourceId: String(input.sourceId),
          sourceNo: input.sourceNo || "",
          action: input.action,
          postingKey: input.postingKey,
          meta: { ...(input.meta || {}), sourceNo: input.sourceNo || "", actorName: input.actorName || "" },
          isReversal: false,
          reversalOf: null,
          reversedBy: null,
        },
      ],
      session ? { session } : undefined,
    );

    for (const line of journalLines) {
      const deltaPaisa = toPaisa(line.debit) - toPaisa(line.credit);
      if (deltaPaisa === 0) continue;
      await LedgerAccount.updateOne(
        { _id: line.accountId },
        { $inc: { balance: fromPaisa(deltaPaisa) } },
        session ? { session } : undefined,
      );
    }
    return { entry: created.toObject() as unknown as Record<string, unknown>, deduplicated: false };
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) {
      const winner = await JournalEntry.findOne({ postingKey: input.postingKey }).lean();
      if (winner) return { entry: winner as Record<string, unknown>, deduplicated: true };
    }
    throw err;
  }
}

export async function reverseTravelJournal(input: {
  journal: Record<string, unknown>;
  reason: string;
  actorId?: string;
  actorName?: string;
  session?: ClientSession;
  optional?: boolean;
}): Promise<PostedJournal | null> {
  const original = input.journal as {
    _id: unknown;
    entryNo?: string;
    entryDate?: Date | string;
    memo?: string;
    lines?: Array<{ accountId?: unknown; accountName?: string; debit?: number; credit?: number; memo?: string }>;
    postingKey?: string;
    sourceType?: string;
    sourceId?: string;
    action?: string;
    reversedBy?: unknown;
  };
  if (!original?._id) throw new Error("journal_not_found");
  if (original.reversedBy) {
    const existingReversal = await JournalEntry.findOne({ reversalOf: original._id }).lean();
    if (existingReversal) return { entry: existingReversal as Record<string, unknown>, deduplicated: true };
  }
  const postingKey = `reversal:${original.postingKey || String(original._id)}`;
  const already = await JournalEntry.findOne({ postingKey }).lean();
  if (already) {
    if (!original.reversedBy) {
      await JournalEntry.updateOne(
        { _id: original._id, reversedBy: null },
        { $set: { reversedBy: already._id } },
        input.session ? { session: input.session } : undefined,
      );
    }
    return { entry: already as Record<string, unknown>, deduplicated: true };
  }
  const config = await getTravelAccountingConfig();
  if (!config) {
    if (input.optional) return null;
    throw new Error("accounting_not_configured");
  }
  const lines = (original.lines || []).map((l) => ({
    accountId: l.accountId,
    accountName: l.accountName || "",
    debit: fromPaisa(toPaisa(l.credit || 0)),
    credit: fromPaisa(toPaisa(l.debit || 0)),
    memo: l.memo || "",
  }));
  const debitPaisa = lines.reduce((s, l) => s + toPaisa(l.debit), 0);
  const creditPaisa = lines.reduce((s, l) => s + toPaisa(l.credit), 0);
  if (lines.length < 2 || debitPaisa !== creditPaisa) throw new Error("accounting_not_balanced");
  await assertAccountingPeriodOpen(new Date(), input.session);
  const seq = await nextSeq("travel_journal_entry");
  const [created] = await JournalEntry.create(
    [
      {
        entryNo: `TV-JE-${String(seq).padStart(6, "0")}`,
        entryDate: new Date(),
        memo: `Reversal of ${original.entryNo || ""}: ${input.reason}`,
        status: "posted",
        lines,
        totalDebit: fromPaisa(debitPaisa),
        totalCredit: fromPaisa(creditPaisa),
        createdBy: input.actorId || undefined,
        postedAt: new Date(),
        sourceModule: "travel",
        sourceType: original.sourceType || "",
        sourceId: original.sourceId || "",
        action: `${original.action || "posting"}:reversal`,
        postingKey,
        meta: {
          reversalOf: String(original._id),
          reversalReason: input.reason,
          actorName: input.actorName || "",
          originalEntryNo: original.entryNo || "",
        },
        isReversal: true,
        reversalOf: original._id,
        reversedBy: null,
      },
    ],
    input.session ? { session: input.session } : undefined,
  );
  for (const line of lines) {
    const deltaPaisa = toPaisa(line.debit) - toPaisa(line.credit);
    if (deltaPaisa === 0) continue;
    await LedgerAccount.updateOne(
      { _id: line.accountId },
      { $inc: { balance: fromPaisa(deltaPaisa) } },
      input.session ? { session: input.session } : undefined,
    );
  }
  await JournalEntry.updateOne(
    { _id: original._id, reversedBy: null },
    { $set: { reversedBy: created._id } },
    input.session ? { session: input.session } : undefined,
  );
  return { entry: created.toObject() as unknown as Record<string, unknown>, deduplicated: false };
}

export async function getJournalByPostingKey(postingKey: string): Promise<Record<string, unknown> | null> {
  const doc = await JournalEntry.findOne({ postingKey }).lean();
  return (doc as unknown as Record<string, unknown>) || null;
}

/** Returns any original journal for a source/action pair. */
export async function getJournalBySource(sourceType: string, sourceId: unknown, action: string): Promise<Record<string, unknown> | null> {
  const doc = await JournalEntry.findOne({ sourceType, sourceId: String(sourceId), action }).lean();
  return (doc as unknown as Record<string, unknown>) || null;
}
