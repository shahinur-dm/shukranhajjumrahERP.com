import { Expense, Payslip } from "@/models";
import { TravelExpense } from "@/models/travel";
import { roundMoney } from "@/lib/travel/money";
import { businessDateString } from "@/lib/travel/flights";

export type ManagementExpenseItem = {
  sourceType: "expense" | "travel_expense" | "payroll";
  sourceId: string;
  sourceRef: string;
  date: Date;
  dhakaDate: string;
  category: string;
  categoryGroup: string;
  title: string;
  amount: number;
  costClass: "operating" | "trip_direct";
  included: boolean;
  duplicateOf?: string;
  employeeName?: string;
  note?: string;
};

export type ManagementExpenseSummary = {
  operatingExpenses: number;
  tripDirectExpenses: number;
  payrollExpenses: number;
  nonPayrollOperatingExpenses: number;
  byCategory: Record<string, number>;
  duplicateSuppressedCount: number;
  duplicateSuppressedAmount: number;
  items: ManagementExpenseItem[];
};

function normalizedKey(item: { category: string; title: string; amount: number; dhakaDate: string }) {
  return [
    String(item.category || "").trim().toLowerCase(),
    String(item.title || "").trim().toLowerCase(),
    roundMoney(item.amount),
    item.dhakaDate,
  ].join("|");
}

/** Operating expense groups required by the client, with uncategorised items under Others. */
export function expenseCategoryGroup(category: string, title = "", note = ""): string {
  const text = `${category || ""} ${title || ""} ${note || ""}`.toLowerCase();
  if (/\b(office rent|rent)\b/.test(text)) return "Office Rent";
  if (/\b(electricity|desco|dpdc|electric bill)\b/.test(text)) return "Electricity Bill";
  if (/\bservice charge\b/.test(text)) return "Service Charge";
  if (/\b(staff salary|salary|wages|payroll)\b/.test(text)) return "Staff Salary";
  if (/\b(staff bonus|bonus)\b/.test(text)) return "Staff Bonus";
  if (/\b(daily expense|tea|coffee|snack|refresh)\b/.test(text)) return "Daily Expense";
  if (/\b(transport|transportation|vehicle|fuel|trip fare)\b/.test(text)) return "Transportation";
  return "Others";
}

function legacyTripCategory(category: string, title = "", note = "") {
  const text = `${category || ""} ${title || ""} ${note || ""}`.toLowerCase();
  return /\b(trip|tour|pilgrim)\b/.test(text) && /\b(transport|transportation|fare|vehicle)\b/.test(text);
}

/**
 * Collect overhead from the office-expense source and the travel-expense source,
 * plus paid payroll. Exact cross-source duplicates are suppressed (the legacy
 * SHUKRAN demo data exists in both Expense and TravelExpense), and every
 * payslip-linked Expense is excluded so payroll is counted once.
 */
export async function getManagementExpenseSummary(input: {
  start: Date;
  endExclusive: Date;
}): Promise<ManagementExpenseSummary> {
  const [genericExpenses, travelExpenses, paidSlips, linkedSlipExpenses] = await Promise.all([
    Expense.find({ expenseDate: { $gte: input.start, $lt: input.endExclusive } })
      .select("category title amount note expenseDate paymentMethod createdBy")
      .lean(),
    TravelExpense.find({
      isVoided: { $ne: true },
      expenseDate: { $gte: input.start, $lt: input.endExclusive },
    })
      .select("expenseNo category title amount note expenseDate method")
      .lean(),
    Payslip.find({ status: "paid" })
      .select("slipNo employeeName netPay bonus paidAt periodFrom periodTo periodKey periodLabel expenseId createdAt")
      .lean(),
    Payslip.find({ expenseId: { $ne: null } }).select("expenseId").lean(),
  ]);

  const allExpenseIds = new Set(linkedSlipExpenses.map((p) => String(p.expenseId || "")).filter(Boolean));
  const genericItems: ManagementExpenseItem[] = [];
  const genericKeys = new Map<string, string>();
  for (const e of genericExpenses) {
    if (allExpenseIds.has(String(e._id))) continue; // linked to a payslip; payroll source counts it once
    const date = new Date(e.expenseDate || e.createdAt || input.start);
    const dhakaDate = businessDateString(date);
    const costClass: ManagementExpenseItem["costClass"] =
      String((e as { costClass?: string }).costClass || "") === "trip_direct" || legacyTripCategory(String(e.category || ""), String(e.title || ""), String(e.note || ""))
        ? "trip_direct"
        : "operating";
    const item: ManagementExpenseItem = {
      sourceType: "expense",
      sourceId: String(e._id),
      sourceRef: "",
      date,
      dhakaDate,
      category: String(e.category || "Expense"),
      categoryGroup: expenseCategoryGroup(String(e.category || ""), String(e.title || ""), String(e.note || "")),
      title: String(e.title || ""),
      amount: roundMoney(e.amount),
      costClass,
      included: true,
      note: String(e.note || ""),
    };
    genericItems.push(item);
    genericKeys.set(normalizedKey(item), item.sourceId);
  }

  const travelItems: ManagementExpenseItem[] = [];
  let duplicateSuppressedCount = 0;
  let duplicateSuppressedAmount = 0;
  for (const e of travelExpenses) {
    const date = new Date(e.expenseDate || e.createdAt || input.start);
    const dhakaDate = businessDateString(date);
    const costClass: ManagementExpenseItem["costClass"] =
      String((e as { costClass?: string }).costClass || "") === "trip_direct" || legacyTripCategory(String(e.category || ""), String(e.title || ""), String(e.note || ""))
        ? "trip_direct"
        : "operating";
    const item: ManagementExpenseItem = {
      sourceType: "travel_expense",
      sourceId: String(e._id),
      sourceRef: String(e.expenseNo || ""),
      date,
      dhakaDate,
      category: String(e.category || "Expense"),
      categoryGroup: expenseCategoryGroup(String(e.category || ""), String(e.title || ""), String(e.note || "")),
      title: String(e.title || ""),
      amount: roundMoney(e.amount),
      costClass,
      included: true,
      note: String(e.note || ""),
    };
    const duplicateOf = genericKeys.get(normalizedKey(item));
    if (duplicateOf) {
      item.included = false;
      item.duplicateOf = duplicateOf;
      duplicateSuppressedCount += 1;
      duplicateSuppressedAmount = roundMoney(duplicateSuppressedAmount + item.amount);
    }
    travelItems.push(item);
  }

  // Paid payroll is sourced from payslips (including legacy payslips that never had an Expense mirror).
  const payrollItems: ManagementExpenseItem[] = [];
  for (const slip of paidSlips) {
    const date = new Date(slip.paidAt || slip.periodTo || slip.periodFrom || slip.createdAt || input.start);
    if (date.getTime() < input.start.getTime() || date.getTime() >= input.endExclusive.getTime()) continue;
    const dhakaDate = businessDateString(date);
    const net = roundMoney(slip.netPay || 0);
    const bonus = roundMoney(Math.min(net, Number((slip as { bonus?: number }).bonus || 0)));
    const salary = roundMoney(net - bonus);
    if (salary > 0) {
      payrollItems.push({
        sourceType: "payroll",
        sourceId: String(slip._id),
        sourceRef: String(slip.slipNo || ""),
        date,
        dhakaDate,
        category: "Staff Salary",
        categoryGroup: "Staff Salary",
        title: `${slip.employeeName || "Employee"} — ${slip.periodLabel || slip.periodKey || ""}`.trim(),
        amount: salary,
        costClass: "operating",
        included: true,
        employeeName: slip.employeeName || "",
      });
    }
    if (bonus > 0) {
      payrollItems.push({
        sourceType: "payroll",
        sourceId: String(slip._id),
        sourceRef: String(slip.slipNo || ""),
        date,
        dhakaDate,
        category: "Staff Bonus",
        categoryGroup: "Staff Bonus",
        title: `${slip.employeeName || "Employee"} — ${slip.periodLabel || slip.periodKey || ""} (bonus)`.trim(),
        amount: bonus,
        costClass: "operating",
        included: true,
        employeeName: slip.employeeName || "",
      });
    }
  }

  const items = [...genericItems, ...travelItems, ...payrollItems].sort((a, b) => b.date.getTime() - a.date.getTime());
  const included = items.filter((i) => i.included);
  const byCategory: Record<string, number> = {};
  for (const item of included) {
    byCategory[item.categoryGroup] = roundMoney((byCategory[item.categoryGroup] || 0) + item.amount);
  }
  const operatingExpenses = roundMoney(included.filter((i) => i.costClass === "operating").reduce((s, i) => s + i.amount, 0));
  const tripDirectExpenses = roundMoney(included.filter((i) => i.costClass === "trip_direct").reduce((s, i) => s + i.amount, 0));
  const payrollExpenses = roundMoney(included.filter((i) => i.sourceType === "payroll").reduce((s, i) => s + i.amount, 0));

  return {
    operatingExpenses,
    tripDirectExpenses,
    payrollExpenses,
    nonPayrollOperatingExpenses: roundMoney(operatingExpenses - payrollExpenses),
    byCategory,
    duplicateSuppressedCount,
    duplicateSuppressedAmount,
    items,
  };
}
