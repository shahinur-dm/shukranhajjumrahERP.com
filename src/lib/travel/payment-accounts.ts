import mongoose, { type ClientSession } from "mongoose";
import { Account, AccountLedgerEntry } from "@/models";
import { roundMoney } from "@/lib/travel/money";

export type PaymentAccountView = {
  id: string;
  name: string;
  label: string;
  accountNoMasked: string;
  balance: number;
};

type AccountDoc = {
  _id: unknown;
  name?: string;
  type?: string;
  accountNo?: string;
  accountNumber?: string;
  balance?: number;
  isActive?: boolean;
};

const PAYMENT_ERROR_MESSAGES: Record<string, string> = {
  invalid_amount: "Enter an amount greater than zero.",
  payment_exceeds_outstanding: "Amount is greater than the current outstanding balance.",
  bank_account_required: "Select a bank account.",
  bank_account_invalid: "That bank account is missing, inactive, or not available.",
  cash_account_missing: "No active cash account is configured.",
  invoice_not_found: "Invoice was not found.",
  bill_not_found: "Vendor bill was not found.",
};

export function paymentErrorMessage(code: string) {
  return PAYMENT_ERROR_MESSAGES[code] || code;
}

export function maskAccountNo(value: string) {
  const raw = value.replace(/\s+/g, "");
  if (raw.length < 4) return raw;
  return `••••${raw.slice(-4)}`;
}

export function paymentAccountLabel(name: string, accountNo: string) {
  const masked = accountNo ? maskAccountNo(accountNo) : "";
  return masked ? `${name} · ${masked}` : name;
}

function accountNumberOf(account: AccountDoc) {
  return String(account.accountNo || account.accountNumber || "").trim();
}

export function paymentAccountSnapshot(account: AccountDoc) {
  return {
    bankAccountId: account._id,
    bankName: String(account.name || ""),
    bankAccount: accountNumberOf(account),
  };
}

export function toPaymentAccountView(account: AccountDoc): PaymentAccountView {
  const name = String(account.name || "Account");
  const accountNo = accountNumberOf(account);
  return {
    id: String(account._id),
    name,
    label: paymentAccountLabel(name, accountNo),
    accountNoMasked: accountNo ? maskAccountNo(accountNo) : "",
    balance: roundMoney(account.balance || 0),
  };
}

export async function listPaymentAccounts() {
  const rows = (await Account.find({ isActive: { $ne: false }, type: { $in: ["bank", "cash"] } })
    .sort({ name: 1 })
    .lean()) as AccountDoc[];
  const banks = rows.filter((row) => row.type === "bank").map(toPaymentAccountView);
  const cashRows = rows.filter((row) => row.type === "cash");
  const cash =
    cashRows.find((row) => /cash in hand/i.test(String(row.name || ""))) || cashRows[0] || null;
  return { banks, cash: cash ? toPaymentAccountView(cash) : null };
}

export async function resolvePaymentAccount(input: {
  method: "cash" | "bank";
  bankAccountId?: string;
  session?: ClientSession;
}) {
  if (input.method === "bank") {
    const id = String(input.bankAccountId || "").trim();
    if (!id) throw new Error("bank_account_required");
    if (!mongoose.isValidObjectId(id)) throw new Error("bank_account_invalid");
    const account = (await Account.findOne({ _id: id, type: "bank", isActive: { $ne: false } })
      .session(input.session || null)
      .lean()) as AccountDoc | null;
    if (!account) throw new Error("bank_account_invalid");
    return account;
  }

  const cashRows = (await Account.find({ type: "cash", isActive: { $ne: false } })
    .session(input.session || null)
    .sort({ name: 1 })
    .lean()) as AccountDoc[];
  const cash =
    cashRows.find((row) => /cash in hand/i.test(String(row.name || ""))) || cashRows[0] || null;
  if (!cash) throw new Error("cash_account_missing");
  return cash;
}

export async function postAccountMovement(input: {
  account: AccountDoc;
  direction: "in" | "out";
  amount: number;
  sourceType: "travel_invoice_payment" | "travel_vendor_payment";
  sourceId: unknown;
  sourceNo: string;
  referenceType: "invoice" | "vendor_bill";
  referenceId: unknown;
  referenceNo: string;
  note?: string;
  actorId: string;
  session?: ClientSession;
}) {
  const amount = roundMoney(input.amount);
  if (amount <= 0) throw new Error("invalid_amount");
  const idempotencyKey = `wallet:${String(input.sourceId)}`;
  const existing = await AccountLedgerEntry.findOne({ idempotencyKey }).session(input.session || null);
  if (existing) return existing;

  const delta = input.direction === "in" ? amount : -amount;
  const updated = await Account.findOneAndUpdate(
    { _id: input.account._id, isActive: { $ne: false } },
    { $inc: { balance: delta } },
    { new: true, session: input.session },
  );
  if (!updated) throw new Error(input.account.type === "bank" ? "bank_account_invalid" : "cash_account_missing");

  const [entry] = await AccountLedgerEntry.create(
    [
      {
        accountId: input.account._id,
        accountName: String(input.account.name || updated.name || ""),
        direction: input.direction,
        amount,
        balanceAfter: roundMoney(updated.balance || 0),
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        sourceNo: input.sourceNo,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        referenceNo: input.referenceNo,
        note: input.note || "",
        idempotencyKey,
        createdBy: input.actorId,
      },
    ],
    input.session ? { session: input.session } : undefined,
  );
  return entry;
}
