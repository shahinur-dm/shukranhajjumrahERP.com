import { roundMoney } from "@/lib/travel/money";
import { Account, AccountLedgerEntry, JournalEntry, LedgerAccount } from "@/models";
import { TravelAccountingConfig } from "@/models/travel";

type AccountRow = {
  _id: unknown;
  name?: string;
  type?: string;
  balance?: number;
  openingBalance?: number;
};
type EntryRow = {
  _id: unknown;
  accountId?: unknown;
  accountName?: string;
  direction?: string;
  amount?: number;
  sourceType?: string;
  sourceId?: unknown;
  sourceNo?: string;
  referenceNo?: string;
  transactionRef?: string;
  entryDate?: Date | string;
  idempotencyKey?: string;
  note?: string;
};
type JournalRow = {
  _id: unknown;
  entryNo?: string;
  entryDate?: Date | string;
  memo?: string;
  sourceType?: string;
  sourceId?: string;
  sourceNo?: string;
  action?: string;
  isReversal?: boolean;
  meta?: Record<string, unknown>;
  lines?: Array<{ accountId?: unknown; accountName?: string; debit?: number; credit?: number; memo?: string }>;
};
type LedgerRow = { _id: unknown; code: string; name: string; type: string; openingBalance?: number };

function cash(value: unknown) { return Number(value || 0); }
function dayKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
function asDate(value: unknown, fallback = new Date()) {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? fallback : date;
}
function matchKey(row: { sourceNo?: string; sourceId?: unknown; sourceType?: string }) {
  return String(row.sourceNo || row.sourceId || row.sourceType || "");
}

export async function computeReconciliation(from: Date, to: Date) {
  const [accounts, entries, journals, ledgers, config] = await Promise.all([
    Account.find({ type: { $in: ["cash", "bank", "bkash", "nagad", "rocket"] } }).sort({ type: 1, name: 1 }).lean() as Promise<AccountRow[]>,
    AccountLedgerEntry.find({ entryDate: { $lte: to } }).sort({ entryDate: 1, createdAt: 1 }).lean() as Promise<EntryRow[]>,
    JournalEntry.find({ status: "posted", entryDate: { $lte: to } }).sort({ entryDate: 1, createdAt: 1 }).lean() as Promise<JournalRow[]>,
    LedgerAccount.find({}).sort({ code: 1 }).lean() as Promise<LedgerRow[]>,
    TravelAccountingConfig.findOne({ key: "default" }).lean() as Promise<{
      enabled?: boolean;
      wallets?: Array<{ walletId?: unknown; ledgerAccountId?: unknown }>;
    } | null>,
  ]);

  const walletToLedger = new Map((config?.wallets || []).map((row) => [String(row.walletId || ""), String(row.ledgerAccountId || "")]));
  const ledgerById = new Map(ledgers.map((ledger) => [String(ledger._id), ledger]));
  const ledgerToWallets = new Map<string, AccountRow[]>();
  for (const account of accounts) {
    const ledgerId = walletToLedger.get(String(account._id)) || "";
    if (!ledgerId) continue;
    const list = ledgerToWallets.get(ledgerId) || [];
    list.push(account);
    ledgerToWallets.set(ledgerId, list);
  }

  const ledgerStats = new Map<string, { opening: number; period: number; glBefore: number }>();
  for (const ledger of ledgers) {
    ledgerStats.set(String(ledger._id), { opening: cash(ledger.openingBalance), period: 0, glBefore: 0 });
  }
  const mappedCashLedgerIds = new Set([...walletToLedger.values()].filter(Boolean));
  const glPeriodLines: Array<{
    journalId: string;
    entryNo: string;
    date: Date;
    sourceNo: string;
    sourceType: string;
    sourceId: string;
    action: string;
    accountId: string;
    accountName: string;
    debit: number;
    credit: number;
    direction: "in" | "out" | "none";
    amount: number;
    used: boolean;
    memo: string;
  }> = [];
  for (const journal of journals) {
    const date = asDate(journal.entryDate);
    for (const line of journal.lines || []) {
      const accountId = String(line.accountId || "");
      const stat = ledgerStats.get(accountId);
      const debit = cash(line.debit);
      const credit = cash(line.credit);
      if (!stat) continue;
      if (date.getTime() < from.getTime()) {
        stat.glBefore = roundMoney(stat.glBefore + debit - credit);
      } else if (date.getTime() <= to.getTime()) {
        stat.period = roundMoney(stat.period + debit - credit);
        if (!mappedCashLedgerIds.has(accountId)) continue;
        const direction = debit > 0 ? "in" : credit > 0 ? "out" : "none";
        glPeriodLines.push({
          journalId: String(journal._id || ""),
          entryNo: String(journal.entryNo || ""),
          date,
          sourceNo: String(journal.sourceNo || journal.meta?.sourceNo || ""),
          sourceType: String(journal.sourceType || ""),
          sourceId: String(journal.sourceId || ""),
          action: String(journal.action || ""),
          accountId,
          accountName: String(line.accountName || ""),
          debit,
          credit,
          direction,
          amount: debit > 0 ? debit : credit,
          used: false,
          memo: String(line.memo || journal.memo || ""),
        });
      }
    }
  }

  const entriesByAccount = new Map<string, EntryRow[]>();
  const accountOpeningFromMovements = new Map<string, number>();
  for (const entry of entries) {
    const accountId = String(entry.accountId || "");
    const date = asDate(entry.entryDate);
    const signed = entry.direction === "out" ? -cash(entry.amount) : cash(entry.amount);
    if (date.getTime() < from.getTime()) {
      accountOpeningFromMovements.set(accountId, roundMoney((accountOpeningFromMovements.get(accountId) || 0) + signed));
    } else if (date.getTime() <= to.getTime()) {
      const list = entriesByAccount.get(accountId) || [];
      list.push(entry);
      entriesByAccount.set(accountId, list);
    }
  }

  const duplicateMap = new Map<string, { key: string; accountId: string; accountName: string; sourceNo: string; direction: string; amount: number; date: string; count: number }>();
  const walletSummaries = accounts.map((account) => {
    const accountId = String(account._id);
    const ledgerId = walletToLedger.get(accountId) || "";
    const ledger = ledgerById.get(ledgerId);
    const periodEntries = entriesByAccount.get(accountId) || [];
    const periodNet = roundMoney(periodEntries.reduce((sum, entry) => sum + (entry.direction === "out" ? -cash(entry.amount) : cash(entry.amount)), 0));
    const opening = roundMoney(accountOpeningFromMovements.get(accountId) || 0);
    const closing = roundMoney(opening + periodNet);
    let matchedCount = 0;
    let unmatchedCount = 0;
    for (const entry of periodEntries) {
      if (entry.sourceType === "opening_balance") continue;
      const sourceNo = matchKey(entry);
      const direction = entry.direction === "out" ? "out" : "in";
      const amount = cash(entry.amount);
      const match = glPeriodLines.find((line) => !line.used
        && line.accountId === ledgerId
        && line.direction === direction
        && Math.abs(line.amount - amount) <= 0.01
        && (line.sourceNo === sourceNo || (!line.sourceNo && line.sourceId === String(entry.sourceId || ""))));
      if (match) {
        match.used = true;
        matchedCount += 1;
      } else {
        unmatchedCount += 1;
      }
      const day = dayKey(asDate(entry.entryDate));
      const dupKey = [accountId, entry.sourceNo || String(entry.sourceId || ""), direction, amount, day].join("|");
      const dup = duplicateMap.get(dupKey);
      if (dup) dup.count += 1;
      else duplicateMap.set(dupKey, { key: dupKey, accountId, accountName: String(account.name || ""), sourceNo: String(entry.sourceNo || entry.sourceId || ""), direction, amount, date: day, count: 1 });
    }
    return {
      accountId,
      name: String(account.name || ""),
      type: String(account.type || ""),
      declaredOpeningBalance: cash(account.openingBalance),
      cachedBalance: cash(account.balance),
      opening,
      periodNet,
      closing,
      mappedLedgerId: ledgerId || null,
      mappedLedgerCode: ledger?.code || null,
      mappedLedgerName: ledger?.name || null,
      mapped: Boolean(ledgerId),
      sharedLedger: ledgerId ? (ledgerToWallets.get(ledgerId)?.length || 0) > 1 : false,
      entryCount: periodEntries.length,
      matchedCount,
      unmatchedCount,
    };
  });
  const walletById = new Map(walletSummaries.map((row) => [row.accountId, row]));

  const ledgerGroups = [...ledgerToWallets.entries()].map(([ledgerId, wallets]) => {
    const ledger = ledgerById.get(ledgerId);
    const stat = ledgerStats.get(ledgerId) || { opening: 0, period: 0, glBefore: 0 };
    const walletOpening = roundMoney(wallets.reduce((sum, account) => sum + (walletById.get(String(account._id))?.opening || 0), 0));
    const walletPeriodNet = roundMoney(wallets.reduce((sum, account) => sum + (walletById.get(String(account._id))?.periodNet || 0), 0));
    const walletClosing = roundMoney(walletOpening + walletPeriodNet);
    const glOpening = roundMoney(stat.opening + stat.glBefore);
    const glClosing = roundMoney(glOpening + stat.period);
    return {
      ledgerAccountId: ledgerId,
      ledgerCode: ledger?.code || "",
      ledgerName: ledger?.name || "",
      walletAccountIds: wallets.map((account) => String(account._id)),
      walletAccounts: wallets.map((account) => ({ accountId: String(account._id), name: String(account.name || ""), type: String(account.type || "") })),
      sharedLedger: wallets.length > 1,
      walletOpening,
      walletPeriodNet,
      walletClosing,
      glOpening,
      glPeriodNet: stat.period,
      glClosing,
      openingDifference: roundMoney(walletOpening - glOpening),
      periodDifference: roundMoney(walletPeriodNet - stat.period),
      difference: roundMoney(walletClosing - glClosing),
      balanced: Math.abs(walletClosing - glClosing) <= 0.01,
    };
  });

  const glLinesWithoutWallet = glPeriodLines.filter((line) => !line.used).map((line) => ({
    journalId: line.journalId,
    entryNo: line.entryNo,
    date: line.date,
    sourceNo: line.sourceNo,
    sourceType: line.sourceType,
    action: line.action,
    accountId: line.accountId,
    accountName: line.accountName,
    debit: line.debit,
    credit: line.credit,
    direction: line.direction,
    amount: line.amount,
    memo: line.memo,
  }));
  const unmatchedWalletEntries = accounts.flatMap((account) => {
    const accountId = String(account._id);
    const ledgerId = walletToLedger.get(accountId) || "";
    return (entriesByAccount.get(accountId) || []).filter((entry) => entry.sourceType !== "opening_balance").map((entry) => {
      const sourceNo = matchKey(entry);
      const direction = entry.direction === "out" ? "out" : "in";
      const amount = cash(entry.amount);
      const matched = glPeriodLines.some((line) => line.used && line.accountId === ledgerId && line.direction === direction && Math.abs(line.amount - amount) <= 0.01 && line.sourceNo === sourceNo);
      return matched ? null : {
        accountId,
        accountName: String(account.name || ""),
        entryId: String(entry._id || ""),
        date: entry.entryDate,
        direction,
        amount,
        sourceType: String(entry.sourceType || ""),
        sourceNo: String(entry.sourceNo || entry.referenceNo || entry.sourceId || ""),
        note: String(entry.note || ""),
        mappedLedgerCode: ledgerById.get(ledgerId)?.code || null,
      };
    }).filter((entry) => entry !== null);
  });
  const duplicates = [...duplicateMap.values()].filter((row) => row.count > 1);
  const mappedIds = new Set(walletToLedger.values());
  const glCashTotals = ledgerGroups.reduce((sum, group) => sum + group.glClosing, 0);
  const walletTotals = ledgerGroups.reduce((sum, group) => sum + group.walletClosing, 0);
  return {
    generatedAt: new Date().toISOString(),
    range: { from: from.toISOString(), to: to.toISOString(), timezone: "Asia/Dhaka" },
    mappingEnabled: Boolean(config?.enabled),
    mappingComplete: accounts.every((account) => walletToLedger.has(String(account._id))),
    accounts: walletSummaries,
    ledgerGroups,
    unmatchedWalletEntries: unmatchedWalletEntries.slice(0, 1000),
    glLinesWithoutWallet: glLinesWithoutWallet.slice(0, 1000),
    duplicates: duplicates.slice(0, 500),
    totals: {
      walletClosing: roundMoney(walletTotals),
      glClosing: roundMoney(glCashTotals),
      difference: roundMoney(walletTotals - glCashTotals),
      mappedLedgerCount: mappedIds.size,
    },
    sourceOfTruth: "Verified posted journals plus approved opening balances. Wallet movements are independently reconciled by source reference, account, direction and amount.",
  };
}
