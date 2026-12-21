import type { ClientSession } from "mongoose";
import { TravelAccountingPeriod } from "@/models/travel";

/** Bangladesh business period key (Asia/Dhaka has no DST). */
export function dhakaPeriodKey(date: Date | string = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(value);
  const year = parts.find((part) => part.type === "year")?.value || "";
  const month = parts.find((part) => part.type === "month")?.value || "";
  return `${year}-${month}`;
}

export async function assertAccountingPeriodOpen(date: Date | string = new Date(), session?: ClientSession) {
  const value = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(value.getTime())) throw new Error("invalid_posting_date");
  const periodKey = dhakaPeriodKey(value);
  const period = await TravelAccountingPeriod.findOne({ periodKey })
    .session(session || null)
    .lean() as { status?: string } | null;
  if (period?.status === "locked") throw new Error(`accounting_period_locked:${periodKey}`);
  return periodKey;
}
