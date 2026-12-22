import { isValidObjectId } from "mongoose";
import {
  buildEstimateVariance,
  computeInvoiceActuals,
  decorateEstimate,
  ESTIMATE_STATUSES,
  marginPercent,
  pickApprovedCurrentEstimate,
  pickLatestCurrentEstimate,
  profitStatus,
  type EstimateRecord,
  type InvoiceActuals,
  type InvoiceLite,
} from "@/lib/travel/cost-estimates";
import { CostEstimateError } from "@/lib/travel/cost-estimate-service";
import { normalizePurposeCode } from "@/lib/travel/purpose-schema";
import { roundMoney } from "@/lib/travel/money";
import { TravelCostEstimate } from "@/models/accounting";
import { Passenger, TravelInvoice } from "@/models/travel";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export type CostEstimateListParams = {
  invoiceId?: string;
  passengerId?: string;
  purposeCode?: string;
  serviceType?: string;
  status?: string;
  isCurrent?: string;
  from?: string;
  to?: string;
  q?: string;
  includeUnestimated?: boolean;
  page?: number;
  limit?: number;
  groupBy?: string;
};

type CurrentMaps = {
  currentByInvoice: Map<string, EstimateRecord[]>;
  approvedByInvoice: Map<string, EstimateRecord>;
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function validDayKey(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dateBound(value: string, endOfDay: boolean): Date {
  // Travel accounting period boundaries are Asia/Dhaka days.
  return new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}+06:00`);
}

function parseObjectIdFilter(value: string | undefined, label: string): string {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  if (!isValidObjectId(trimmed)) {
    throw new CostEstimateError(`invalid_${label}_id`, 400, `Invalid ${label} filter.`);
  }
  return trimmed;
}

function parseStatus(value: string | undefined): string {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  const allowed = [...ESTIMATE_STATUSES, "none"] as string[];
  if (!allowed.includes(trimmed)) {
    throw new CostEstimateError("invalid_status", 400, "Invalid estimate status filter.");
  }
  return trimmed;
}

function parseCurrentFilter(value: string | undefined): boolean | null | undefined {
  if (value === undefined || value === "") return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "all") return null;
  if (["1", "true", "yes", "current"].includes(normalized)) return true;
  if (["0", "false", "no", "history"].includes(normalized)) return false;
  throw new CostEstimateError("invalid_is_current_filter", 400, "Use isCurrent=true, isCurrent=false or isCurrent=all.");
}

function buildCurrentMaps(rows: EstimateRecord[]): CurrentMaps {
  const currentByInvoice = new Map<string, EstimateRecord[]>();
  for (const row of rows) {
    if (row.isCurrent === false) continue;
    const invoiceId = String(row.invoiceId || "");
    if (!invoiceId) continue;
    const list = currentByInvoice.get(invoiceId) || [];
    list.push(row);
    currentByInvoice.set(invoiceId, list);
  }
  const approvedByInvoice = new Map<string, EstimateRecord>();
  for (const [invoiceId, list] of currentByInvoice.entries()) {
    const approved = pickApprovedCurrentEstimate(list);
    if (approved) approvedByInvoice.set(invoiceId, approved);
  }
  return { currentByInvoice, approvedByInvoice };
}

function invoiceSummary(actuals: InvoiceActuals) {
  return {
    _id: actuals.invoiceId,
    invoiceNo: actuals.invoiceNo,
    invoiceDate: actuals.invoiceDate,
    passengerId: actuals.passengerId,
    passengerName: actuals.passengerName,
    passengerCode: actuals.passengerCode,
    purposeCode: actuals.purposeCode,
    purposeName: actuals.purposeName,
    agentId: actuals.agentId,
    umrahGroupId: actuals.groupId,
    groupCode: actuals.groupCode,
    groupName: actuals.groupName,
    totalAmount: actuals.invoiceTotalAmount,
    actualSellingPrice: actuals.actualSellingPrice,
    recognizedRevenue: actuals.recognizedRevenue,
    isVoided: actuals.isVoided,
  };
}

function estimateRowBase(estimate: EstimateRecord) {
  const decorated = decorateEstimate(estimate);
  return {
    ...decorated,
    estimatedProfitStatus: profitStatus(decorated.estimatedProfit),
  };
}

type Dimension = "byPassenger" | "byGroup" | "byService" | "byMonth" | "byYear";

type AggregateAccumulator = {
  key: string;
  label: string;
  invoiceCount: number;
  estimatedInvoiceCount: number;
  estimatedSellingPrice: number;
  estimatedTotalCost: number;
  estimatedProfit: number;
  actualSellingPrice: number;
  recognizedRevenue: number;
  actualTotalCost: number;
  actualProfit: number;
  projectedProfit: number;
  estimatedActualSellingPrice: number;
  estimatedActualTotalCost: number;
  estimatedActualProfit: number;
  estimatedActualProjectedProfit: number;
  costVariance: number;
  projectedProfitVariance: number;
  realizedProfitVariance: number;
};

function newAccumulator(key: string, label: string): AggregateAccumulator {
  return {
    key,
    label,
    invoiceCount: 0,
    estimatedInvoiceCount: 0,
    estimatedSellingPrice: 0,
    estimatedTotalCost: 0,
    estimatedProfit: 0,
    actualSellingPrice: 0,
    recognizedRevenue: 0,
    actualTotalCost: 0,
    actualProfit: 0,
    projectedProfit: 0,
    estimatedActualSellingPrice: 0,
    estimatedActualTotalCost: 0,
    estimatedActualProfit: 0,
    estimatedActualProjectedProfit: 0,
    costVariance: 0,
    projectedProfitVariance: 0,
    realizedProfitVariance: 0,
  };
}

function addAccumulator(
  bucket: AggregateAccumulator,
  actuals: InvoiceActuals,
  approved: EstimateRecord | undefined,
): void {
  bucket.invoiceCount += 1;
  bucket.actualSellingPrice = roundMoney(bucket.actualSellingPrice + actuals.actualSellingPrice);
  bucket.recognizedRevenue = roundMoney(bucket.recognizedRevenue + actuals.recognizedRevenue);
  bucket.actualTotalCost = roundMoney(bucket.actualTotalCost + actuals.actualTotalCost);
  bucket.actualProfit = roundMoney(bucket.actualProfit + actuals.actualProfit);
  bucket.projectedProfit = roundMoney(bucket.projectedProfit + actuals.projectedProfit);
  if (!approved) return;
  const estimatedSellingPrice = roundMoney(Number(approved.estimatedSellingPrice || 0));
  const estimatedTotalCost = roundMoney(Number(approved.totalEstimatedCost || 0));
  const estimatedProfit = roundMoney(
    Number(approved.estimatedProfit ?? estimatedSellingPrice - estimatedTotalCost),
  );
  bucket.estimatedInvoiceCount += 1;
  bucket.estimatedSellingPrice = roundMoney(bucket.estimatedSellingPrice + estimatedSellingPrice);
  bucket.estimatedTotalCost = roundMoney(bucket.estimatedTotalCost + estimatedTotalCost);
  bucket.estimatedProfit = roundMoney(bucket.estimatedProfit + estimatedProfit);
  bucket.estimatedActualSellingPrice = roundMoney(
    bucket.estimatedActualSellingPrice + actuals.actualSellingPrice,
  );
  bucket.estimatedActualTotalCost = roundMoney(
    bucket.estimatedActualTotalCost + actuals.actualTotalCost,
  );
  bucket.estimatedActualProfit = roundMoney(bucket.estimatedActualProfit + actuals.actualProfit);
  bucket.estimatedActualProjectedProfit = roundMoney(
    bucket.estimatedActualProjectedProfit + actuals.projectedProfit,
  );
  bucket.costVariance = roundMoney(bucket.costVariance + (actuals.actualTotalCost - estimatedTotalCost));
  bucket.projectedProfitVariance = roundMoney(
    bucket.projectedProfitVariance + (actuals.projectedProfit - estimatedProfit),
  );
  bucket.realizedProfitVariance = roundMoney(
    bucket.realizedProfitVariance + (actuals.actualProfit - estimatedProfit),
  );
}

function finalizeAccumulator(bucket: AggregateAccumulator) {
  return {
    ...bucket,
    estimatedMarginPct: marginPercent(bucket.estimatedProfit, bucket.estimatedSellingPrice),
    projectedMarginPct: marginPercent(bucket.projectedProfit, bucket.actualSellingPrice),
    recognizedMarginPct: marginPercent(bucket.actualProfit, bucket.recognizedRevenue),
    costVariancePct:
      bucket.estimatedTotalCost > 0
        ? roundMoney((bucket.costVariance / bucket.estimatedTotalCost) * 100)
        : null,
  };
}

function dhakaMonthYear(value: string | null): { month: string; year: string } | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const monthKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
  }).format(date);
  return { month: monthKey, year: monthKey.slice(0, 4) };
}

type AggregatorState = Record<Dimension, Map<string, AggregateAccumulator>>;

function newAggregatorState(): AggregatorState {
  return {
    byPassenger: new Map(),
    byGroup: new Map(),
    byService: new Map(),
    byMonth: new Map(),
    byYear: new Map(),
  };
}

function dimensionsFor(actuals: InvoiceActuals): Array<{
  dimension: Dimension;
  key: string;
  label: string;
}> {
  const rows: Array<{ dimension: Dimension; key: string; label: string }> = [
    {
      dimension: "byPassenger",
      key: actuals.passengerId || "unassigned",
      label: actuals.passengerName
        ? `${actuals.passengerName}${actuals.passengerCode ? ` (${actuals.passengerCode})` : ""}`
        : "Unassigned passenger",
    },
    {
      dimension: "byGroup",
      key: actuals.groupId || "ungrouped",
      label:
        actuals.groupName || actuals.groupCode
          ? `${actuals.groupName || actuals.groupCode}${actuals.groupCode && actuals.groupName ? ` (${actuals.groupCode})` : ""}`
          : "Ungrouped / no group",
    },
    {
      dimension: "byService",
      key: actuals.purposeCode || "unknown",
      label: actuals.purposeName || actuals.purposeCode || "Unknown service",
    },
  ];
  const period = dhakaMonthYear(actuals.invoiceDate);
  if (period) {
    rows.push({ dimension: "byMonth", key: period.month, label: period.month });
    rows.push({ dimension: "byYear", key: period.year, label: period.year });
  } else {
    rows.push({ dimension: "byMonth", key: "unknown", label: "Unknown month" });
    rows.push({ dimension: "byYear", key: "unknown", label: "Unknown year" });
  }
  return rows;
}

function buildAggregates(
  invoices: InvoiceLite[],
  actualsByInvoice: Map<string, InvoiceActuals>,
  approvedByInvoice: Map<string, EstimateRecord>,
) {
  const state = newAggregatorState();
  for (const invoice of invoices) {
    const invoiceId = String(invoice._id);
    const actuals = actualsByInvoice.get(invoiceId);
    if (!actuals) continue;
    const approved = approvedByInvoice.get(invoiceId);
    for (const row of dimensionsFor(actuals)) {
      const bucketMap = state[row.dimension];
      let bucket = bucketMap.get(row.key);
      if (!bucket) {
        bucket = newAccumulator(row.key, row.label);
        bucketMap.set(row.key, bucket);
      }
      addAccumulator(bucket, actuals, approved);
    }
  }
  const sortRows = (rows: AggregateAccumulator[], dimension: Dimension) =>
    [...rows].sort((a, b) => {
      if (dimension === "byMonth" || dimension === "byYear") return a.key.localeCompare(b.key);
      return (
        b.invoiceCount - a.invoiceCount ||
        b.estimatedInvoiceCount - a.estimatedInvoiceCount ||
        a.label.localeCompare(b.label)
      );
    });
  const output: Record<string, ReturnType<typeof finalizeAccumulator>[]> = {};
  for (const dimension of Object.keys(state) as Dimension[]) {
    output[dimension] = sortRows([...state[dimension].values()], dimension).map(finalizeAccumulator);
  }
  return output;
}

function buildCoverage(
  invoices: InvoiceLite[],
  currentByInvoice: Map<string, EstimateRecord[]>,
  approvedByInvoice: Map<string, EstimateRecord>,
  actualsByInvoice: Map<string, InvoiceActuals>,
) {
  const statusCounts: Record<string, number> = {};
  let currentEstimateCount = 0;
  let withCurrent = 0;
  let withApproved = 0;
  let withPending = 0;
  let withDraft = 0;
  let withRejected = 0;
  let withNoCurrent = 0;
  let withNoApproved = 0;
  let withMultipleApproved = 0;
  let deferredRevenueInvoiceCount = 0;
  let lossInvoiceCount = 0;
  let profitInvoiceCount = 0;

  const approvedSubset = {
    invoiceCount: 0,
    estimatedSellingPrice: 0,
    estimatedTotalCost: 0,
    estimatedProfit: 0,
    actualSellingPrice: 0,
    recognizedRevenue: 0,
    actualTotalCost: 0,
    actualProfit: 0,
    projectedProfit: 0,
    costVariance: 0,
    projectedProfitVariance: 0,
    realizedProfitVariance: 0,
    overEstimatedCostCount: 0,
    underEstimatedCostCount: 0,
    onTargetEstimatedCostCount: 0,
  };
  const allInvoicesActual = {
    invoiceCount: 0,
    actualSellingPrice: 0,
    recognizedRevenue: 0,
    actualTotalCost: 0,
    actualProfit: 0,
    projectedProfit: 0,
  };

  for (const invoice of invoices) {
    const invoiceId = String(invoice._id);
    const current = currentByInvoice.get(invoiceId) || [];
    const approvedList = current.filter(
      (row) => row.isCurrent !== false && row.status === "approved",
    );
    const approved = approvedByInvoice.get(invoiceId);
    const actuals = actualsByInvoice.get(invoiceId);

    for (const row of current) {
      currentEstimateCount += 1;
      const status = String(row.status || "draft");
      statusCounts[status] = (statusCounts[status] || 0) + 1;
    }
    if (current.length) withCurrent += 1;
    else withNoCurrent += 1;
    if (approved) withApproved += 1;
    else withNoApproved += 1;
    if (current.some((row) => row.status === "pending_approval")) withPending += 1;
    if (current.some((row) => row.status === "draft")) withDraft += 1;
    if (current.some((row) => row.status === "rejected")) withRejected += 1;
    if (approvedList.length > 1) withMultipleApproved += 1;

    if (actuals) {
      allInvoicesActual.invoiceCount += 1;
      allInvoicesActual.actualSellingPrice = roundMoney(
        allInvoicesActual.actualSellingPrice + actuals.actualSellingPrice,
      );
      allInvoicesActual.recognizedRevenue = roundMoney(
        allInvoicesActual.recognizedRevenue + actuals.recognizedRevenue,
      );
      allInvoicesActual.actualTotalCost = roundMoney(
        allInvoicesActual.actualTotalCost + actuals.actualTotalCost,
      );
      allInvoicesActual.actualProfit = roundMoney(
        allInvoicesActual.actualProfit + actuals.actualProfit,
      );
      allInvoicesActual.projectedProfit = roundMoney(
        allInvoicesActual.projectedProfit + actuals.projectedProfit,
      );
      if (actuals.revenueDeferred) deferredRevenueInvoiceCount += 1;
      if (actuals.actualProfit < -0.005) lossInvoiceCount += 1;
      else if (actuals.actualProfit > 0.005) profitInvoiceCount += 1;
    }

    if (!approved || !actuals) continue;
    const estimatedSellingPrice = roundMoney(Number(approved.estimatedSellingPrice || 0));
    const estimatedTotalCost = roundMoney(Number(approved.totalEstimatedCost || 0));
    const estimatedProfit = roundMoney(
      Number(approved.estimatedProfit ?? estimatedSellingPrice - estimatedTotalCost),
    );
    approvedSubset.invoiceCount += 1;
    approvedSubset.estimatedSellingPrice = roundMoney(
      approvedSubset.estimatedSellingPrice + estimatedSellingPrice,
    );
    approvedSubset.estimatedTotalCost = roundMoney(
      approvedSubset.estimatedTotalCost + estimatedTotalCost,
    );
    approvedSubset.estimatedProfit = roundMoney(
      approvedSubset.estimatedProfit + estimatedProfit,
    );
    approvedSubset.actualSellingPrice = roundMoney(
      approvedSubset.actualSellingPrice + actuals.actualSellingPrice,
    );
    approvedSubset.recognizedRevenue = roundMoney(
      approvedSubset.recognizedRevenue + actuals.recognizedRevenue,
    );
    approvedSubset.actualTotalCost = roundMoney(
      approvedSubset.actualTotalCost + actuals.actualTotalCost,
    );
    approvedSubset.actualProfit = roundMoney(approvedSubset.actualProfit + actuals.actualProfit);
    approvedSubset.projectedProfit = roundMoney(
      approvedSubset.projectedProfit + actuals.projectedProfit,
    );
    const costVariance = actuals.actualTotalCost - estimatedTotalCost;
    approvedSubset.costVariance = roundMoney(approvedSubset.costVariance + costVariance);
    approvedSubset.projectedProfitVariance = roundMoney(
      approvedSubset.projectedProfitVariance + (actuals.projectedProfit - estimatedProfit),
    );
    approvedSubset.realizedProfitVariance = roundMoney(
      approvedSubset.realizedProfitVariance + (actuals.actualProfit - estimatedProfit),
    );
    if (costVariance > 0.01) approvedSubset.overEstimatedCostCount += 1;
    else if (costVariance < -0.01) approvedSubset.underEstimatedCostCount += 1;
    else approvedSubset.onTargetEstimatedCostCount += 1;
  }

  return {
    scopeNote:
      "Coverage and aggregates use all non-voided invoices matching the invoiceId, passengerId, purposeCode, date and search filters; estimate status/isCurrent filters refine the listed estimates only. In invoice view the serviceType filter is also applied.",
    totalInvoices: invoices.length,
    invoicesWithCurrentEstimate: withCurrent,
    invoicesWithApprovedCurrentEstimate: withApproved,
    invoicesWithPendingCurrentEstimate: withPending,
    invoicesWithDraftCurrentEstimate: withDraft,
    invoicesWithRejectedCurrentEstimate: withRejected,
    invoicesWithNoCurrentEstimate: withNoCurrent,
    invoicesWithNoApprovedCurrentEstimate: withNoApproved,
    invoicesWithMultipleApprovedCurrent: withMultipleApproved,
    currentEstimateCount,
    currentEstimateStatusCounts: statusCounts,
    approvedSubset: {
      ...approvedSubset,
      costVariancePct:
        approvedSubset.estimatedTotalCost > 0
          ? roundMoney((approvedSubset.costVariance / approvedSubset.estimatedTotalCost) * 100)
          : null,
      estimatedMarginPct: marginPercent(
        approvedSubset.estimatedProfit,
        approvedSubset.estimatedSellingPrice,
      ),
      projectedMarginPct: marginPercent(
        approvedSubset.projectedProfit,
        approvedSubset.actualSellingPrice,
      ),
      recognizedMarginPct: marginPercent(
        approvedSubset.actualProfit,
        approvedSubset.recognizedRevenue,
      ),
    },
    allInvoicesActual: {
      ...allInvoicesActual,
      deferredRevenueInvoiceCount,
      lossInvoiceCount,
      profitInvoiceCount,
      projectedMarginPct: marginPercent(
        allInvoicesActual.projectedProfit,
        allInvoicesActual.actualSellingPrice,
      ),
      recognizedMarginPct: marginPercent(
        allInvoicesActual.actualProfit,
        allInvoicesActual.recognizedRevenue,
      ),
    },
  };
}

async function loadHistoryForPage(
  pageEstimates: EstimateRecord[],
  invoiceIds: string[],
): Promise<EstimateRecord[]> {
  const found = new Map<string, EstimateRecord>();
  const add = (row: EstimateRecord) => {
    found.set(String(row._id), row);
  };
  for (const row of pageEstimates) add(row);

  // Expand revision chains (parents via `supersedes`, children with `supersedes`
  // pointing at a collected id) so old versions are always returned.
  let changed = true;
  while (changed) {
    changed = false;
    const ids = [...found.keys()];
    const known = new Set(ids);
    const parentIds = [
      ...new Set(
        [...found.values()]
          .map((row) => (row.supersedes ? String(row.supersedes) : ""))
          .filter((id) => id && !known.has(id)),
      ),
    ];
    const queries: Promise<EstimateRecord[]>[] = [];
    if (ids.length) {
      queries.push(
        TravelCostEstimate.find({ supersedes: { $in: ids } }).lean() as unknown as Promise<
          EstimateRecord[]
        >,
      );
    }
    if (parentIds.length) {
      queries.push(
        TravelCostEstimate.find({ _id: { $in: parentIds } }).lean() as unknown as Promise<
          EstimateRecord[]
        >,
      );
    }
    const results = await Promise.all(queries);
    for (const rows of results) {
      for (const row of rows) {
        if (found.has(String(row._id))) continue;
        add(row);
        changed = true;
      }
    }
  }

  if (invoiceIds.length) {
    const allForInvoices = (await TravelCostEstimate.find({
      invoiceId: { $in: invoiceIds },
    }).lean()) as unknown as EstimateRecord[];
    for (const row of allForInvoices) add(row);
  }

  return [...found.values()].sort(
    (a, b) =>
      new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime() ||
      Number(b.version || 0) - Number(a.version || 0),
  );
}

const INVOICE_SELECT =
  "invoiceNo passengerId purposeCode purposeName agentId umrahGroupId subtotal discount tax totalAmount revenueRecognitionMode deferredRevenueAmount revenueRecognizedAt completionConfirmedAt invoiceDate isVoided";
const ESTIMATE_SELECT =
  "estimateNo title invoiceId passengerId agentId purposeCode serviceType packageId umrahGroupId version supersedes isCurrent status estimatedSellingPrice estimatedCosts totalEstimatedCost estimatedProfit notes approvalReference submittedBy submittedAt approvedBy approvedAt rejectedBy rejectedAt rejectionReason approvalHistory idempotencyKey createdAt updatedAt";

function searchQuery(q: string) {
  const rx = new RegExp(escapeRegex(q), "i");
  return {
    rx,
    invoice: { $or: [{ invoiceNo: rx }, { purposeName: rx }, { notes: rx }] },
    passenger: {
      isDeleted: false,
      $or: [
        { fullName: rx },
        { paxCode: rx },
        { passportNumber: rx },
        { mobile: rx },
      ],
    },
    estimate: { $or: [{ title: rx }, { estimateNo: rx }, { notes: rx }] },
  };
}

export async function listCostEstimates(params: CostEstimateListParams) {
  const page = Math.max(1, Math.min(10000, Number(params.page || 1) || 1));
  const limit = Math.max(1, Math.min(500, Number(params.limit || 100) || 100));
  const invoiceId = parseObjectIdFilter(params.invoiceId, "invoice");
  const passengerId = parseObjectIdFilter(params.passengerId, "passenger");
  const purposeCode = params.purposeCode ? normalizePurposeCode(params.purposeCode) : "";
  const serviceType = String(params.serviceType || "").trim();
  const status = parseStatus(params.status);
  const q = String(params.q || "").trim().slice(0, 120);
  const fromKey = String(params.from || "").trim();
  const toKey = String(params.to || "").trim();
  if ((fromKey && !validDayKey(fromKey)) || (toKey && !validDayKey(toKey))) {
    throw new CostEstimateError("invalid_date_range", 400, "Use YYYY-MM-DD dates for from/to.");
  }
  const fromDate = fromKey ? dateBound(fromKey, false) : null;
  const toDate = toKey ? dateBound(toKey, true) : null;
  if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
    throw new CostEstimateError("invalid_date_range", 400, "The from date must not be after the to date.");
  }
  const includeUnestimated = Boolean(params.includeUnestimated);
  const groupBy = String(params.groupBy || "").trim();
  const search = q ? searchQuery(q) : null;

  let searchInvoiceIds: string[] = [];
  let searchPassengerIds: string[] = [];
  let estimateSearchInvoiceIds: string[] = [];
  let estimateSearchPassengerIds: string[] = [];
  if (search) {
    const [matchingInvoices, matchingPassengers, matchingEstimates] = await Promise.all([
      TravelInvoice.find(search.invoice).select("_id passengerId").limit(1000).lean() as unknown as Promise<
        Array<{ _id: unknown; passengerId?: unknown }>
      >,
      Passenger.find(search.passenger).select("_id").limit(1000).lean() as unknown as Promise<
        Array<{ _id: unknown }>
      >,
      TravelCostEstimate.find(search.estimate)
        .select("invoiceId passengerId")
        .limit(1000)
        .lean() as unknown as Promise<Array<{ invoiceId?: unknown; passengerId?: unknown }>>,
    ]);
    searchInvoiceIds = matchingInvoices.map((row) => String(row._id));
    searchPassengerIds = matchingPassengers.map((row) => String(row._id));
    estimateSearchInvoiceIds = matchingEstimates
      .map((row) => (row.invoiceId ? String(row.invoiceId) : ""))
      .filter(Boolean);
    estimateSearchPassengerIds = matchingEstimates
      .map((row) => (row.passengerId ? String(row.passengerId) : ""))
      .filter(Boolean);
    for (const row of matchingInvoices) {
      if (row.passengerId) searchPassengerIds.push(String(row.passengerId));
    }
    searchPassengerIds = [...new Set(searchPassengerIds)];
    estimateSearchInvoiceIds = [...new Set(estimateSearchInvoiceIds)];
    estimateSearchPassengerIds = [...new Set(estimateSearchPassengerIds)];
  }

  const invoiceFilter: Record<string, unknown> = { isVoided: false };
  if (invoiceId) invoiceFilter._id = invoiceId;
  if (passengerId) invoiceFilter.passengerId = passengerId;
  if (purposeCode) invoiceFilter.purposeCode = purposeCode;
  if (fromDate || toDate) {
    const range: Record<string, Date> = {};
    if (fromDate) range.$gte = fromDate;
    if (toDate) range.$lte = toDate;
    invoiceFilter.invoiceDate = range;
  }
  if (search) {
    const or: Record<string, unknown>[] = [
      { invoiceNo: search.rx },
      { purposeName: search.rx },
      { notes: search.rx },
    ];
    if (searchPassengerIds.length) or.push({ passengerId: { $in: searchPassengerIds } });
    if (estimateSearchInvoiceIds.length) or.push({ _id: { $in: estimateSearchInvoiceIds } });
    invoiceFilter.$or = or;
  }

  const scopeInvoicesRaw = (await TravelInvoice.find(invoiceFilter)
    .select(INVOICE_SELECT)
    .sort({ invoiceDate: -1, createdAt: -1 })
    .lean()) as unknown as InvoiceLite[];

  if (!includeUnestimated) {
    // Estimate register. Default: current estimates only. When the caller asks
    // for an explicit status (e.g. superseded) and does not specify isCurrent,
    // do not silently restrict the result to current rows.
    const estimateFilter: Record<string, unknown> = {};
    if (invoiceId) estimateFilter.invoiceId = invoiceId;
    if (passengerId) estimateFilter.passengerId = passengerId;
    if (purposeCode) estimateFilter.purposeCode = purposeCode;
    if (serviceType) estimateFilter.serviceType = serviceType;
    if (status) estimateFilter.status = status;
    const currentFilter = parseCurrentFilter(params.isCurrent);
    if (currentFilter === true) estimateFilter.isCurrent = true;
    else if (currentFilter === false) estimateFilter.isCurrent = false;
    else if (currentFilter === undefined && !status) estimateFilter.isCurrent = true;
    if (fromDate || toDate) {
      const range: Record<string, Date> = {};
      if (fromDate) range.$gte = fromDate;
      if (toDate) range.$lte = toDate;
      estimateFilter.createdAt = range;
    }
    if (search) {
      const or: Record<string, unknown>[] = [
        { title: search.rx },
        { estimateNo: search.rx },
        { notes: search.rx },
      ];
      if (searchInvoiceIds.length) or.push({ invoiceId: { $in: searchInvoiceIds } });
      if (searchPassengerIds.length) or.push({ passengerId: { $in: searchPassengerIds } });
      if (estimateSearchPassengerIds.length) {
        or.push({ passengerId: { $in: estimateSearchPassengerIds } });
      }
      estimateFilter.$or = or;
    }

    const [total, pageEstimatesRaw] = await Promise.all([
      TravelCostEstimate.countDocuments(estimateFilter),
      TravelCostEstimate.find(estimateFilter)
        .select(ESTIMATE_SELECT)
        .sort({ createdAt: -1, version: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    const pageEstimates = pageEstimatesRaw as unknown as EstimateRecord[];
    const pageInvoiceIds = [
      ...new Set(
        pageEstimates.map((row) => (row.invoiceId ? String(row.invoiceId) : "")).filter(Boolean),
      ),
    ];
    const scopeInvoiceIds = new Set(scopeInvoicesRaw.map((row) => String(row._id)));
    const missingInvoiceIds = pageInvoiceIds.filter((id) => !scopeInvoiceIds.has(id));
    const extraInvoices = missingInvoiceIds.length
      ? ((await TravelInvoice.find({ _id: { $in: missingInvoiceIds } })
          .select(INVOICE_SELECT)
          .lean()) as unknown as InvoiceLite[])
      : [];
    const allInvoices = [...scopeInvoicesRaw, ...extraInvoices];
    const allInvoiceIds = [...new Set(allInvoices.map((row) => String(row._id)))];
    const allCurrent = allInvoiceIds.length
      ? ((await TravelCostEstimate.find({
          invoiceId: { $in: allInvoiceIds },
          isCurrent: true,
        })
          .select(ESTIMATE_SELECT)
          .lean()) as unknown as EstimateRecord[])
      : [];
    const currentMaps = buildCurrentMaps(allCurrent);
    const allActuals = await computeInvoiceActuals(allInvoices);
    const coverage = buildCoverage(
      scopeInvoicesRaw,
      currentMaps.currentByInvoice,
      currentMaps.approvedByInvoice,
      allActuals,
    );
    const aggregates = buildAggregates(
      scopeInvoicesRaw,
      allActuals,
      currentMaps.approvedByInvoice,
    );
    const history = await loadHistoryForPage(pageEstimates, pageInvoiceIds);

    const data = pageEstimates.map((estimate) => {
      const estimateId = String(estimate._id);
      const invoiceIdForRow = estimate.invoiceId ? String(estimate.invoiceId) : "";
      const actuals = invoiceIdForRow ? allActuals.get(invoiceIdForRow) || null : null;
      const currentForInvoice = invoiceIdForRow
        ? currentMaps.currentByInvoice.get(invoiceIdForRow) || []
        : [];
      const approvedForInvoice = invoiceIdForRow
        ? currentMaps.approvedByInvoice.get(invoiceIdForRow) || null
        : null;
      let approved: EstimateRecord | null = approvedForInvoice;
      if (estimate.isCurrent !== false && estimate.status === "approved") approved = estimate;
      if (!invoiceIdForRow) {
        approved = estimate.isCurrent !== false && estimate.status === "approved" ? estimate : null;
      }
      const latestCurrent = pickLatestCurrentEstimate(currentForInvoice);
      const comparison = buildEstimateVariance(approved, actuals);
      return {
        rowType: "estimate",
        key: `estimate:${estimateId}`,
        estimateId,
        estimate: estimateRowBase(estimate),
        currentEstimate: latestCurrent ? estimateRowBase(latestCurrent) : null,
        approvedEstimate: approved ? estimateRowBase(approved) : null,
        invoiceId: invoiceIdForRow || null,
        invoice: actuals ? invoiceSummary(actuals) : null,
        actuals,
        comparison,
        estimated: Boolean(approved),
        approvedEstimateCount: invoiceIdForRow
          ? currentForInvoice.filter(
              (row) => row.isCurrent !== false && row.status === "approved",
            ).length
          : estimate.isCurrent !== false && estimate.status === "approved"
            ? 1
            : 0,
        comparisonEstimateId: approved ? String(approved._id) : null,
        varianceStatus: comparison
          ? {
              cost: comparison.costVarianceStatus,
              projectedProfit: comparison.projectedProfitVarianceStatus,
              realizedProfit: comparison.realizedProfitVarianceStatus,
            }
          : null,
        profitStatus: actuals
          ? {
              realized: profitStatus(actuals.actualProfit),
              projected: profitStatus(actuals.projectedProfit),
            }
          : null,
        estimateLifecycle: String(estimate.status || "draft"),
      };
    });

    return {
      view: "estimates",
      data,
      history: history.map((row) => estimateRowBase(row)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      coverage,
      aggregates,
      filters: {
        invoiceId: invoiceId || null,
        passengerId: passengerId || null,
        purposeCode: purposeCode || null,
        serviceType: serviceType || null,
        status: status || null,
        isCurrent: currentFilter === undefined ? (status ? null : true) : currentFilter,
        from: fromKey || null,
        to: toKey || null,
        q: q || null,
        dateBasis: "estimate.createdAt",
        includeUnestimated: false,
        groupBy: groupBy || null,
      },
      sources: {
        actuals: "database",
        estimates: "travel_cost_estimates",
      },
    };
  }

  // ---------- Invoice coverage view ----------
  let scopedInvoices = scopeInvoicesRaw;
  let scopeCurrentRaw = scopedInvoices.length
    ? ((await TravelCostEstimate.find({
        invoiceId: { $in: scopedInvoices.map((row) => String(row._id)) },
        isCurrent: true,
      })
        .select(ESTIMATE_SELECT)
        .lean()) as unknown as EstimateRecord[])
    : [];
  if (serviceType) {
    const byInvoice = new Map<string, EstimateRecord[]>();
    for (const row of scopeCurrentRaw) {
      const key = String(row.invoiceId || "");
      const list = byInvoice.get(key) || [];
      list.push(row);
      byInvoice.set(key, list);
    }
    scopedInvoices = scopedInvoices.filter((invoice) => {
      const id = String(invoice._id);
      if (String(invoice.purposeCode || "") === serviceType) return true;
      return (byInvoice.get(id) || []).some((row) => String(row.serviceType || "") === serviceType);
    });
  }
  let currentMaps = buildCurrentMaps(scopeCurrentRaw);
  if (serviceType) {
    const scopedIds = new Set(scopedInvoices.map((row) => String(row._id)));
    scopeCurrentRaw = scopeCurrentRaw.filter((row) => scopedIds.has(String(row.invoiceId || "")));
    currentMaps = buildCurrentMaps(scopeCurrentRaw);
  }

  const actuals = await computeInvoiceActuals(scopedInvoices);
  const coverage = buildCoverage(
    scopedInvoices,
    currentMaps.currentByInvoice,
    currentMaps.approvedByInvoice,
    actuals,
  );
  const aggregates = buildAggregates(scopedInvoices, actuals, currentMaps.approvedByInvoice);

  let rowInvoices = scopedInvoices;
  if (status) {
    rowInvoices = rowInvoices.filter((invoice) => {
      const current = currentMaps.currentByInvoice.get(String(invoice._id)) || [];
      if (status === "none") return current.length === 0;
      return current.some((row) => row.status === status);
    });
  }
  const total = rowInvoices.length;
  const pageInvoices = rowInvoices.slice((page - 1) * limit, page * limit);
  const pageInvoiceIds = pageInvoices.map((row) => String(row._id));
  const pageEstimatesForHistory = pageInvoiceIds.length
    ? ((await TravelCostEstimate.find({ invoiceId: { $in: pageInvoiceIds } })
        .select(ESTIMATE_SELECT)
        .lean()) as unknown as EstimateRecord[])
    : [];
  const history = await loadHistoryForPage(pageEstimatesForHistory, pageInvoiceIds);

  const data = pageInvoices.map((invoice) => {
    const invoiceId = String(invoice._id);
    const invoiceActuals = actuals.get(invoiceId) || null;
    const current = currentMaps.currentByInvoice.get(invoiceId) || [];
    const approved = currentMaps.approvedByInvoice.get(invoiceId) || null;
    const latest = pickLatestCurrentEstimate(current);
    const comparison = buildEstimateVariance(approved, invoiceActuals);
    return {
      rowType: "invoice",
      key: `invoice:${invoiceId}`,
      invoiceId,
      invoice: invoiceActuals ? invoiceSummary(invoiceActuals) : null,
      estimate: latest ? estimateRowBase(latest) : null,
      currentEstimate: latest ? estimateRowBase(latest) : null,
      approvedEstimate: approved ? estimateRowBase(approved) : null,
      actuals: invoiceActuals,
      comparison,
      estimated: Boolean(approved),
      estimateState: approved ? "approved" : latest ? String(latest.status || "draft") : "none",
      estimateStateLabel: approved
        ? "approved"
        : latest
          ? String(latest.status || "draft").replace(/_/g, " ")
          : "not estimated",
      currentEstimateCount: current.length,
      approvedEstimateCount: current.filter((row) => row.status === "approved").length,
      approvedEstimateAmbiguous: current.filter((row) => row.status === "approved").length > 1,
      comparisonEstimateId: approved ? String(approved._id) : null,
      varianceStatus: comparison
        ? {
            cost: comparison.costVarianceStatus,
            projectedProfit: comparison.projectedProfitVarianceStatus,
            realizedProfit: comparison.realizedProfitVarianceStatus,
          }
        : null,
      profitStatus: invoiceActuals
        ? {
            realized: profitStatus(invoiceActuals.actualProfit),
            projected: profitStatus(invoiceActuals.projectedProfit),
          }
        : null,
    };
  });

  return {
    view: "invoices",
    data,
    history: history.map((row) => estimateRowBase(row)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
    coverage,
    aggregates,
    filters: {
      invoiceId: invoiceId || null,
      passengerId: passengerId || null,
      purposeCode: purposeCode || null,
      serviceType: serviceType || null,
      status: status || null,
      isCurrent: null,
      from: fromKey || null,
      to: toKey || null,
      q: q || null,
      dateBasis: "invoice.invoiceDate",
      includeUnestimated: true,
      groupBy: groupBy || null,
    },
    sources: {
      actuals: "database",
      estimates: "travel_cost_estimates",
      invoices: "travel_invoices",
      costs: "VendorBill + TravelGroupCost allocations + TravelCommission",
    },
  };
}

export async function getCostEstimateDetail(id: string) {
  if (!isValidObjectId(id)) {
    throw new CostEstimateError("estimate_not_found", 404, "Cost estimate was not found.");
  }
  const estimate = (await TravelCostEstimate.findById(id)
    .select(ESTIMATE_SELECT)
    .lean()) as unknown as EstimateRecord | null;
  if (!estimate) {
    throw new CostEstimateError("estimate_not_found", 404, "Cost estimate was not found.");
  }
  const invoiceId = estimate.invoiceId ? String(estimate.invoiceId) : "";
  const invoice = invoiceId
    ? ((await TravelInvoice.findById(invoiceId).select(INVOICE_SELECT).lean()) as unknown as
        | InvoiceLite
        | null)
    : null;
  const invoiceCurrent = invoice
    ? ((await TravelCostEstimate.find({ invoiceId, isCurrent: true })
        .select(ESTIMATE_SELECT)
        .lean()) as unknown as EstimateRecord[])
    : [];
  const currentMaps = buildCurrentMaps(invoiceCurrent);
  const actuals = invoice ? (await computeInvoiceActuals([invoice])).get(invoiceId) || null : null;
  const latest = invoiceId ? pickLatestCurrentEstimate(invoiceCurrent) : estimate.isCurrent ? estimate : null;
  let approved = invoiceId
    ? currentMaps.approvedByInvoice.get(invoiceId) || null
    : estimate.isCurrent && estimate.status === "approved"
      ? estimate
      : null;
  if (estimate.isCurrent !== false && estimate.status === "approved") approved = estimate;
  const comparison = buildEstimateVariance(approved, actuals);
  const history = await loadHistoryForPage(
    [estimate],
    invoiceId ? [invoiceId] : [],
  );
  return {
    data: estimateRowBase(estimate),
    history: history.map((row) => estimateRowBase(row)),
    invoiceId: invoiceId || null,
    invoice: actuals ? invoiceSummary(actuals) : null,
    actuals,
    currentEstimate: latest ? estimateRowBase(latest) : null,
    approvedEstimate: approved ? estimateRowBase(approved) : null,
    comparison,
    estimated: Boolean(approved),
    comparisonEstimateId: approved ? String(approved._id) : null,
    varianceStatus: comparison
      ? {
          cost: comparison.costVarianceStatus,
          projectedProfit: comparison.projectedProfitVarianceStatus,
          realizedProfit: comparison.realizedProfitVarianceStatus,
        }
      : null,
    profitStatus: actuals
      ? {
          realized: profitStatus(actuals.actualProfit),
          projected: profitStatus(actuals.projectedProfit),
        }
      : null,
  };
}

export const COST_ESTIMATE_ASSUMPTIONS = {
  actualSellingPrice:
    "Actual selling price is the linked TravelInvoice.totalAmount. For a voided invoice it is reported as 0 and a warning is returned.",
  recognizedRevenue:
    "Recognized revenue is the tax-excluded net service value (subtotal - discount). For revenueRecognitionMode \"completion\", it is 0 unless a confirmed TravelCompletionRecord exists and invoice.revenueRecognizedAt is set.",
  actualCosts:
    "Direct costs come from non-voided VendorBill.totalCost linked by invoiceId. Shared costs come from TravelGroupCost allocation.amount where an allocation links by invoiceId or passenger/group. Allocations are skipped when their vendor bill has an invoiceId; each vendor bill is one source, never bill + allocation.",
  categoryMapping:
    "serviceType is matched explicitly first; otherwise description keywords map to airline, hotel, transportation, visa, medical and other in that documented precedence. Unmatched wording goes to other, never dropped.",
  agentCommission:
    "Agent commission actual is TravelCommission.amount with approvalStatus=approved and status in payable/partially_paid/paid. Pending, rejected and reversed commissions are excluded; payouts settle the payable and do not create a second expense.",
  estimates:
    "Variance, estimated profit and margin use only a current approved estimate. Draft, pending, rejected and superseded versions never create a comparison; the UI reports \"not estimated\" and shows actuals only.",
  exclusions:
    "Vendor credit notes, vendor refunds and customer credit notes are not netted from these numbers in this module. No estimates, allocations or amounts are fabricated.",
  grouping:
    "Aggregates are invoice-centric and use the current approved estimate per invoice. byService groups by invoice purposeCode; byMonth/byYear use Asia/Dhaka invoice dates.",
};
