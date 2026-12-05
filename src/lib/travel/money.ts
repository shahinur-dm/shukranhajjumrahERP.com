/**
 * Decimal-safe monetary utilities for Travel Agency ERP calculations.
 */
export function roundMoney(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function sumMoney(values: unknown[]): number {
  let cents = 0;
  for (const v of values) {
    cents += Math.round((Number(v) || 0) * 100);
  }
  return cents / 100;
}

export function calcInvoiceAmounts(opts: {
  subtotal: number;
  discount?: number;
  tax?: number;
  paidAmount?: number;
}) {
  const subtotal = Math.max(0, roundMoney(opts.subtotal));
  const discount = Math.max(0, Math.min(subtotal, roundMoney(opts.discount || 0)));
  const tax = Math.max(0, roundMoney(opts.tax || 0));
  const totalAmount = Math.max(0, roundMoney(subtotal - discount + tax));
  const paidAmount = Math.max(0, Math.min(totalAmount, roundMoney(opts.paidAmount || 0)));
  const outstandingAmount = Math.max(0, roundMoney(totalAmount - paidAmount));
  const paymentStatus: "paid" | "partial" | "unpaid" =
    outstandingAmount <= 0 ? "paid" : paidAmount > 0 ? "partial" : "unpaid";

  return {
    subtotal,
    discount,
    tax,
    totalAmount,
    paidAmount,
    outstandingAmount,
    paymentStatus,
  };
}

export function calcBillStatus(totalCost: number, paidAmount: number): {
  totalCost: number;
  paidAmount: number;
  outstandingAmount: number;
  status: "paid" | "partial" | "unpaid";
} {
  const total = Math.max(0, roundMoney(totalCost));
  const paid = Math.max(0, Math.min(total, roundMoney(paidAmount)));
  const outstanding = Math.max(0, roundMoney(total - paid));
  const status: "paid" | "partial" | "unpaid" =
    outstanding <= 0 ? "paid" : paid > 0 ? "partial" : "unpaid";
  return { totalCost: total, paidAmount: paid, outstandingAmount: outstanding, status };
}

export function calculateAgeYears(dob: Date, refDate = new Date()): number {
  let age = refDate.getFullYear() - dob.getFullYear();
  const m = refDate.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && refDate.getDate() < dob.getDate())) {
    age--;
  }
  return Math.max(0, age);
}

export function resolveAgeCategory(
  dob: Date,
  settings?: { adultMinAge?: number; childMinAge?: number },
): "adult" | "child" | "infant" {
  const adultMin = Number(settings?.adultMinAge ?? 12);
  const childMin = Number(settings?.childMinAge ?? 2);
  const age = calculateAgeYears(dob);
  if (age >= adultMin) return "adult";
  if (age >= childMin) return "child";
  return "infant";
}

export function passportExpiryStatus(expiryDate: Date, now = new Date()): {
  status: "expired" | "expiring_soon" | "valid";
  daysRemaining: number;
} {
  const msPerDay = 86_400_000;
  const daysRemaining = Math.ceil((expiryDate.getTime() - now.getTime()) / msPerDay);
  if (daysRemaining <= 0) {
    return { status: "expired", daysRemaining };
  }
  const sixMonthsFromNow = new Date(now);
  sixMonthsFromNow.setMonth(sixMonthsFromNow.getMonth() + 6);
  if (expiryDate.getTime() <= sixMonthsFromNow.getTime()) {
    return { status: "expiring_soon", daysRemaining };
  }
  return { status: "valid", daysRemaining };
}
