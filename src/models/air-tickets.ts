import { Schema, model, models } from "mongoose";
import { AIR_TICKET_STATUS_VALUES } from "@/lib/travel/air-ticket-constants";

const AirTicketHistorySchema = new Schema(
  {
    action: { type: String, required: true },
    summary: { type: String, required: true },
    changedBy: { type: Schema.Types.ObjectId, ref: "User" },
    changedByName: { type: String, default: "" },
    changedAt: { type: Date, default: Date.now },
    meta: { type: Schema.Types.Mixed, default: {} },
  },
  { _id: false },
);

const AirTicketSchema = new Schema(
  {
    ticketCode: { type: String, required: true, unique: true },

    // Passenger & Agent linkage (links to existing ERP Passenger & TravelAgent without altering them)
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    passengerName: { type: String, required: true, trim: true },
    passportNumber: { type: String, required: true, trim: true, uppercase: true },
    contactNumber: { type: String, default: "", trim: true },
    nationality: { type: String, default: "Bangladeshi", trim: true },
    paxCode: { type: String, default: "", trim: true },
    clientType: { type: String, enum: ["direct", "walk_in", "agent"], default: "direct" },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", default: null, index: true },
    agentName: { type: String, default: "Direct Client" },

    // Flight & Ticket details
    departureAirport: { type: String, required: true, trim: true, uppercase: true },
    destinationAirport: { type: String, required: true, trim: true, uppercase: true },
    route: { type: String, required: true, trim: true },
    tripType: { type: String, enum: ["one_way", "round_trip", "multi_city"], default: "one_way" },
    sectorNote: { type: String, default: "Direct", trim: true },
    airline: { type: String, required: true, trim: true },
    flightNumber: { type: String, required: true, trim: true, uppercase: true },
    flightDate: { type: Date, required: true, index: true },
    departureTime: { type: String, default: "", trim: true },
    arrivalTime: { type: String, default: "", trim: true },
    terminal: { type: String, default: "", trim: true },
    travelClass: { type: String, default: "Economy", trim: true },
    pnr: { type: String, required: true, trim: true, uppercase: true, index: true },
    gdsPnr: { type: String, default: "", trim: true, uppercase: true },
    airlinesPnr: { type: String, default: "", trim: true, uppercase: true },
    issuedBy: { type: String, default: "", trim: true },
    ticketNumber: { type: String, default: "", trim: true, index: true },
    flightSegmentId: { type: Schema.Types.ObjectId, ref: "FlightSegment", default: null, index: true },

    // Vendor / Consolidator
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", required: true, index: true },
    vendorName: { type: String, required: true, trim: true },

    // Billing mode: standalone ticket sale vs included inside an existing Umrah/Hajj package invoice
    billingMode: {
      type: String,
      enum: ["standalone", "package_included"],
      default: "standalone",
      index: true,
    },
    linkedInvoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", default: null, index: true },
    linkedInvoiceNo: { type: String, default: "", trim: true },

    // Customer Receivable Financials (strictly separated from Vendor Payable)
    salePrice: { type: Number, required: true, min: 0 },
    serviceCharge: { type: Number, default: 0, min: 0 },
    additionalCharges: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    customerTotalAmount: { type: Number, required: true, min: 0 },
    customerPaidAmount: { type: Number, default: 0, min: 0 },
    customerRefundedAmount: { type: Number, default: 0, min: 0 },
    customerDueAmount: { type: Number, default: 0, min: 0 },
    customerPaymentStatus: {
      type: String,
      enum: ["unpaid", "partial", "paid", "refunded"],
      default: "unpaid",
      index: true,
    },

    // Vendor Payable Financials
    vendorPurchasePrice: { type: Number, required: true, min: 0 },
    vendorCharges: { type: Number, default: 0, min: 0 },
    vendorTotalPayable: { type: Number, required: true, min: 0 },
    vendorPaidAmount: { type: Number, default: 0, min: 0 },
    vendorRefundedAmount: { type: Number, default: 0, min: 0 },
    vendorDueAmount: { type: Number, default: 0, min: 0 },
    vendorPaymentStatus: {
      type: String,
      enum: ["unpaid", "partial", "paid", "refunded"],
      default: "unpaid",
      index: true,
    },

    // Profit = Net Sale - Net Vendor Cost (recomputed deterministically)
    grossProfit: { type: Number, default: 0 },

    // Lifecycle status & lineage
    status: {
      type: String,
      enum: [...AIR_TICKET_STATUS_VALUES],
      default: "booked",
      index: true,
    },
    confirmedAt: { type: Date, default: null, index: true },
    issuedAt: { type: Date, default: null },
    reissuedFromTicketId: { type: Schema.Types.ObjectId, ref: "AirTicket", default: null, index: true },
    cancelledAt: { type: Date, default: null },
    refundedAt: { type: Date, default: null },
    cancellationReason: { type: String, default: "" },
    notes: { type: String, default: "" },
    history: { type: [AirTicketHistorySchema], default: [] },

    idempotencyKey: { type: String, unique: true, sparse: true },
    isDemoData: { type: Boolean, default: false, index: true },
    demoSeedTag: { type: String, default: "", index: true },
    isDeleted: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "air_tickets" },
);

AirTicketSchema.index({ isDeleted: 1, flightDate: 1, status: 1 });
AirTicketSchema.index({ isDeleted: 1, customerDueAmount: 1, flightDate: 1 });
AirTicketSchema.index({ isDeleted: 1, vendorDueAmount: 1, vendorId: 1 });
AirTicketSchema.index({ airline: 1, isDeleted: 1 });
AirTicketSchema.index({
  ticketCode: "text",
  passengerName: "text",
  passportNumber: "text",
  pnr: "text",
  ticketNumber: "text",
  airline: "text",
});

/** Immutable audit trail of all customer & vendor payments, refunds, and financial adjustments per ticket. */
const AirTicketTransactionSchema = new Schema(
  {
    txNo: { type: String, required: true, unique: true },
    ticketId: { type: Schema.Types.ObjectId, ref: "AirTicket", required: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", index: true },
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", index: true },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", default: null, index: true },

    side: { type: String, enum: ["customer", "vendor"], required: true, index: true },
    txType: {
      type: String,
      enum: ["payment", "refund", "charge_adjustment", "discount_adjustment"],
      required: true,
      index: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ["cash", "bank", "bkash", "nagad", "rocket"], default: "cash" },
    bankAccountId: { type: Schema.Types.ObjectId, ref: "Account", default: null },
    bankAccountLabel: { type: String, default: "" },
    transactionRef: { type: String, default: "", trim: true },
    receivedById: { type: Schema.Types.ObjectId, ref: "User" },
    receivedByName: { type: String, default: "" },
    txDate: { type: Date, default: Date.now, index: true },
    note: { type: String, default: "" },

    postToWallet: { type: Boolean, default: true },
    walletLedgerEntryId: { type: Schema.Types.ObjectId, ref: "AccountLedgerEntry", default: null },

    isReversed: { type: Boolean, default: false, index: true },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversalReason: { type: String, default: "" },

    idempotencyKey: { type: String, unique: true, sparse: true },
    isDemoData: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "air_ticket_transactions" },
);

AirTicketTransactionSchema.index({ ticketId: 1, txDate: 1, createdAt: 1 });
AirTicketTransactionSchema.index({ side: 1, txType: 1, txDate: -1 });

export const AirTicket = models.AirTicket || model("AirTicket", AirTicketSchema);
export const AirTicketTransaction =
  models.AirTicketTransaction || model("AirTicketTransaction", AirTicketTransactionSchema);
