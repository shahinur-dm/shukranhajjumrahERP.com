import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { roundMoney } from "@/lib/travel/money";
import { APPROVED_INVOICE_MATCH } from "@/lib/travel/defaults";
import { dhakaPeriodKey } from "@/lib/travel/period-lock";
import {
  Account,
  AccountLedgerEntry,
  JournalEntry,
  LedgerAccount,
} from "@/models";
import {
  AgentLedgerEntry,
  TravelAccountingConfig,
  TravelInvoice,
  VendorBill,
} from "@/models/travel";

type LedgerAccountRow = { _id: unknown; code: string; name: string; type: string; openingBalance?: number };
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
type AccountRow = { _id: unknown; name?: string; type?: string; balance?: number };

function dayKeyDhaka(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function number(value: unknown) { return Number(value || 0); }

function agingBucket(days: number) {
  if (days <= 0) return "current";
  if (days <= 30) return "1_30";
  if (days <= 60) return "31_60";
  if (days <= 90) return "61_90";
  return "90_plus";
}

function asDate(value: unknown, fallback?: Date) {
  if (!value) return fallback || new Date();
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? (fallback || new Date()) : date;
}

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const sp = req.nextUrl.searchParams;
  const currentDhaka = dayKeyDhaka();
  const defaultFrom = `${dhakaPeriodKey()}-01`;
  const fromKey = sp.get("from") || defaultFrom;
  const toKey = sp.get("to") || currentDhaka;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromKey) || !/^\d{4}-\d{2}-\d{2}$/.test(toKey)) {
    return NextResponse.json({ error: "invalid_date_range", message: "Use YYYY-MM-DD dates." }, { status: 400 });
  }
  const from = new Date(`${fromKey}T00:00:00+06:00`);
  const to = new Date(`${toKey}T23:59:59.999+06:00`);
  if (from.getTime() > to.getTime()) {
    return NextResponse.json({ error: "invalid_date_range", message: "From date must be before To date." }, { status: 400 });
  }
  const agentId = sp.get("agentId") || "";
  const vendorId = sp.get("vendorId") || "";
  const passengerId = sp.get("passengerId") || "";
  const purposeCode = sp.get("purposeCode") || "";

  const [ledgerAccounts, journals, cashAccounts, config, accountsLedger, invoices, bills] = await Promise.all([
    LedgerAccount.find({}).sort({ code: 1 }).lean() as Promise<LedgerAccountRow[]>,
    JournalEntry.find({ status: "posted", entryDate: { $lte: to } }).sort({ entryDate: 1, createdAt: 1 }).lean() as Promise<JournalRow[]>,
    Account.find({ type: { $in: ["cash", "bank", "bkash", "nagad", "rocket"] } }).sort({ type: 1, name: 1 }).lean() as Promise<AccountRow[]>,
    TravelAccountingConfig.findOne({ key: "default" }).lean() as Promise<{ accounts?: Record<string, unknown>; enabled?: boolean; wallets?: Array<{ walletId?: unknown; ledgerAccountId?: unknown }> } | null>,
    AccountLedgerEntry.find({}).sort({ entryDate: 1, createdAt: 1 }).lean() as Promise<Array<{ accountId?: unknown; direction?: string; amount?: number; sourceType?: string; entryDate?: Date | string }>>,
    TravelInvoice.find({ ...APPROVED_INVOICE_MATCH, $or: [...APPROVED_INVOICE_MATCH.$or], invoiceDate: { $lte: to } })
      .populate("passengerId", "fullName paxCode")
      .populate("agentId", "name agentCode")
      .lean() as Promise<Array<Record<string, unknown>>>,
    VendorBill.find({ isVoided: false, billDate: { $lte: to } })
      .populate("vendorId", "name vendorCode")
      .populate("passengerId", "fullName paxCode")
      .lean() as Promise<Array<Record<string, unknown>>>,
  ]);

  // ---------- Trial balance / GL-derived statements ----------
  const stats = new Map<string, { opening: number; preDelta: number; upToDelta: number; debit: number; credit: number }>();
  for (const account of ledgerAccounts) {
    stats.set(String(account._id), {
      opening: number(account.openingBalance),
      preDelta: 0,
      upToDelta: 0,
      debit: 0,
      credit: 0,
    });
  }
  const journalLinesByAccount = new Map<string, Array<{ entryNo: string; date: Date; memo: string; sourceType: string; debit: number; credit: number; accountId: string; accountName: string }>>();
  for (const journal of journals) {
    const date = asDate(journal.entryDate);
    for (const line of journal.lines || []) {
      const id = String(line.accountId || "");
      const debit = number(line.debit);
      const credit = number(line.credit);
      const stat = stats.get(id);
      if (stat) {
        if (date.getTime() < from.getTime()) stat.preDelta = roundMoney(stat.preDelta + debit - credit);
        if (date.getTime() <= to.getTime()) {
          if (journal.isReversal) stat.upToDelta = roundMoney(stat.upToDelta + debit - credit);
          else stat.upToDelta = roundMoney(stat.upToDelta + debit - credit);
          if (date.getTime() >= from.getTime()) {
            stat.debit = roundMoney(stat.debit + debit);
            stat.credit = roundMoney(stat.credit + credit);
          }
        }
      }
      if (date.getTime() >= from.getTime()) {
        const list = journalLinesByAccount.get(id) || [];
        if (list.length < 2000) list.push({
          entryNo: String(journal.entryNo || ""),
          date,
          memo: String(journal.memo || ""),
          sourceType: String(journal.sourceType || ""),
          debit,
          credit,
          accountId: id,
          accountName: String(line.accountName || ""),
        });
        journalLinesByAccount.set(id, list);
      }
    }
  }
  const trialBalanceRows = ledgerAccounts.map((account) => {
    const stat = stats.get(String(account._id)) || { opening: number(account.openingBalance), preDelta: 0, upToDelta: 0, debit: 0, credit: 0 };
    const opening = roundMoney(stat.opening + stat.preDelta);
    const closing = roundMoney(opening + stat.debit - stat.credit);
    return {
      accountId: String(account._id),
      code: account.code,
      name: account.name,
      type: account.type,
      openingBalance: opening,
      debit: stat.debit,
      credit: stat.credit,
      closingBalance: closing,
    };
  }).filter((row) => Math.abs(row.openingBalance) > 0.005 || row.debit > 0.005 || row.credit > 0.005 || Math.abs(row.closingBalance) > 0.005);
  const trialTotalDebit = roundMoney(trialBalanceRows.reduce((sum, row) => sum + row.debit, 0));
  const trialTotalCredit = roundMoney(trialBalanceRows.reduce((sum, row) => sum + row.credit, 0));
  let openingDebit = 0;
  let openingCredit = 0;
  for (const account of ledgerAccounts) {
    const opening = roundMoney(number(account.openingBalance));
    if (Math.abs(opening) <= 0.005) continue;
    const debitNature = account.type === "asset" || account.type === "expense";
    if (debitNature) {
      if (opening >= 0) openingDebit = roundMoney(openingDebit + opening);
      else openingCredit = roundMoney(openingCredit - opening);
    } else if (opening >= 0) {
      openingCredit = roundMoney(openingCredit + opening);
    } else {
      openingDebit = roundMoney(openingDebit - opening);
    }
  }
  const openingDifference = roundMoney(openingDebit - openingCredit);

  const incomeRows = trialBalanceRows.filter((row) => row.type === "income").map((row) => ({ ...row, amount: roundMoney(row.credit - row.debit) }));
  const expenseRows = trialBalanceRows.filter((row) => row.type === "expense").map((row) => ({ ...row, amount: roundMoney(row.debit - row.credit) }));
  const totalIncome = roundMoney(incomeRows.reduce((sum, row) => sum + row.amount, 0));
  const totalExpenses = roundMoney(expenseRows.reduce((sum, row) => sum + row.amount, 0));
  const profitAndLoss = { income: incomeRows, expenses: expenseRows, totalIncome, totalExpenses, netProfit: roundMoney(totalIncome - totalExpenses) };

  const balanceRows = ledgerAccounts.map((account) => {
    const stat = stats.get(String(account._id)) || { opening: number(account.openingBalance), preDelta: 0, upToDelta: 0, debit: 0, credit: 0 };
    const cumulative = roundMoney(stat.opening + stat.upToDelta);
    return { accountId: String(account._id), code: account.code, name: account.name, type: account.type, balance: cumulative };
  });
  const assets = balanceRows.filter((row) => row.type === "asset").map((row) => ({ ...row, amount: row.balance }));
  const liabilities = balanceRows.filter((row) => row.type === "liability").map((row) => ({ ...row, amount: roundMoney(-row.balance) }));
  const equity = balanceRows.filter((row) => row.type === "equity").map((row) => ({ ...row, amount: roundMoney(-row.balance) }));
  const cumulativeIncome = roundMoney(balanceRows.filter((row) => row.type === "income").reduce((sum, row) => sum + (-row.balance), 0));
  const cumulativeExpense = roundMoney(balanceRows.filter((row) => row.type === "expense").reduce((sum, row) => sum + row.balance, 0));
  const cumulativeEarnings = roundMoney(cumulativeIncome - cumulativeExpense);
  const totalAssets = roundMoney(assets.reduce((sum, row) => sum + row.amount, 0));
  const totalLiabilities = roundMoney(liabilities.reduce((sum, row) => sum + row.amount, 0));
  const totalEquity = roundMoney(equity.reduce((sum, row) => sum + row.amount, 0));
  const totalLiabilitiesAndEquity = roundMoney(totalLiabilities + totalEquity + cumulativeEarnings);
  const balanceSheet = { assets, liabilities, equity, currentEarnings: cumulativeEarnings, totalAssets, totalLiabilities, totalEquity, totalLiabilitiesAndEquity, balanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) <= 0.01 };

  // ---------- Cash flow and books ----------
  const walletIds = new Set(cashAccounts.map((account) => String(account._id)));
  const cashEntries = accountsLedger.filter((entry) => walletIds.has(String(entry.accountId)));
  const preAccountDelta = new Map<string, number>();
  const accountMovements = new Map<string, Array<{ date: Date; direction: string; amount: number; sourceType: string }>>();
  for (const entry of cashEntries) {
    const id = String(entry.accountId || "");
    const amount = number(entry.amount);
    const direction = String(entry.direction || "in");
    const date = asDate(entry.entryDate);
    if (date.getTime() < from.getTime()) {
      preAccountDelta.set(id, roundMoney((preAccountDelta.get(id) || 0) + (direction === "in" ? amount : -amount)));
    } else if (date.getTime() <= to.getTime()) {
      const rows = accountMovements.get(id) || [];
      rows.push({ date, direction, amount, sourceType: String(entry.sourceType || "other") });
      accountMovements.set(id, rows);
    }
  }
  const cashFlowBySource = new Map<string, { inflow: number; outflow: number }>();
  for (const account of cashAccounts) {
    for (const movement of accountMovements.get(String(account._id)) || []) {
      const row = cashFlowBySource.get(movement.sourceType) || { inflow: 0, outflow: 0 };
      if (movement.direction === "in") row.inflow = roundMoney(row.inflow + movement.amount);
      else row.outflow = roundMoney(row.outflow + movement.amount);
      cashFlowBySource.set(movement.sourceType, row);
    }
  }
  const cashFlowRows = [...cashFlowBySource.entries()].map(([sourceType, row]) => ({ sourceType, ...row, net: roundMoney(row.inflow - row.outflow) })).sort((a, b) => b.inflow + b.outflow - (a.inflow + a.outflow));
  const cashOpening = roundMoney(cashAccounts.reduce((sum, account) => sum + (preAccountDelta.get(String(account._id)) || 0), 0));
  const cashInflow = roundMoney(cashFlowRows.reduce((sum, row) => sum + row.inflow, 0));
  const cashOutflow = roundMoney(cashFlowRows.reduce((sum, row) => sum + row.outflow, 0));
  const cashFlow = {
    openingBalance: cashOpening,
    inflow: cashInflow,
    outflow: cashOutflow,
    netChange: roundMoney(cashInflow - cashOutflow),
    closingBalance: roundMoney(cashOpening + cashInflow - cashOutflow),
    bySource: cashFlowRows,
  };
  const monthlyCashMap = new Map<string, { month: string; inflow: number; outflow: number }>();
  for (const account of cashAccounts) {
    for (const movement of accountMovements.get(String(account._id)) || []) {
      const monthKey = dhakaPeriodKey(movement.date);
      const row = monthlyCashMap.get(monthKey) || { month: monthKey, inflow: 0, outflow: 0 };
      if (movement.direction === "in") row.inflow = roundMoney(row.inflow + movement.amount);
      else row.outflow = roundMoney(row.outflow + movement.amount);
      monthlyCashMap.set(monthKey, row);
    }
  }
  const monthlyCashFlow = [...monthlyCashMap.values()]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((row) => ({ ...row, net: roundMoney(row.inflow - row.outflow) }));
  const bookAccounts = cashAccounts.map((account) => {
    const movements = accountMovements.get(String(account._id)) || [];
    const opening = roundMoney(preAccountDelta.get(String(account._id)) || 0);
    const inflow = roundMoney(movements.filter((m) => m.direction === "in").reduce((sum, m) => sum + m.amount, 0));
    const outflow = roundMoney(movements.filter((m) => m.direction === "out").reduce((sum, m) => sum + m.amount, 0));
    return {
      accountId: String(account._id),
      name: String(account.name || ""),
      type: String(account.type || ""),
      openingBalance: opening,
      inflow,
      outflow,
      closingBalance: roundMoney(opening + inflow - outflow),
      entries: movements.slice(-300).map((m) => ({ date: m.date, direction: m.direction, amount: m.amount, sourceType: m.sourceType })),
    };
  });
  const cashBook = bookAccounts.filter((account) => account.type === "cash");
  const bankBooks = bookAccounts.filter((account) => account.type === "bank");
  const mobileBooks = bookAccounts.filter((account) => ["bkash", "nagad", "rocket"].includes(account.type));

  const walletLedgerMap = new Map((config?.wallets || []).map((w: { walletId?: unknown; ledgerAccountId?: unknown }) => [String(w?.walletId || ""), String(w?.ledgerAccountId || "")]));
  const ledgerById = new Map(ledgerAccounts.map((account) => [String(account._id), account]));
  const walletRows = bookAccounts.map((book) => {
    const ledgerId = walletLedgerMap.get(book.accountId) || "";
    const gl = ledgerId ? ledgerById.get(ledgerId) : null;
    return {
      accountId: book.accountId,
      name: book.name,
      type: book.type,
      closingBalance: book.closingBalance,
      mappedLedgerId: ledgerId || null,
      mappedLedgerCode: gl?.code || null,
      mappedLedgerName: gl?.name || null,
    };
  });
  const mappedLedgerIds = [...new Set([...walletLedgerMap.values()].filter(Boolean))];
  const walletGlRows = mappedLedgerIds.map((ledgerId) => {
    const row = balanceRows.find((account) => account.accountId === ledgerId);
    const gl = ledgerById.get(ledgerId);
    return { ledgerId, code: gl?.code || "", name: gl?.name || "", glBalance: roundMoney(number(row?.balance)) };
  });
  const walletTotal = roundMoney(walletRows.reduce((sum, row) => sum + row.closingBalance, 0));
  const glTotal = roundMoney(walletGlRows.reduce((sum, row) => sum + row.glBalance, 0));
  const cachedGlRows = mappedLedgerIds.map((ledgerId) => {
    const raw = ledgerAccounts.find((account) => String(account._id) === ledgerId) as unknown as { balance?: number; openingBalance?: number } | undefined;
    return {
      ledgerId,
      code: ledgerById.get(ledgerId)?.code || "",
      name: ledgerById.get(ledgerId)?.name || "",
      cachedBalance: roundMoney(number(raw?.balance)),
    };
  });
  const cachedWalletGlTotal = roundMoney(cachedGlRows.reduce((sum, row) => sum + row.cachedBalance, 0));
  const walletGlReconciliation = {
    walletTotal,
    glTotal,
    difference: roundMoney(walletTotal - glTotal),
    balanced: Math.abs(walletTotal - glTotal) <= 0.01,
    cachedGlTotal: cachedWalletGlTotal,
    cachedDifference: roundMoney(walletTotal - cachedWalletGlTotal),
    cachedVsDerivedDifference: roundMoney(cachedWalletGlTotal - glTotal),
    note: "GL totals here are journal-derived (openingBalance field plus posted journal lines). LedgerAccount.balance cached values differ for legacy cash/bank accounts; see cachedGlRows. Do not use the cache as the report source without reconciliation.",
    walletAccounts: walletRows,
    ledgerAccounts: walletGlRows,
    cachedGlRows,
  };

  // ---------- AR / AP / aging ----------
  const today = to;
  const invoiceRows = invoices
    .filter((row) => number(row.outstandingAmount) > 0.005)
    .filter((row) => !agentId || String((row.agentId as { _id?: unknown })?._id || row.agentId) === agentId)
    .filter((row) => !passengerId || String((row.passengerId as { _id?: unknown })?._id || row.passengerId) === passengerId)
    .filter((row) => !purposeCode || String(row.purposeCode || "") === purposeCode)
    .map((row) => {
      const due = row.dueDate ? asDate(row.dueDate) : asDate(row.invoiceDate);
      const days = Math.floor((today.getTime() - due.getTime()) / 86400000);
      const passenger = row.passengerId as { fullName?: string; paxCode?: string } | null;
      const agent = row.agentId as { name?: string; agentCode?: string } | null;
      return {
        id: String(row._id),
        invoiceNo: String(row.invoiceNo || ""),
        passengerName: String(passenger?.fullName || ""),
        passengerCode: String(passenger?.paxCode || ""),
        agentName: String(agent?.name || ""),
        agentCode: String(agent?.agentCode || ""),
        invoiceDate: row.invoiceDate,
        dueDate: row.dueDate,
        totalAmount: number(row.totalAmount),
        paidAmount: number(row.paidAmount),
        outstandingAmount: number(row.outstandingAmount),
        daysOverdue: Math.max(0, days),
        bucket: agingBucket(days),
      };
    });
  const arAging = ["current", "1_30", "31_60", "61_90", "90_plus"].map((bucket) => ({ bucket, amount: roundMoney(invoiceRows.filter((row) => row.bucket === bucket).reduce((sum, row) => sum + row.outstandingAmount, 0)), count: invoiceRows.filter((row) => row.bucket === bucket).length }));
  const receivables = { total: roundMoney(invoiceRows.reduce((sum, row) => sum + row.outstandingAmount, 0)), aging: arAging, invoices: invoiceRows.sort((a, b) => b.outstandingAmount - a.outstandingAmount).slice(0, 500) };

  const billRows = bills
    .filter((row) => number(row.outstandingAmount) > 0.005)
    .filter((row) => !vendorId || String((row.vendorId as { _id?: unknown })?._id || row.vendorId) === vendorId)
    .filter((row) => !passengerId || String((row.passengerId as { _id?: unknown })?._id || row.passengerId) === passengerId)
    .map((row) => {
      const due = row.dueDate ? asDate(row.dueDate) : asDate(row.billDate);
      const days = Math.floor((today.getTime() - due.getTime()) / 86400000);
      const vendor = row.vendorId as { name?: string; vendorCode?: string } | null;
      return {
        id: String(row._id),
        billNo: String(row.billNo || ""),
        vendorName: String(vendor?.name || ""),
        vendorCode: String(vendor?.vendorCode || ""),
        billDate: row.billDate,
        dueDate: row.dueDate,
        totalCost: number(row.totalCost),
        paidAmount: number(row.paidAmount),
        outstandingAmount: number(row.outstandingAmount),
        daysOverdue: Math.max(0, days),
        bucket: agingBucket(days),
      };
    });
  const apAging = ["current", "1_30", "31_60", "61_90", "90_plus"].map((bucket) => ({ bucket, amount: roundMoney(billRows.filter((row) => row.bucket === bucket).reduce((sum, row) => sum + row.outstandingAmount, 0)), count: billRows.filter((row) => row.bucket === bucket).length }));
  const payables = { total: roundMoney(billRows.reduce((sum, row) => sum + row.outstandingAmount, 0)), aging: apAging, bills: billRows.sort((a, b) => b.outstandingAmount - a.outstandingAmount).slice(0, 500) };

  // ---------- Agent / passenger / vendor ledgers ----------
  const ledgerFilter: Record<string, unknown> = { isReversed: { $ne: true }, entryDate: { $lte: to } };
  if (agentId) ledgerFilter.agentId = agentId;
  if (passengerId) ledgerFilter.passengerId = passengerId;
  const agentEntries = await AgentLedgerEntry.find(ledgerFilter)
    .populate("agentId", "name agentCode")
    .populate("passengerId", "fullName paxCode")
    .sort({ entryDate: -1, createdAt: -1 })
    .limit(1000)
    .lean() as unknown as Array<Record<string, unknown>>;
  const agentLedger = agentEntries.filter((entry) => Boolean(entry.agentId)).map((entry) => {
    const agent = entry.agentId as { name?: string; agentCode?: string } | null;
    const passenger = entry.passengerId as { fullName?: string; paxCode?: string } | null;
    return {
      id: String(entry._id),
      date: entry.entryDate,
      agentName: String(agent?.name || ""),
      agentCode: String(agent?.agentCode || ""),
      passengerName: String(passenger?.fullName || ""),
      type: String(entry.entryType || ""),
      referenceNo: String(entry.referenceNo || ""),
      debit: number(entry.debit),
      credit: number(entry.credit),
      note: String(entry.note || ""),
    };
  });
  const passengerLedger = agentEntries.filter((entry) => Boolean(entry.passengerId)).map((entry) => {
    const agent = entry.agentId as { name?: string; agentCode?: string } | null;
    const passenger = entry.passengerId as { fullName?: string; paxCode?: string } | null;
    return {
      id: String(entry._id),
      date: entry.entryDate,
      passengerName: String(passenger?.fullName || ""),
      passengerCode: String(passenger?.paxCode || ""),
      agentName: String(agent?.name || ""),
      type: String(entry.entryType || ""),
      referenceNo: String(entry.referenceNo || ""),
      debit: number(entry.debit),
      credit: number(entry.credit),
      inRange: asDate(entry.entryDate).getTime() >= from.getTime(),
      note: String(entry.note || ""),
    };
  });
  const vendorLedgerMap = new Map<string, { vendorId: string; vendorName: string; vendorCode: string; totalBilled: number; paid: number; outstanding: number; billCount: number }>();
  for (const bill of bills) {
    if (vendorId && String((bill.vendorId as { _id?: unknown })?._id || bill.vendorId) !== vendorId) continue;
    const vendor = bill.vendorId as { _id?: unknown; name?: string; vendorCode?: string } | null;
    const id = String(vendor?._id || bill.vendorId || "");
    const row = vendorLedgerMap.get(id) || { vendorId: id, vendorName: String(vendor?.name || ""), vendorCode: String(vendor?.vendorCode || ""), totalBilled: 0, paid: 0, outstanding: 0, billCount: 0 };
    row.totalBilled = roundMoney(row.totalBilled + number(bill.totalCost));
    row.paid = roundMoney(row.paid + number(bill.paidAmount));
    row.outstanding = roundMoney(row.outstanding + number(bill.outstandingAmount));
    row.billCount += 1;
    vendorLedgerMap.set(id, row);
  }
  const vendorLedger = [...vendorLedgerMap.values()].sort((a, b) => b.outstanding - a.outstanding);

  // ---------- Service / package profitability from posted GL ----------
  const revenueAccountIds = new Set([String(config?.accounts?.revenue || ""), String(config?.accounts?.ticketRevenue || "")].filter(Boolean));
  const directCostAccountId = String(config?.accounts?.directCost || "");
  const discountAccountId = String(config?.accounts?.discount || "");
  const commissionExpenseAccountId = String(config?.accounts?.commissionExpense || "");
  const invoicePurposeMap = new Map<string, { purposeCode?: string; purposeName?: string }>();
  for (const invoice of invoices) invoicePurposeMap.set(String(invoice._id), { purposeCode: String(invoice.purposeCode || ""), purposeName: String(invoice.purposeName || "") });
  const billInvoiceMap = new Map<string, string>();
  for (const bill of bills) {
    const invoiceRef = bill.invoiceId as { _id?: unknown } | string | undefined;
    const invoiceId = invoiceRef && typeof invoiceRef === "object"
      ? String((invoiceRef as { _id?: unknown })._id ?? invoiceRef)
      : String(invoiceRef || "");
    if (invoiceId) billInvoiceMap.set(String(bill._id), invoiceId);
  }
  const serviceProfitMap = new Map<string, { service: string; serviceName: string; revenue: number; directCost: number; commissionExpense: number }>();
  const monthlyMap = new Map<string, { month: string; income: number; expense: number }>();
  const yearlyMap = new Map<string, { year: string; income: number; expense: number }>();
  const accountTypeById = new Map(ledgerAccounts.map((account) => [String(account._id), account.type]));
  for (const journal of journals) {
    const date = asDate(journal.entryDate);
    if (date.getTime() < from.getTime() || date.getTime() > to.getTime()) continue;
    const meta = (journal.meta || {}) as Record<string, unknown>;
    const linkedBillInvoiceId = String(journal.sourceType || "") === "VendorBill"
      ? billInvoiceMap.get(String(journal.sourceId || "")) || ""
      : "";
    const invoiceId = String(meta.invoiceId || linkedBillInvoiceId || "");
    const invoicePurpose = invoicePurposeMap.get(invoiceId);
    const service = String(invoicePurpose?.purposeCode || meta.purposeCode || "other");
    const purposeName = String(invoicePurpose?.purposeName || service);
    const serviceRow = serviceProfitMap.get(service) || { service, serviceName: purposeName || service, revenue: 0, directCost: 0, commissionExpense: 0 };
    const monthKey = dhakaPeriodKey(date);
    const yearKey = monthKey.slice(0, 4);
    const monthRow = monthlyMap.get(monthKey) || { month: monthKey, income: 0, expense: 0 };
    const yearRow = yearlyMap.get(yearKey) || { year: yearKey, income: 0, expense: 0 };
    for (const line of journal.lines || []) {
      const accountId = String(line.accountId || "");
      const type = accountTypeById.get(accountId) || "";
      const debit = number(line.debit);
      const credit = number(line.credit);
      if (type === "income") {
        const amount = credit - debit;
        monthRow.income = roundMoney(monthRow.income + amount);
        yearRow.income = roundMoney(yearRow.income + amount);
        if (revenueAccountIds.has(accountId)) serviceRow.revenue = roundMoney(serviceRow.revenue + amount);
        if (discountAccountId && accountId === discountAccountId) serviceRow.revenue = roundMoney(serviceRow.revenue + amount);
      } else if (type === "expense") {
        const amount = debit - credit;
        monthRow.expense = roundMoney(monthRow.expense + amount);
        yearRow.expense = roundMoney(yearRow.expense + amount);
        const discountMemo = /discount/i.test(String(line.memo || journal.memo || ""));
        if (discountAccountId && accountId === discountAccountId && discountAccountId !== directCostAccountId) {
          serviceRow.revenue = roundMoney(serviceRow.revenue - amount);
        } else if (accountId === directCostAccountId && discountMemo) {
          serviceRow.revenue = roundMoney(serviceRow.revenue - amount);
        } else if (accountId === directCostAccountId) {
          serviceRow.directCost = roundMoney(serviceRow.directCost + amount);
        }
        if (accountId === commissionExpenseAccountId) serviceRow.commissionExpense = roundMoney(serviceRow.commissionExpense + amount);
      }
    }
    serviceProfitMap.set(service, serviceRow);
    monthlyMap.set(monthKey, monthRow);
    yearlyMap.set(yearKey, yearRow);
  }
  const serviceProfit = [...serviceProfitMap.values()]
    .filter((row) => !purposeCode || row.service === purposeCode)
    .map((row) => ({ ...row, grossProfit: roundMoney(row.revenue - row.directCost - row.commissionExpense) }))
    .sort((a, b) => b.revenue - a.revenue);
  const packageProfit = serviceProfit.filter((row) => ["hajj", "umrah"].includes(row.service));
  const monthly = [...monthlyMap.values()].sort((a, b) => a.month.localeCompare(b.month)).map((row) => ({ ...row, profit: roundMoney(row.income - row.expense) }));
  const yearly = [...yearlyMap.values()].sort((a, b) => a.year.localeCompare(b.year)).map((row) => ({ ...row, profit: roundMoney(row.income - row.expense) }));

  // ---------- General ledger entries ----------
  const generalLedger = journals
    .filter((journal) => asDate(journal.entryDate).getTime() >= from.getTime())
    .slice(-500)
    .reverse()
    .map((journal) => ({
      id: String(journal._id),
      entryNo: String(journal.entryNo || ""),
      date: journal.entryDate,
      memo: String(journal.memo || ""),
      sourceType: String(journal.sourceType || ""),
      sourceNo: String(journal.sourceNo || journal.meta?.sourceNo || ""),
      action: String(journal.action || ""),
      isReversal: Boolean(journal.isReversal),
      totalDebit: roundMoney((journal.lines || []).reduce((sum, line) => sum + number(line.debit), 0)),
      totalCredit: roundMoney((journal.lines || []).reduce((sum, line) => sum + number(line.credit), 0)),
      lines: (journal.lines || []).map((line) => ({
        accountId: String(line.accountId || ""),
        accountName: String(line.accountName || ""),
        debit: number(line.debit),
        credit: number(line.credit),
        memo: String(line.memo || ""),
      })),
    }));

  const allJournalsInPeriod = journals.filter((journal) => asDate(journal.entryDate).getTime() >= from.getTime() && asDate(journal.entryDate).getTime() <= to.getTime());
  const unbalanced = allJournalsInPeriod.filter((journal) => Math.abs((journal.lines || []).reduce((sum, line) => sum + number(line.debit), 0) - (journal.lines || []).reduce((sum, line) => sum + number(line.credit), 0)) > 0.01).length;

  return NextResponse.json({
    data: {
      range: { from: fromKey, to: toKey, timezone: "Asia/Dhaka", currency: "BDT" },
      generatedAt: new Date().toISOString(),
      filters: { agentId: agentId || null, vendorId: vendorId || null, passengerId: passengerId || null, purposeCode: purposeCode || null },
      dueToTime: true,
      trialBalance: {
        rows: trialBalanceRows,
        totalDebit: trialTotalDebit,
        totalCredit: trialTotalCredit,
        balanced: Math.abs(trialTotalDebit - trialTotalCredit) <= 0.01,
        openingDebit,
        openingCredit,
        openingDifference,
        openingBalanced: Math.abs(openingDifference) <= 0.01,
      },
      profitAndLoss,
      balanceSheet,
      cashFlow,
      monthlyCashFlow,
      cashBook,
      bankBooks,
      mobileBooks,
      walletGlReconciliation,
      receivables,
      payables,
      agentLedger,
      passengerLedger,
      vendorLedger,
      serviceProfit,
      packageProfit,
      monthly,
      yearly,
      generalLedger,
      control: {
        journalCount: allJournalsInPeriod.length,
        unbalancedJournals: unbalanced,
        mappingEnabled: Boolean(config?.enabled),
        ledgerAccounts: ledgerAccounts.length,
        cashAccounts: cashAccounts.length,
        openingBalanced: Math.abs(openingDifference) <= 0.01,
        walletGlBalanced: walletGlReconciliation.balanced,
        cachedWalletGlBalanced: Math.abs(walletGlReconciliation.cachedDifference) <= 0.01,
        balanceSheetBalanced: balanceSheet.balanced,
      },
    },
  });
}
