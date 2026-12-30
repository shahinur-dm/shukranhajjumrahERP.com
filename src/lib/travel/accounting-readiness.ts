import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { roundMoney } from "@/lib/travel/money";
import { TRAVEL_ACCOUNT_ROLES } from "@/lib/travel/accounting";
import {
  RECOGNITION_SERVICE_KEYS,
  RECOGNITION_SERVICE_LABELS,
  configuredRecognitionServices,
  normalizeRecognitionMode,
  resolveRecognitionServiceMode,
  type RecognitionPolicyConfig,
  type RecognitionServices,
} from "@/lib/travel/recognition-policy";
import {
  CHART_OF_ACCOUNTS_TEMPLATE,
  CHART_OF_ACCOUNTS_TEMPLATE_NAME,
  evaluateTemplate,
  type LeanLedgerAccount,
} from "@/lib/travel/chart-of-accounts";
import { computeReconciliation } from "@/lib/travel/reconciliation";
import { computeLegacyIssues } from "@/lib/travel/legacy-reconciliation";
import { Account, JournalEntry, LedgerAccount } from "@/models";
import {
  PassengerTask,
  TravelAccountingConfig,
  TravelAgent,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  VendorBill,
  VendorPayment,
} from "@/models/travel";

export const READINESS_FULL_RANGE = { from: "2000-01-01", to: "2100-12-31" } as const;
const READINESS_RANGE_FROM = new Date(`${READINESS_FULL_RANGE.from}T00:00:00+06:00`);
const READINESS_RANGE_TO = new Date(`${READINESS_FULL_RANGE.to}T23:59:59.999+06:00`);

const COVERAGE_JOURNAL_SOURCE_TYPES = [
  "TravelInvoice",
  "TravelPayment",
  "VendorBill",
  "VendorPayment",
  "TravelAgent",
  "TravelReceipt",
] as const;

export type ReadinessCategory =
  | "coa"
  | "mapping"
  | "opening"
  | "reconciliation"
  | "legacy"
  | "policy"
  | "migration"
  | "activation";
export type ReadinessSeverity = "blocker" | "warning" | "info";

export type ReadinessProposedEntry = {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  memo: string;
};

export type ReadinessItem = {
  key: string;
  title: string;
  category: ReadinessCategory;
  currentStatus: string;
  expectedResult: string;
  actualResult: string;
  difference: number;
  rootCause: string;
  affectedRecords: unknown[];
  affectedCount: number;
  affectedSummary: string;
  proposedResolution: string;
  proposedEntries: ReadinessProposedEntry[];
  evidence: string[];
  approvalRequirement: string;
  severity: ReadinessSeverity;
  blocking: boolean;
  sortOrder: number;
};

export type ReadinessCoverageSource = {
  key: string;
  label: string;
  sourceType: string;
  total: number;
  covered: number;
  uncovered: number;
  journalCount: number | null;
};

export type AccountingReadinessSummary = {
  coa: {
    existingCount: number;
    presentCount: number;
    templateCount: number;
    missingCount: number;
    conflictsCount: number;
    systemFlaggedCount: number;
    status: string;
  };
  mapping: {
    configFound: boolean;
    enabled: boolean;
    rolesTotal: number;
    rolesValid: number;
    roleIssueCount: number;
    missingRoles: string[];
    invalidRoles: Array<{ role: string; reason: string }>;
    walletsTotal: number;
    walletsValid: number;
    walletIssueCount: number;
    walletMappingComplete: boolean;
    status: string;
  };
  opening: {
    debit: number;
    credit: number;
    difference: number;
    balanced: boolean;
    accountCount: number;
  };
  journal: {
    total: number;
    posted: number;
    unbalanced: number;
    sourceDuplicateGroups: number;
  };
  walletGl: {
    mappingEnabled: boolean;
    walletTotal: number;
    mappedWalletTotal: number;
    glTotal: number;
    difference: number;
    helperDifference: number;
    balanced: boolean;
    mappedLedgerCount: number;
    unmappedWalletCount: number;
    unmatchedWalletEntries: number;
    glLinesWithoutWallet: number;
    duplicateWalletGroups: number;
    mismatchedLedgerGroups: number;
  };
  balanceSheet: {
    assets: number;
    liabilities: number;
    equity: number;
    currentEarnings: number;
    totalLiabilitiesAndEquity: number;
    difference: number;
    balanced: boolean;
    postedJournals: number;
  };
  coverage: {
    total: number;
    covered: number;
    uncovered: number;
    bySource: ReadinessCoverageSource[];
  };
  legacy: {
    openCount: number;
    openRecordCount: number;
    openAmount: number;
    totalCount: number;
    statuses: Record<string, number>;
  };
  policy: {
    recognitionMode: string;
    recognitionApproved: boolean;
    recognitionApprovedAt: string | null;
    recognitionApprovalReference: string;
    configuredCompletionServices: string[];
    completionServices: string[];
    unimplementedCount: number;
    policyGapCount: number;
    items: Array<{ key: string; title: string; currentStatus: string }>;
  };
};

export type AccountingReadinessActivation = {
  ready: boolean;
  status: string;
  blockerCount: number;
  blockers: Array<{
    key: string;
    title: string;
    category: ReadinessCategory;
    currentStatus: string;
    difference: number;
    affectedCount: number;
  }>;
  policyGaps: Array<{ key: string; title: string }>;
  note: string;
};

export type AccountingReadiness = {
  generatedAt: string;
  range: { from: string; to: string; timezone: string };
  summary: AccountingReadinessSummary;
  items: ReadinessItem[];
  activation: AccountingReadinessActivation;
};

type LedgerRow = {
  _id: unknown;
  code: string;
  name: string;
  type: string;
  openingBalance?: number | null;
  isSystem?: boolean | null;
  isActive?: boolean | null;
  allowPosting?: boolean | null;
};

type ConfigRow = {
  enabled?: boolean | null;
  accounts?: Record<string, unknown> | null;
  wallets?: Array<{ walletId?: unknown; ledgerAccountId?: unknown }> | null;
  recognition?: RecognitionPolicyConfig;
  updatedAt?: Date | string | null;
} | null;

type WalletRow = { _id: unknown; name?: string | null; type?: string | null };

type PostedIntegrityRow = {
  summary?: Array<{ posted?: number; unbalanced?: number }>;
  samples?: Array<{
    _id?: unknown;
    entryNo?: string;
    entryDate?: Date | string;
    sourceType?: string;
    sourceId?: string;
    action?: string;
    debit?: number;
    credit?: number;
  }>;
};

type DuplicateStatsRow = {
  count?: Array<{ n?: number }>;
  samples?: Array<{
    _id?: { sourceType?: string; sourceId?: string; action?: string };
    count?: number;
    entryNos?: string[];
  }>;
};

type CoverageGroupRow = { _id?: string; journalCount?: number; sourceIds?: string[] };

type RoleIssue = {
  role: string;
  accountId: string | null;
  reason: string;
};

type WalletIssue = {
  walletId: string;
  name: string;
  type: string;
  ledgerAccountId: string | null;
  ledgerAccountCode: string | null;
  reason: string;
};

type LegacyIssueRow = {
  issueKey: string;
  title: string;
  amount: number;
  recordCount: number;
  discrepancy: string;
  originalRecords: Array<Record<string, unknown>>;
  proposedTreatments: Array<{ code?: string; label?: string; description?: string; requires?: string[] }>;
  status: string;
  selectedTreatment?: string;
  approvalReference?: string;
  notes?: string;
  rejectionReason?: string;
  actionJournalKeys?: string[];
};

function money(value: number) {
  return `BDT ${roundMoney(value).toFixed(2)}`;
}

function isoOrNull(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toObjectIds(values: unknown): mongoose.Types.ObjectId[] {
  const seen = new Set<string>();
  const ids: mongoose.Types.ObjectId[] = [];
  if (!Array.isArray(values)) return ids;
  for (const value of values) {
    const text = String(value || "").trim();
    if (!text || seen.has(text) || !mongoose.isValidObjectId(text)) continue;
    seen.add(text);
    ids.push(new mongoose.Types.ObjectId(text));
  }
  return ids;
}

type ReadinessItemDraft = Omit<ReadinessItem, "sortOrder">;

function readinessItem(input: {
  key: string;
  title: string;
  category: ReadinessCategory;
  currentStatus: string;
  expectedResult: string;
  actualResult: string;
  difference?: number;
  rootCause?: string;
  affectedRecords?: unknown[];
  affectedCount?: number;
  affectedSummary?: string;
  proposedResolution?: string;
  proposedEntries?: ReadinessProposedEntry[];
  evidence?: string[];
  approvalRequirement?: string;
  severity: ReadinessSeverity;
  blocking: boolean;
}): ReadinessItemDraft {
  return {
    key: input.key,
    title: input.title,
    category: input.category,
    currentStatus: input.currentStatus,
    expectedResult: input.expectedResult,
    actualResult: input.actualResult,
    difference: roundMoney(input.difference || 0),
    rootCause: input.rootCause || "",
    affectedRecords: input.affectedRecords || [],
    affectedCount: input.affectedCount || 0,
    affectedSummary: input.affectedSummary || "",
    proposedResolution: input.proposedResolution || "",
    proposedEntries: input.proposedEntries || [],
    evidence: input.evidence || [],
    approvalRequirement: input.approvalRequirement || "",
    severity: input.severity,
    blocking: input.blocking,
  };
}

function pushLegacyItemInput(
  issue: LegacyIssueRow,
) {
  const resolved = issue.status === "resolved";
  const nothingOutstanding = issue.recordCount === 0;
  const blocking = !resolved && !nothingOutstanding;
  const difference = blocking ? roundMoney(issue.amount) : 0;
  const cappedRecords = issue.originalRecords.slice(0, 200);
  const truncated = issue.originalRecords.length > cappedRecords.length;
  const treatments = issue.proposedTreatments
    .map((treatment) => `${treatment.label || treatment.code || "treatment"}: ${treatment.description || ""}`.trim())
    .join(" | ");
  const currentStatus = resolved ? "resolved" : nothingOutstanding ? "ready" : issue.status;
  const evidence = [
    `Legacy issue key: ${issue.issueKey}`,
    `Legacy workflow status: ${issue.status}`,
    `Selected treatment: ${issue.selectedTreatment || "none"}`,
    `Approval reference: ${issue.approvalReference || "none"}`,
  ];
  if (issue.rejectionReason) evidence.push(`Rejection reason: ${issue.rejectionReason}`);
  if (issue.actionJournalKeys?.length) evidence.push(`Action journal keys: ${issue.actionJournalKeys.join(", ")}`);
  if (truncated) evidence.push(`Affected record references are limited to the first ${cappedRecords.length} of ${issue.originalRecords.length}.`);

  return readinessItem({
    key: `legacy:${issue.issueKey}`,
    title: issue.title,
    category: "legacy",
    currentStatus,
    expectedResult:
      "No unresolved legacy item remains. Each affected record has an approved treatment, supporting evidence and, where applicable, a balanced posted journal.",
    actualResult: resolved
      ? `Legacy workflow marked this issue resolved. Workflow records considered: ${issue.recordCount} (${money(issue.amount)}). ${issue.discrepancy}`
      : nothingOutstanding
        ? `No outstanding records. Legacy workflow status: ${issue.status}. ${issue.discrepancy}`
        : `Legacy workflow status: ${issue.status}. ${issue.recordCount} record(s) totalling ${money(issue.amount)} require a still-unapplied treatment. ${issue.discrepancy}`,
    difference,
    rootCause: blocking || resolved ? issue.discrepancy : "",
    affectedRecords: cappedRecords,
    affectedCount: issue.recordCount,
    affectedSummary: `${issue.recordCount} original record(s); ${money(issue.amount)} at issue${truncated ? `; showing first ${cappedRecords.length} reference(s)` : ""}.`,
    proposedResolution: blocking
      ? `Select and apply one approved treatment in the Legacy Reconciliation workflow (which is outside this package): ${treatments || "see the Legacy Reconciliation page."}`
      : resolved
        ? "No further action from this package. The separate Legacy Reconciliation workflow records the resolution."
        : "No outstanding records; no further action from this package.",
    evidence,
    approvalRequirement:
      "Approval in this package acknowledges the legacy item only. The correction requires an approved treatment in Legacy Reconciliation with supporting evidence and a complete accounting mapping; this package never posts journals or edits legacy records.",
    severity: blocking ? "blocker" : "info",
    blocking,
  });
}

export async function computeAccountingReadiness(): Promise<AccountingReadiness> {
  if (mongoose.connection.readyState !== 1) await connectDB();

  const [
    ledgerRowsRaw,
    configRaw,
    activeWalletsRaw,
    totalJournals,
    postedNetRowsRaw,
    postedIntegrityRaw,
    duplicateStatsRaw,
    coverageGroupsRaw,
    reconciliationResult,
    legacyIssuesRaw,
    sourceTotals,
  ] = await Promise.all([
    LedgerAccount.find({}).sort({ code: 1 }).lean(),
    TravelAccountingConfig.findOne({ key: "default" }).lean(),
    Account.find({ isActive: { $ne: false } }).select("name type").lean(),
    JournalEntry.countDocuments({}),
    JournalEntry.aggregate([
      { $match: { status: "posted" } },
      { $unwind: "$lines" },
      {
        $group: {
          _id: "$lines.accountId",
          net: {
            $sum: {
              $subtract: [
                { $ifNull: ["$lines.debit", 0] },
                { $ifNull: ["$lines.credit", 0] },
              ],
            },
          },
        },
      },
    ]),
    JournalEntry.aggregate([
      { $match: { status: "posted" } },
      {
        $project: {
          entryNo: 1,
          entryDate: 1,
          sourceType: 1,
          sourceId: 1,
          action: 1,
          debit: { $sum: "$lines.debit" },
          credit: { $sum: "$lines.credit" },
        },
      },
      {
        $facet: {
          summary: [
            {
              $group: {
                _id: null,
                posted: { $sum: 1 },
                unbalanced: {
                  $sum: {
                    $cond: [
                      { $gt: [{ $abs: { $subtract: ["$debit", "$credit"] } }, 0.01] },
                      1,
                      0,
                    ],
                  },
                },
              },
            },
          ],
          samples: [
            {
              $match: {
                $expr: { $gt: [{ $abs: { $subtract: ["$debit", "$credit"] } }, 0.01] },
              },
            },
            { $sort: { entryDate: 1 } },
            { $limit: 20 },
          ],
        },
      },
    ]),
    JournalEntry.aggregate([
      {
        $match: {
          status: "posted",
          sourceType: { $exists: true, $nin: ["", null] },
          sourceId: { $exists: true, $nin: ["", null] },
        },
      },
      {
        $group: {
          _id: { sourceType: "$sourceType", sourceId: "$sourceId", action: "$action" },
          count: { $sum: 1 },
          entryNos: { $push: "$entryNo" },
        },
      },
      { $match: { count: { $gt: 1 } } },
      {
        $facet: {
          count: [{ $count: "n" }],
          samples: [{ $sort: { count: -1 } }, { $limit: 20 }],
        },
      },
    ]),
    JournalEntry.aggregate([
      {
        $match: {
          status: "posted",
          sourceType: { $in: [...COVERAGE_JOURNAL_SOURCE_TYPES] },
          sourceId: { $exists: true, $ne: "" },
        },
      },
      {
        $group: {
          _id: "$sourceType",
          journalCount: { $sum: 1 },
          sourceIds: { $addToSet: "$sourceId" },
        },
      },
    ]),
    computeReconciliation(READINESS_RANGE_FROM, READINESS_RANGE_TO),
    computeLegacyIssues(),
    Promise.all([
      TravelInvoice.countDocuments({ isVoided: { $ne: true } }),
      TravelPayment.countDocuments({ isReversed: { $ne: true } }),
      VendorBill.countDocuments({ isVoided: { $ne: true } }),
      VendorPayment.countDocuments({ isReversed: { $ne: true } }),
      TravelAgent.countDocuments({ isDeleted: { $ne: true }, openingBalance: { $ne: 0 } }),
      TravelReceipt.countDocuments({ status: { $ne: "reversed" } }),
      PassengerTask.countDocuments({ taskType: "medical", medicalFee: { $gt: 0 } }),
    ]),
  ]);

  const ledgerRows = ledgerRowsRaw as unknown as LedgerRow[];
  const config = configRaw as unknown as ConfigRow;
  const activeWallets = activeWalletsRaw as unknown as WalletRow[];
  const postedIntegrityRow = (postedIntegrityRaw[0] || {}) as PostedIntegrityRow;
  const postedSummary = postedIntegrityRow.summary?.[0];
  const postedCount = Number(postedSummary?.posted || 0);
  const unbalancedCount = Number(postedSummary?.unbalanced || 0);
  const unbalancedSamples = postedIntegrityRow.samples || [];
  const postedNetByAccount = (postedNetRowsRaw || []) as Array<{ _id?: unknown; net?: number }>;
  const duplicateRow = (duplicateStatsRaw[0] || {}) as DuplicateStatsRow;
  const duplicateGroupCount = Number(duplicateRow.count?.[0]?.n || 0);
  const duplicateSamples = duplicateRow.samples || [];
  const coverageGroups = coverageGroupsRaw as unknown as CoverageGroupRow[];
  const legacyIssues = legacyIssuesRaw as unknown as LegacyIssueRow[];
  const [invoiceTotal, paymentTotal, vendorBillTotal, vendorPaymentTotal, agentOpeningTotal, receiptTotal, medicalTaskTotal] =
    sourceTotals;

  // ---------- Coverage of historical source documents by posted journals ----------
  const coverageJournalCounts = new Map(
    coverageGroups.map((row) => [String(row._id || ""), Number(row.journalCount || 0)]),
  );
  const sourceIdsFor = (sourceType: string) =>
    toObjectIds(coverageGroups.find((row) => String(row._id) === sourceType)?.sourceIds || []);
  const invoiceObjectIds = sourceIdsFor("TravelInvoice");
  const vendorBillObjectIds = sourceIdsFor("VendorBill");
  const [
    invoiceCoveredRaw,
    paymentCoveredRaw,
    vendorBillCoveredRaw,
    vendorPaymentCoveredRaw,
    agentOpeningCoveredRaw,
    receiptCoveredRaw,
    medicalCoveredRaw,
  ] = await Promise.all([
    TravelInvoice.countDocuments({ isVoided: { $ne: true }, _id: { $in: invoiceObjectIds } }),
    TravelPayment.countDocuments({ isReversed: { $ne: true }, _id: { $in: sourceIdsFor("TravelPayment") } }),
    VendorBill.countDocuments({ isVoided: { $ne: true }, _id: { $in: vendorBillObjectIds } }),
    VendorPayment.countDocuments({ isReversed: { $ne: true }, _id: { $in: sourceIdsFor("VendorPayment") } }),
    TravelAgent.countDocuments({
      isDeleted: { $ne: true },
      openingBalance: { $ne: 0 },
      _id: { $in: sourceIdsFor("TravelAgent") },
    }),
    TravelReceipt.countDocuments({ status: { $ne: "reversed" }, _id: { $in: sourceIdsFor("TravelReceipt") } }),
    PassengerTask.find({ taskType: "medical", medicalFee: { $gt: 0 } })
      .select("passengerId medicalFee serviceInvoiceId medicalVendorBillId")
      .lean(),
  ]);
  const medicalTasks = medicalCoveredRaw as unknown as Array<{
    passengerId?: unknown;
    medicalFee?: number;
    serviceInvoiceId?: unknown;
    medicalVendorBillId?: unknown;
  }>;
  const medicalBills = await VendorBill.find({
    _id: { $in: vendorBillObjectIds },
    isVoided: { $ne: true },
    serviceType: { $regex: /^medical$/i },
  }).select("passengerId totalCost").lean() as Array<{ passengerId?: unknown; totalCost?: number }>;
  const medicalCoveredCount = medicalTasks.filter((task) => {
    if (task.serviceInvoiceId || task.medicalVendorBillId) return true;
    const fee = roundMoney(Number(task.medicalFee || 0));
    return medicalBills.some((bill) => String(bill.passengerId || "") === String(task.passengerId || "") && Math.abs(roundMoney(Number(bill.totalCost || 0)) - fee) <= 0.01);
  }).length;

  const coverageSources: ReadinessCoverageSource[] = [
    {
      key: "invoices",
      label: "Travel invoices",
      sourceType: "TravelInvoice",
      total: invoiceTotal,
      covered: Math.min(invoiceTotal, invoiceCoveredRaw),
      uncovered: Math.max(0, invoiceTotal - invoiceCoveredRaw),
      journalCount: coverageJournalCounts.get("TravelInvoice") || 0,
    },
    {
      key: "payments",
      label: "Travel payment receipts",
      sourceType: "TravelPayment",
      total: paymentTotal,
      covered: Math.min(paymentTotal, paymentCoveredRaw),
      uncovered: Math.max(0, paymentTotal - paymentCoveredRaw),
      journalCount: coverageJournalCounts.get("TravelPayment") || 0,
    },
    {
      key: "vendorBills",
      label: "Vendor bills",
      sourceType: "VendorBill",
      total: vendorBillTotal,
      covered: Math.min(vendorBillTotal, vendorBillCoveredRaw),
      uncovered: Math.max(0, vendorBillTotal - vendorBillCoveredRaw),
      journalCount: coverageJournalCounts.get("VendorBill") || 0,
    },
    {
      key: "vendorPayments",
      label: "Vendor payments",
      sourceType: "VendorPayment",
      total: vendorPaymentTotal,
      covered: Math.min(vendorPaymentTotal, vendorPaymentCoveredRaw),
      uncovered: Math.max(0, vendorPaymentTotal - vendorPaymentCoveredRaw),
      journalCount: coverageJournalCounts.get("VendorPayment") || 0,
    },
    {
      key: "agentOpenings",
      label: "Agent opening balances",
      sourceType: "TravelAgent",
      total: agentOpeningTotal,
      covered: Math.min(agentOpeningTotal, agentOpeningCoveredRaw),
      uncovered: Math.max(0, agentOpeningTotal - agentOpeningCoveredRaw),
      journalCount: coverageJournalCounts.get("TravelAgent") || 0,
    },
    {
      key: "receipts",
      label: "Agent receipts",
      sourceType: "TravelReceipt",
      total: receiptTotal,
      covered: Math.min(receiptTotal, receiptCoveredRaw),
      uncovered: Math.max(0, receiptTotal - receiptCoveredRaw),
      journalCount: coverageJournalCounts.get("TravelReceipt") || 0,
    },
    {
      key: "medicalTasks",
      label: "Medical tasks with fees",
      sourceType: "PassengerTask (via linked invoice or vendor bill)",
      total: medicalTaskTotal,
      covered: Math.min(medicalTaskTotal, medicalCoveredCount),
      uncovered: Math.max(0, medicalTaskTotal - medicalCoveredCount),
      journalCount: null,
    },
  ];
  const coverageTotal = coverageSources.reduce((sum, row) => sum + row.total, 0);
  const coverageCovered = coverageSources.reduce((sum, row) => sum + row.covered, 0);
  const coverageUncovered = coverageSources.reduce((sum, row) => sum + row.uncovered, 0);

  // ---------- Chart of accounts ----------
  const coaEvaluation = evaluateTemplate(ledgerRows as unknown as LeanLedgerAccount[]);
  const missingCoa = coaEvaluation.missing;
  const conflictsCoa = coaEvaluation.conflicts;
  const systemFlaggedAccounts = ledgerRows.filter((row) => Boolean(row.isSystem));
  const coaIssueCount = missingCoa.length + conflictsCoa.length;
  const coaAffectedRecords = [
    ...missingCoa.map((entry) => ({
      kind: "missing_template_account",
      code: entry.code,
      name: entry.name,
      type: entry.type,
      category: entry.category,
    })),
    ...conflictsCoa.map((conflict) => ({
      kind: "template_code_conflict",
      code: conflict.entry.code,
      name: conflict.entry.name,
      expectedType: conflict.entry.type,
      existingId: conflict.existing._id,
      existingCode: conflict.existing.code,
      existingName: conflict.existing.name,
      existingType: conflict.existing.type,
    })),
  ];
  const coaReady = coaIssueCount === 0;
  const coaRootCauses: string[] = [];
  if (missingCoa.length) coaRootCauses.push("The default chart of accounts template has not been fully initialized.");
  if (conflictsCoa.length) coaRootCauses.push("One or more template account codes already exist with a different account type.");
  const coaEvidence = [
    `Template: ${CHART_OF_ACCOUNTS_TEMPLATE_NAME} (${CHART_OF_ACCOUNTS_TEMPLATE.length} accounts)`,
    `Ledger accounts present: ${ledgerRows.length}; template present: ${coaEvaluation.presentCount}`,
    `System-flagged ledger accounts: ${systemFlaggedAccounts.length}`,
  ];
  if (systemFlaggedAccounts.length) {
    coaEvidence.push(
      `System-flagged codes: ${systemFlaggedAccounts
        .map((row) => row.code)
        .sort()
        .slice(0, 100)
        .join(", ")}`,
    );
  }

  // ---------- Posting mapping ----------
  const configFound = Boolean(config);
  const mappingEnabled = Boolean(config?.enabled);
  const ledgerById = new Map(ledgerRows.map((row) => [String(row._id), row]));
  const accountMap = (config?.accounts || {}) as Record<string, unknown>;
  const roleIssues: RoleIssue[] = [];
  for (const role of TRAVEL_ACCOUNT_ROLES) {
    const rawAccountId = accountMap[role];
    const accountId = rawAccountId ? String(rawAccountId) : "";
    if (!accountId) {
      roleIssues.push({ role, accountId: null, reason: "not_assigned" });
      continue;
    }
    const ledger = ledgerById.get(accountId);
    if (!ledger) {
      roleIssues.push({ role, accountId, reason: "ledger_account_not_found" });
      continue;
    }
    if (ledger.isActive === false) {
      roleIssues.push({ role, accountId, reason: "ledger_account_inactive" });
      continue;
    }
    if (ledger.allowPosting === false) {
      roleIssues.push({ role, accountId, reason: "posting_not_allowed" });
    }
  }
  const validRoleCount = TRAVEL_ACCOUNT_ROLES.length - roleIssues.length;
  const missingRoleNames = roleIssues
    .filter((issue) => issue.reason === "not_assigned" || issue.reason === "ledger_account_not_found")
    .map((issue) => issue.role);
  const invalidRoleRecords = roleIssues
    .filter((issue) => issue.reason === "ledger_account_inactive" || issue.reason === "posting_not_allowed")
    .map((issue) => ({ role: issue.role, reason: issue.reason }));
  const mappingReady = mappingEnabled && roleIssues.length === 0;

  // ---------- Wallet-to-ledger mapping ----------
  const configWallets = config?.wallets || [];
  const walletToLedger = new Map(
    configWallets.map((wallet) => [String(wallet.walletId || ""), String(wallet.ledgerAccountId || "")]),
  );
  const walletIssues: WalletIssue[] = [];
  for (const wallet of activeWallets) {
    const walletId = String(wallet._id);
    const mappedLedgerId = walletToLedger.get(walletId) || "";
    if (!mappedLedgerId) {
      walletIssues.push({
        walletId,
        name: String(wallet.name || ""),
        type: String(wallet.type || ""),
        ledgerAccountId: null,
        ledgerAccountCode: null,
        reason: "mapping_missing",
      });
      continue;
    }
    const ledger = ledgerById.get(mappedLedgerId);
    if (!ledger) {
      walletIssues.push({
        walletId,
        name: String(wallet.name || ""),
        type: String(wallet.type || ""),
        ledgerAccountId: mappedLedgerId,
        ledgerAccountCode: null,
        reason: "ledger_account_not_found",
      });
      continue;
    }
    let reason = "";
    if (ledger.type !== "asset") reason = "wallet_ledger_not_asset";
    else if (ledger.isActive === false) reason = "ledger_account_inactive";
    else if (ledger.allowPosting === false) reason = "posting_not_allowed";
    if (reason) {
      walletIssues.push({
        walletId,
        name: String(wallet.name || ""),
        type: String(wallet.type || ""),
        ledgerAccountId: mappedLedgerId,
        ledgerAccountCode: ledger.code,
        reason,
      });
    }
  }
  const walletMappingReady = mappingEnabled && walletIssues.length === 0;

  // ---------- Opening trial balance (same sign convention as financial reports) ----------
  let openingDebit = 0;
  let openingCredit = 0;
  const openingRecords: Array<{
    accountId: string;
    code: string;
    name: string;
    type: string;
    openingBalance: number;
    side: "debit" | "credit";
    amount: number;
  }> = [];
  for (const account of ledgerRows) {
    const opening = roundMoney(Number(account.openingBalance || 0));
    if (Math.abs(opening) <= 0.005) continue;
    const debitNature = account.type === "asset" || account.type === "expense";
    const onDebitSide = (opening > 0) === debitNature;
    const amount = Math.abs(opening);
    if (onDebitSide) openingDebit = roundMoney(openingDebit + amount);
    else openingCredit = roundMoney(openingCredit + amount);
    openingRecords.push({
      accountId: String(account._id),
      code: String(account.code || ""),
      name: String(account.name || ""),
      type: String(account.type || ""),
      openingBalance: opening,
      side: onDebitSide ? "debit" : "credit",
      amount,
    });
  }
  const openingDifference = roundMoney(openingDebit - openingCredit);
  const openingReady = Math.abs(openingDifference) <= 0.01;

  // ---------- Balance sheet from ledger openings + posted journal lines ----------
  const netByAccount = new Map<string, number>();
  for (const row of postedNetByAccount) {
    netByAccount.set(String(row._id || ""), Number(row.net || 0));
  }
  const derivedBalances = ledgerRows.map((account) => ({
    _id: String(account._id),
    code: String(account.code || ""),
    name: String(account.name || ""),
    type: String(account.type || ""),
    balance: roundMoney(Number(account.openingBalance || 0) + (netByAccount.get(String(account._id)) || 0)),
  }));
  const totalAssets = roundMoney(
    derivedBalances.filter((row) => row.type === "asset").reduce((sum, row) => sum + row.balance, 0),
  );
  const totalLiabilities = roundMoney(
    -derivedBalances.filter((row) => row.type === "liability").reduce((sum, row) => sum + row.balance, 0),
  );
  const totalEquity = roundMoney(
    -derivedBalances.filter((row) => row.type === "equity").reduce((sum, row) => sum + row.balance, 0),
  );
  const cumulativeIncome = roundMoney(
    -derivedBalances.filter((row) => row.type === "income").reduce((sum, row) => sum + row.balance, 0),
  );
  const cumulativeExpense = roundMoney(
    derivedBalances.filter((row) => row.type === "expense").reduce((sum, row) => sum + row.balance, 0),
  );
  const currentEarnings = roundMoney(cumulativeIncome - cumulativeExpense);
  const totalLiabilitiesAndEquity = roundMoney(totalLiabilities + totalEquity + currentEarnings);
  const balanceSheetDifference = roundMoney(totalAssets - totalLiabilitiesAndEquity);
  const balanceSheetReady = Math.abs(balanceSheetDifference) <= 0.01;
  const nonZeroBalanceAccounts = derivedBalances.filter((row) => Math.abs(row.balance) > 0.005).length;

  // ---------- Wallet vs GL reconciliation ----------
  const walletTotalAll = roundMoney(
    reconciliationResult.accounts.reduce((sum, account) => sum + Number(account.closing || 0), 0),
  );
  const mappedWalletTotal = roundMoney(reconciliationResult.totals.walletClosing);
  const glTotal = roundMoney(reconciliationResult.totals.glClosing);
  const walletGlDifference = roundMoney(walletTotalAll - glTotal);
  const helperDifference = roundMoney(reconciliationResult.totals.difference);
  const unmappedWalletAccounts = reconciliationResult.accounts.filter((account) => !account.mapped);
  const unmatchedWalletEntryCount = reconciliationResult.accounts.reduce(
    (sum, account) => sum + Number(account.unmatchedCount || 0),
    0,
  );
  const glLinesWithoutWalletCount = reconciliationResult.glLinesWithoutWallet.length;
  const duplicateWalletGroups = reconciliationResult.duplicates.length;
  const mismatchedLedgerGroups = reconciliationResult.ledgerGroups.filter((group) => !group.balanced);
  const walletGlReady =
    walletMappingReady &&
    unmappedWalletAccounts.length === 0 &&
    Math.abs(walletGlDifference) <= 0.01 &&
    unmatchedWalletEntryCount === 0 &&
    glLinesWithoutWalletCount === 0;

  // ---------- Coverage wording helpers ----------
  const coverageSummaryText = coverageSources
    .filter((row) => row.uncovered > 0)
    .map((row) => `${row.label}: ${row.uncovered}/${row.total} uncovered`)
    .join("; ");
  const coverageEvidence = [
    `Source filters: invoices and vendor bills non-voided; payments and vendor payments non-reversed; agent openings non-zero and not deleted; receipts not reversed; medical tasks with medicalFee > 0.`,
    `Coverage uses direct posted-journal sourceType/sourceId matching; medical tasks are considered covered only through a linked service invoice or vendor bill that has a posted journal.`,
    `Journal counts by source type: ${coverageSources
      .filter((row) => row.journalCount !== null)
      .map((row) => `${row.sourceType}=${row.journalCount}`)
      .join(", ")}`,
    `Total journal documents: ${totalJournals}; posted: ${postedCount}.`,
  ];

  // ---------- Policies ----------
  const recognition = config?.recognition ?? null;
  const recognitionMode = normalizeRecognitionMode(recognition?.mode);
  const recognitionApprovedAt = isoOrNull(recognition?.approvedAt);
  const recognitionApprovalReference = String(recognition?.approvalReference || "").trim();
  const recognitionNote = String(recognition?.note || "");
  const configuredRecognition: RecognitionServices = configuredRecognitionServices(recognition);
  const effectiveRecognition: RecognitionServices = Object.fromEntries(
    RECOGNITION_SERVICE_KEYS.map((key) => [key, resolveRecognitionServiceMode(recognition, key)]),
  ) as RecognitionServices;
  const configuredCompletionServices = RECOGNITION_SERVICE_KEYS.filter(
    (key) => configuredRecognition[key] === "completion",
  );
  const effectiveCompletionServices = RECOGNITION_SERVICE_KEYS.filter(
    (key) => effectiveRecognition[key] === "completion",
  );
  const unapprovedCompletionServices = configuredCompletionServices.filter(
    (key) => effectiveRecognition[key] !== "completion",
  );
  const recognitionApprovalMissing =
    configuredCompletionServices.length > 0 && (!recognitionApprovedAt || !recognitionApprovalReference);
  const recognitionPolicyReady = !recognitionApprovalMissing && unapprovedCompletionServices.length === 0;
  const recognitionRootCause = recognitionPolicyReady
    ? ""
    : unapprovedCompletionServices.length > 0
      ? `Per-service completion mode is configured for ${configuredCompletionServices.map((key) => RECOGNITION_SERVICE_LABELS[key]).join(", ")} but the policy approval timestamp is missing, so effective mode falls back to invoice_issue for ${unapprovedCompletionServices.map((key) => RECOGNITION_SERVICE_LABELS[key]).join(", ")}.${recognitionApprovalReference ? "" : " The approval reference is also missing."}`
      : `Per-service completion mode is approved for ${effectiveCompletionServices.map((key) => RECOGNITION_SERVICE_LABELS[key]).join(", ")} but the policy approval reference is missing.`;
  const recognitionConfiguredSummary = RECOGNITION_SERVICE_KEYS.map(
    (key) => `${RECOGNITION_SERVICE_LABELS[key]}=${configuredRecognition[key]}`,
  ).join(", ");
  const recognitionEffectiveSummary = RECOGNITION_SERVICE_KEYS.map(
    (key) => `${RECOGNITION_SERVICE_LABELS[key]}=${effectiveRecognition[key]}`,
  ).join(", ");
  const recognitionApprovalSummary = `Approval: ${
    recognitionApprovedAt ? `approved ${recognitionApprovedAt}` : "no approval timestamp recorded"
  }; approval reference: ${recognitionApprovalReference || "none"}${recognitionNote ? `; note: ${recognitionNote}` : ""}.`;
  const recognitionServiceRecords = RECOGNITION_SERVICE_KEYS.map((key) => ({
    service: key,
    label: RECOGNITION_SERVICE_LABELS[key],
    configuredMode: configuredRecognition[key],
    effectiveMode: effectiveRecognition[key],
    completionApproved: effectiveRecognition[key] === "completion",
  }));

  const items: ReadinessItem[] = [];
  const addItem = (draft: ReadinessItemDraft) => {
    items.push({ ...draft, sortOrder: items.length + 1 });
  };

  addItem(
    readinessItem({
      key: "coa-template",
      title: "Chart of accounts template completeness",
      category: "coa",
      currentStatus: coaReady ? "ready" : "blocked",
      expectedResult:
        "Every account in the default chart of accounts template exists with the correct code and account type, and no template code conflicts with an existing account type.",
      actualResult: `${ledgerRows.length} ledger account(s) present; ${coaEvaluation.presentCount}/${CHART_OF_ACCOUNTS_TEMPLATE.length} template account(s) present; ${missingCoa.length} missing; ${conflictsCoa.length} code conflict(s); ${systemFlaggedAccounts.length} system-flagged account(s).`,
      difference: coaIssueCount,
      rootCause: coaRootCauses.join(" "),
      affectedRecords: coaAffectedRecords,
      affectedCount: coaIssueCount,
      affectedSummary: `${missingCoa.length} missing template account(s), ${conflictsCoa.length} code conflict(s).`,
      proposedResolution:
        "Initialize the missing default accounts from the Chart of Accounts template and resolve code conflicts manually through the Chart of Accounts and Accounting Mapping pages. This center does not create or modify ledger accounts.",
      evidence: coaEvidence,
      approvalRequirement:
        "Finance manager approval of the chart-of-accounts remediation plan. Accounts are created only through the controlled Chart of Accounts workflow.",
      severity: coaReady ? "info" : "blocker",
      blocking: !coaReady,
    }),
  );

  addItem(
    readinessItem({
      key: "accounting-mapping",
      title: "Accounting mapping configuration and posting roles",
      category: "mapping",
      currentStatus: mappingReady ? "ready" : "blocked",
      expectedResult:
        "TravelAccountingConfig exists, is enabled, and every travel posting role resolves to an existing active ledger account that allows direct posting.",
      actualResult: `Mapping ${mappingEnabled ? "enabled" : "disabled"}; configuration ${configFound ? "present" : "missing"}; ${validRoleCount}/${TRAVEL_ACCOUNT_ROLES.length} role(s) resolve to an existing active posting-enabled ledger account.${
        roleIssues.length
          ? ` Missing or invalid roles: ${roleIssues
              .map((issue) => `${issue.role} (${issue.reason})`)
              .join(", ")}.`
          : ""
      }`,
      difference: roleIssues.length,
      rootCause: [
        configFound ? "" : "The default TravelAccountingConfig document is missing.",
        mappingEnabled ? "" : "The accounting mapping is disabled, so automated GL posting is inactive.",
        roleIssues.length
          ? `${roleIssues.length} mapping role(s) are unassigned or reference a missing, inactive or non-postable ledger account.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      affectedRecords: roleIssues,
      affectedCount: roleIssues.length,
      affectedSummary: `${roleIssues.length} role mapping issue(s): ${missingRoleNames.length} unassigned/missing and ${invalidRoleRecords.length} inactive/non-postable.`,
      proposedResolution:
        "Assign every posting role to an existing active posting-enabled ledger account and enable accounting mapping through the Accounting Mapping page. This center does not change mapping or enable posting.",
      evidence: [
        `TravelAccountingConfig document: ${configFound ? "present" : "missing"}`,
        `Mapping enabled: ${mappingEnabled ? "yes" : "no"}`,
        `Valid roles: ${validRoleCount}/${TRAVEL_ACCOUNT_ROLES.length}`,
        `Config last updated: ${isoOrNull(config?.updatedAt) || "unknown"}`,
      ],
      approvalRequirement:
        "Finance manager acknowledgement. Mapping and enablement changes are performed only through the controlled Accounting Mapping workflow.",
      severity: mappingReady ? "info" : "blocker",
      blocking: !mappingReady,
    }),
  );

  addItem(
    readinessItem({
      key: "wallet-mapping",
      title: "Wallet-to-ledger mapping completeness",
      category: "mapping",
      currentStatus: walletMappingReady ? "ready" : "blocked",
      expectedResult:
        "Every active wallet/payment account is mapped to an existing, active, posting-enabled ledger account of type asset, and the accounting mapping is enabled.",
      actualResult: `${activeWallets.length} active wallet/payment account(s); ${walletIssues.length} mapping issue(s); mapping ${mappingEnabled ? "enabled" : "disabled"}.${
        walletIssues.length
          ? ` Issues: ${walletIssues
              .slice(0, 10)
              .map((issue) => `${issue.name || issue.walletId} (${issue.reason})`)
              .join("; ")}${walletIssues.length > 10 ? "; ..." : ""}.`
          : ""
      }`,
      difference: walletIssues.length,
      rootCause: [
        mappingEnabled ? "" : "The accounting mapping is disabled.",
        walletIssues.length
          ? `${walletIssues.length} active wallet/payment account(s) are not mapped to a valid active asset ledger account.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      affectedRecords: walletIssues,
      affectedCount: walletIssues.length,
      affectedSummary: `${activeWallets.length - walletIssues.length}/${activeWallets.length} active wallet(s) validly mapped; ${walletIssues.length} issue(s).`,
      proposedResolution:
        "Map each active wallet/payment account to an existing active posting-enabled asset ledger account and enable mapping through Accounting Mapping. This center does not change mapping or balances.",
      evidence: [
        `Active wallet/payment accounts: ${activeWallets.length}`,
        `Configured wallet mappings: ${configWallets.length}`,
        "Wallet ledger accounts must be active asset accounts that allow posting (mapping API rule).",
      ],
      approvalRequirement:
        "Finance manager acknowledgement. Wallet mapping changes are applied only through the controlled Accounting Mapping workflow.",
      severity: walletMappingReady ? "info" : "blocker",
      blocking: !walletMappingReady,
    }),
  );

  addItem(
    readinessItem({
      key: "opening-trial-balance",
      title: "Opening trial balance",
      category: "opening",
      currentStatus: openingReady ? "ready" : "blocked",
      expectedResult:
        "Approved ledger opening balances produce equal total opening debits and credits using the financial-reports sign convention (asset/expense debit-nature; liability/equity/income credit-nature).",
      actualResult: `Opening debit ${money(openingDebit)}; opening credit ${money(openingCredit)}; difference ${money(openingDifference)} (debit minus credit); ${openingRecords.length} ledger account(s) carry a non-zero opening balance.`,
      difference: openingDifference,
      rootCause: openingReady
        ? ""
        : "Ledger opening balances do not net to zero debit and credit under the account-type sign convention.",
      affectedRecords: openingRecords.slice(0, 100),
      affectedCount: openingRecords.length,
      affectedSummary: `${openingRecords.length} account(s) with opening balances${openingRecords.length > 100 ? "; first 100 shown" : ""}.`,
      proposedResolution:
        "Correct the opening balance batch through the Opening Balances workflow (submit, independent approval and re-approval) and refresh this package. This center does not change ledger openings or post a balancing entry.",
      evidence: [
        "Sign convention: asset and expense openings are debit-nature; liability, equity and income openings are credit-nature (the same convention as the financial reports route).",
        `Ledger accounts checked: ${ledgerRows.length}`,
      ],
      approvalRequirement:
        "Finance manager acknowledgement. Opening balance corrections require the controlled Opening Balances submission and independent approval workflow.",
      severity: openingReady ? "info" : "blocker",
      blocking: !openingReady,
    }),
  );

  addItem(
    readinessItem({
      key: "journal-integrity",
      title: "Posted journal debit/credit integrity",
      category: "reconciliation",
      currentStatus: unbalancedCount === 0 ? "ready" : "blocked",
      expectedResult: "Every posted journal has equal debit and credit line totals.",
      actualResult: `${postedCount} posted journal(s) checked (${totalJournals} journal document(s) exist); ${unbalancedCount} posted journal(s) are unbalanced.`,
      difference: unbalancedCount,
      rootCause: unbalancedCount ? "One or more posted journals have line debit totals that do not equal line credit totals." : "",
      affectedRecords: unbalancedSamples.map((row) => ({
        journalId: String(row._id || ""),
        entryNo: String(row.entryNo || ""),
        entryDate: isoOrNull(row.entryDate),
        sourceType: String(row.sourceType || ""),
        sourceId: String(row.sourceId || ""),
        action: String(row.action || ""),
        debit: roundMoney(Number(row.debit || 0)),
        credit: roundMoney(Number(row.credit || 0)),
        difference: roundMoney(Number(row.debit || 0) - Number(row.credit || 0)),
      })),
      affectedCount: unbalancedCount,
      affectedSummary: `${unbalancedCount} unbalanced posted journal(s); up to 20 sample(s) shown.`,
      proposedResolution:
        "Review each unbalanced journal and correct it only through the authorized reversal/repost workflow. This center never modifies or posts journals.",
      evidence: [
        "All posted journals were checked regardless of date; draft journals are excluded.",
        "Affected record references are limited to a sample of 20 unbalanced journals.",
      ],
      approvalRequirement:
        "Finance manager acknowledgement. Journal corrections require a separate authorized reversal/repost workflow with supporting evidence.",
      severity: unbalancedCount ? "blocker" : "info",
      blocking: unbalancedCount > 0,
    }),
  );

  addItem(
    readinessItem({
      key: "journal-source-duplicates",
      title: "Posted journal source duplicates",
      category: "reconciliation",
      currentStatus: duplicateGroupCount === 0 ? "ready" : "blocked",
      expectedResult:
        "No source document has more than one posted journal for the same sourceType, sourceId and action. Genuine reversals are distinguished by their reversal action.",
      actualResult: `${postedCount} posted journal(s) checked; ${duplicateGroupCount} sourceType/sourceId/action group(s) have more than one posted journal.`,
      difference: duplicateGroupCount,
      rootCause: duplicateGroupCount
        ? "More than one posted journal shares the same sourceType, sourceId and action; this may be a duplicate posting or an unversioned legacy posting."
        : "",
      affectedRecords: duplicateSamples.map((row) => ({
        sourceType: String(row._id?.sourceType || ""),
        sourceId: String(row._id?.sourceId || ""),
        action: String(row._id?.action || ""),
        postedJournalCount: Number(row.count || 0),
        entryNos: Array.isArray(row.entryNos) ? row.entryNos.slice(0, 10) : [],
      })),
      affectedCount: duplicateGroupCount,
      affectedSummary: `${duplicateGroupCount} duplicate source group(s); up to 20 groups shown with sample journal numbers.`,
      proposedResolution:
        "Review each duplicate group and reverse or reclassify only through the authorized workflow. This center does not reverse or delete journals.",
      evidence: [
        "Grouping key: sourceType + sourceId + action, posted journals only; reversal journals use a ':reversal' action suffix.",
        "Affected record references are limited to a sample of 20 duplicate groups.",
      ],
      approvalRequirement:
        "Finance manager review and acknowledgement of duplicate source postings before activation.",
      severity: duplicateGroupCount ? "blocker" : "info",
      blocking: duplicateGroupCount > 0,
    }),
  );

  addItem(
    readinessItem({
      key: "wallet-gl-reconciliation",
      title: "Wallet versus journal-derived GL reconciliation",
      category: "reconciliation",
      currentStatus: walletGlReady ? "ready" : "blocked",
      expectedResult:
        "Accounting mapping is enabled and complete; wallet closing balances equal journal-derived GL closing balances for mapped ledgers, and every wallet movement and GL cash line matches by source reference, direction and amount across full history.",
      actualResult: `Mapping ${mappingEnabled ? "enabled" : "disabled"}. Wallet closing total (all ${reconciliationResult.accounts.length} wallet account(s), full history) ${money(walletTotalAll)}; mapped-wallet total used by the reconciliation helper ${money(mappedWalletTotal)}; journal-derived GL for mapped ledgers ${money(glTotal)}; difference (all wallets minus GL) ${money(walletGlDifference)}; helper difference (mapped wallets minus GL) ${money(helperDifference)}. ${unmappedWalletAccounts.length} wallet account(s) have no ledger mapping; ${unmatchedWalletEntryCount} wallet movement(s) have no matching GL line by source reference; ${glLinesWithoutWalletCount} GL cash line(s) have no matching wallet movement; ${mismatchedLedgerGroups.length} mapped ledger group(s) differ; ${duplicateWalletGroups} duplicate wallet movement group(s).`,
      difference: walletGlDifference,
      rootCause: [
        mappingEnabled ? "" : "TravelAccountingConfig.enabled is false, so automated posting may be skipped and wallet/GL reconciliation is not valid for activation.",
        unmappedWalletAccounts.length ? `${unmappedWalletAccounts.length} wallet account(s) have no ledger mapping.` : "",
        Math.abs(walletGlDifference) > 0.01 || Math.abs(helperDifference) > 0.01
          ? "Wallet movements and/or wallet opening positions are not fully reflected in the posted journals of the mapped GL accounts."
          : "",
        unmatchedWalletEntryCount || glLinesWithoutWalletCount
          ? "Wallet movements and GL cash lines do not fully match by source reference, direction and amount even though their totals may agree."
          : "",
        mismatchedLedgerGroups.length ? `${mismatchedLedgerGroups.length} mapped ledger group(s) have a non-zero difference.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      affectedRecords: [
        ...mismatchedLedgerGroups.map((group) => ({
          kind: "ledger_group_difference",
          ledgerAccountId: group.ledgerAccountId,
          ledgerCode: group.ledgerCode,
          ledgerName: group.ledgerName,
          walletClosing: group.walletClosing,
          glClosing: group.glClosing,
          difference: group.difference,
          sharedLedger: group.sharedLedger,
        })),
        ...unmappedWalletAccounts.slice(0, 50).map((account) => ({
          kind: "wallet_unmapped",
          walletAccountId: account.accountId,
          name: account.name,
          type: account.type,
          closing: account.closing,
        })),
        ...reconciliationResult.unmatchedWalletEntries.slice(0, 30).map((entry) => ({
          kind: "unmatched_wallet_entry",
          ...entry,
        })),
        ...reconciliationResult.glLinesWithoutWallet.slice(0, 30).map((line) => ({
          kind: "gl_line_without_wallet",
          ...line,
        })),
      ],
      affectedCount:
        mismatchedLedgerGroups.length +
        unmappedWalletAccounts.length +
        unmatchedWalletEntryCount +
        glLinesWithoutWalletCount +
        duplicateWalletGroups,
      affectedSummary: `${mismatchedLedgerGroups.length} ledger group difference(s), ${unmappedWalletAccounts.length} unmapped wallet(s), ${unmatchedWalletEntryCount} unmatched wallet entry(ies), ${glLinesWithoutWalletCount} unmatched GL cash line(s)${unmatchedWalletEntryCount + glLinesWithoutWalletCount > 60 ? "; affected-record detail is sampled" : ""}.`,
      proposedResolution:
        "Enable and complete the accounting mapping, then investigate and resolve each difference through the Reconciliation page and the approved source-posting workflows. This center does not create journals, change wallet balances or alter mapping.",
      evidence: [
        `Reconciliation range: ${READINESS_FULL_RANGE.from} to ${READINESS_FULL_RANGE.to} (Asia/Dhaka); generated ${reconciliationResult.generatedAt}`,
        `Helper: mappingEnabled=${reconciliationResult.mappingEnabled}; mappingComplete=${reconciliationResult.mappingComplete}; mappedLedgerCount=${reconciliationResult.totals.mappedLedgerCount}`,
        "Reconciliation helper: unmatched wallet entries and GL lines are each capped at 1000 in its response; duplicates are capped at 500.",
        "Wallet closing includes every cash/bank/mobile account returned by the reconciliation helper, including unmapped and inactive accounts.",
      ],
      approvalRequirement:
        "Finance manager acknowledgement of the reconciliation status and remediation plan. Differences are resolved only through the controlled Reconciliation and source-posting workflows.",
      severity: walletGlReady ? "info" : "blocker",
      blocking: !walletGlReady,
    }),
  );

  addItem(
    readinessItem({
      key: "balance-sheet",
      title: "Balance sheet equation",
      category: "reconciliation",
      currentStatus: balanceSheetReady ? "ready" : "blocked",
      expectedResult:
        "Derived total assets equal total liabilities plus equity plus current earnings (difference within 0.01) using ledger opening balances and all posted journal lines.",
      actualResult: `Assets ${money(totalAssets)}; liabilities ${money(totalLiabilities)}; equity ${money(totalEquity)}; current earnings ${money(currentEarnings)}; liabilities + equity + current earnings ${money(totalLiabilitiesAndEquity)}; imbalance ${money(balanceSheetDifference)}. Derived from ledger opening balances plus ${postedCount} posted journal(s); ${nonZeroBalanceAccounts} ledger account(s) carry a non-zero derived balance.`,
      difference: balanceSheetDifference,
      rootCause: balanceSheetReady
        ? ""
        : "The opening trial balance is unbalanced and/or posted journals are unbalanced; the residual is not automatically allocated to retained earnings.",
      affectedRecords: [],
      affectedCount: nonZeroBalanceAccounts,
      affectedSummary: `${nonZeroBalanceAccounts} ledger account(s) currently carry a derived balance (all ledger accounts were included in the calculation).`,
      proposedResolution:
        "Resolve the underlying opening balance and journal differences through their controlled workflows, then refresh this package. This center does not post a balancing or retained-earnings entry.",
      evidence: [
        "Derived from LedgerAccount.openingBalance plus all posted journal lines (all dates), following the financial-reports balance sheet logic and sign convention.",
        `Posted journals applied: ${postedCount}; ledger accounts: ${ledgerRows.length}.`,
        "Draft journals are excluded; with no journals the calculation uses opening balances only.",
      ],
      approvalRequirement:
        "Finance manager acknowledgement. Any correcting entry requires a separate approved posting workflow.",
      severity: balanceSheetReady ? "info" : "blocker",
      blocking: !balanceSheetReady,
    }),
  );

  addItem(
    readinessItem({
      key: "historical-transaction-coverage",
      title: "Historical transaction GL coverage",
      category: "migration",
      currentStatus: coverageUncovered === 0 ? "ready" : "blocked",
      expectedResult:
        "Every historical financial source record is represented by at least one posted journal under the established sourceType/sourceId convention, directly or through an approved backfill, before activation.",
      actualResult:
        coverageUncovered === 0
          ? `All ${coverageTotal} relevant source record(s) have direct posted-journal coverage. ${coverageSources.map((row) => `${row.label}: ${row.total} total, ${row.covered} covered`).join("; ")}.`
          : `${coverageUncovered} of ${coverageTotal} relevant source record(s) have no direct posted-journal coverage. ${coverageSummaryText}. ${coverageSources.map((row) => `${row.label}: ${row.total} total, ${row.covered} covered`).join("; ")}.`,
      difference: coverageUncovered,
      rootCause: coverageUncovered
        ? "Source documents exist without a posted journal under the established sourceType/sourceId convention. Historical/pre-accounting data and postings skipped while accounting mapping was disabled are the typical causes."
        : "",
      affectedRecords: coverageSources,
      affectedCount: coverageUncovered,
      affectedSummary: coverageSources
        .map((row) => `${row.label}: ${row.total - row.covered} uncovered of ${row.total}`)
        .join("; "),
      proposedResolution:
        "Complete the controlled migration or legacy backfill for each uncovered source through Opening Balances, Legacy Reconciliation or the relevant approved source workflow, or record an approved exemption. This center does not post or migrate records.",
      evidence: coverageEvidence,
      approvalRequirement:
        "Finance manager approval of the historical migration/exemption plan. Individual backfills require their own workflow authorization and balanced mapping.",
      severity: coverageUncovered ? "blocker" : "info",
      blocking: coverageUncovered > 0,
    }),
  );

  for (const issue of legacyIssues) addItem(pushLegacyItemInput(issue));

  addItem(
    readinessItem({
      key: "policy:per-service-revenue-recognition",
      title: "Per-service revenue recognition policy",
      category: "policy",
      currentStatus: recognitionPolicyReady ? "ready" : "warning",
      expectedResult:
        "Per-service revenue recognition is configured in TravelAccountingConfig.recognition.services; every service resolves to a valid mode, and any completion-mode service has a recorded approval timestamp and approval reference.",
      actualResult: `Implemented. Per-service modes are stored in TravelAccountingConfig.recognition.services and resolved per service through the shared recognition-policy helper. Configured modes: ${recognitionConfiguredSummary}. Effective modes: ${recognitionEffectiveSummary}. ${recognitionApprovalSummary} Configured completion service(s): ${configuredCompletionServices.map((key) => RECOGNITION_SERVICE_LABELS[key]).join(", ") || "none"}; effectively in completion: ${effectiveCompletionServices.map((key) => RECOGNITION_SERVICE_LABELS[key]).join(", ") || "none"}.`,
      difference: 0,
      rootCause: recognitionRootCause,
      affectedRecords: recognitionServiceRecords,
      affectedCount: recognitionServiceRecords.length,
      affectedSummary: `${configuredCompletionServices.length} configured completion service(s); ${effectiveCompletionServices.length} effective completion service(s); approval ${recognitionApprovedAt ? "recorded" : "not recorded"}; approval reference ${recognitionApprovalReference || "missing"}.`,
      proposedResolution: recognitionPolicyReady
        ? "Keep the per-service recognition modes and approval record under review in Accounting Settings / Policy Management. This readiness center does not change the policy, recognition mode or postings."
        : "Review the per-service recognition settings and record a valid approval timestamp and reference for every completion-mode service through Accounting Settings / Policy Management. Until then, completion is not effective for unapproved services; this center does not change the policy or postings.",
      evidence: [
        `Global recognition mode: ${recognitionMode}`,
        `Approval timestamp: ${recognitionApprovedAt || "none recorded"}`,
        `Approval reference: ${recognitionApprovalReference || "none"}`,
        recognitionNote ? `Policy note: ${recognitionNote}` : "Policy note: none",
        "Per-service recognition is implemented in TravelAccountingConfig.recognition.services and resolved through the shared recognition-policy helper; approval is required before completion mode becomes effective.",
      ],
      approvalRequirement:
        "Finance policy owner approval of the per-service recognition policy in Accounting Settings / Policy Management. Package approval records acknowledgement only and does not change the policy.",
      severity: recognitionPolicyReady ? "info" : "warning",
      blocking: false,
    }),
  );

  addItem(
    readinessItem({
      key: "policy:commission-future-offset",
      title: "Commission future-offset policy",
      category: "policy",
      currentStatus: "pending_policy_decision",
      expectedResult:
        "A finance-approved policy defines whether approved commissions may be offset against future receivables or payouts, with configuration and posting behavior that enforces it.",
      actualResult:
        "Not implemented; policy decision pending. The accounting policies status lists future commission offset as pending_policy_decision (implemented: false). TravelAccountingConfig has no future-offset or carry-forward policy field, and current commission handling is event-based (approval/accrual, payout and recovery). No future-period offset is configured or enforced.",
      difference: 0,
      rootCause:
        "Policy decision pending; feature not implemented. No future-offset policy, configuration or enforcement exists in the commission workflow or TravelAccountingConfig.",
      affectedRecords: [],
      affectedCount: 0,
      affectedSummary: "No system records track a commission future-offset policy; the feature is not implemented.",
      proposedResolution:
        "Decide and document the policy. Keep future offset disabled initially; paid-commission recovery continues through the existing recovery receivable workflow. Any future-offset implementation requires a separate controlled change. This readiness center does not implement or post offsets.",
      evidence: [
        "Accounting Settings policy status: pending_policy_decision; implemented=false.",
        "TravelAccountingConfig has accounts, per-service recognition and wallets; no commission future-offset policy field is defined.",
        `Commission mapping roles: commissionExpense=${accountMap.commissionExpense ? "mapped" : "unmapped"}, commissionPayable=${accountMap.commissionPayable ? "mapped" : "unmapped"}, commissionRecoveryReceivable=${accountMap.commissionRecoveryReceivable ? "mapped" : "unmapped"}.`,
      ],
      approvalRequirement:
        "Finance policy owner acknowledgement/decision on the limitation. Package approval records acknowledgement only; it does not implement future-offset behavior.",
      severity: "warning",
      blocking: false,
    }),
  );

  addItem(
    readinessItem({
      key: "policy:shared-credit-tax",
      title: "Shared-credit tax policy",
      category: "policy",
      currentStatus: "not_implemented",
      expectedResult:
        "A finance-approved policy defines tax treatment for shared credits or shared invoice allocations, with configuration and posting behavior that enforces it.",
      actualResult:
        "Not implemented. The accounting policies status lists shared-credit tax adjustment as not_implemented (implemented: false). No shared-credit tax policy or configuration field exists in TravelAccountingConfig; invoice tax is stored at the invoice level and credit notes currently apply no shared tax adjustment. A policy decision and tax configuration are required first.",
      difference: 0,
      rootCause:
        "Feature not implemented. No shared-credit tax policy, configuration or enforcement exists in the current system.",
      affectedRecords: [],
      affectedCount: 0,
      affectedSummary: "No system records track a shared-credit tax policy; the feature is not implemented.",
      proposedResolution:
        "Keep shared-credit tax adjustment out of automated accounting until a policy and tax configuration are approved and implemented through a separate controlled change. This readiness center does not implement or post tax adjustments.",
      evidence: [
        "Accounting Settings policy status: not_implemented; implemented=false.",
        "TravelAccountingConfig has accounts, per-service recognition and wallets; no shared-credit tax policy field is defined.",
        `Tax payable mapping role: ${accountMap.taxPayable ? "mapped" : "unmapped"}.`,
        "Credit notes currently apply no shared tax adjustment.",
      ],
      approvalRequirement:
        "Finance policy owner acknowledgement of the limitation. Package approval records acknowledgement only; it does not implement shared-credit tax behavior.",
      severity: "warning",
      blocking: false,
    }),
  );

  const policyItems = items.filter((item) => item.category === "policy");
  const policyGaps = policyItems
    .filter((item) => item.currentStatus !== "ready")
    .map((item) => ({ key: item.key, title: item.title }));
  const unimplementedPolicyCount = policyItems.filter((item) =>
    ["unimplemented", "not_implemented", "pending_policy_decision"].includes(item.currentStatus),
  ).length;
  const blockingItems = items.filter((item) => item.blocking);

  addItem(
    readinessItem({
      key: "activation-readiness",
      title: "Activation readiness — mandatory blockers",
      category: "activation",
      currentStatus: blockingItems.length ? "blocked" : policyGaps.length ? "warning" : "ready",
      expectedResult:
        "All mandatory readiness blockers are cleared: complete COA, enabled and complete mapping, balanced openings and journals, reconciled wallet/GL, balanced balance sheet, no unresolved legacy issues and full historical journal coverage.",
      actualResult: blockingItems.length
        ? `${blockingItems.length} mandatory blocker(s) remain: ${blockingItems
            .slice(0, 10)
            .map((item) => item.title)
            .join("; ")}${blockingItems.length > 10 ? `; plus ${blockingItems.length - 10} more` : ""}.${
            policyGaps.length ? ` Policy gap(s) also require policy-owner acknowledgement: ${policyGaps.map((gap) => gap.title).join("; ")}.` : ""
          }`
        : policyGaps.length
          ? `No mandatory data/integrity blocker detected. Policy gap(s) still require acknowledgement: ${policyGaps.map((gap) => gap.title).join("; ")}.`
          : "No mandatory blocker detected. Production activation still requires package approval and a separate controlled change.",
      difference: blockingItems.length,
      rootCause: blockingItems.length
        ? "One or more readiness checks above are blocked."
        : policyGaps.length
          ? "One or more policy items require policy-owner acknowledgement."
          : "",
      affectedRecords: blockingItems.map((item) => ({
        key: item.key,
        title: item.title,
        category: item.category,
        currentStatus: item.currentStatus,
        difference: item.difference,
        affectedCount: item.affectedCount,
        blocking: item.blocking,
      })),
      affectedCount: blockingItems.length,
      affectedSummary: `${blockingItems.length} mandatory blocker(s); ${policyGaps.length} policy gap(s).`,
      proposedResolution:
        "Resolve each listed blocker through its own controlled workflow, refresh this package, obtain independent approvals, then perform production activation as a separate controlled change. This center never posts journals, runs migrations or activates accounting.",
      evidence: [
        `Mandatory blocker keys: ${blockingItems.map((item) => item.key).join(", ") || "none"}`,
        `Policy gap keys: ${policyGaps.map((gap) => gap.key).join(", ") || "none"}`,
        "This is a status summary only; there is no balance-now, auto-fix or activation action in the readiness center.",
      ],
      approvalRequirement:
        "Acknowledgement of the blocker list only. Approving this item does not activate accounting, authorize postings or replace production change control.",
      severity: blockingItems.length ? "blocker" : policyGaps.length ? "warning" : "info",
      blocking: false,
    }),
  );

  const legacyItems = items.filter((item) => item.category === "legacy");
  const openLegacyItems = legacyItems.filter((item) => item.blocking);
  const legacyStatuses: Record<string, number> = {};
  for (const item of legacyItems) {
    const status = item.currentStatus;
    legacyStatuses[status] = (legacyStatuses[status] || 0) + 1;
  }

  const summary: AccountingReadinessSummary = {
    coa: {
      existingCount: ledgerRows.length,
      presentCount: coaEvaluation.presentCount,
      templateCount: CHART_OF_ACCOUNTS_TEMPLATE.length,
      missingCount: missingCoa.length,
      conflictsCount: conflictsCoa.length,
      systemFlaggedCount: systemFlaggedAccounts.length,
      status: coaReady ? "ready" : "blocked",
    },
    mapping: {
      configFound,
      enabled: mappingEnabled,
      rolesTotal: TRAVEL_ACCOUNT_ROLES.length,
      rolesValid: validRoleCount,
      roleIssueCount: roleIssues.length,
      missingRoles: missingRoleNames,
      invalidRoles: invalidRoleRecords,
      walletsTotal: activeWallets.length,
      walletsValid: activeWallets.length - walletIssues.length,
      walletIssueCount: walletIssues.length,
      walletMappingComplete: walletIssues.length === 0,
      status: mappingReady && walletMappingReady ? "ready" : "blocked",
    },
    opening: {
      debit: openingDebit,
      credit: openingCredit,
      difference: openingDifference,
      balanced: openingReady,
      accountCount: openingRecords.length,
    },
    journal: {
      total: totalJournals,
      posted: postedCount,
      unbalanced: unbalancedCount,
      sourceDuplicateGroups: duplicateGroupCount,
    },
    walletGl: {
      mappingEnabled,
      walletTotal: walletTotalAll,
      mappedWalletTotal,
      glTotal,
      difference: walletGlDifference,
      helperDifference,
      balanced: walletGlReady,
      mappedLedgerCount: reconciliationResult.totals.mappedLedgerCount,
      unmappedWalletCount: unmappedWalletAccounts.length,
      unmatchedWalletEntries: unmatchedWalletEntryCount,
      glLinesWithoutWallet: glLinesWithoutWalletCount,
      duplicateWalletGroups,
      mismatchedLedgerGroups: mismatchedLedgerGroups.length,
    },
    balanceSheet: {
      assets: totalAssets,
      liabilities: totalLiabilities,
      equity: totalEquity,
      currentEarnings,
      totalLiabilitiesAndEquity,
      difference: balanceSheetDifference,
      balanced: balanceSheetReady,
      postedJournals: postedCount,
    },
    coverage: {
      total: coverageTotal,
      covered: coverageCovered,
      uncovered: coverageUncovered,
      bySource: coverageSources,
    },
    legacy: {
      openCount: openLegacyItems.length,
      openRecordCount: openLegacyItems.reduce((sum, item) => sum + item.affectedCount, 0),
      openAmount: roundMoney(openLegacyItems.reduce((sum, item) => sum + item.difference, 0)),
      totalCount: legacyItems.length,
      statuses: legacyStatuses,
    },
    policy: {
      recognitionMode,
      recognitionApproved: Boolean(recognitionApprovedAt),
      recognitionApprovedAt,
      recognitionApprovalReference,
      configuredCompletionServices: configuredCompletionServices.map((key) => RECOGNITION_SERVICE_LABELS[key]),
      completionServices: effectiveCompletionServices.map((key) => RECOGNITION_SERVICE_LABELS[key]),
      unimplementedCount: unimplementedPolicyCount,
      policyGapCount: policyGaps.length,
      items: policyItems.map((item) => ({ key: item.key, title: item.title, currentStatus: item.currentStatus })),
    },
  };

  const activation: AccountingReadinessActivation = {
    ready: blockingItems.length === 0,
    status: blockingItems.length ? "blocked" : "ready",
    blockerCount: blockingItems.length,
    blockers: blockingItems.map((item) => ({
      key: item.key,
      title: item.title,
      category: item.category,
      currentStatus: item.currentStatus,
      difference: item.difference,
      affectedCount: item.affectedCount,
    })),
    policyGaps,
    note: "Readiness is advisory and read-only. Approval does not post journals, run migrations or activate accounting; production activation remains a separate controlled step.",
  };

  return {
    generatedAt: new Date().toISOString(),
    range: { from: READINESS_FULL_RANGE.from, to: READINESS_FULL_RANGE.to, timezone: "Asia/Dhaka" },
    summary,
    items,
    activation,
  };
}
