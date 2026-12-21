import mongoose from "mongoose";
import { runInTransaction } from "@/lib/db";
import { Expense, Payslip } from "@/models";
import { TravelExpense, TravelExpensePosting, TravelPayrollPosting } from "@/models/travel";
import { postTravelJournal } from "@/lib/travel/accounting";
import { postAccountMovement, resolvePaymentAccount } from "@/lib/travel/payment-accounts";
import { normalizeTravelPaymentMethod, type TravelPaymentMethod } from "@/lib/travel/payment-methods";
import { roundMoney } from "@/lib/travel/money";
import { sumAllowances, sumDeductions } from "@/lib/payroll";

export type PayrollPostingInput = {
  payslipIds?: string[];
  periodKey?: string;
  method?: TravelPaymentMethod;
  bankAccountId?: string;
  paymentAccounts?: Partial<Record<TravelPaymentMethod, string>>;
  approvalReference: string;
  actorId: string;
  actorName: string;
};

export type OfficeExpensePostingInput = {
  sourceModel?: "Expense" | "TravelExpense" | "both";
  sourceIds?: string[];
  fromDate?: string;
  toDate?: string;
  method?: TravelPaymentMethod;
  bankAccountId?: string;
  paymentAccounts?: Partial<Record<TravelPaymentMethod, string>>;
  approvalReference: string;
  actorId: string;
  actorName: string;
};

type PayslipLike = {
  _id: unknown;
  slipNo?: string;
  employeeId?: unknown;
  employeeName?: string;
  periodKey?: string;
  periodLabel?: string;
  basicSalary?: number;
  houseRent?: number;
  medical?: number;
  conveyance?: number;
  overtime?: number;
  bonus?: number;
  incentive?: number;
  campaign?: number;
  yearlyCollection?: number;
  otherAllowance?: number;
  advanceDeduction?: number;
  tax?: number;
  otherDeduction?: number;
  netPay?: number;
  status?: string;
  paymentMethod?: string;
  expenseId?: unknown;
  paidAt?: Date;
  periodTo?: Date;
};

function payrollGross(payslip: PayslipLike) {
  const components = {
    basicSalary: Number(payslip.basicSalary || 0),
    houseRent: Number(payslip.houseRent || 0),
    medical: Number(payslip.medical || 0),
    conveyance: Number(payslip.conveyance || 0),
    overtime: Number(payslip.overtime || 0),
    bonus: Number(payslip.bonus || 0),
    incentive: Number(payslip.incentive || 0),
    campaign: Number(payslip.campaign || 0),
    yearlyCollection: Number(payslip.yearlyCollection || 0),
    otherAllowance: Number(payslip.otherAllowance || 0),
    advanceDeduction: Number(payslip.advanceDeduction || 0),
    tax: Number(payslip.tax || 0),
    otherDeduction: Number(payslip.otherDeduction || 0),
  };
  const allowances = roundMoney(sumAllowances(components));
  const deductions = roundMoney(sumDeductions(components));
  const gross = roundMoney(Number(payslip.basicSalary || 0) + allowances);
  return { allowances, deductions, gross };
}

function resolveMethodAccount(
  method: TravelPaymentMethod,
  paymentAccounts: Partial<Record<TravelPaymentMethod, string>> | undefined,
  fallbackAccountId: string | undefined,
) {
  if (method === "cash") return undefined;
  const id = String(paymentAccounts?.[method] || fallbackAccountId || "").trim();
  if (!id) throw new Error("bank_account_required");
  return id;
}

/**
 * Read-only accounting adapter for paid payslips. HR/payroll documents are not modified.
 * Posts gross salary expense/payable and the payroll settlement (net pay plus deductions)
 * exactly once per payslip, using approved mappings and a chosen payment account.
 */
export async function postPayrollPayslips(input: PayrollPostingInput) {
  const approvalReference = String(input.approvalReference || "").trim();
  if (!approvalReference) throw new Error("approval_reference_required");
  const ids = Array.isArray(input.payslipIds) ? input.payslipIds.map(String).filter(Boolean) : [];
  const periodKey = String(input.periodKey || "").trim();
  if (ids.length === 0 && !periodKey) throw new Error("payslip_selection_required");

  const filter: Record<string, unknown> = { status: "paid" };
  if (ids.length) filter._id = { $in: ids };
  if (periodKey) filter.periodKey = periodKey;
  const payslips = (await Payslip.find(filter).sort({ periodKey: 1, employeeName: 1 }).lean()) as unknown as PayslipLike[];
  if (payslips.length === 0) throw new Error("no_paid_payslips_found");

  const existing = await TravelPayrollPosting.find({
    payslipId: { $in: payslips.map((p) => p._id) },
  })
    .select("payslipId status")
    .lean();
  const existingById = new Map(existing.map((row) => [String(row.payslipId), row]));
  const toPost = payslips.filter((p) => !existingById.has(String(p._id)));
  if (toPost.length === 0) {
    return { posted: [], skipped: existing.map((row) => ({ payslipId: String(row.payslipId), status: row.status })), deduplicated: true };
  }

  return runInTransaction(async (session) => {
    const posted: Record<string, unknown>[] = [];
    for (const payslip of toPost) {
      if (!payslip.expenseId) throw new Error(`payslip_expense_not_found:${String(payslip.slipNo || payslip._id)}`);
      const { allowances, deductions, gross } = payrollGross(payslip);
      const net = roundMoney(Number(payslip.netPay || 0));
      const advance = roundMoney(Number(payslip.advanceDeduction || 0));
      const tax = roundMoney(Number(payslip.tax || 0));
      const other = roundMoney(Number(payslip.otherDeduction || 0));
      if (gross <= 0) throw new Error(`payslip_zero_gross:${String(payslip.slipNo || payslip._id)}`);
      if (Math.abs(roundMoney(net + deductions) - gross) > 0.01) {
        throw new Error(`payslip_totals_mismatch:${String(payslip.slipNo || payslip._id)}`);
      }
      if (Math.abs(roundMoney(allowances) - roundMoney(Number((payslip as unknown as { allowances?: number }).allowances ?? allowances))) > 0.01 && (payslip as unknown as { allowances?: number }).allowances !== undefined) {
        // Stored aggregate is display-only; components are the source of truth.
      }
      const method = normalizeTravelPaymentMethod(payslip.paymentMethod || input.method || "cash");
      const accountId = resolveMethodAccount(method, input.paymentAccounts, input.bankAccountId);
      const wallet = await resolvePaymentAccount({ method, bankAccountId: accountId, session });
      const paymentDate = payslip.paidAt ? new Date(payslip.paidAt) : payslip.periodTo ? new Date(payslip.periodTo) : new Date();
      const accrualDate = payslip.periodTo ? new Date(payslip.periodTo) : paymentDate;
      const slipNo = String(payslip.slipNo || "");

      const meta = {
        payslipId: String(payslip._id),
        slipNo,
        employeeId: String(payslip.employeeId || ""),
        employeeName: String(payslip.employeeName || ""),
        periodKey: String(payslip.periodKey || ""),
        periodLabel: String(payslip.periodLabel || ""),
        basicSalary: roundMoney(Number(payslip.basicSalary || 0)),
        allowances,
        deductions,
        advanceDeduction: advance,
        tax,
        otherDeduction: other,
        grossPay: gross,
        netPay: net,
        method,
        walletAccountId: String(wallet._id),
        approvalReference,
        sourceExpenseId: String(payslip.expenseId),
      };

      await postTravelJournal({
        postingKey: `payroll:${String(payslip._id)}:accrual`,
        action: "payroll_accrual",
        sourceType: "Payslip",
        sourceId: String(payslip._id),
        sourceNo: slipNo,
        entryDate: accrualDate,
        memo: `Salary accrual for ${payslip.employeeName || payslip.employeeId || "employee"} (${slipNo})`,
        lines: [
          { role: "salaryExpense", debit: gross, memo: `Gross salary ${slipNo}` },
          { role: "salaryPayable", credit: gross, memo: `Salary payable ${slipNo}` },
        ],
        meta,
        actorId: input.actorId,
        actorName: input.actorName,
        session,
        optional: false,
      });

      await postTravelJournal({
        postingKey: `payroll:${String(payslip._id)}:payment`,
        action: "payroll_payment",
        sourceType: "Payslip",
        sourceId: String(payslip._id),
        sourceNo: slipNo,
        entryDate: paymentDate,
        memo: `Salary payment for ${payslip.employeeName || payslip.employeeId || "employee"} (${slipNo})`,
        lines: [
          { role: "salaryPayable", debit: gross, memo: `Settle salary payable ${slipNo}` },
          { walletId: String(wallet._id), credit: net, memo: `Net salary paid ${slipNo}` },
          ...(advance > 0 ? [{ role: "employeeAdvances" as const, credit: advance, memo: `Employee advance recovery ${slipNo}` }] : []),
          ...(tax > 0 ? [{ role: "taxPayable" as const, credit: tax, memo: `Payroll tax withheld ${slipNo}` }] : []),
          ...(other > 0 ? [{ role: "otherDeductionsPayable" as const, credit: other, memo: `Other payroll deductions ${slipNo}` }] : []),
        ],
        meta,
        actorId: input.actorId,
        actorName: input.actorName,
        session,
        optional: false,
      });

      if (net > 0) {
        await postAccountMovement({
          account: wallet,
          direction: "out",
          amount: net,
          sourceType: "travel_payroll_payment",
          sourceId: payslip._id,
          sourceNo: slipNo,
          referenceType: "payroll",
          referenceId: payslip._id,
          referenceNo: slipNo,
          transactionRef: approvalReference,
          entryDate: paymentDate,
          note: `Salary payment ${slipNo}`,
          actorId: input.actorId,
          actorName: input.actorName,
          session,
        });
      }

      const [posting] = await TravelPayrollPosting.create(
        [{
          payslipId: payslip._id,
          slipNo,
          employeeId: payslip.employeeId,
          employeeName: payslip.employeeName || "",
          periodKey: payslip.periodKey || "",
          periodLabel: payslip.periodLabel || "",
          grossPay: gross,
          basicSalary: roundMoney(Number(payslip.basicSalary || 0)),
          allowances,
          deductions,
          advanceDeduction: advance,
          tax,
          otherDeduction: other,
          netPay: net,
          method,
          walletAccountId: wallet._id,
          paymentDate,
          postingDate: new Date(),
          status: "posted",
          sourceExpenseId: payslip.expenseId,
          accrualJournalKey: `payroll:${String(payslip._id)}:accrual`,
          paymentJournalKey: `payroll:${String(payslip._id)}:payment`,
          approvalReference,
          createdBy: input.actorId,
        }],
        session ? { session } : undefined,
      );
      posted.push(posting.toObject());
    }
    return {
      posted,
      skipped: existing.map((row) => ({ payslipId: String(row.payslipId), status: row.status })),
      deduplicated: false,
    };
  });
}

/**
 * Read-only accounting adapter for approved office/trip expense records.
 * Generic Expense records linked to a paid payslip are skipped to avoid double-counting payroll.
 */
export async function postOfficeExpenses(input: OfficeExpensePostingInput) {
  const approvalReference = String(input.approvalReference || "").trim();
  if (!approvalReference) throw new Error("approval_reference_required");
  const ids = Array.isArray(input.sourceIds) ? input.sourceIds.map(String).filter(Boolean) : [];
  if (ids.length === 0 && !input.fromDate && !input.toDate) throw new Error("expense_selection_or_date_range_required");
  const modelMode = input.sourceModel || "both";
  const from = input.fromDate ? new Date(input.fromDate) : null;
  const to = input.toDate ? new Date(`${input.toDate}T23:59:59.999Z`) : null;
  const dateRange: Record<string, Date> = {};
  if (from) dateRange.$gte = from;
  if (to) dateRange.$lte = to;

  const expenseFilter: Record<string, unknown> = {};
  if (ids.length) expenseFilter._id = { $in: ids };
  if (from || to) expenseFilter.expenseDate = dateRange;
  const genericExpenses = modelMode === "TravelExpense" ? [] : await Expense.find(expenseFilter).sort({ expenseDate: 1 }).lean();

  const travelFilter: Record<string, unknown> = { isVoided: false };
  if (ids.length) travelFilter._id = { $in: ids };
  if (from || to) travelFilter.expenseDate = dateRange;
  const travelExpenses = modelMode === "Expense" ? [] : await TravelExpense.find(travelFilter).sort({ expenseDate: 1 }).lean();

  const payslipExpenseIds = new Set<string>();
  if (genericExpenses.length) {
    const linked = await Payslip.find({ expenseId: { $in: genericExpenses.map((row) => row._id) } })
      .select("expenseId")
      .lean();
    for (const row of linked) if (row.expenseId) payslipExpenseIds.add(String(row.expenseId));
  }
  const expenseRows = genericExpenses.filter((row) => !payslipExpenseIds.has(String(row._id)));
  const skippedPayrollLinked = genericExpenses.length - expenseRows.length;

  const existingOr: Record<string, unknown>[] = [
    ...(expenseRows.length ? [{ sourceModel: "Expense", sourceId: { $in: expenseRows.map((row) => row._id) } }] : []),
    ...(travelExpenses.length ? [{ sourceModel: "TravelExpense", sourceId: { $in: travelExpenses.map((row) => row._id) } }] : []),
  ];
  const existing = existingOr.length
    ? await TravelExpensePosting.find({ $or: existingOr })
        .select("sourceModel sourceId status")
        .lean()
    : [];
  const existingKeys = new Set(existing.map((row) => `${String(row.sourceModel)}:${String(row.sourceId)}`));

  const candidates: Array<{
    sourceModel: "Expense" | "TravelExpense";
    sourceId: unknown;
    sourceNo: string;
    category: string;
    title: string;
    amount: number;
    costClass: "operating" | "trip_direct";
    method: TravelPaymentMethod;
    paymentDate: Date;
  }> = [];
  for (const row of expenseRows) {
    const amount = roundMoney(Number(row.amount || 0));
    if (amount <= 0) continue;
    const key = `Expense:${String(row._id)}`;
    if (existingKeys.has(key)) continue;
    candidates.push({
      sourceModel: "Expense",
      sourceId: row._id,
      sourceNo: String(row._id),
      category: String(row.category || "Office Expense"),
      title: String(row.title || "Office Expense"),
      amount,
      costClass: row.costClass === "trip_direct" ? "trip_direct" : "operating",
      method: normalizeTravelPaymentMethod(row.paymentMethod || input.method || "cash"),
      paymentDate: row.expenseDate ? new Date(row.expenseDate) : new Date(),
    });
  }
  for (const row of travelExpenses) {
    const amount = roundMoney(Number(row.amount || 0));
    if (amount <= 0) continue;
    const key = `TravelExpense:${String(row._id)}`;
    if (existingKeys.has(key)) continue;
    candidates.push({
      sourceModel: "TravelExpense",
      sourceId: row._id,
      sourceNo: String(row.expenseNo || row._id),
      category: String(row.category || "Travel Expense"),
      title: String(row.title || "Travel Expense"),
      amount,
      costClass: row.costClass === "trip_direct" ? "trip_direct" : "operating",
      method: normalizeTravelPaymentMethod(row.method || input.method || "cash"),
      paymentDate: row.expenseDate ? new Date(row.expenseDate) : new Date(),
    });
  }
  if (candidates.length === 0) {
    return { posted: [], skipped: [...existing, ...(skippedPayrollLinked ? [{ payrollLinked: skippedPayrollLinked }] : [])], deduplicated: true, skippedPayrollLinked };
  }

  return runInTransaction(async (session) => {
    const posted: Record<string, unknown>[] = [];
    for (const candidate of candidates) {
      const accountId = resolveMethodAccount(candidate.method, input.paymentAccounts, input.bankAccountId);
      const wallet = await resolvePaymentAccount({ method: candidate.method, bankAccountId: accountId, session });
      const role = candidate.costClass === "trip_direct" ? "directCost" : "officeExpense";
      const postingKey = `office_expense:${candidate.sourceModel}:${String(candidate.sourceId)}:payment`;
      const meta = {
        sourceModel: candidate.sourceModel,
        sourceId: String(candidate.sourceId),
        sourceNo: candidate.sourceNo,
        category: candidate.category,
        title: candidate.title,
        costClass: candidate.costClass,
        ledgerRole: role,
        amount: candidate.amount,
        method: candidate.method,
        walletAccountId: String(wallet._id),
        approvalReference,
      };
      await postTravelJournal({
        postingKey,
        action: "office_expense",
        sourceType: candidate.sourceModel,
        sourceId: String(candidate.sourceId),
        sourceNo: candidate.sourceNo,
        entryDate: candidate.paymentDate,
        memo: `${candidate.costClass === "trip_direct" ? "Direct" : "Office"} expense: ${candidate.title}`,
        lines: [
          { role, debit: candidate.amount, memo: `${candidate.category} ${candidate.sourceNo}` },
          { walletId: String(wallet._id), credit: candidate.amount, memo: `Payment ${candidate.sourceNo}` },
        ],
        meta,
        actorId: input.actorId,
        actorName: input.actorName,
        session,
        optional: false,
      });
      await postAccountMovement({
        account: wallet,
        direction: "out",
        amount: candidate.amount,
        sourceType: "travel_office_expense",
        sourceId: candidate.sourceId,
        sourceNo: candidate.sourceNo,
        referenceType: "expense",
        referenceId: candidate.sourceId,
        referenceNo: candidate.sourceNo,
        transactionRef: approvalReference,
        entryDate: candidate.paymentDate,
        note: `${candidate.category}: ${candidate.title}`,
        actorId: input.actorId,
        actorName: input.actorName,
        session,
      });
      const [posting] = await TravelExpensePosting.create(
        [{
          sourceModel: candidate.sourceModel,
          sourceId: candidate.sourceId,
          sourceNo: candidate.sourceNo,
          category: candidate.category,
          title: candidate.title,
          amount: candidate.amount,
          costClass: candidate.costClass,
          ledgerRole: role,
          method: candidate.method,
          walletAccountId: wallet._id,
          paymentDate: candidate.paymentDate,
          postingDate: new Date(),
          status: "posted",
          journalKey: postingKey,
          approvalReference,
          createdBy: input.actorId,
        }],
        session ? { session } : undefined,
      );
      posted.push(posting.toObject());
    }
    return {
      posted,
      skipped: existing,
      deduplicated: false,
      skippedPayrollLinked,
    };
  });
}

export function isObjectId(value: unknown) {
  return mongoose.isValidObjectId(value);
}
