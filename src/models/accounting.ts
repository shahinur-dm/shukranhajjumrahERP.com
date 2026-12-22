import { Schema, model, models } from "mongoose";

const TravelOpeningBalanceLineSchema = new Schema(
  {
    accountId: { type: Schema.Types.ObjectId, ref: "LedgerAccount", required: true },
    accountCode: { type: String, default: "" },
    accountName: { type: String, default: "" },
    accountType: { type: String, default: "" },
    debit: { type: Number, default: 0, min: 0 },
    credit: { type: Number, default: 0, min: 0 },
    memo: { type: String, default: "" },
    evidenceReference: { type: String, default: "" },
  },
  { _id: true },
);

const TravelOpeningBalanceSchema = new Schema(
  {
    batchNo: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    asOfDate: { type: Date, required: true, index: true },
    periodKey: { type: String, default: "", index: true },
    status: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "superseded"],
      default: "draft",
      index: true,
    },
    version: { type: Number, default: 1, min: 1 },
    supersedes: { type: Schema.Types.ObjectId, ref: "TravelOpeningBalance", default: null },
    lines: { type: [TravelOpeningBalanceLineSchema], default: [] },
    totalDebit: { type: Number, default: 0 },
    totalCredit: { type: Number, default: 0 },
    difference: { type: Number, default: 0 },
    evidenceReference: { type: String, default: "" },
    notes: { type: String, default: "" },
    documents: { type: [Schema.Types.Mixed], default: [] },
    previousOpenings: { type: [Schema.Types.Mixed], default: [] },
    approvalReference: { type: String, default: "" },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User" },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User" },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: "" },
    approvalHistory: { type: [Schema.Types.Mixed], default: [] },
    idempotencyKey: { type: String, unique: true, sparse: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "travel_opening_balances" },
);
TravelOpeningBalanceSchema.index({ status: 1, asOfDate: -1 });
TravelOpeningBalanceSchema.index({ name: 1, version: 1 });

const TravelReconciliationSchema = new Schema(
  {
    reconciliationNo: { type: String, required: true, unique: true },
    accountId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true },
    walletAccountIds: { type: [Schema.Types.ObjectId], ref: "Account", default: [] },
    sharedLedger: { type: Boolean, default: false },
    ledgerAccountId: { type: Schema.Types.ObjectId, ref: "LedgerAccount", required: true },
    asOfDate: { type: Date, required: true, index: true },
    periodKey: { type: String, default: "", index: true },
    walletOpening: { type: Number, default: 0 },
    walletPeriodNet: { type: Number, default: 0 },
    walletClosing: { type: Number, default: 0 },
    glOpening: { type: Number, default: 0 },
    glPeriodNet: { type: Number, default: 0 },
    glClosing: { type: Number, default: 0 },
    difference: { type: Number, default: 0 },
    openingDifference: { type: Number, default: 0 },
    periodDifference: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected"],
      default: "draft",
      index: true,
    },
    matches: { type: [Schema.Types.Mixed], default: [] },
    unmatched: { type: [Schema.Types.Mixed], default: [] },
    duplicates: { type: [Schema.Types.Mixed], default: [] },
    explanation: { type: String, default: "" },
    evidenceReference: { type: String, default: "" },
    notes: { type: String, default: "" },
    approvalReference: { type: String, default: "" },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User" },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User" },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: "" },
    approvalHistory: { type: [Schema.Types.Mixed], default: [] },
    idempotencyKey: { type: String, unique: true, sparse: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "travel_reconciliations" },
);
TravelReconciliationSchema.index({ accountId: 1, asOfDate: -1 });

const TravelLegacyReconciliationSchema = new Schema(
  {
    issueKey: { type: String, required: true, unique: true },
    issueType: { type: String, required: true, index: true },
    title: { type: String, required: true },
    status: {
      type: String,
      enum: ["open", "pending_approval", "approved", "rejected", "resolved"],
      default: "open",
      index: true,
    },
    originalRecords: { type: [Schema.Types.Mixed], default: [] },
    proposedTreatments: { type: [Schema.Types.Mixed], default: [] },
    selectedTreatment: { type: String, default: "" },
    approvalReference: { type: String, default: "" },
    evidenceReference: { type: String, default: "" },
    notes: { type: String, default: "" },
    actionJournalKeys: { type: [String], default: [] },
    actionSummary: { type: Schema.Types.Mixed, default: {} },
    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User" },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User" },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: "" },
    approvalHistory: { type: [Schema.Types.Mixed], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "travel_legacy_reconciliations" },
);

const TravelPaymentTransferSchema = new Schema(
  {
    transferNo: { type: String, required: true, unique: true },
    fromAccountId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true },
    toAccountId: { type: Schema.Types.ObjectId, ref: "Account", required: true, index: true },
    amount: { type: Number, required: true, min: 0.01 },
    transferDate: { type: Date, default: Date.now, index: true },
    referenceNo: { type: String, default: "" },
    note: { type: String, default: "" },
    journalKey: { type: String, default: "" },
    idempotencyKey: { type: String, unique: true, sparse: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "travel_payment_transfers" },
);

const TravelCostEstimateSchema = new Schema(
  {
    estimateNo: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true },
    invoiceId: { type: Schema.Types.ObjectId, ref: "TravelInvoice", default: null, index: true },
    passengerId: { type: Schema.Types.ObjectId, ref: "Passenger", default: null, index: true },
    agentId: { type: Schema.Types.ObjectId, ref: "TravelAgent", default: null, index: true },
    purposeCode: { type: String, default: "", index: true },
    serviceType: { type: String, default: "", index: true },
    packageId: { type: Schema.Types.ObjectId, ref: "TravelPackage", default: null, index: true },
    umrahGroupId: { type: Schema.Types.ObjectId, ref: "UmrahGroup", default: null, index: true },
    version: { type: Number, default: 1, min: 1 },
    supersedes: { type: Schema.Types.ObjectId, ref: "TravelCostEstimate", default: null },
    isCurrent: { type: Boolean, default: true, index: true },
    status: {
      type: String,
      enum: ["draft", "pending_approval", "approved", "rejected", "superseded"],
      default: "draft",
      index: true,
    },
    estimatedSellingPrice: { type: Number, required: true, min: 0 },
    estimatedCosts: {
      airline: { type: Number, default: 0, min: 0 },
      hotel: { type: Number, default: 0, min: 0 },
      transportation: { type: Number, default: 0, min: 0 },
      visa: { type: Number, default: 0, min: 0 },
      medical: { type: Number, default: 0, min: 0 },
      agentCommission: { type: Number, default: 0, min: 0 },
      other: { type: Number, default: 0, min: 0 },
    },
    totalEstimatedCost: { type: Number, default: 0, min: 0 },
    estimatedProfit: { type: Number, default: 0 },
    notes: { type: String, default: "" },
    approvalReference: { type: String, default: "" },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User" },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    approvedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: "User" },
    rejectedAt: { type: Date, default: null },
    rejectionReason: { type: String, default: "" },
    approvalHistory: { type: [Schema.Types.Mixed], default: [] },
    idempotencyKey: { type: String, unique: true, sparse: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, collection: "travel_cost_estimates" },
);
TravelCostEstimateSchema.index({ invoiceId: 1, version: -1 });
TravelCostEstimateSchema.index({ isCurrent: 1, status: 1 });

export const TravelOpeningBalance =
  models.TravelOpeningBalance || model("TravelOpeningBalance", TravelOpeningBalanceSchema);
export const TravelReconciliation =
  models.TravelReconciliation || model("TravelReconciliation", TravelReconciliationSchema);
export const TravelLegacyReconciliation =
  models.TravelLegacyReconciliation ||
  model("TravelLegacyReconciliation", TravelLegacyReconciliationSchema);
export const TravelPaymentTransfer =
  models.TravelPaymentTransfer || model("TravelPaymentTransfer", TravelPaymentTransferSchema);
export const TravelCostEstimate =
  models.TravelCostEstimate || model("TravelCostEstimate", TravelCostEstimateSchema);
