import { roundMoney, sumMoney } from "./money.ts";

export type CommissionType = "percentage" | "fixed";
export type CommissionBasis = "net_selling" | "gross_selling" | "service_line";

export type CommissionRuleInput = {
  commissionType: CommissionType;
  commissionValue: number;
  calculationBasis?: CommissionBasis;
};

export const COMMISSION_SERVICES = [
  "hajj",
  "umrah",
  "air_ticket",
  "medical",
  "ttc",
  "finger",
  "clearance",
  "visa",
  "visit_visa",
  "hotel",
  "transport",
  "other",
] as const;

export const PACKAGE_COST_KEYS = [
  "air_ticket",
  "visa",
  "medical",
  "ttc",
  "finger",
  "clearance",
  "hotel",
  "transportation",
  "food",
  "government",
  "vendor_fee",
  "other",
] as const;

export type PackageCostComponent = {
  key: string;
  label: string;
  amount: number;
  basis: "per_passenger" | "group" | "quantity" | "room_night";
  quantity?: number;
};

export function netSalesAmount(gross: number, discount: number, creditNotes = 0): number {
  return Math.max(0, roundMoney(roundMoney(gross) - roundMoney(discount) - roundMoney(creditNotes)));
}

export function commissionBasisAmount(input: {
  basis: CommissionBasis;
  grossSelling: number;
  discount: number;
  tax?: number;
  serviceLineAmount?: number;
}): number {
  if (input.basis === "gross_selling") return Math.max(0, roundMoney(input.grossSelling));
  if (input.basis === "service_line") return Math.max(0, roundMoney(input.serviceLineAmount ?? input.grossSelling));
  return netSalesAmount(input.grossSelling, input.discount);
}

export function calculateCommission(rule: CommissionRuleInput, basisAmount: number): number {
  const basis = Math.max(0, roundMoney(basisAmount));
  if (rule.commissionType === "fixed") return Math.max(0, roundMoney(rule.commissionValue));
  const pct = Number(rule.commissionValue);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    throw new Error("invalid_commission_percentage");
  }
  return roundMoney((basis * pct) / 100);
}

export function packageContribution(input: {
  eligibleRevenue: number;
  directCosts: number;
  commission: number;
  costsComplete: boolean;
}) {
  const revenue = roundMoney(input.eligibleRevenue);
  const costs = roundMoney(input.directCosts);
  const commission = roundMoney(input.commission);
  const beforeCommission = roundMoney(revenue - costs);
  const afterCommission = roundMoney(beforeCommission - commission);
  return {
    grossContributionBeforeCommission: beforeCommission,
    contributionAfterCommission: afterCommission,
    profitRecognized: input.costsComplete,
    marginPercent: revenue > 0 ? roundMoney((afterCommission / revenue) * 100) : 0,
  };
}

export function operatingProfit(input: {
  contributionAfterCommission: number;
  otherOperatingIncome?: number;
  operatingExpenses: number;
}) {
  return roundMoney(
    roundMoney(input.contributionAfterCommission) +
      roundMoney(input.otherOperatingIncome || 0) -
      roundMoney(input.operatingExpenses),
  );
}

export function vendorBillPosition(billAmount: number, paidAmount: number) {
  const totalCost = roundMoney(billAmount);
  const paid = Math.max(0, Math.min(totalCost, roundMoney(paidAmount)));
  return {
    totalVendorCost: totalCost,
    amountPaid: paid,
    vendorPayable: roundMoney(totalCost - paid),
  };
}

export function commissionPayoutPosition(accrued: number, paid: number) {
  const expense = roundMoney(accrued);
  const payout = Math.max(0, Math.min(expense, roundMoney(paid)));
  return {
    commissionExpense: expense,
    commissionPaid: payout,
    commissionPayable: roundMoney(expense - payout),
  };
}

/** Equal allocation whose paisa remainder is assigned so the parts always sum to the source. */
export function allocateEqually(total: number, count: number): number[] {
  if (count <= 0) return [];
  const cents = Math.round(roundMoney(total) * 100);
  const base = Math.floor(cents / count);
  let remainder = cents - base * count;
  return Array.from({ length: count }, () => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return (base + extra) / 100;
  });
}

export function vendorCostTotal(input: {
  baseCost: number;
  additionalFee: number;
  feeIncludedInCost: boolean;
}) {
  const base = roundMoney(input.baseCost);
  const fee = roundMoney(input.additionalFee);
  return {
    baseVendorCost: base,
    additionalVendorFee: fee,
    feeAlreadyIncluded: Boolean(input.feeIncludedInCost),
    totalVendorBill: input.feeIncludedInCost ? base : roundMoney(base + fee),
  };
}

export function estimatedPackageCostPerPassenger(components: PackageCostComponent[], passengerCount: number) {
  const pax = Math.max(1, passengerCount);
  let total = 0;
  for (const component of components) {
    const amount = roundMoney(component.amount);
    const qty = Math.max(0, Number(component.quantity || 1));
    if (component.basis === "group") total += amount / pax;
    else if (component.basis === "quantity" || component.basis === "room_night") total += amount * qty;
    else total += amount;
  }
  return roundMoney(total);
}

export function sanitizeCostComponents(raw: unknown): PackageCostComponent[] {
  if (!Array.isArray(raw)) return [];
  const out: PackageCostComponent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const key = String(row.key || "").trim().slice(0, 40);
    const amount = roundMoney(row.amount);
    if (!key || amount < 0) continue;
    const basis = ["per_passenger", "group", "quantity", "room_night"].includes(String(row.basis))
      ? (String(row.basis) as PackageCostComponent["basis"])
      : "per_passenger";
    out.push({
      key,
      label: String(row.label || key).trim().slice(0, 80),
      amount,
      basis,
      quantity: row.quantity === undefined ? 1 : Math.max(0, Number(row.quantity) || 0),
    });
    if (out.length >= 30) break;
  }
  return out;
}

export function splitPaymentOutstanding(netInvoice: number, payments: number[]) {
  const paid = sumMoney(payments);
  const net = roundMoney(netInvoice);
  return {
    totalPaid: paid,
    outstanding: Math.max(0, roundMoney(net - paid)),
  };
}
