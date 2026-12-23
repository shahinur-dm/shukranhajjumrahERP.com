export const AIR_TICKET_STATUS_VALUES = [
  "booked",
  "confirmed",
  "issued",
  "re_issued",
  "cancelled",
  "refunded",
] as const;

export type AirTicketStatus = (typeof AIR_TICKET_STATUS_VALUES)[number];

export const AIR_TICKET_STATUS_META: Record<
  AirTicketStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  booked: {
    label: "Booked",
    dotClass: "bg-amber-500",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  confirmed: {
    label: "Confirmed",
    dotClass: "bg-emerald-500",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  issued: {
    label: "Issued",
    dotClass: "bg-sky-600",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  re_issued: {
    label: "Re-issued",
    dotClass: "bg-indigo-600",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  cancelled: {
    label: "Cancelled",
    dotClass: "bg-rose-500",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  refunded: {
    label: "Refunded",
    dotClass: "bg-purple-600",
    badgeClass: "bg-purple-50 text-purple-700 border-purple-200",
  },
};

export const ACTIVE_TICKET_STATUSES: AirTicketStatus[] = [
  "booked",
  "confirmed",
  "issued",
  "re_issued",
];

export const ISSUED_TICKET_STATUSES: AirTicketStatus[] = [
  "issued",
  "re_issued",
];

export const AIR_TICKET_TRIP_TYPES = [
  { value: "one_way", label: "One Way" },
  { value: "round_trip", label: "Round Trip" },
  { value: "multi_city", label: "Multi-City" },
] as const;

export type AirTicketTripType = (typeof AIR_TICKET_TRIP_TYPES)[number]["value"];

export const AIR_TICKET_BILLING_MODES = [
  { value: "standalone", label: "Standalone Ticket Sale" },
  { value: "package_included", label: "Included in Umrah / Hajj Package" },
] as const;

export type AirTicketBillingMode = (typeof AIR_TICKET_BILLING_MODES)[number]["value"];

export const COMMON_AIRLINES = [
  "Saudia",
  "Biman Bangladesh Airlines",
  "Emirates",
  "Qatar Airways",
  "Gulf Air",
  "Flynas",
  "Air Arabia",
  "US-Bangla Airlines",
  "Oman Air",
  "Kuwait Airways",
  "SalamAir",
  "Jazeera Airways",
  "Turkish Airlines",
  "Malaysia Airlines",
  "IndiGo",
] as const;

export const COMMON_TRAVEL_CLASSES = [
  "Economy",
  "Economy (V)",
  "Economy (K)",
  "Economy (O)",
  "Economy (U)",
  "Economy (T)",
  "Economy Flex",
  "Economy Plus (W)",
  "Business",
  "First",
] as const;

export function buildRouteLabel(departureAirport: string, destinationAirport: string, customRoute?: string): string {
  const cleanCustom = String(customRoute || "").trim();
  const dep = String(departureAirport || "").trim().toUpperCase();
  const dst = String(destinationAirport || "").trim().toUpperCase();
  if (dep && dst) return `${dep} -> ${dst}`;
  return cleanCustom;
}
