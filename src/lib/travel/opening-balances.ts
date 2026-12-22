import { roundMoney } from "@/lib/travel/money";
import { LedgerAccount } from "@/models";

export type OpeningLineInput = {
  accountId?: unknown;
  debit?: unknown;
  credit?: unknown;
  memo?: unknown;
  evidenceReference?: unknown;
};

export function cleanOpeningDocuments(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 5).map((doc) => {
    const row = (doc || {}) as Record<string, unknown>;
    return {
      name: String(row.name || "").trim().slice(0, 160),
      mime: String(row.mime || "").trim().slice(0, 80),
      size: Number(row.size || 0),
      reference: String(row.reference || "").trim().slice(0, 300),
      dataUrl: String(row.dataUrl || "").slice(0, 4_500_000),
    };
  }).filter((doc) => doc.name || doc.reference || doc.dataUrl);
}

export async function hydrateOpeningLines(input: unknown[]) {
  const lines = Array.isArray(input) ? input as OpeningLineInput[] : [];
  const ids = [...new Set(lines.map((line) => String(line.accountId || "")).filter(Boolean))];
  const accounts = await LedgerAccount.find({ _id: { $in: ids } }).lean() as Array<{
    _id: unknown; code: string; name: string; type: string;
  }>;
  const accountMap = new Map(accounts.map((account) => [String(account._id), account]));
  return lines.map((line) => {
    const accountId = String(line.accountId || "");
    const account = accountMap.get(accountId);
    if (!account) throw new Error("opening_account_not_found");
    const debit = roundMoney(Number(line.debit || 0));
    const credit = roundMoney(Number(line.credit || 0));
    if (debit < 0 || credit < 0) throw new Error("opening_amount_negative");
    if (debit > 0 && credit > 0) throw new Error("opening_debit_credit_both");
    return {
      accountId: account._id,
      accountCode: account.code,
      accountName: account.name,
      accountType: account.type,
      debit,
      credit,
      memo: String(line.memo || "").trim().slice(0, 300),
      evidenceReference: String(line.evidenceReference || "").trim().slice(0, 300),
    };
  });
}

export function openingTotals(lines: Array<{ debit: number; credit: number }>) {
  const totalDebit = roundMoney(lines.reduce((sum, line) => sum + Number(line.debit || 0), 0));
  const totalCredit = roundMoney(lines.reduce((sum, line) => sum + Number(line.credit || 0), 0));
  return { totalDebit, totalCredit, difference: roundMoney(totalDebit - totalCredit) };
}
