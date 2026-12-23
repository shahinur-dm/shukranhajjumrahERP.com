import mongoose, { type ClientSession } from "mongoose";
import { Account, AccountLedgerEntry } from "@/models";
import { runInTransaction } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { autoMapWalletIfConfigEnabled } from "@/lib/travel/accounting-setup";
import { roundMoney } from "@/lib/travel/money";
import { normalizeTravelPaymentMethod, type TravelPaymentMethod } from "@/lib/travel/payment-methods";
import { assertAccountingPeriodOpen } from "@/lib/travel/period-lock";

export const BUSINESS_KEY = "shukran";
const SCOPE_FILTER = { $in: [null, undefined, BUSINESS_KEY] };

export type PaymentAccountView = {
  id: string;
  name: string;
  label: string;
  accountNoMasked: string;
  balance: number;
  type: string;
};

export type ManagedAccountView = {
  id: string;
  name: string;
  nickname: string;
  label: string;
  accountNoMasked: string;
  balance: number;
  isActive: boolean;
  isSystem: boolean;
  openingBalance: number;
  openingBalanceDate: string | null;
  type: string;
};

export type AccountLedgerLine = {
  id: string;
  entryDate: string;
  description: string;
  moneyIn: number;
  moneyOut: number;
  balance: number;
  transactionRef: string;
  sourceType: string;
  sourceNo: string;
  referenceType: string;
  referenceId: string;
  referenceNo: string;
};

type AccountDoc = {
  _id: unknown;
  name?: string;
  nickname?: string;
  type?: string;
  accountNo?: string;
  accountNumber?: string;
  openingBalance?: number;
  openingBalanceDate?: Date | null;
  balance?: number;
  isActive?: boolean;
  isSystem?: boolean;
  businessKey?: string;
  createdAt?: Date;
};

type LedgerEntryDoc = {
  _id: unknown;
  accountId: unknown;
  accountName?: string;
  direction: "in" | "out";
  amount: number;
  balanceAfter: number;
  sourceType:
    | "opening_balance"
    | "travel_invoice_payment"
    | "travel_vendor_payment"
    | "travel_agent_receipt"
    | "travel_commission_payout"
    | "travel_refund"
    | "travel_payroll_payment"
    | "travel_office_expense"
    | "travel_commission_recovery"
    | "air_ticket_payment"
    | "air_ticket_vendor_payment"
    | "air_ticket_refund"
    | "payment_reversal";
  sourceId: unknown;
  sourceNo?: string;
  transactionRef?: string;
  referenceType: "opening" | "invoice" | "vendor_bill" | "receipt" | "payout" | "payroll" | "expense" | "refund" | "air_ticket";
  referenceId?: unknown;
  referenceNo?: string;
  note?: string;
  entryDate?: Date;
  createdAt?: Date;
};

const PAYMENT_ERROR_MESSAGES: Record<string, string> = {
  accountNoRequired: "Enter a valid account number (at least 4 characters).",
  invalid_account_type: "Select a valid account type (bank, bKash, Nagad or Rocket).",
  invalid_amount: "Enter an amount greater than zero.",
  invalid_opening_balance: "Opening balance must be a valid non-negative number.",
  invalid_opening_date: "Enter a valid effective date for the opening balance.",
  bank_name_required: "Enter the bank name.",
  account_number_required: "Enter a valid bank account number (at least 4 characters).",
  duplicate_account_number: "An active bank account with this account number already exists.",
  payment_exceeds_outstanding: "Amount is greater than the current outstanding balance.",
  bank_account_required: "Select a bank account.",
  bank_account_invalid: "That bank account is missing, inactive, or not available.",
  cash_account_missing: "No active cash account is configured.",
  account_not_found: "Account was not found.",
  account_inactive: "Inactive accounts cannot be modified for opening balance.",
  cannot_deactivate_cash: "System Cash in Hand cannot be deactivated.",
  balance_mismatch: "Account balance verification against the ledger failed. Transaction rolled back.",
  invoice_not_found: "Invoice was not found.",
  bill_not_found: "Vendor bill was not found.",
  invalid_discount: "Enter a valid discount (positive amount, percentage up to 100%).",
  discount_reason_required: "A reason is required for a manual discount.",
  discount_exceeds_outstanding: "Discount cannot exceed the current outstanding amount.",
  payment_required: "A discount without a payment must settle the remaining balance. Add a payment line or discount the full outstanding.",
  discount_forbidden: "You are not authorized to apply discounts.",
  payer_agent_not_found: "The selected paying agent was not found or has been removed.",
  accounting_not_configured: "Travel accounting posting is not configured. Ask an administrator to approve and set the account mapping first.",
  accounting_mapping_incomplete: "Travel accounting account mapping is incomplete. No financial posting was made.",
  accounting_not_balanced: "The journal entry is not balanced.",
  journal_already_reversed: "This posted transaction has already been reversed.",
  commission_not_approved: "The commission must be approved before it can be paid.",
  commission_not_payable: "This commission is not yet eligible/payable.",
  payout_exceeds_payable: "The payout exceeds the commission payable balance.",
  receipt_not_found: "Agent receipt was not found.",
  receipt_reversed: "This agent receipt has already been reversed.",
  allocation_exceeds_receipt: "Allocated invoices exceed the receipt amount.",
  advance_exceeds_unallocated: "The application exceeds the receipt's unallocated advance.",
  invalid_allocation: "Enter a positive allocation amount and a valid invoice.",
  duplicate_invoice_allocation: "The same invoice cannot be allocated twice in one receipt.",
  invalid_method: "Select cash or bank.",
  invalid_payment_date: "Enter a valid payment date.",
  commission_not_found: "Commission record was not found.",
  commission_not_pending_approval: "This commission is not pending approval.",
  commission_requires_agent_invoice: "Commission requires an agent-billed invoice.",
  commission_agent_invoice_mismatch: "The selected invoice is not billed to this agent.",
  commission_requires_hajj_or_umrah_invoice: "Commission is supported only for Hajj/Umrah package invoices.",
  commission_exceeds_invoice: "Commission cannot exceed the invoice amount.",
  ticket_links_required: "Select both the sale/package invoice and the purchase vendor bill.",
  ticket_vendor_bill_not_found: "The purchase vendor bill was not found for this passenger.",
  ticket_invoice_not_found: "The sale/package invoice was not found for this passenger.",
  invalid_ticket_mode: "Select Standalone or Included in package.",
  standalone_ticket_requires_air_ticket_invoice: "A standalone ticket must link to an Air Ticket invoice.",
  package_ticket_requires_package_invoice: "A package-included ticket must link to an Umrah or Hajj package invoice.",
  ticket_vendor_bill_invoice_mismatch: "The purchase bill must belong to the same invoice selected for the ticket.",
  invoice_payment_conflict: "This invoice has been paid further; reverse the later receipt first.",
  receipt_reversal_hajj_pending_policy: "Receipt reversal for a Hajj-linked invoice is pending the approved instalment reversal policy.",
};

export function paymentErrorMessage(code: string) {
  return PAYMENT_ERROR_MESSAGES[code] || code;
}

export function toPaisa(value: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function fromPaisa(paisa: number): number {
  return Number((paisa / 100).toFixed(2));
}

export function maskAccountNo(value: string) {
  const raw = value.replace(/\s+/g, "");
  if (!raw) return "";
  if (raw.length < 4) return "••••";
  return `••••${raw.slice(-4)}`;
}

export function paymentAccountLabel(name: string, accountNo: string, nickname?: string) {
  const displayName = nickname ? `${name} (${nickname})` : name;
  const masked = accountNo ? maskAccountNo(accountNo) : "";
  return masked ? `${displayName} · ${masked}` : displayName;
}

function accountNumberOf(account: AccountDoc) {
  return String(account.accountNo || account.accountNumber || "").trim();
}

function parseValidDate(raw: string, required = true): Date {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    if (!required) return new Date();
    throw new Error("invalid_opening_date");
  }
  const dt = new Date(`${trimmed.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) throw new Error("invalid_opening_date");
  return dt;
}

export function paymentAccountSnapshot(account: AccountDoc) {
  return {
    bankAccountId: account._id,
    bankName: String(account.name || ""),
    bankAccount: maskAccountNo(accountNumberOf(account)),
  };
}

export function toPaymentAccountView(account: AccountDoc): PaymentAccountView {
  const isCash = account.type === "cash" || Boolean(account.isSystem);
  const name = isCash ? "Cash in Hand" : String(account.name || "Account");
  const accountNo = accountNumberOf(account);
  return {
    id: String(account._id),
    name,
    label: isCash ? "Cash in Hand" : paymentAccountLabel(name, accountNo, account.nickname),
    accountNoMasked: isCash ? "CASH" : accountNo ? maskAccountNo(accountNo) : "",
    balance: roundMoney(account.balance || 0),
    type: String(account.type || (isCash ? "cash" : "bank")),
  };
}

export function toManagedAccountView(account: AccountDoc, computedBalance?: number): ManagedAccountView {
  const isSystem = account.type === "cash" || Boolean(account.isSystem);
  const name = isSystem ? "Cash in Hand" : String(account.name || "Bank Account");
  const accountNo = accountNumberOf(account);
  const effectiveDate = account.openingBalanceDate
    ? new Date(account.openingBalanceDate).toISOString().slice(0, 10)
    : null;
  return {
    id: String(account._id),
    name,
    nickname: String(account.nickname || ""),
    label: isSystem ? "Cash in Hand" : paymentAccountLabel(name, accountNo, account.nickname),
    accountNoMasked: isSystem ? "System Cash" : maskAccountNo(accountNo),
    balance: computedBalance !== undefined ? computedBalance : roundMoney(account.balance || 0),
    isActive: account.isActive !== false,
    isSystem,
    openingBalance: roundMoney(account.openingBalance ?? 0),
    openingBalanceDate: effectiveDate,
    type: String(account.type || (isSystem ? "cash" : "bank")),
  };
}

/**
 * Computes exact ledger balance and chronological running balances in integer paisa,
 * updates stored `balanceAfter` and `Account.balance` inside the current transaction,
 * and returns the verified balance.
 */
export async function recomputeAccountLedgerAndVerify(
  accountId: unknown,
  session?: ClientSession,
): Promise<{ calculatedBalance: number; entries: LedgerEntryDoc[] }> {
  const rows = (await AccountLedgerEntry.find({ accountId })
    .session(session || null)
    .sort({ entryDate: 1, createdAt: 1, _id: 1 })
    .lean()) as LedgerEntryDoc[];

  let runningPaisa = 0;
  for (const row of rows) {
    const amtPaisa = toPaisa(row.amount || 0);
    runningPaisa += row.direction === "in" ? amtPaisa : -amtPaisa;
    const expectedBalanceAfter = fromPaisa(runningPaisa);
    row.balanceAfter = expectedBalanceAfter;
    await AccountLedgerEntry.updateOne(
      { _id: row._id },
      { $set: { balanceAfter: expectedBalanceAfter } },
      session ? { session } : undefined,
    );
  }

  const finalBalance = fromPaisa(runningPaisa);
  const updatedAccount = (await Account.findByIdAndUpdate(
    accountId,
    { $set: { balance: finalBalance } },
    { new: true, session },
  ).lean()) as AccountDoc | null;

  if (!updatedAccount || toPaisa(updatedAccount.balance || 0) !== runningPaisa) {
    throw new Error("balance_mismatch");
  }

  return { calculatedBalance: finalBalance, entries: rows };
}

/**
 * Ensures any legacy pre-cutover Account document that has a configured balance
 * with zero AccountLedgerEntry rows receives a single non-duplicating opening_balance entry,
 * without ever inferring from free-text payment strings.
 */
async function ensureInitialCutoverEntryIfUntracked(account: AccountDoc, session?: ClientSession) {
  const existingCount = await AccountLedgerEntry.countDocuments({ accountId: account._id }).session(session || null);
  if (existingCount > 0) return;

  const initialAmt = roundMoney(account.openingBalance || account.balance || 0);
  if (initialAmt <= 0 && !account.openingBalanceDate) return;

  const entryDate = account.openingBalanceDate
    ? new Date(account.openingBalanceDate)
    : account.createdAt
      ? new Date(account.createdAt)
      : new Date();
  const idempotencyKey = `opening:${String(account._id)}`;

  try {
    await AccountLedgerEntry.findOneAndUpdate(
      { idempotencyKey },
      {
        $setOnInsert: {
          accountId: account._id,
          accountName: account.type === "cash" ? "Cash in Hand" : String(account.name || ""),
          direction: "in",
          amount: initialAmt,
          balanceAfter: initialAmt,
          sourceType: "opening_balance",
          sourceId: account._id,
          sourceNo: "OPENING",
          transactionRef: "OPENING",
          referenceType: "opening",
          referenceId: account._id,
          referenceNo: "OPENING",
          note: "Opening balance",
          entryDate,
          idempotencyKey,
        },
      },
      { upsert: true, new: true, session },
    );
    await Account.updateOne(
      { _id: account._id },
      {
        $set: {
          openingBalance: initialAmt,
          openingBalanceDate: entryDate,
          balance: initialAmt,
        },
      },
      session ? { session } : undefined,
    );
  } catch (err: unknown) {
    if ((err as { code?: number })?.code !== 11000) throw err;
  }
}

/**
 * Guarantees exactly one system-managed "Cash in Hand" account exists per business.
 */
export async function ensureCashInHandAccount(session?: ClientSession): Promise<AccountDoc> {
  const existingSystem = (await Account.findOne({
    type: "cash",
    isSystem: true,
    businessKey: SCOPE_FILTER,
  })
    .session(session || null)
    .lean()) as AccountDoc | null;

  if (existingSystem) {
    await ensureInitialCutoverEntryIfUntracked(existingSystem, session);
    return (await Account.findById(existingSystem._id).session(session || null).lean()) as AccountDoc;
  }

  // Adopt a single pre-existing legacy cash account if present in DB without creating duplicates
  const legacyCash = (await Account.findOne({
    type: "cash",
    businessKey: SCOPE_FILTER,
  })
    .session(session || null)
    .sort({ createdAt: 1 })
    .lean()) as AccountDoc | null;

  if (legacyCash) {
    try {
      const updated = (await Account.findByIdAndUpdate(
        legacyCash._id,
        {
          $set: {
            name: "Cash in Hand",
            isSystem: true,
            isActive: true,
            businessKey: BUSINESS_KEY,
          },
        },
        { new: true, session },
      ).lean()) as AccountDoc | null;
      if (updated) {
        await ensureInitialCutoverEntryIfUntracked(updated, session);
        return (await Account.findById(updated._id).session(session || null).lean()) as AccountDoc;
      }
    } catch (err: unknown) {
      if ((err as { code?: number })?.code !== 11000) throw err;
    }
  }

  try {
    const [created] = await Account.create(
      [
        {
          name: "Cash in Hand",
          nickname: "System Cash",
          type: "cash",
          accountNo: "CASH-IN-HAND",
          openingBalance: 0,
          openingBalanceDate: new Date(),
          balance: 0,
          isActive: true,
          isSystem: true,
          businessKey: BUSINESS_KEY,
        },
      ],
      session ? { session } : undefined,
    );
    await ensureInitialCutoverEntryIfUntracked(created.toObject() as AccountDoc, session);
    return (await Account.findById(created._id).session(session || null).lean()) as AccountDoc;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) {
      const retry = (await Account.findOne({
        type: "cash",
        isSystem: true,
        businessKey: SCOPE_FILTER,
      })
        .session(session || null)
        .lean()) as AccountDoc | null;
      if (retry) return retry;
    }
    throw err;
  }
}

async function computeLedgerTotalsByAccountIds(accountIds: unknown[]): Promise<Map<string, number>> {
  if (!accountIds.length) return new Map();
  const rows = (await AccountLedgerEntry.aggregate([
    { $match: { accountId: { $in: accountIds } } },
    {
      $group: {
        _id: "$accountId",
        inTotal: { $sum: { $cond: [{ $eq: ["$direction", "in"] }, "$amount", 0] } },
        outTotal: { $sum: { $cond: [{ $eq: ["$direction", "out"] }, "$amount", 0] } },
        count: { $sum: 1 },
      },
    },
  ])) as Array<{ _id: unknown; inTotal: number; outTotal: number; count: number }>;

  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.count > 0) {
      out.set(String(r._id), fromPaisa(toPaisa(r.inTotal) - toPaisa(r.outTotal)));
    }
  }
  return out;
}

export async function listPaymentAccounts() {
  const cashAccount = await ensureCashInHandAccount();
  const bankRows = (await Account.find({
    type: { $in: ["bank", "bkash", "nagad", "rocket"] },
    isActive: { $ne: false },
    businessKey: SCOPE_FILTER,
  })
    .sort({ type: 1, name: 1 })
    .lean()) as AccountDoc[];

  for (const b of bankRows) {
    await ensureInitialCutoverEntryIfUntracked(b);
  }

  const allIds = [cashAccount._id, ...bankRows.map((b) => b._id)];
  const ledgerTotals = await computeLedgerTotalsByAccountIds(allIds);

  const banks = bankRows.map((row) => {
    const view = toPaymentAccountView(row);
    const ledgerBal = ledgerTotals.get(view.id);
    return ledgerBal !== undefined ? { ...view, balance: ledgerBal } : view;
  });

  const cashView = toPaymentAccountView(cashAccount);
  const cashBal = ledgerTotals.get(cashView.id);
  return {
    banks,
    cash: cashBal !== undefined ? { ...cashView, balance: cashBal } : cashView,
  };
}

export async function listBankCashAccounts() {
  const cashAccount = await ensureCashInHandAccount();
  const bankRows = (await Account.find({
    type: { $in: ["bank", "bkash", "nagad", "rocket"] },
    businessKey: SCOPE_FILTER,
  })
    .sort({ isActive: -1, type: 1, name: 1, createdAt: 1 })
    .lean()) as AccountDoc[];

  for (const b of bankRows) {
    await ensureInitialCutoverEntryIfUntracked(b);
  }

  const allIds = [cashAccount._id, ...bankRows.map((b) => b._id)];
  const ledgerTotals = await computeLedgerTotalsByAccountIds(allIds);

  const cashView = toManagedAccountView(cashAccount, ledgerTotals.get(String(cashAccount._id)));
  const banks = bankRows.map((row) => toManagedAccountView(row, ledgerTotals.get(String(row._id))));

  return { cash: cashView, banks };
}

export async function createBankAccount(input: {
  name: string;
  nickname?: string;
  type?: string;
  accountNo: string;
  openingBalance: number;
  openingBalanceDate: string;
  actorId: string;
  actorName: string;
}) {
  const name = String(input.name || "").trim().slice(0, 120);
  if (!name) throw new Error("bank_name_required");
  const accountType = ["bank", "bkash", "nagad", "rocket"].includes(String(input.type || "bank"))
    ? String(input.type || "bank")
    : "invalid";
  if (accountType === "invalid") throw new Error("invalid_account_type");
  const nickname = String(input.nickname || "").trim().slice(0, 80);
  const accountNo = String(input.accountNo || "").trim().slice(0, 60);
  if (accountNo.replace(/\s+/g, "").length < 4) throw new Error("account_number_required");

  const rawOpening = Number(input.openingBalance);
  if (!Number.isFinite(rawOpening) || rawOpening < 0) throw new Error("invalid_opening_balance");
  const openingBalance = roundMoney(rawOpening);
  const openingDate = parseValidDate(input.openingBalanceDate, true);

  return runInTransaction(async (session?: ClientSession) => {
    const normDigits = accountNo.replace(/\s+/g, "").toLowerCase();
    const existingBanks = (await Account.find({
      type: accountType,
      isActive: { $ne: false },
      businessKey: SCOPE_FILTER,
    })
      .session(session || null)
      .select("accountNo")
      .lean()) as Array<{ accountNo?: string }>;
    if (existingBanks.some((b) => String(b.accountNo || "").replace(/\s+/g, "").toLowerCase() === normDigits)) {
      throw new Error("duplicate_account_number");
    }

    const [created] = await Account.create(
      [
        {
          name,
          nickname,
          type: accountType,
          accountNo,
          openingBalance,
          openingBalanceDate: openingDate,
          balance: openingBalance,
          isActive: true,
          isSystem: false,
          businessKey: BUSINESS_KEY,
          createdBy: input.actorId,
          updatedBy: input.actorId,
        },
      ],
      session ? { session } : undefined,
    );

    await AccountLedgerEntry.create(
      [
        {
          accountId: created._id,
          accountName: name,
          direction: "in",
          amount: openingBalance,
          balanceAfter: openingBalance,
          sourceType: "opening_balance",
          sourceId: created._id,
          sourceNo: "OPENING",
          transactionRef: "OPENING",
          referenceType: "opening",
          referenceId: created._id,
          referenceNo: "OPENING",
          note: "Opening balance",
          entryDate: openingDate,
          idempotencyKey: `opening:${String(created._id)}`,
          createdBy: input.actorId,
          actorName: input.actorName,
        },
      ],
      session ? { session } : undefined,
    );

    const { calculatedBalance } = await recomputeAccountLedgerAndVerify(created._id, session);
    await autoMapWalletIfConfigEnabled(created._id, accountType, session);

    await recordTravelAudit({
      module: "bank_accounts",
      entityType: "Account",
      entityId: String(created._id),
      action: "create",
      summary: `Added ${accountType === "bank" ? "bank" : accountType} account ${name} (${maskAccountNo(accountNo)}) with opening balance ${openingBalance} BDT`,
      meta: { name, nickname, type: accountType, accountNoMasked: maskAccountNo(accountNo), openingBalance, openingBalanceDate: openingDate.toISOString() },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    return toManagedAccountView(created.toObject() as AccountDoc, calculatedBalance);
  });
}

export async function setOpeningBalance(input: {
  accountId: string;
  openingBalance: number;
  openingBalanceDate: string;
  actorId: string;
  actorName: string;
}) {
  if (!mongoose.isValidObjectId(input.accountId)) throw new Error("account_not_found");
  const rawOpening = Number(input.openingBalance);
  if (!Number.isFinite(rawOpening) || rawOpening < 0) throw new Error("invalid_opening_balance");
  const openingBalance = roundMoney(rawOpening);
  const openingDate = parseValidDate(input.openingBalanceDate, true);

  return runInTransaction(async (session?: ClientSession) => {
    const account = await Account.findOne({
      _id: input.accountId,
      type: { $in: ["bank", "cash", "bkash", "nagad", "rocket"] },
      businessKey: SCOPE_FILTER,
    }).session(session || null);
    if (!account) throw new Error("account_not_found");
    if (account.isActive === false) throw new Error("account_inactive");

    const accountName = account.type === "cash" ? "Cash in Hand" : String(account.name || "");

    account.openingBalance = openingBalance;
    account.openingBalanceDate = openingDate;
    account.updatedBy = input.actorId;
    await account.save(session ? { session } : undefined);

    const idempotencyKey = `opening:${String(account._id)}`;
    await AccountLedgerEntry.findOneAndUpdate(
      { accountId: account._id, sourceType: "opening_balance" },
      {
        $set: {
          accountName,
          direction: "in",
          amount: openingBalance,
          sourceNo: "OPENING",
          transactionRef: "OPENING",
          referenceType: "opening",
          referenceId: account._id,
          referenceNo: "OPENING",
          note: "Opening balance",
          entryDate: openingDate,
          idempotencyKey,
          createdBy: input.actorId,
          actorName: input.actorName,
        },
        $setOnInsert: {
          accountId: account._id,
          sourceType: "opening_balance",
          sourceId: account._id,
          balanceAfter: openingBalance,
        },
      },
      { upsert: true, new: true, session },
    );

    const { calculatedBalance } = await recomputeAccountLedgerAndVerify(account._id, session);

    await recordTravelAudit({
      module: "bank_accounts",
      entityType: "Account",
      entityId: String(account._id),
      action: "opening_balance",
      summary: `Updated opening balance for ${accountName} to ${openingBalance} BDT effective ${openingDate.toISOString().slice(0, 10)}`,
      meta: { openingBalance, openingBalanceDate: openingDate.toISOString(), calculatedBalance },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    const refreshed = (await Account.findById(account._id).session(session || null).lean()) as AccountDoc;
    return toManagedAccountView(refreshed, calculatedBalance);
  });
}

export async function deactivateBankAccount(input: {
  accountId: string;
  actorId: string;
  actorName: string;
}) {
  if (!mongoose.isValidObjectId(input.accountId)) throw new Error("account_not_found");

  return runInTransaction(async (session?: ClientSession) => {
    const account = await Account.findOne({
      _id: input.accountId,
      businessKey: SCOPE_FILTER,
    }).session(session || null);
    if (!account) throw new Error("account_not_found");
    if (account.type === "cash" || account.isSystem) throw new Error("cannot_deactivate_cash");

    account.isActive = false;
    account.updatedBy = input.actorId;
    await account.save(session ? { session } : undefined);

    await recordTravelAudit({
      module: "bank_accounts",
      entityType: "Account",
      entityId: String(account._id),
      action: "deactivate",
      summary: `Deactivated bank account ${account.name} (${maskAccountNo(accountNumberOf(account as AccountDoc))}) while retaining ledger history`,
      meta: { accountId: String(account._id) },
      actorId: input.actorId,
      actorName: input.actorName,
      session,
    });

    const { calculatedBalance } = await recomputeAccountLedgerAndVerify(account._id, session);
    return toManagedAccountView(account.toObject() as AccountDoc, calculatedBalance);
  });
}

export async function accountLedger(accountId: string) {
  if (!mongoose.isValidObjectId(accountId)) throw new Error("account_not_found");
  const account = (await Account.findOne({
    _id: accountId,
    type: { $in: ["bank", "cash"] },
    businessKey: SCOPE_FILTER,
  }).lean()) as AccountDoc | null;
  if (!account) throw new Error("account_not_found");

  await ensureInitialCutoverEntryIfUntracked(account);

  const entries = (await AccountLedgerEntry.find({ accountId })
    .sort({ entryDate: 1, createdAt: 1, _id: 1 })
    .lean()) as LedgerEntryDoc[];

  let runningPaisa = 0;
  const lines: AccountLedgerLine[] = entries.map((e) => {
    const amt = roundMoney(e.amount || 0);
    const amtPaisa = toPaisa(amt);
    runningPaisa += e.direction === "in" ? amtPaisa : -amtPaisa;
    return {
      id: String(e._id),
      entryDate: e.entryDate ? new Date(e.entryDate).toISOString() : "",
      description: e.note || (e.sourceType === "opening_balance" ? "Opening balance" : e.sourceNo || "Movement"),
      moneyIn: e.direction === "in" ? amt : 0,
      moneyOut: e.direction === "out" ? amt : 0,
      balance: fromPaisa(runningPaisa),
      transactionRef: e.transactionRef || e.sourceNo || "",
      sourceType: e.sourceType,
      sourceNo: e.sourceNo || "",
      referenceType: e.referenceType,
      referenceId: e.referenceId ? String(e.referenceId) : "",
      referenceNo: e.referenceNo || "",
    };
  });

  const calculatedBalance = fromPaisa(runningPaisa);
  return {
    account: toManagedAccountView(account, calculatedBalance),
    calculatedBalance,
    lines,
  };
}

export async function resolvePaymentAccount(input: {
  method: TravelPaymentMethod | string;
  bankAccountId?: string;
  session?: ClientSession;
}) {
  const method = normalizeTravelPaymentMethod(input.method);
  if (method !== "cash") {
    const id = String(input.bankAccountId || "").trim();
    if (!id) throw new Error("bank_account_required");
    if (!mongoose.isValidObjectId(id)) throw new Error("bank_account_invalid");
    const account = (await Account.findOne({
      _id: id,
      type: method,
      isActive: { $ne: false },
      businessKey: SCOPE_FILTER,
    })
      .session(input.session || null)
      .lean()) as AccountDoc | null;
    if (!account) throw new Error("bank_account_invalid");
    return account;
  }

  return ensureCashInHandAccount(input.session);
}

export async function postAccountMovement(input: {
  account: AccountDoc;
  direction: "in" | "out";
  amount: number;
  sourceType:
    | "travel_invoice_payment"
    | "travel_vendor_payment"
    | "travel_agent_receipt"
    | "travel_commission_payout"
    | "travel_refund"
    | "travel_payroll_payment"
    | "travel_office_expense"
    | "travel_commission_recovery"
    | "travel_internal_transfer_out"
    | "travel_internal_transfer_in"
    | "air_ticket_payment"
    | "air_ticket_vendor_payment"
    | "air_ticket_refund"
    | "payment_reversal";
  sourceId: unknown;
  sourceNo: string;
  referenceType: "invoice" | "vendor_bill" | "receipt" | "payout" | "payroll" | "expense" | "refund" | "transfer" | "air_ticket";
  referenceId: unknown;
  referenceNo: string;
  transactionRef?: string;
  entryDate?: Date;
  note?: string;
  actorId: string;
  actorName?: string;
  session?: ClientSession;
}) {
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("invalid_amount");
  const idempotencyKey = `wallet:${input.sourceType}:${String(input.sourceId)}`;
  const existing = await AccountLedgerEntry.findOne({
    $or: [
      { idempotencyKey },
      { sourceType: input.sourceType, sourceId: input.sourceId },
    ],
  }).session(input.session || null);
  if (existing) return existing;

  await assertAccountingPeriodOpen(input.entryDate || new Date(), input.session);

  const accountDoc = (await Account.findOne({
    _id: input.account._id,
    isActive: { $ne: false },
    businessKey: SCOPE_FILTER,
  })
    .session(input.session || null)
    .lean()) as AccountDoc | null;
  if (!accountDoc) {
    throw new Error(input.account.type === "bank" ? "bank_account_invalid" : "cash_account_missing");
  }

  await ensureInitialCutoverEntryIfUntracked(accountDoc, input.session);

  let createdEntry;
  try {
    const [entry] = await AccountLedgerEntry.create(
      [
        {
          accountId: accountDoc._id,
          accountName: accountDoc.type === "cash" ? "Cash in Hand" : String(accountDoc.name || ""),
          direction: input.direction,
          amount,
          balanceAfter: roundMoney((accountDoc.balance || 0) + (input.direction === "in" ? amount : -amount)),
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          sourceNo: input.sourceNo,
          transactionRef: String(input.transactionRef || "").trim(),
          referenceType: input.referenceType,
          referenceId: input.referenceId,
          referenceNo: input.referenceNo,
          note: input.note || "",
          entryDate: input.entryDate || new Date(),
          idempotencyKey,
          createdBy: input.actorId,
          actorName: input.actorName || "",
        },
      ],
      input.session ? { session: input.session } : undefined,
    );
    createdEntry = entry;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) {
      const winner = await AccountLedgerEntry.findOne({
        $or: [
          { idempotencyKey },
          { sourceType: input.sourceType, sourceId: input.sourceId },
        ],
      }).session(input.session || null);
      if (winner) return winner;
    }
    throw err;
  }

  await recomputeAccountLedgerAndVerify(accountDoc._id, input.session);

  const synced = await AccountLedgerEntry.findById(createdEntry._id).session(input.session || null);
  return synced || createdEntry;
}
