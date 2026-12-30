import { Schema, model, models } from "mongoose";
import { PURPOSE_FIELD_TYPES } from "@/lib/travel/purpose-schema";

const TravelSettingsSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    adultMinAge: { type: Number, default: 12, min: 1 },
    childMinAge: { type: Number, default: 2, min: 0 },
    agePolicyNote: {
      type: String,
      default: "Default IATA/Hajj-Umrah age policy: Infant (<2 yrs), Child (2 to <12 yrs), Adult (12+ yrs). Configurable by Admin.",
    },
    zktecoHost: { type: String, default: "" },
    zktecoPort: { type: Number, default: 4370 },
    zktecoDeviceId: { type: String, default: "" },
    zktecoCommKey: { type: String, default: "" },
    zktecoEnabled: { type: Boolean, default: false },
    zktecoLastSyncAt: { type: Date },
    zktecoLastStatus: { type: String, default: "not_configured" },
    zktecoLastProbeAt: { type: Date },
    zktecoLastProbeOk: { type: Boolean, default: false },
    zktecoLastProbeMessage: { type: String, default: "" },
    zktecoLastProbeLatencyMs: { type: Number },
  },
  { timestamps: true },
);

const TravelPackageSchema = new Schema(
  {
    packageCode: { type: String, required: true, unique: true },
    packageType: { type: String, enum: ["umrah", "hajj"], required: true, index: true },
    categoryTier: { type: String, enum: ["economy", "standard", "premium", "custom"], required: true },
    name: { type: String, required: true, trim: true },
    nameBn: { type: String, default: "" },
    basePrice: { type: Number, required: true, min: 0 },
    isStartingPrice: { type: Boolean, default: false },
    durationDays: { type: Number, default: 14 },
    durationCategory: { type: String, default: "" },
    makkahHotel: { type: String, default: "" },
    makkahDistance: { type: String, default: "" },
    madinahHotel: { type: String, default: "" },
    madinahDistance: { type: String, default: "" },
    airline: { type: String, default: "" },
    foodIncluded: { type: String, default: "" },
    transport: { type: String, default: "" },
    ziyara: { type: Boolean, default: true },
    guideServices: { type: Boolean, default: true },
    trainingWorkshop: { type: Boolean, default: true },
    expectedDepartureDate: { type: Date },
    expectedReturnDate: { type: Date },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    /** Default direct-cost components. Editing these never rewrites historical booking snapshots. */
    costComponents: { type: [Schema.Types.Mixed], default: [] },
    sourceUrl: { type: String, default: "https://shukranhajjumrah.com/" },
    retrievedDate: { type: String, default: "2026-12-05" },
    isReference: { type: Boolean, default: true },
    isDemoData: { type: Boolean, default: false, index: true },
    demoSeedTag: { type: String, default: "", index: true },
  },
  { timestamps: true },
);

const TravelAgentSchema = new Schema(
  {
    agentCode: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    agentType: { type: String, enum: ["local", "foreign"], required: true, default: "local" },
    country: { type: String, default: "Bangladesh", trim: true },
    address: { type: String, default: "" },
    phone: { type: String, required: true, trim: true },
    whatsapp: { type: String, default: "" },
    email: { type: String, default: "" },
    contactPerson: { type: String, default: "" },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    openingBalance: { type: Number, default: 0 },
    /** Explicit classification for newly created nonzero opening balances. Legacy rows stay unset until approved. */
    openingBalanceType: { type: String, enum: ["agent_owes", "advance_held"] },
    openingBalanceDate: { type: Date, default: null },
    openingBalanceRef: { type: String, default: "", trim: true, maxlength: 120 },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    isDemoData: { type: Boolean, default: false, index: true },
    demoSeedTag: { type: String, default: "", index: true },
    isDeleted: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
TravelAgentSchema.index({ name: "text", phone: "text", agentCode: "text" });
TravelAgentSchema.index({ agentType: 1, status: 1 });

const PassengerSchema = new Schema(
  {
    paxCode: { type: String, required: true, unique: true },
    fullName: { type: String, required: true, trim: true },
    passportNumber: { type: String, required: true, uppercase: true, trim: true },
    dateOfBirth: { type: Date, required: true },
    ageCategory: { type: String, enum: ["adult", "child", "infant"], required: true },
    gender: { type: String, enum: ["male", "female", "other"], required: true, default: "male" },
    nationality: { type: String, default: "Bangladeshi", trim: true },
    destinationCountry: { type: String, default: "", trim: true },
    mobile: { type: String, required: true, trim: true },
    address: { type: String, default: "" },
    passportIssueDate: { type: Date },
    passportExpiryDate: { type: Date, required: true },
    originalPassportStatus: {
      type: String,
      enum: ["received", "not_received", "returned", "pending"],
      default: "pending",
    },
    photoDataUrl: { type: String, default: "" },
    photoMime: { type: String, default: "" },
    photoName: { type: String, default: "" },
    passportCopyDataUrl: { type: String, default: "" },
    passportCopyMime: { type: String, default: "" },
    passportCopyName: { type: String, default: "" },
    givenName: { type: String, default: "", trim: true },
    surname: { type: String, default: "", trim: true },
    placeOfBirth: { type: String, default: "", trim: true },
    fatherName: { type: String, default: "", trim: true },
    motherName: { type: String, default: "", trim: true },
    spouseName: { type: String, default: "", trim: true },
    personalNumber: { type: String, default: "", trim: true },
    nationalId: { type: String, default: "", trim: true },
    passportType: { type: String, default: "", trim: true },
    issuingCountry: { type: String, default: "", trim: true },
    issuingCountryCode: { type: String, default: "", uppercase: true, trim: true },
    issuingAuthority: { type: String, default: "", trim: true },
    previousPassportNumber: { type: String, default: "", uppercase: true, trim: true },
    email: { type: String, default: "", trim: true },
    additionalPassportData: {
      type: [
        {
          key: { type: String, default: "", trim: true },
          label: { type: String, default: "", trim: true },
          value: { type: String, default: "", trim: true },
          page: { type: Number },
          confidence: { type: Number },
          status: {
            type: String,
            enum: ["extracted", "needs_review", "conflicting", "verified"],
            default: "extracted",
          },
        },
      ],
      default: [],
    },
    extractionStatus: {
      type: String,
      enum: ["none", "partial", "completed", "needs_review", "failed"],
      default: "none",
    },
    validationStatus: {
      type: String,
      enum: ["not_checked", "valid", "mrz_valid", "needs_review", "invalid_check_digit"],
      default: "not_checked",
    },
    extractionReviewMetadata: { type: Schema.Types.Mixed, default: {} },
    clientType: { type: String, enum: ["agent", "direct", "walk_in"], default: "direct" },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    isDemoData: { type: Boolean, default: false, index: true },
    demoSeedTag: { type: String, default: "", index: true },
    isDeleted: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
PassengerSchema.index(
  { passportNumber: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } },
);
PassengerSchema.index({ fullName: "text", passportNumber: "text", mobile: "text", paxCode: "text" });
PassengerSchema.index({ passportExpiryDate: 1 });

const PassengerTaskSchema = new Schema(
  {
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    taskType: {
      type: String,
      enum: ["medical", "ttc", "finger", "clearance", "ticket"],
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "in_progress", "completed", "rejected"],
      default: "pending",
    },
    assignedStaffId: { type: Schema.Types.ObjectId, ref: "User" },
    assignedStaffName: { type: String, default: "" },
    medicalCenterId: { type: Schema.Types.ObjectId, ref: "MedicalCenter", default: null },
    medicalCenterName: { type: String, default: "" },
    medicalVendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", default: null },
    medicalVendorName: { type: String, default: "" },
    medicalFee: { type: Number, default: 0, min: 0 },
    medicalExpiryDate: { type: Date, default: null },
    medicalIncompleteReason: { type: String, default: "", trim: true },
    medicalSlip: {
      documentId: { type: Schema.Types.ObjectId, ref: "MedicalDocument", default: null },
      fileName: { type: String, default: "" },
      mimeType: { type: String, default: "" },
      fileSize: { type: Number, default: 0 },
      uploadedAt: { type: Date, default: null },
    },
    medicalCertificate: {
      documentId: { type: Schema.Types.ObjectId, ref: "MedicalDocument", default: null },
      fileName: { type: String, default: "" },
      mimeType: { type: String, default: "" },
      fileSize: { type: Number, default: 0 },
      uploadedAt: { type: Date, default: null },
    },
    medicalReport: {
      documentId: { type: Schema.Types.ObjectId, ref: "MedicalDocument", default: null },
      fileName: { type: String, default: "" },
      mimeType: { type: String, default: "" },
      fileSize: { type: Number, default: 0 },
      uploadedAt: { type: Date, default: null },
    },
    pnrNumber: { type: String, default: "", trim: true },
    gdsPnr: { type: String, default: "", trim: true, uppercase: true },
    airlinesPnr: { type: String, default: "", trim: true, uppercase: true },
    issuedBy: { type: String, default: "", trim: true },
    ticketNumber: { type: String, default: "", trim: true },
    flightDate: { type: Date, default: null },
    /** Actual date the ticket was delivered; intentionally separate from document upload timestamp. */
    ticketDeliveredAt: { type: Date, default: null },
    ticketMode: { type: String, enum: ["standalone", "package_included", null], default: null },
    ticketInvoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", default: null, index: true },
    ticketVendorBillId: { type: Schema.Types.ObjectId, ref: "VendorBill", default: null, index: true },
    /** Generic service-invoice link for non-ticket processing records. */
    serviceInvoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", default: null, index: true },
    /** Vendor bill link for medical or other non-ticket direct-cost records. */
    medicalVendorBillId: { type: Schema.Types.ObjectId, ref: "VendorBill", default: null, index: true },
    vendorBillIds: [{ type: Schema.Types.ObjectId, ref: "VendorBill" }],
    serviceBilling: {
      clientPrice: { type: Number, default: 0, min: 0 },
      discount: { type: Number, default: 0, min: 0 },
      tax: { type: Number, default: 0, min: 0 },
      serviceDate: { type: Date, default: null },
      clientPaidNow: { type: Number, default: 0, min: 0 },
      clientPaymentMethod: { type: String, default: "cash" },
      clientBankAccountId: { type: Schema.Types.ObjectId, ref: "Account", default: null },
      clientTransactionRef: { type: String, default: "" },
      clientPaymentDate: { type: Date, default: null },
      vendorItems: { type: [Schema.Types.Mixed], default: [] },
      autoDraftInvoice: { type: Boolean, default: true },
      notes: { type: String, default: "" },
    },
    ticketDocumentId: { type: Schema.Types.ObjectId, ref: "TicketDocument", default: null },
    ticketDocumentMeta: {
      fileName: { type: String, default: "" },
      mimeType: { type: String, default: "" },
      fileSize: { type: Number, default: 0 },
      uploadedAt: { type: Date, default: null },
    },
    processingDate: { type: Date },
    completionDate: { type: Date },
    dueDate: { type: Date },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    history: [
      {
        fromStatus: String,
        toStatus: String,
        changedBy: { type: Schema.Types.ObjectId, ref: "User" },
        changedByName: String,
        note: String,
        changedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);
PassengerTaskSchema.index({ passengerId: 1, taskType: 1 }, { unique: true });
PassengerTaskSchema.index({ status: 1, taskType: 1 });
PassengerTaskSchema.index({ dueDate: 1 });

const TravelVendorSchema = new Schema(
  {
    vendorCode: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    category: {
      // Built-in values (airlines, ticket, ...) or a custom category display
      // name created by the team; validated in the vendors API.
      type: String,
      required: true,
      trim: true,
      default: "other",
    },
    isSystem: { type: Boolean, default: false },
    systemKey: { type: String, sparse: true, unique: true },
    contactPerson: { type: String, default: "" },
    phone: { type: String, default: "" },
    address: { type: String, default: "" },
    country: { type: String, default: "Bangladesh" },
    paymentTerms: { type: String, default: "" },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    openingBalance: { type: Number, default: 0 },
    openingBalanceType: { type: String, enum: ["vendor_payable", "vendor_receivable"] },
    openingBalanceDate: { type: Date, default: null },
    openingBalanceRef: { type: String, default: "", trim: true, maxlength: 120 },
    advanceBalance: { type: Number, default: 0, min: 0 },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    isDemoData: { type: Boolean, default: false, index: true },
    demoSeedTag: { type: String, default: "", index: true },
    isDeleted: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
TravelVendorSchema.index({ name: "text", vendorCode: "text", phone: "text" });
TravelVendorSchema.index({ category: 1, status: 1 });

/**
 * Team-defined vendor categories. The eight built-in categories are not stored
 * here; this collection only holds the extra ones typed by users, keyed by a
 * normalized name so "Ticket", "ticket" and " TICKET " cannot duplicate.
 */
const VendorCategorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true, unique: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "vendor_categories" },
);

/** Internal flight operations: one document per flight segment (outbound/return). */
const FlightSegmentSchema = new Schema(
  {
    flightReference: { type: String, required: true, unique: true },
    journeyId: { type: String, required: true, index: true },
    journeyType: { type: String, enum: ["one_way", "round_trip"], default: "one_way" },
    segmentType: { type: String, enum: ["outbound", "return"], default: "outbound" },
    airlineName: { type: String, default: "", trim: true },
    airlineVendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", default: null },
    flightNumber: { type: String, default: "", trim: true, uppercase: true },
    departureCountry: { type: String, default: "", trim: true },
    departureAirport: { type: String, default: "", trim: true, uppercase: true },
    arrivalCountry: { type: String, default: "", trim: true },
    arrivalAirport: { type: String, default: "", trim: true, uppercase: true },
    departureLocal: { type: String, default: "" },
    departureTimezone: { type: String, default: "Asia/Dhaka" },
    arrivalLocal: { type: String, default: "" },
    arrivalTimezone: { type: String, default: "Asia/Riyadh" },
    departureAt: { type: Date, default: null, index: true },
    arrivalAt: { type: Date, default: null },
    serviceType: { type: String, enum: ["hajj", "umrah", "air_ticket", "other"], default: "umrah" },
    ticketVendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", default: null },
    umrahGroupId: { type: Schema.Types.ObjectId, ref: "UmrahGroup", default: null },
    hajjSeasonId: { type: Schema.Types.ObjectId, ref: "HajjSeason", default: null },
    seatCapacity: { type: Number, default: null, min: 0 },
    status: {
      type: String,
      enum: ["draft", "scheduled", "confirmed", "delayed", "departed", "arrived", "cancelled"],
      default: "draft",
      index: true,
    },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    history: [
      {
        action: String,
        summary: String,
        changedBy: { type: Schema.Types.ObjectId, ref: "User" },
        changedByName: String,
        changedAt: { type: Date, default: Date.now },
        meta: { type: Schema.Types.Mixed, default: {} },
      },
    ],
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "flight_segments" },
);
FlightSegmentSchema.index({ flightNumber: 1, departureAt: 1 });
FlightSegmentSchema.index({ departureAirport: 1, arrivalAirport: 1 });
FlightSegmentSchema.index({ umrahGroupId: 1 });
FlightSegmentSchema.index({ hajjSeasonId: 1 });
FlightSegmentSchema.index({ airlineVendorId: 1 });
FlightSegmentSchema.index({ ticketVendorId: 1 });

/** Passenger ↔ flight segment assignment. The passenger record itself is never copied. */
const FlightPassengerSchema = new Schema(
  {
    flightId: { type: Schema.Types.ObjectId, ref: "FlightSegment", required: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    seatOccupancy: { type: Number, default: 1, min: 0 },
    gdsPnr: { type: String, default: "", trim: true, uppercase: true },
    airlinesPnr: { type: String, default: "", trim: true, uppercase: true },
    issuedBy: { type: String, default: "", trim: true },
    assignedBy: { type: Schema.Types.ObjectId, ref: "User" },
    assignedByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "flight_passengers" },
);
FlightPassengerSchema.index({ flightId: 1, passengerId: 1 }, { unique: true });
FlightPassengerSchema.index({ passengerId: 1, flightId: 1 });

const FlightDocumentSchema = new Schema(
  {
    flightId: { type: Schema.Types.ObjectId, ref: "FlightSegment", required: true, index: true },
    originalFileName: { type: String, required: true, trim: true },
    privateStorageKey: { type: String, default: "" },
    dataUrl: { type: String, required: true },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true, min: 1 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User" },
    uploadedByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "flight_documents" },
);
FlightDocumentSchema.index({ flightId: 1, createdAt: -1 });

const WorkPurposeSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    nameBn: { type: String, default: "" },
    category: {
      type: String,
      default: "other",
      trim: true,
      maxlength: 60,
    },
    description: { type: String, default: "" },
    isActive: { type: Boolean, default: true, index: true },
    isSystem: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 100 },
    /** Visual preferences for the Service Directory (additive; empty = derive from category). */
    icon: { type: String, default: "" },
    color: { type: String, default: "" },
    /** Incremented whenever the dynamic field schema changes. Historical invoice values are never rewritten. */
    schemaVersion: { type: Number, default: 1 },
    formFields: [
      {
        key: { type: String, required: true },
        label: { type: String, required: true },
        labelBn: { type: String, default: "" },
        type: { type: String, enum: [...PURPOSE_FIELD_TYPES], default: "text" },
        required: { type: Boolean, default: false },
        options: [{ type: String }],
        placeholder: { type: String, default: "" },
        helpText: { type: String, default: "" },
        defaultValue: { type: String, default: "" },
        /** Removed fields are retained as archived definitions so history stays understandable. */
        archived: { type: Boolean, default: false },
        condition: { type: Schema.Types.Mixed, default: null },
      },
    ],
  },
  { timestamps: true },
);

const UmrahGroupSchema = new Schema(
  {
    groupCode: { type: String, required: true, unique: true },
    groupName: { type: String, required: true, trim: true },
    travelMonth: { type: String, required: true },
    departureDate: { type: Date },
    returnDate: { type: Date },
    packageName: { type: String, required: true, trim: true },
    packagePrice: { type: Number, required: true, min: 0 },
    costComponents: { type: [Schema.Types.Mixed], default: [] },
    paxLimit: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ["open", "full", "departed", "completed", "cancelled"],
      default: "open",
    },
    isActive: { type: Boolean, default: true },
    tier: { type: String, default: "standard" },
    makkahHotel: { type: String, default: "" },
    makkahDistance: { type: String, default: "" },
    madinahHotel: { type: String, default: "" },
    madinahDistance: { type: String, default: "" },
    airline: { type: String, default: "" },
    foodIncluded: { type: String, default: "" },
    transport: { type: String, default: "" },
    ziyara: { type: Boolean, default: true },
    guideServices: { type: Boolean, default: true },
    trainingWorkshop: { type: Boolean, default: true },
    sourceUrl: { type: String, default: "" },
    retrievedDate: { type: String, default: "" },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    isDemoData: { type: Boolean, default: false, index: true },
    demoSeedTag: { type: String, default: "", index: true },
    isDeleted: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
UmrahGroupSchema.index({ travelMonth: 1, status: 1 });

const UmrahGroupMemberSchema = new Schema(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "UmrahGroup", required: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    packageSubOption: { type: String, default: "" },
    agreedPrice: { type: Number, required: true, min: 0 },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice" },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    assignedBy: { type: Schema.Types.ObjectId, ref: "User" },
    assignedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);
UmrahGroupMemberSchema.index({ groupId: 1, passengerId: 1 }, { unique: true });

const HajjSeasonSchema = new Schema(
  {
    seasonCode: { type: String, required: true, unique: true },
    seasonYear: { type: Number, required: true },
    title: { type: String, required: true, trim: true },
    packageName: { type: String, required: true, trim: true },
    defaultPrice: { type: Number, required: true, min: 0 },
    defaultInstallments: { type: Number, default: 3, min: 1, max: 12 },
    status: { type: String, enum: ["open", "active", "closed"], default: "open" },
    quota: { type: Number, default: null, min: 0 },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    costComponents: { type: [Schema.Types.Mixed], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const HajjInstallmentSchema = new Schema(
  {
    installmentNo: { type: Number, required: true },
    title: { type: String, required: true },
    dueDate: { type: Date, required: true },
    amountDue: { type: Number, required: true, min: 0 },
    amountPaid: { type: Number, default: 0, min: 0 },
    paidAt: { type: Date },
    status: { type: String, enum: ["paid", "partial", "unpaid"], default: "unpaid" },
    paymentRef: { type: String, default: "" },
  },
  { _id: true },
);

const HajjRegistrationSchema = new Schema(
  {
    seasonId: { type: Schema.Types.ObjectId, ref: "HajjSeason", required: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    groupName: { type: String, default: "" },
    packageName: { type: String, required: true },
    totalPackagePrice: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    remainingAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["paid", "partial", "unpaid"], default: "unpaid" },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice" },
    installments: [HajjInstallmentSchema],
    govtRef: { type: String, default: "" },
    customFields: { type: [Schema.Types.Mixed], default: [] },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
HajjRegistrationSchema.index({ seasonId: 1, passengerId: 1 }, { unique: true });

const TravelInvoicePassengerItemSchema = new Schema(
  {
    description: { type: String, default: "" },
    serviceType: { type: String, default: "" },
    quantity: { type: Number, default: 1, min: 0 },
    unitPrice: { type: Number, default: 0, min: 0 },
    amount: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const TravelInvoicePassengerShareSchema = new Schema(
  {
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    passengerName: { type: String, default: "" },
    paxCode: { type: String, default: "" },
    packageRate: { type: Number, default: 0, min: 0 },
    items: { type: [TravelInvoicePassengerItemSchema], default: [] },
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    tax: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    outstandingAmount: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ["paid", "partial", "unpaid"], default: "unpaid" },
    note: { type: String, default: "" },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: true },
);

const TravelInvoiceSchema = new Schema(
  {
    invoiceNo: { type: String, required: true, unique: true },
    purposeId: { type: Schema.Types.ObjectId, ref: "WorkPurpose", required: true, index: true },
    purposeCode: { type: String, required: true, index: true },
    purposeName: { type: String, required: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    /** Optional multi-passenger shares. When present, parent totals equal the sum of shares. */
    passengerShares: { type: [TravelInvoicePassengerShareSchema], default: [] },
    clientType: { type: String, enum: ["agent", "direct", "walk_in"], default: "direct" },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true },
    umrahGroupId: { type: Schema.Types.ObjectId, ref: "UmrahGroup", index: true },
    hajjRegistrationId: { type: Schema.Types.ObjectId, ref: "HajjRegistration", index: true },
    salesOrderId: { type: Schema.Types.ObjectId, ref: "Sale", default: null, index: true },
    serviceDetails: { type: Schema.Types.Mixed, default: {} },
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    discountHistory: { type: [Schema.Types.Mixed], default: [] },
    tax: { type: Number, default: 0, min: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    outstandingAmount: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ["paid", "partial", "unpaid"], default: "unpaid" },
    revenueRecognitionMode: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
    deferredRevenueAmount: { type: Number, default: 0, min: 0 },
    revenueRecognizedAt: { type: Date, default: null },
    revenueRecognitionJournalKey: { type: String, default: "" },
    completionConfirmedAt: { type: Date, default: null },
    invoiceDate: { type: Date, default: Date.now, index: true },
    dueDate: { type: Date, index: true },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    /** Package cost defaults copied at booking time. Later package edits do not change this snapshot. */
    costSnapshot: { type: Schema.Types.Mixed, default: null },
    isDemoData: { type: Boolean, default: false, index: true },
    demoSeedTag: { type: String, default: "", index: true },
    idempotencyKey: { type: String, unique: true, sparse: true },
    isVoided: { type: Boolean, default: false, index: true },
    voidReason: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
TravelInvoiceSchema.index({ paymentStatus: 1, dueDate: 1 });

const TravelPaymentSchema = new Schema(
  {
    receiptNo: { type: String, required: true, unique: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", required: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    clientType: { type: String, enum: ["agent", "direct", "walk_in"], default: "direct" },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true },
    /** Optional independent payer (an agent paying on behalf of a directly billed passenger). */
    payerAgentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ["cash", "bank", "bkash", "nagad", "rocket", "split"], required: true, default: "cash" },
    operationId: { type: String, default: "", index: true },
    allocations: { type: [Schema.Types.Mixed], default: [] },
    /** Passenger-wise allocation of this receipt for a shared invoice. */
    passengerAllocations: { type: [Schema.Types.Mixed], default: [] },
    passengerAllocationPolicy: { type: String, enum: ["invoice_single", "manual", "auto_share_order"], default: "invoice_single" },
    bankAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    bankName: { type: String, default: "" },
    bankAccount: { type: String, default: "" },
    transactionRef: { type: String, default: "" },
    paymentDate: { type: Date, default: Date.now, index: true },
    note: { type: String, default: "" },
    idempotencyKey: { type: String, unique: true, sparse: true },
    isReversed: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const AgentLedgerEntrySchema = new Schema(
  {
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true },
    clientType: { type: String, enum: ["agent", "direct", "walk_in"], required: true, default: "agent" },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", index: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", index: true },
    paymentId: { type: Schema.Types.ObjectId, ref: "TravelPayment" },
    receiptId: { type: Schema.Types.ObjectId, ref: "TravelReceipt", index: true },
    entryType: { type: String, enum: ["bill", "payment", "adjustment", "refund"], required: true },
    debit: { type: Number, default: 0, min: 0 },
    credit: { type: Number, default: 0, min: 0 },
    referenceNo: { type: String, default: "" },
    note: { type: String, default: "" },
    entryDate: { type: Date, default: Date.now, index: true },
    idempotencyKey: { type: String, unique: true, sparse: true },
    isReversed: { type: Boolean, default: false, index: true },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const VendorBillSchema = new Schema(
  {
    billNo: { type: String, required: true, unique: true },
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", required: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", index: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", index: true },
    umrahGroupId: { type: Schema.Types.ObjectId, ref: "UmrahGroup", index: true },
    serviceType: { type: String, required: true, default: "other" },
    description: { type: String, default: "" },
    totalCost: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    outstandingAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["paid", "partial", "unpaid"], default: "unpaid" },
    billDate: { type: Date, default: Date.now, index: true },
    dueDate: { type: Date },
    idempotencyKey: { type: String, unique: true, sparse: true },
    isVoided: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const VendorPaymentSchema = new Schema(
  {
    paymentNo: { type: String, required: true, unique: true },
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", required: true, index: true },
    vendorBillId: { type: Schema.Types.ObjectId, ref: "VendorBill", index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", index: true },
    paymentType: {
      type: String,
      enum: ["bill_payment", "advance_deposit", "advance_apply"],
      default: "bill_payment",
      index: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    appliedBillAmount: { type: Number, default: 0, min: 0 },
    advanceAmount: { type: Number, default: 0 },
    method: {
      type: String,
      enum: ["cash", "bank", "bkash", "nagad", "rocket", "advance"],
      required: true,
      default: "cash",
    },
    bankAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    bankName: { type: String, default: "" },
    bankAccount: { type: String, default: "" },
    transactionRef: { type: String, default: "" },
    paymentDate: { type: Date, default: Date.now, index: true },
    note: { type: String, default: "" },
    idempotencyKey: { type: String, unique: true, sparse: true },
    isReversed: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const TravelExpenseSchema = new Schema(
  {
    expenseNo: { type: String, required: true, unique: true },
    category: { type: String, required: true, default: "General" },
    title: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ["cash", "bank", "bkash", "nagad", "rocket"], default: "cash" },
    referenceNo: { type: String, default: "" },
    expenseDate: { type: Date, default: Date.now, index: true },
    note: { type: String, default: "" },
    /** Office/payroll overhead vs a direct trip cost; legacy rows default to operating until reviewed. */
    costClass: { type: String, enum: ["operating", "trip_direct"], default: "operating", index: true },
    idempotencyKey: { type: String, unique: true, sparse: true },
    isVoided: { type: Boolean, default: false, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const TravelRefundSchema = new Schema(
  {
    refundNo: { type: String, required: true, unique: true },
    refundType: { type: String, enum: ["customer_refund", "vendor_refund"], required: true, default: "customer_refund" },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", index: true },
    vendorBillId: { type: Schema.Types.ObjectId, ref: "VendorBill", index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", index: true },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true },
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", index: true },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ["cash", "bank", "bkash", "nagad", "rocket"], default: "cash" },
    /** Passenger-wise refund allocation for a shared invoice. */
    passengerAllocations: { type: [Schema.Types.Mixed], default: [] },
    walletAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    bankAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    bankName: { type: String, default: "" },
    bankAccount: { type: String, default: "" },
    transactionRef: { type: String, default: "" },
    referenceNo: { type: String, default: "" },
    reason: { type: String, default: "" },
    refundDate: { type: Date, default: Date.now, index: true },
    status: { type: String, enum: ["posted", "reversed"], default: "posted", index: true },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversalReason: { type: String, default: "" },
    idempotencyKey: { type: String, unique: true, sparse: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const TravelGroupCostAllocationSchema = new Schema(
  {
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", default: null },
    weight: { type: Number, default: 1 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const TravelGroupCostSchema = new Schema(
  {
    costNo: { type: String, required: true, unique: true },
    groupId: { type: Schema.Types.ObjectId, ref: "UmrahGroup", required: true, index: true },
    vendorBillId: { type: Schema.Types.ObjectId, ref: "VendorBill", required: true, index: true },
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", required: true },
    serviceType: { type: String, required: true, default: "other" },
    description: { type: String, default: "" },
    totalCost: { type: Number, required: true, min: 0.01 },
    basis: { type: String, enum: ["equal", "agreed_price", "invoice_amount", "custom"], required: true },
    allocations: { type: [TravelGroupCostAllocationSchema], default: [] },
    idempotencyKey: { type: String, unique: true, sparse: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "travel_group_costs" },
);
TravelGroupCostSchema.index({ vendorBillId: 1 }, { unique: true });

const SalesTravelPaymentLineSchema = new Schema(
  {
    salePaymentIndex: { type: Number, required: true },
    method: { type: String, default: "cash" },
    amount: { type: Number, required: true, min: 0.01 },
    paidAt: { type: Date },
    reference: { type: String, default: "" },
    note: { type: String, default: "" },
    treatment: { type: String, enum: ["carried_forward"], default: "carried_forward" },
  },
  { _id: false },
);

const SalesTravelLinkSchema = new Schema(
  {
    saleId: { type: Schema.Types.ObjectId, ref: "Sale", required: true, unique: true, index: true },
    saleInvoiceNo: { type: String, default: "" },
    saleOrderNo: { type: String, default: "" },
    saleReferenceNo: { type: String, default: "" },
    saleCustomerName: { type: String, default: "" },
    saleTotalAmount: { type: Number, default: 0 },
    salePaidAmount: { type: Number, default: 0 },
    travelInvoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", required: true, unique: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", default: null },
    purposeId: { type: Schema.Types.ObjectId, ref: "WorkPurpose", required: true },
    clientType: { type: String, enum: ["agent", "direct", "walk_in"], required: true },
    serviceTaskId: { type: Schema.Types.ObjectId, ref: "PassengerTask", default: null },
    paymentTreatment: { type: String, enum: ["none", "carried_forward"], default: "none" },
    carriedPayments: { type: [SalesTravelPaymentLineSchema], default: [] },
    historicalPaymentApprovalReference: { type: String, default: "" },
    linkedBy: { type: Schema.Types.ObjectId, ref: "User" },
    linkedAt: { type: Date, default: Date.now },
    sourceSnapshot: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: "sales_travel_links" },
);

const TravelCompletionRecordSchema = new Schema(
  {
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", required: true, unique: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger" },
    purposeCode: { type: String, default: "" },
    completionDate: { type: Date, required: true, index: true },
    status: { type: String, enum: ["confirmed", "reversed"], default: "confirmed", index: true },
    evidenceReference: { type: String, default: "" },
    note: { type: String, default: "" },
    confirmedBy: { type: Schema.Types.ObjectId, ref: "User" },
    confirmedAt: { type: Date, default: Date.now },
    recognizedRevenue: { type: Number, default: 0 },
    recognitionJournalKey: { type: String, default: "" },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversalReason: { type: String, default: "" },
  },
  { timestamps: true, collection: "travel_completion_records" },
);

const TravelAccountingPeriodSchema = new Schema(
  {
    periodKey: { type: String, required: true, unique: true, index: true },
    status: { type: String, enum: ["open", "locked"], default: "open", index: true },
    lockedAt: { type: Date, default: null },
    lockedBy: { type: Schema.Types.ObjectId, ref: "User" },
    note: { type: String, default: "" },
  },
  { timestamps: true, collection: "travel_accounting_periods" },
);

const TravelPayrollPostingSchema = new Schema(
  {
    payslipId: { type: Schema.Types.ObjectId, ref: "Payslip", required: true, unique: true, index: true },
    slipNo: { type: String, default: "" },
    employeeId: { type: Schema.Types.ObjectId, ref: "Contact", index: true },
    employeeName: { type: String, default: "" },
    periodKey: { type: String, default: "", index: true },
    periodLabel: { type: String, default: "" },
    grossPay: { type: Number, default: 0 },
    basicSalary: { type: Number, default: 0 },
    allowances: { type: Number, default: 0 },
    deductions: { type: Number, default: 0 },
    advanceDeduction: { type: Number, default: 0 },
    tax: { type: Number, default: 0 },
    otherDeduction: { type: Number, default: 0 },
    netPay: { type: Number, default: 0 },
    method: { type: String, default: "cash" },
    walletAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    paymentDate: { type: Date, default: Date.now, index: true },
    postingDate: { type: Date, default: Date.now, index: true },
    status: { type: String, enum: ["posted", "reversed"], default: "posted", index: true },
    sourceExpenseId: { type: Schema.Types.ObjectId, ref: "Expense" },
    accrualJournalKey: { type: String, default: "" },
    paymentJournalKey: { type: String, default: "" },
    approvalReference: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversalReason: { type: String, default: "" },
  },
  { timestamps: true, collection: "travel_payroll_postings" },
);

const TravelExpensePostingSchema = new Schema(
  {
    sourceModel: { type: String, enum: ["Expense", "TravelExpense"], required: true },
    sourceId: { type: Schema.Types.ObjectId, required: true, index: true },
    sourceNo: { type: String, default: "" },
    category: { type: String, default: "" },
    title: { type: String, default: "" },
    amount: { type: Number, required: true, min: 0 },
    costClass: { type: String, enum: ["operating", "trip_direct"], default: "operating" },
    ledgerRole: { type: String, default: "officeExpense" },
    method: { type: String, default: "cash" },
    walletAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    paymentDate: { type: Date, default: Date.now },
    postingDate: { type: Date, default: Date.now, index: true },
    status: { type: String, enum: ["posted", "reversed"], default: "posted", index: true },
    journalKey: { type: String, default: "" },
    approvalReference: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversalReason: { type: String, default: "" },
  },
  { timestamps: true, collection: "travel_expense_postings" },
);
TravelExpensePostingSchema.index({ sourceModel: 1, sourceId: 1 }, { unique: true });

const TravelCreditNoteSchema = new Schema(
  {
    creditNoteNo: { type: String, required: true, unique: true },
    creditType: { type: String, enum: ["customer", "vendor"], required: true, default: "customer", index: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", index: true },
    vendorBillId: { type: Schema.Types.ObjectId, ref: "VendorBill", index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", index: true },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true },
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", index: true },
    amount: { type: Number, required: true, min: 0.01 },
    reason: { type: String, default: "" },
    /** Passenger/vendor allocation used by shared invoices, groups and shared group costs. */
    allocationMethod: {
      type: String,
      enum: ["single", "manual", "proportional", "original_share", "equal", "custom"],
      default: "single",
    },
    passengerAllocations: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    groupId: { type: Schema.Types.ObjectId, ref: "UmrahGroup", default: null, index: true },
    /** Revenue treatment used by the credit note (discount or deferred revenue). */
    revenueTreatment: { type: String, enum: ["discount", "deferred_revenue"], default: "discount" },
    deferredRevenueReduction: { type: Number, default: 0, min: 0 },
    issueDate: { type: Date, default: Date.now, index: true },
    approvalStatus: { type: String, enum: ["approved", "reversed"], default: "approved", index: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversalReason: { type: String, default: "" },
    idempotencyKey: { type: String, unique: true, sparse: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "travel_credit_notes" },
);
TravelCreditNoteSchema.index({ invoiceId: 1, approvalStatus: 1 });
TravelCreditNoteSchema.index({ vendorBillId: 1, approvalStatus: 1 });

const TravelAuditLogSchema = new Schema(
  {
    module: { type: String, required: true, index: true },
    entityType: { type: String, required: true },
    entityId: { type: String, required: true, index: true },
    action: { type: String, required: true },
    summary: { type: String, required: true },
    meta: { type: Schema.Types.Mixed, default: {} },
    actorId: { type: Schema.Types.ObjectId, ref: "User" },
    actorName: { type: String, default: "" },
  },
  { timestamps: true },
);

const TravelCounterSchema = new Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { timestamps: false },
);

const AgentDocumentSchema = new Schema(
  {
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", required: true, index: true },
    documentType: {
      type: String,
      enum: ["PHOTO", "ID_CARD", "PASSPORT", "PREVIOUS_LEDGER"],
      required: true,
    },
    documentSide: {
      type: String,
      enum: ["FRONT", "BACK", "COMBINED"],
      default: "COMBINED",
    },
    originalFileName: { type: String, required: true, trim: true },
    privateStorageKey: { type: String, default: "" },
    dataUrl: { type: String, required: true },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true, min: 1 },
    amount: { type: Number, default: null },
    balanceDirection: { type: String, enum: ["agent_owes", "advance_held"], default: null },
    referenceNo: { type: String, default: "", trim: true, maxlength: 120 },
    documentDate: { type: Date, default: null },
    notes: { type: String, default: "", trim: true, maxlength: 500 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User" },
    uploadedByName: { type: String, default: "" },
  },
  { timestamps: true },
);
AgentDocumentSchema.index({ agentId: 1, documentType: 1, documentSide: 1 });
AgentDocumentSchema.index({ agentId: 1, createdAt: -1 });

const MedicalCenterSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true, unique: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdByName: { type: String, default: "" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "medical_centers" },
);
MedicalCenterSchema.index({ name: 1 });

const TicketDocumentSchema = new Schema(
  {
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    taskId: { type: Schema.Types.ObjectId, ref: "PassengerTask", index: true },
    originalFileName: { type: String, required: true, trim: true },
    privateStorageKey: { type: String, default: "" },
    dataUrl: { type: String, required: true },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true, min: 1 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User" },
    uploadedByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "ticket_documents" },
);
TicketDocumentSchema.index({ passengerId: 1, createdAt: -1 });

const MedicalDocumentSchema = new Schema(
  {
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    taskId: { type: Schema.Types.ObjectId, ref: "PassengerTask", index: true },
    kind: { type: String, enum: ["slip", "certificate", "report"], required: true },
    originalFileName: { type: String, required: true, trim: true },
    privateStorageKey: { type: String, default: "" },
    dataUrl: { type: String, required: true },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true, min: 1 },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User" },
    uploadedByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "medical_documents" },
);
MedicalDocumentSchema.index({ passengerId: 1, kind: 1, createdAt: -1 });

/** Short-lived, database-backed lock used to serialize membership/capacity checks. */
const TravelOperationLockSchema = new Schema(
  {
    _id: { type: String, required: true },
    owner: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    meta: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, collection: "travel_operation_locks" },
);
TravelOperationLockSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

/** Module-scoped Flight SMS reminder configuration (single document, key "flight"). */
const FlightSmsSettingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "flight" },
    enabled: { type: Boolean, default: false },
    outboundEnabled: { type: Boolean, default: true },
    returnEnabled: { type: Boolean, default: true },
    offsets: { type: [Number], default: [7, 1] },
    sendTime: { type: String, default: "09:00" },
    template: {
      type: String,
      default:
        "Dear {passenger_name}, your flight {flight_number} is scheduled on {flight_date} at {flight_time}. Route: {route}. Please contact Shukran Air International for reporting instructions.",
    },
    senderId: { type: String, default: "" },
    lastReconciledAt: { type: Date, default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "flight_sms_settings" },
);

/** Persisted SMS reminder job / delivery record (history is read from this collection). */
const FlightSmsJobSchema = new Schema(
  {
    jobKey: { type: String, required: true, unique: true },
    flightId: { type: Schema.Types.ObjectId, ref: "FlightSegment", required: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    groupId: { type: Schema.Types.ObjectId, ref: "UmrahGroup", default: null },
    flightVersion: { type: String, default: "" },
    reminderType: { type: String, enum: ["outbound", "return"], required: true },
    daysBefore: { type: Number, required: true },
    scheduledAt: { type: Date, required: true, index: true },
    departureAt: { type: Date, required: true },
    flightNumber: { type: String, default: "" },
    airline: { type: String, default: "" },
    route: { type: String, default: "" },
    passengerName: { type: String, default: "" },
    mobile: { type: String, required: true },
    mobileMasked: { type: String, default: "" },
    message: { type: String, default: "" },
    status: {
      type: String,
      enum: ["scheduled", "queued", "processing", "sent", "delivered", "failed", "cancelled", "unknown"],
      default: "scheduled",
      index: true,
    },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    providerMessageId: { type: String, default: "" },
    claimedAt: { type: Date, default: null },
    claimOwner: { type: String, default: "" },
    sentAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    lastError: { type: String, default: "" },
  },
  { timestamps: true, collection: "flight_sms_jobs" },
);
FlightSmsJobSchema.index({ status: 1, scheduledAt: 1 });
FlightSmsJobSchema.index({ flightId: 1, status: 1 });

const TravelAccountingConfigSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    enabled: { type: Boolean, default: false },
    accounts: {
      receivable: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      advances: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      payable: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      revenue: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      ticketRevenue: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      discount: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      taxPayable: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      directCost: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      commissionExpense: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      commissionPayable: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      commissionRecoveryReceivable: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      openingEquity: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      salesPaymentClearing: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      salaryExpense: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      salaryPayable: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      employeeAdvances: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      otherDeductionsPayable: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      officeExpense: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
      deferredRevenue: { type: Schema.Types.ObjectId, ref: "LedgerAccount", default: null },
    },
    recognition: {
      /** Legacy global mode retained for backward compatibility and as the per-key fallback. */
      mode: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
      /** Per-service revenue recognition policy. */
      services: {
        hajj: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
        umrah: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
        visa: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
        flight_ticketing: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
        medical: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
        visit_visa: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
        other: { type: String, enum: ["invoice_issue", "completion"], default: "invoice_issue" },
      },
      approvedAt: { type: Date, default: null },
      approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
      approvalReference: { type: String, default: "" },
      note: { type: String, default: "" },
    },
    wallets: [
      {
        walletId: { type: Schema.Types.ObjectId, ref: "Account", required: true },
        ledgerAccountId: { type: Schema.Types.ObjectId, ref: "LedgerAccount", required: true },
      },
    ],
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedByName: { type: String, default: "" },
  },
  { timestamps: true },
);

const TravelReceiptSchema = new Schema(
  {
    receiptNo: { type: String, required: true, unique: true },
    /** The paying agent; independent from the billed agent on allocated invoices. */
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true },
    payerType: { type: String, enum: ["agent", "direct", "walk_in", "other"], default: "agent" },
    payerName: { type: String, default: "" },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ["cash", "bank", "bkash", "nagad", "rocket"], required: true, default: "cash" },
    walletAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    bankAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    bankName: { type: String, default: "" },
    bankAccount: { type: String, default: "" },
    transactionRef: { type: String, default: "" },
    note: { type: String, default: "" },
    paymentDate: { type: Date, default: Date.now, index: true },
    allocations: [
      {
        invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", required: true },
        passengerId: { type: Schema.Types.ObjectId, ref: "Passenger" },
        amount: { type: Number, required: true, min: 0.01 },
        source: { type: String, enum: ["receipt", "advance"], default: "receipt" },
        appliedAt: { type: Date, default: Date.now },
      },
    ],
    unallocatedAmount: { type: Number, default: 0, min: 0 },
    advanceApplicationKeys: { type: [String], default: [] },
    status: { type: String, enum: ["posted", "reversed"], default: "posted", index: true },
    idempotencyKey: { type: String, unique: true, sparse: true },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversalReason: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
TravelReceiptSchema.index({ agentId: 1, paymentDate: -1 });
TravelReceiptSchema.index({ "allocations.invoiceId": 1 });

const TravelCommissionSchema = new Schema(
  {
    commissionNo: { type: String, required: true, unique: true },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", required: true, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", required: true, index: true },
    purposeCode: { type: String, default: "" },
    serviceType: { type: String, default: "" },
    basisAmount: { type: Number, default: 0, min: 0 },
    rate: { type: Number, default: null },
    commissionType: { type: String, enum: ["percentage", "fixed", "manual"], default: "manual" },
    calculationBasis: { type: String, default: "" },
    ruleId: { type: Schema.Types.ObjectId, ref: "TravelCommissionRule", default: null },
    ruleSnapshot: { type: Schema.Types.Mixed, default: null },
    overrideReason: { type: String, default: "" },
    amount: { type: Number, required: true, min: 0.01 },
    approvalStatus: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", index: true },
    status: { type: String, enum: ["pending", "payable", "partially_paid", "paid", "rejected", "reversed"], default: "pending", index: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User" },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: "" },
    accrualPostedAt: { type: Date, default: null },
    /** Incremented when an accrual is reversed so a later eligibility event can post a fresh accrual. */
    accrualVersion: { type: Number, default: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    outstandingAmount: { type: Number, default: 0, min: 0 },
    idempotencyKey: { type: String, unique: true, sparse: true },
    note: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
TravelCommissionSchema.index({ invoiceId: 1, status: 1 });

const TravelCommissionRecoverySchema = new Schema(
  {
    recoveryNo: { type: String, required: true, unique: true },
    commissionId: { type: Schema.Types.ObjectId, ref: "TravelCommission", required: true, index: true },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", required: true, index: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger" },
    amount: { type: Number, required: true, min: 0.01 },
    outstandingAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ["pending", "partially_recovered", "recovered"], default: "pending", index: true },
    sourceType: { type: String, default: "invoice_adjustment" },
    sourceId: { type: Schema.Types.ObjectId },
    sourceNo: { type: String, default: "" },
    reason: { type: String, default: "" },
    accrualVersion: { type: Number, default: 0 },
    payments: { type: [Schema.Types.Mixed], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    recoveredAt: { type: Date, default: null },
    idempotencyKey: { type: String, unique: true, sparse: true },
  },
  { timestamps: true, collection: "travel_commission_recoveries" },
);

const TravelCommissionPayoutSchema = new Schema(
  {
    payoutNo: { type: String, required: true, unique: true },
    commissionId: { type: Schema.Types.ObjectId, ref: "TravelCommission", required: true, index: true },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", required: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ["cash", "bank", "bkash", "nagad", "rocket"], required: true, default: "cash" },
    walletAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    bankAccountId: { type: Schema.Types.ObjectId, ref: "Account" },
    bankName: { type: String, default: "" },
    bankAccount: { type: String, default: "" },
    transactionRef: { type: String, default: "" },
    note: { type: String, default: "" },
    paymentDate: { type: Date, default: Date.now, index: true },
    status: { type: String, enum: ["posted", "reversed"], default: "posted", index: true },
    idempotencyKey: { type: String, unique: true, sparse: true },
    reversedAt: { type: Date, default: null },
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversalReason: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export const TravelOperationLock = models.TravelOperationLock || model("TravelOperationLock", TravelOperationLockSchema);
export const FlightSmsSetting = models.FlightSmsSetting || model("FlightSmsSetting", FlightSmsSettingSchema);
export const FlightSmsJob = models.FlightSmsJob || model("FlightSmsJob", FlightSmsJobSchema);
export const TravelCounter = models.TravelCounter || model("TravelCounter", TravelCounterSchema);
export const TravelPackage = models.TravelPackage || model("TravelPackage", TravelPackageSchema);
export const TravelSettings = models.TravelSettings || model("TravelSettings", TravelSettingsSchema);
export const TravelAgent = models.TravelAgent || model("TravelAgent", TravelAgentSchema);
export const AgentDocument = models.AgentDocument || model("AgentDocument", AgentDocumentSchema);
export const Passenger = models.Passenger || model("Passenger", PassengerSchema);
export const PassengerTask = models.PassengerTask || model("PassengerTask", PassengerTaskSchema);
const BankDirectorySchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    aliases: { type: [String], default: [] },
    sortOrder: { type: Number, default: 0 },
    isSystem: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const BankDirectory = models.BankDirectory || model("BankDirectory", BankDirectorySchema);
export const MedicalCenter = models.MedicalCenter || model("MedicalCenter", MedicalCenterSchema);
export const TicketDocument = models.TicketDocument || model("TicketDocument", TicketDocumentSchema);
export const MedicalDocument = models.MedicalDocument || model("MedicalDocument", MedicalDocumentSchema);
export const TravelVendor = models.TravelVendor || model("TravelVendor", TravelVendorSchema);
export const VendorCategory = models.VendorCategory || model("VendorCategory", VendorCategorySchema);
export const FlightSegment = models.FlightSegment || model("FlightSegment", FlightSegmentSchema);
export const FlightPassenger = models.FlightPassenger || model("FlightPassenger", FlightPassengerSchema);
export const FlightDocument = models.FlightDocument || model("FlightDocument", FlightDocumentSchema);
export const WorkPurpose = models.WorkPurpose || model("WorkPurpose", WorkPurposeSchema);
export const UmrahGroup = models.UmrahGroup || model("UmrahGroup", UmrahGroupSchema);
export const UmrahGroupMember = models.UmrahGroupMember || model("UmrahGroupMember", UmrahGroupMemberSchema);
export const HajjSeason = models.HajjSeason || model("HajjSeason", HajjSeasonSchema);
export const HajjRegistration = models.HajjRegistration || model("HajjRegistration", HajjRegistrationSchema);
export const TravelInvoice = models.TravelInvoice || model("TravelInvoice", TravelInvoiceSchema);
export const TravelPayment = models.TravelPayment || model("TravelPayment", TravelPaymentSchema);
export const AgentLedgerEntry = models.AgentLedgerEntry || model("AgentLedgerEntry", AgentLedgerEntrySchema);
export const VendorBill = models.VendorBill || model("VendorBill", VendorBillSchema);
export const VendorPayment = models.VendorPayment || model("VendorPayment", VendorPaymentSchema);
export const TravelGroupCost = models.TravelGroupCost || model("TravelGroupCost", TravelGroupCostSchema);
export const TravelCreditNote = models.TravelCreditNote || model("TravelCreditNote", TravelCreditNoteSchema);
export const SalesTravelLink = models.SalesTravelLink || model("SalesTravelLink", SalesTravelLinkSchema);
export const TravelAccountingPeriod = models.TravelAccountingPeriod || model("TravelAccountingPeriod", TravelAccountingPeriodSchema);
export const TravelCompletionRecord = models.TravelCompletionRecord || model("TravelCompletionRecord", TravelCompletionRecordSchema);
export const TravelPayrollPosting = models.TravelPayrollPosting || model("TravelPayrollPosting", TravelPayrollPostingSchema);
export const TravelExpensePosting = models.TravelExpensePosting || model("TravelExpensePosting", TravelExpensePostingSchema);
export const TravelCommissionRecovery = models.TravelCommissionRecovery || model("TravelCommissionRecovery", TravelCommissionRecoverySchema);
export const TravelExpense = models.TravelExpense || model("TravelExpense", TravelExpenseSchema);
export const TravelRefund = models.TravelRefund || model("TravelRefund", TravelRefundSchema);
export const TravelAuditLog = models.TravelAuditLog || model("TravelAuditLog", TravelAuditLogSchema);
export const TravelAccountingConfig = models.TravelAccountingConfig || model("TravelAccountingConfig", TravelAccountingConfigSchema);
export const TravelReceipt = models.TravelReceipt || model("TravelReceipt", TravelReceiptSchema);
export const TravelCommission = models.TravelCommission || model("TravelCommission", TravelCommissionSchema);
export const TravelCommissionPayout = models.TravelCommissionPayout || model("TravelCommissionPayout", TravelCommissionPayoutSchema);

const TravelCommissionRuleSchema = new Schema(
  {
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", required: true, index: true },
    service: { type: String, required: true, index: true },
    packageId: { type: Schema.Types.ObjectId, ref: "TravelPackage", default: null },
    packageName: { type: String, default: "" },
    commissionType: { type: String, enum: ["percentage", "fixed"], required: true },
    commissionValue: { type: Number, required: true, min: 0 },
    calculationBasis: { type: String, enum: ["net_selling", "gross_selling", "service_line"], default: "net_selling" },
    effectiveDate: { type: Date, default: Date.now },
    active: { type: Boolean, default: true, index: true },
    additive: { type: Boolean, default: false },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);
TravelCommissionRuleSchema.index({ agentId: 1, service: 1, active: 1 });

const TravelVendorRateSchema = new Schema(
  {
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", required: true, index: true },
    service: { type: String, required: true, index: true },
    pricingType: { type: String, default: "fixed" },
    baseRate: { type: Number, default: 0, min: 0 },
    fixedAmount: { type: Number, default: 0, min: 0 },
    percentageCharge: { type: Number, default: 0, min: 0 },
    percentageBasis: { type: String, default: "net_selling" },
    additionalFee: { type: Number, default: 0, min: 0 },
    feeIncludedInCost: { type: Boolean, default: false },
    effectiveDate: { type: Date, default: Date.now },
    currency: { type: String, default: "BDT" },
    active: { type: Boolean, default: true },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

const PassengerServiceCostSchema = new Schema(
  {
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", required: true, index: true },
    service: { type: String, required: true, index: true },
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", default: null },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", default: null },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", default: null },
    bookingRef: { type: String, default: "" },
    estimatedCost: { type: Number, default: 0, min: 0 },
    actualCost: { type: Number, default: null },
    additionalFee: { type: Number, default: 0, min: 0 },
    feeIncludedInCost: { type: Boolean, default: false },
    totalDirectCost: { type: Number, default: 0, min: 0 },
    commissionAmount: { type: Number, default: 0, min: 0 },
    vendorBillId: { type: Schema.Types.ObjectId, ref: "VendorBill", default: null },
    paidAmount: { type: Number, default: 0, min: 0 },
    outstandingAmount: { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ["unpaid", "partial", "paid"], default: "unpaid" },
    costStatus: { type: String, enum: ["missing", "unverified", "verified"], default: "missing", index: true },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "cancelled"],
      default: "approved",
      index: true,
    },
    source: {
      type: String,
      enum: ["manual", "pax_auto", "umrah_group", "hajj", "sales_bridge"],
      default: "manual",
    },
    submittedAt: { type: Date, default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    rejectedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancellationReason: { type: String, default: "" },
    serviceItems: { type: [Schema.Types.Mixed], default: [] },
    vendorAllocations: { type: [Schema.Types.Mixed], default: [] },
    advancePayments: { type: [Schema.Types.Mixed], default: [] },
    commissionPlan: { type: Schema.Types.Mixed, default: null },
    notes: { type: String, default: "" },
    isVoided: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export const TravelCommissionRule = models.TravelCommissionRule || model("TravelCommissionRule", TravelCommissionRuleSchema);
export const TravelVendorRate = models.TravelVendorRate || model("TravelVendorRate", TravelVendorRateSchema);
export const PassengerServiceCost = models.PassengerServiceCost || model("PassengerServiceCost", PassengerServiceCostSchema);

const TravelSettlementDocumentSchema = new Schema(
  {
    settlementNo: { type: String, required: true, unique: true },
    settlementType: { type: String, enum: ["agent", "vendor"], required: true, index: true },
    periodType: {
      type: String,
      enum: ["invoice_auto", "individual", "weekly", "monthly", "custom"],
      default: "custom",
    },
    approvalStatus: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected"],
      default: "draft",
      index: true,
    },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", index: true, default: null },
    vendorId: { type: Schema.Types.ObjectId, ref: "TravelVendor", index: true, default: null },
    partyName: { type: String, default: "" },
    partyCode: { type: String, default: "" },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null },
    sourceInvoiceIds: [{ type: Schema.Types.ObjectId, ref: "TravelInvoice" }],
    vendorBillIds: [{ type: Schema.Types.ObjectId, ref: "VendorBill" }],
    commissionIds: [{ type: Schema.Types.ObjectId, ref: "TravelCommission" }],
    passengerIds: [{ type: Schema.Types.ObjectId, ref: "Passenger" }],
    openingBalance: { type: Number, default: 0 },
    totalBilled: { type: Number, default: 0 },
    totalPaid: { type: Number, default: 0 },
    adjustments: { type: Number, default: 0 },
    commissionTotal: { type: Number, default: 0 },
    outstandingBalance: { type: Number, default: 0 },
    closingBalance: { type: Number, default: 0 },
    lineItems: { type: [Schema.Types.Mixed], default: [] },
    notes: { type: String, default: "" },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedByName: { type: String, default: "" },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: "" },
    history: { type: [Schema.Types.Mixed], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdByName: { type: String, default: "" },
  },
  { timestamps: true, collection: "travel_settlements" },
);
TravelSettlementDocumentSchema.index({ settlementType: 1, agentId: 1, vendorId: 1, approvalStatus: 1, createdAt: -1 });
TravelSettlementDocumentSchema.index({ sourceInvoiceIds: 1 });

export const TravelSettlementDocument =
  models.TravelSettlementDocument || model("TravelSettlementDocument", TravelSettlementDocumentSchema);
