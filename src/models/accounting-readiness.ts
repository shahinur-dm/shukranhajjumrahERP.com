import { Schema, model, models } from "mongoose";

export const ACCOUNTING_READINESS_CATEGORIES = [
  "coa",
  "mapping",
  "opening",
  "reconciliation",
  "legacy",
  "policy",
  "migration",
  "activation",
] as const;

export const ACCOUNTING_READINESS_DECISIONS = ["pending", "approved", "rejected"] as const;

const ProposedEntrySchema = new Schema(
  {
    accountCode: { type: String, default: "" },
    accountName: { type: String, default: "" },
    debit: { type: Number, default: 0, min: 0 },
    credit: { type: Number, default: 0, min: 0 },
    memo: { type: String, default: "" },
  },
  { _id: false },
);

const AccountingReadinessItemSchema = new Schema(
  {
    key: { type: String, required: true },
    title: { type: String, required: true },
    category: {
      type: String,
      enum: ACCOUNTING_READINESS_CATEGORIES,
      required: true,
      index: true,
    },
    currentStatus: { type: String, default: "open" },
    expectedResult: { type: String, default: "" },
    actualResult: { type: String, default: "" },
    difference: { type: Number, default: 0 },
    rootCause: { type: String, default: "" },
    /** Structured original-record references or a computed source summary. */
    affectedRecords: { type: Schema.Types.Mixed, default: [] },
    affectedCount: { type: Number, default: 0 },
    affectedSummary: { type: String, default: "" },
    proposedResolution: { type: String, default: "" },
    proposedEntries: { type: [ProposedEntrySchema], default: [] },
    evidence: { type: [String], default: [] },
    approvalRequirement: { type: String, default: "" },
    severity: { type: String, enum: ["blocker", "warning", "info"], default: "info" },
    blocking: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 0 },
    decision: {
      type: String,
      enum: ACCOUNTING_READINESS_DECISIONS,
      default: "pending",
      index: true,
    },
    decidedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    decidedByName: { type: String, default: "" },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: "" },
    decisionHistory: { type: [Schema.Types.Mixed], default: [] },
    /** Values the approver saw when the decision was recorded. */
    decisionSnapshot: { type: Schema.Types.Mixed, default: null },
    /** True when a refresh changed the computed item after a decision was recorded. */
    decisionStale: { type: Boolean, default: false },
    lastComputedAt: { type: Date, default: null },
  },
  { _id: true },
);

const AccountingReadinessPackageSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    title: { type: String, required: true, default: "Travel Accounting Financial Approval Package" },
    status: {
      type: String,
      enum: ["draft", "pending", "partially_approved", "approved", "rejected"],
      default: "draft",
      index: true,
    },
    generatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    generatedByName: { type: String, default: "" },
    generatedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    items: { type: [AccountingReadinessItemSchema], default: [] },
    /** Count-only readiness snapshot taken when the package was generated. */
    summary: { type: Schema.Types.Mixed, default: {} },
    activationReady: { type: Boolean, default: false },
    blockerCount: { type: Number, default: 0 },
    policyGapCount: { type: Number, default: 0 },
    approvalHistory: { type: [Schema.Types.Mixed], default: [] },
  },
  { timestamps: true, collection: "travel_accounting_readiness_packages" },
);

AccountingReadinessPackageSchema.index({ status: 1, generatedAt: -1 });

export const AccountingReadinessPackage =
  models.AccountingReadinessPackage ||
  model("AccountingReadinessPackage", AccountingReadinessPackageSchema);
