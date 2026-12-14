/** Statuses, service types and labels shared by flight APIs and UI. */

export const FLIGHT_STATUSES = [
  { value: "draft", label: "Draft" },
  { value: "scheduled", label: "Scheduled" },
  { value: "confirmed", label: "Confirmed" },
  { value: "delayed", label: "Delayed" },
  { value: "departed", label: "Departed" },
  { value: "arrived", label: "Arrived" },
  { value: "cancelled", label: "Cancelled" },
] as const;

export type FlightStatus = (typeof FLIGHT_STATUSES)[number]["value"];
export const FLIGHT_STATUS_VALUES: string[] = FLIGHT_STATUSES.map((s) => s.value);

export function flightStatusLabel(value: unknown): string {
  const key = String(value || "");
  return FLIGHT_STATUSES.find((s) => s.value === key)?.label || key.replace(/_/g, " ");
}

export const FLIGHT_STATUS_STYLES: Record<string, { bg: string; ink: string; border: string }> = {
  draft: { bg: "#F1F5F9", ink: "#475569", border: "#CBD5E1" },
  scheduled: { bg: "#EFF6FF", ink: "#1D4ED8", border: "#BFDBFE" },
  confirmed: { bg: "#ECFDF5", ink: "#047857", border: "#A7F3D0" },
  delayed: { bg: "#FFFBEB", ink: "#B45309", border: "#FDE68A" },
  departed: { bg: "#F5F3FF", ink: "#6D28D9", border: "#DDD6FE" },
  arrived: { bg: "#F0FDFA", ink: "#0F766E", border: "#99F6E4" },
  cancelled: { bg: "#FEF2F2", ink: "#BE123C", border: "#FECACA" },
};

export const FLIGHT_SERVICE_TYPES = [
  { value: "hajj", label: "Hajj" },
  { value: "umrah", label: "Umrah" },
  { value: "air_ticket", label: "Air Ticket" },
  { value: "other", label: "Other" },
] as const;
export type FlightServiceType = (typeof FLIGHT_SERVICE_TYPES)[number]["value"];
export const FLIGHT_SERVICE_TYPE_VALUES: string[] = FLIGHT_SERVICE_TYPES.map((s) => s.value);

export function flightServiceLabel(value: unknown): string {
  const key = String(value || "");
  return FLIGHT_SERVICE_TYPES.find((s) => s.value === key)?.label || key;
}

export const SEGMENT_TYPES = [
  { value: "outbound", label: "Departure" },
  { value: "return", label: "Return" },
] as const;
export type SegmentType = (typeof SEGMENT_TYPES)[number]["value"];

export const JOURNEY_TYPES = [
  { value: "one_way", label: "One Way" },
  { value: "round_trip", label: "Round Trip" },
] as const;

export const BUSINESS_TIMEZONE = "Asia/Dhaka";
