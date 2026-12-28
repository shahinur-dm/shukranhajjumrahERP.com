import type { AirTicketBillingMode, AirTicketStatus, AirTicketTripType } from "@/lib/travel/air-ticket-constants";

export type AirTicketPermissions = {
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canReceivePayment: boolean;
  canManageFlight: boolean;
  canPrint: boolean;
  canExport: boolean;
  canManageVendorFinance: boolean;
};

export type AirTicketRow = {
  id: string;
  ticketCode: string;
  passengerId: string;
  passengerName: string;
  passportNumber: string;
  contactNumber: string;
  nationality: string;
  paxCode: string;
  clientType: string;
  agentId: string;
  agentName: string;
  departureAirport: string;
  destinationAirport: string;
  route: string;
  tripType: AirTicketTripType;
  sectorNote: string;
  airline: string;
  flightNumber: string;
  flightDate: string;
  departureTime: string;
  arrivalTime: string;
  terminal: string;
  travelClass: string;
  pnr: string;
  gdsPnr?: string;
  airlinesPnr?: string;
  issuedBy?: string;
  ticketNumber: string;
  vendorId: string;
  vendorName: string;
  billingMode: AirTicketBillingMode;
  linkedInvoiceId: string;
  linkedInvoiceNo: string;
  salePrice: number;
  serviceCharge: number;
  additionalCharges: number;
  discount: number;
  customerTotalAmount: number;
  customerPaidAmount: number;
  customerRefundedAmount: number;
  customerDueAmount: number;
  customerPaymentStatus: string;
  vendorPurchasePrice: number;
  vendorCharges: number;
  vendorTotalPayable: number;
  vendorPaidAmount: number;
  vendorRefundedAmount: number;
  vendorDueAmount: number;
  vendorPaymentStatus: string;
  grossProfit: number;
  status: AirTicketStatus;
  confirmedAt: string | null;
  issuedAt: string | null;
  reissuedFromTicketId: string | null;
  cancellationReason: string;
  notes: string;
  clearanceStatus: string;
  isDemoData?: boolean;
  createdAt: string;
};

export type AirTicketKpis = {
  totalIssued: number;
  totalActive: number;
  totalSales: number;
  avgTicketValue: number;
  totalDueReceivables: number;
  unsettledPassengersCount: number;
  unsettledAgentsCount: number;
  todaysConfirmations: number;
  awaitingBmetCount: number;
  totalVendorPayable: number;
  totalGrossProfit: number;
  hasDemoData?: boolean;
};

export type PassengerOption = {
  id: string;
  paxCode: string;
  fullName: string;
  passportNumber: string;
  mobile: string;
  nationality: string;
  clientType: string;
  agentId: string;
};

export type VendorOption = { id: string; name: string; category: string };
export type AgentOption = { id: string; name: string; code: string };

export type PackageInvoiceOption = {
  id: string;
  invoiceNo: string;
  passengerId: string;
  passengerName: string;
  serviceType: string;
  totalAmount: number;
  dueAmount: number;
};

export type AirTicketFilterOptions = {
  airlines: string[];
  vendors: VendorOption[];
  agents: AgentOption[];
  passengers: PassengerOption[];
  umrahHajjInvoices?: PackageInvoiceOption[];
};

export type AirTicketTxRow = {
  id: string;
  txNo: string;
  side: "customer" | "vendor";
  txType: "payment" | "refund" | "charge_adjustment" | "discount_adjustment";
  amount: number;
  method: string;
  bankAccountLabel: string;
  transactionRef: string;
  receivedByName: string;
  txDate: string;
  note: string;
};

export type AirTicketDetailPayload = {
  ticket: AirTicketRow & {
    history: Array<{ action: string; summary: string; changedByName: string; changedAt: string }>;
    reissuedFrom?: { ticketCode: string; pnr: string; ticketNumber?: string; airline?: string } | null;
  };
  transactions: AirTicketTxRow[];
  tasks: Array<{ taskType: string; status: string; dueDate?: string; notes?: string }>;
};
