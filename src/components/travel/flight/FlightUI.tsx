"use client";

import {
  FLIGHT_STATUS_STYLES,
  flightServiceLabel,
  flightStatusLabel,
} from "@/lib/travel/flight-constants";

export function moneyTk(value: unknown): string {
  const n = Number(value) || 0;
  return `৳${n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function fmtDateTime(value: unknown): string {
  if (!value) return "—";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

export function fmtLocalSchedule(local: unknown, timezone?: string): string {
  const raw = String(local || "");
  if (!raw) return "—";
  const [datePart, timePart] = raw.split("T");
  const nice = datePart
    ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(
        new Date(`${datePart}T00:00:00Z`),
      )
    : datePart;
  return `${nice}${timePart ? ` · ${timePart}` : ""}${timezone ? ` (${timezone})` : ""}`;
}

export function FlightStatusBadge({ status }: { status: string }) {
  const style = FLIGHT_STATUS_STYLES[status] || FLIGHT_STATUS_STYLES.draft;
  return (
    <span
      className="inline-flex items-center rounded-full border px-2 py-0.5 text-[0.68rem] font-extrabold uppercase tracking-wide"
      style={{ backgroundColor: style.bg, color: style.ink, borderColor: style.border }}
    >
      {flightStatusLabel(status)}
    </span>
  );
}

export function PaymentBadge({ status }: { status: string }) {
  const map: Record<string, { bg: string; ink: string; border: string; label: string }> = {
    paid: { bg: "#ECFDF5", ink: "#047857", border: "#A7F3D0", label: "Paid" },
    partial: { bg: "#FFFBEB", ink: "#B45309", border: "#FDE68A", label: "Partial" },
    unpaid: { bg: "#FEF2F2", ink: "#BE123C", border: "#FECACA", label: "Unpaid" },
    none: { bg: "#F1F5F9", ink: "#475569", border: "#CBD5E1", label: "No Invoice" },
  };
  const s = map[status] || map.none;
  return (
    <span
      className="inline-flex items-center rounded-full border px-2 py-0.5 text-[0.68rem] font-extrabold uppercase tracking-wide"
      style={{ backgroundColor: s.bg, color: s.ink, borderColor: s.border }}
    >
      {s.label}
    </span>
  );
}

export function RouteChip({ from, to }: { from?: string | null; to?: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-1 font-mono text-sm font-extrabold text-[#0F172A]">
      <span className="text-[#0284C7]">{from || "???"}</span>
      <span className="text-[#94A3B8]">—</span>
      <span className="text-[#0F766E]">{to || "???"}</span>
    </span>
  );
}

export function SegmentBadge({ segmentType }: { segmentType: string }) {
  const isReturn = segmentType === "return";
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[0.65rem] font-extrabold uppercase ${
        isReturn
          ? "border-[#E9D5FF] bg-[#FAF5FF] text-[#6D28D9]"
          : "border-[#BAE6FD] bg-[#F0F9FF] text-[#0284C7]"
      }`}
    >
      {isReturn ? "Return" : "Departure"}
    </span>
  );
}

export function ServiceBadge({ serviceType }: { serviceType: string }) {
  const styles: Record<string, string> = {
    hajj: "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]",
    umrah: "border-[#C7D2FE] bg-[#EEF2FF] text-[#4338CA]",
    air_ticket: "border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]",
    other: "border-[#CBD5E1] bg-[#F1F5F9] text-[#475569]",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[0.65rem] font-extrabold uppercase ${
        styles[serviceType] || styles.other
      }`}
    >
      {flightServiceLabel(serviceType)}
    </span>
  );
}

export type FlightRow = {
  _id: string;
  flightReference: string;
  journeyId?: string;
  journeyType?: string;
  segmentType: string;
  airlineName?: string;
  flightNumber?: string;
  departureCountry?: string;
  departureAirport?: string;
  arrivalCountry?: string;
  arrivalAirport?: string;
  departureLocal?: string;
  arrivalLocal?: string;
  departureTimezone?: string;
  arrivalTimezone?: string;
  departureAt?: string;
  arrivalAt?: string;
  serviceType?: string;
  ticketVendorId?: { _id: string; name: string } | string | null;
  airlineVendorId?: { _id: string; name: string } | string | null;
  umrahGroupId?: { _id: string; groupCode?: string; groupName?: string } | string | null;
  hajjSeasonId?: { _id: string; seasonCode?: string; title?: string } | string | null;
  seatCapacity?: number | null;
  status: string;
  notes?: string;
  updatedAt?: string;
  totalPax?: number;
  adultCount?: number;
  childCount?: number;
  infantCount?: number;
  seatsUsed?: number;
  availableSeats?: number | null;
  outstanding?: number;
  invoiceTotal?: number;
  paidAmount?: number;
  paymentStatus?: string;
  invoiceCount?: number;
  docPendingCount?: number;
  docReadyCount?: number;
  documentPending?: boolean;
};

export type FlightKpis = {
  totalFlights: number;
  todaysDepartures: number;
  upcomingFlights: number;
  returnFlights: number;
  assignedPassengers: number;
  customerOutstanding: number;
  documentPending: number;
  arrivedFlights: number;
};

export type FlightPassengerRow = {
  passengerId: string;
  fullName: string;
  passportNumber: string;
  paxCode: string;
  mobile: string;
  nationality: string;
  ageCategory: string;
  passportExpiryDate?: string | null;
  hasTicketDocument: boolean;
  pnrNumber: string;
  ticketNumber: string;
  ticketFlightDate?: string | null;
  financials: {
    invoiceCount: number;
    invoiceTotal: number;
    paidAmount: number;
    outstanding: number;
    paymentStatus: string;
    lastPaymentDate?: string | null;
    receiptCount?: number;
  };
  issues: string[];
  seatOccupancy: number;
  assignedByName?: string;
  assignedAt?: string | null;
};

export type FlightDetailData = {
  flight: FlightRow & { history?: Array<{ action?: string; summary?: string; changedByName?: string; changedAt?: string }> };
  metrics: {
    totalPax: number;
    adultCount: number;
    childCount: number;
    infantCount: number;
    seatsUsed: number;
    seatCapacity: number | null;
    availableSeats: number | null;
    outstanding: number;
    invoiceTotal: number;
    paidAmount: number;
    paymentStatus: string;
    invoiceCount: number;
    docPendingCount: number;
    docReadyCount: number;
  };
  passengers: FlightPassengerRow[];
  invoices: Array<{
    _id: string;
    invoiceNo: string;
    purposeName: string;
    passengerId: string;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: string;
    invoiceDate?: string;
  }>;
  payments: Array<{
    _id: string;
    receiptNo: string;
    amount: number;
    method: string;
    paymentDate?: string;
    passengerId?: string;
    invoiceId?: string;
    bankName?: string;
    transactionRef?: string;
    source?: string;
  }>;
  documents: Array<{
    _id: string;
    originalFileName: string;
    mimeType: string;
    fileSize: number;
    uploadedByName?: string;
    createdAt?: string;
    dataUrl?: string;
  }>;
  history: Array<{ action?: string; summary?: string; changedByName?: string; changedAt?: string }>;
  canManage: boolean;
};

export const ISSUE_LABELS: Record<string, string> = {
  passport_expired: "Passport Expired",
  passport_expiring: "Passport Expiring",
  ticket_missing: "Ticket Missing",
  passport_copy_missing: "Passport Copy Missing",
  photo_missing: "Photo Missing",
  processing_pending: "Processing Pending",
  invoice_missing: "No Invoice",
};
