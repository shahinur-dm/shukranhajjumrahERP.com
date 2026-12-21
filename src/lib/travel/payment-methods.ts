export const TRAVEL_PAYMENT_METHODS = ["cash", "bank", "bkash", "nagad", "rocket"] as const;

export type TravelPaymentMethod = (typeof TRAVEL_PAYMENT_METHODS)[number];

export const MOBILE_PAYMENT_METHODS = ["bkash", "nagad", "rocket"] as const;

export type MobilePaymentMethod = (typeof MOBILE_PAYMENT_METHODS)[number];

export const TRAVEL_PAYMENT_METHOD_LABELS: Record<TravelPaymentMethod, string> = {
  cash: "Cash",
  bank: "Bank",
  bkash: "bKash",
  nagad: "Nagad",
  rocket: "Rocket",
};

export function normalizeTravelPaymentMethod(value: unknown): TravelPaymentMethod {
  const raw = String(value || "").trim().toLowerCase();
  return (TRAVEL_PAYMENT_METHODS as readonly string[]).includes(raw) ? (raw as TravelPaymentMethod) : "cash";
}

export function isMobilePaymentMethod(value: unknown): value is MobilePaymentMethod {
  return (MOBILE_PAYMENT_METHODS as readonly string[]).includes(String(value || ""));
}
