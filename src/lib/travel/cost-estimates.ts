import { roundMoney, sumMoney } from "@/lib/travel/money";
import {
  Passenger,
  TravelCommission,
  TravelCompletionRecord,
  TravelGroupCost,
  TravelInvoice,
  UmrahGroup,
  UmrahGroupMember,
  VendorBill,
} from "@/models/travel";

/**
 * Estimated vs actual profitability helpers.
 *
 * The estimate model stores estimated cost buckets in this exact shape. Actual
 * cost buckets use the same shape plus `agentCommission`, which is sourced only
 * from TravelCommission (never from vendor bills, so it cannot be double counted).
 */
export const ESTIMATE_COST_KEYS = [
  "airline",
  "hotel",
  "transportation",
  "visa",
  "medical",
  "agentCommission",
  "other",
] as const;

export type EstimateCostKey = (typeof ESTIMATE_COST_KEYS)[number];
export type EstimateCosts = Record<EstimateCostKey, number>;

export const ESTIMATE_STATUSES = [
  "draft",
  "pending_approval",
  "approved",
  "rejected",
  "superseded",
] as const;

export const ESTIMATE_VARIANCE_TOLERANCE = 0.01;

export type EstimateRecord = {
  _id: unknown;
  estimateNo?: string;
  title?: string;
  invoiceId?: unknown;
  passengerId?: unknown;
  agentId?: unknown;
  purposeCode?: string;
  serviceType?: string;
  packageId?: unknown;
  umrahGroupId?: unknown;
  version?: number;
  supersedes?: unknown;
  isCurrent?: boolean;
  status?: string;
  estimatedSellingPrice?: number;
  estimatedCosts?: unknown;
  totalEstimatedCost?: number;
  estimatedProfit?: number;
  notes?: string;
  approvalReference?: string;
  submittedBy?: unknown;
  submittedAt?: Date | string | null;
  approvedBy?: unknown;
  approvedAt?: Date | string | null;
  rejectedBy?: unknown;
  rejectedAt?: Date | string | null;
  rejectionReason?: string;
  approvalHistory?: unknown[];
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

export type InvoiceLite = {
  _id: unknown;
  invoiceNo?: string;
  passengerId?: unknown;
  purposeCode?: string;
  purposeName?: string;
  agentId?: unknown;
  umrahGroupId?: unknown;
  subtotal?: number;
  discount?: number;
  tax?: number;
  totalAmount?: number;
  revenueRecognitionMode?: string;
  deferredRevenueAmount?: number;
  revenueRecognizedAt?: Date | string | null;
  completionConfirmedAt?: Date | string | null;
  invoiceDate?: Date | string | null;
  isVoided?: boolean;
};

export function emptyEstimateCosts(): EstimateCosts {
  return {
    airline: 0,
    hotel: 0,
    transportation: 0,
    visa: 0,
    medical: 0,
    agentCommission: 0,
    other: 0,
  };
}

/** Parse a cost bucket object, rejecting negatives/non-finite values and rounding every amount. */
export function parseEstimateCosts(input: unknown): EstimateCosts {
  const source =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const costs = emptyEstimateCosts();
  for (const key of ESTIMATE_COST_KEYS) {
    const raw = source[key];
    const value = raw === undefined || raw === null || raw === "" ? 0 : Number(raw);
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`invalid_estimated_cost:${key}`);
    }
    costs[key] = roundMoney(value);
  }
  return costs;
}

export function estimateTotals(
  sellingPriceRaw: unknown,
  costsRaw: unknown,
): {
  estimatedSellingPrice: number;
  estimatedCosts: EstimateCosts;
  totalEstimatedCost: number;
  estimatedProfit: number;
} {
  const sellingValue = Number(sellingPriceRaw);
  if (!Number.isFinite(sellingValue) || sellingValue < 0) {
    throw new Error("invalid_estimated_selling_price");
  }
  const estimatedSellingPrice = roundMoney(sellingValue);
  const estimatedCosts = parseEstimateCosts(costsRaw);
  const totalEstimatedCost = sumMoney(ESTIMATE_COST_KEYS.map((key) => estimatedCosts[key]));
  return {
    estimatedSellingPrice,
    estimatedCosts,
    totalEstimatedCost,
    estimatedProfit: roundMoney(estimatedSellingPrice - totalEstimatedCost),
  };
}

export function marginPercent(profitRaw: unknown, baseRaw: unknown): number | null {
  const base = Number(baseRaw);
  if (!Number.isFinite(base) || base <= 0) return null;
  const profit = Number(profitRaw) || 0;
  return roundMoney((profit / base) * 100);
}

export function decorateEstimate<T extends EstimateRecord>(estimate: T) {
  const selling = roundMoney(Number(estimate.estimatedSellingPrice || 0));
  const profit = roundMoney(Number(estimate.estimatedProfit ?? selling - Number(estimate.totalEstimatedCost || 0)));
  return {
    ...estimate,
    estimatedSellingPrice: selling,
    estimatedProfit: profit,
    estimatedMarginPct: marginPercent(profit, selling),
  };
}

const COST_CATEGORY_LABELS: Record<EstimateCostKey, string> = {
  airline: "Airline / ticket",
  hotel: "Hotel / accommodation",
  transportation: "Transportation",
  visa: "Visa / passport / stamping",
  medical: "Medical",
  agentCommission: "Agent commission",
  other: "Other",
};

export function costCategoryLabel(key: EstimateCostKey): string {
  return COST_CATEGORY_LABELS[key];
}

const EXPLICIT_SERVICE_TYPE_MAP: Record<string, EstimateCostKey> = {
  airline: "airline",
  airlines: "airline",
  air: "airline",
  "air ticket": "airline",
  ticket: "airline",
  tickets: "airline",
  flight: "airline",
  flights: "airline",
  aviation: "airline",
  hotel: "hotel",
  hotels: "hotel",
  accommodation: "hotel",
  lodging: "hotel",
  transport: "transportation",
  transportation: "transportation",
  transfer: "transportation",
  transfers: "transportation",
  bus: "transportation",
  coach: "transportation",
  "car rental": "transportation",
  taxi: "transportation",
  train: "transportation",
  visa: "visa",
  "visa processing": "visa",
  stamping: "visa",
  passport: "visa",
  embassy: "visa",
  medical: "medical",
  other: "other",
};

function normalizeText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFKC")
    .replace(/[\s_-]+/g, " ")
    .trim()
    .toLowerCase();
}

const KEYWORD_RULES: Array<{ category: EstimateCostKey; pattern: RegExp }> = [
  {
    category: "medical",
    pattern: /\bmedical\b|\bgamca\b|\bvaccin\w*\b|\bclinic\b|\bhospital\b|\bhealth check\b|\bfitness test\b|\bmedical test\b|\blab test\b/,
  },
  {
    category: "visa",
    pattern: /\bvisa\b|\bembassy\b|\bstamping\b|\bpassport\b|\biqama\b|\be visa\b|\bevisa\b|\bconsulate\b|\battestation\b/,
  },
  {
    category: "airline",
    pattern: /\bairline\b|\bairlines\b|\bair ticket\b|\bair-ticket\b|\bticket\b|\btickets\b|\bflight\b|\bflights\b|\bairways\b|\biata\b|\baviation\b|\bair fare\b|\bairfare\b|\bpnr\b|\bairport tax\b/,
  },
  {
    category: "hotel",
    pattern: /\bhotel\b|\bhotels\b|\baccommodation\b|\baccomodation\b|\blodging\b|\bhousing\b|\broom stay\b|\bmakkah stay\b|\bmadinah stay\b/,
  },
  {
    category: "transportation",
    pattern: /\btransport\b|\btransportation\b|\btransfer\b|\btransfers\b|\bbus\b|\bcoach\b|\btaxi\b|\btrain\b|\bharamain\b|\bpickup\b|\bpick up\b|\bpick-up\b|\bdrop off\b|\bdrop-off\b|\bcar rental\b|\brent a car\b|\bvehicle\b|\bairport transfer\b/,
  },
];

/**
 * Map a vendor bill / group cost service type and description onto the estimate
 * buckets. Explicit service types win; otherwise description keywords are used
 * in a fixed, documented precedence. Unknown wording falls into "other" — the
 * actual amount is never dropped or invented.
 */
export function resolveCostCategory(
  serviceType: unknown,
  description: unknown,
): { category: EstimateCostKey; basis: "service_type" | "description_keywords" | "default" } {
  const normalizedServiceType = normalizeText(serviceType);
  const explicit = EXPLICIT_SERVICE_TYPE_MAP[normalizedServiceType];
  if (explicit) return { category: explicit, basis: "service_type" };
  const text = `${normalizedServiceType} ${normalizeText(description)}`.trim();
  if (!text) return { category: "other", basis: "default" };
  for (const rule of KEYWORD_RULES) {
    if (rule.pattern.test(text)) return { category: rule.category, basis: "description_keywords" };
  }
  return { category: "other", basis: "default" };
}

export function classifyCostCategory(serviceType: unknown, description: unknown): EstimateCostKey {
  return resolveCostCategory(serviceType, description).category;
}

function toIso(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

type VendorBillLite = {
  _id: unknown;
  billNo?: string;
  invoiceId?: unknown;
  vendorId?: unknown;
  serviceType?: string;
  description?: string;
  totalCost?: number;
  isVoided?: boolean;
};

type GroupAllocationLite = {
  passengerId?: unknown;
  invoiceId?: unknown;
  weight?: number;
  amount?: number;
};

type GroupCostLite = {
  _id: unknown;
  costNo?: string;
  groupId?: unknown;
  vendorBillId?: unknown;
  serviceType?: string;
  description?: string;
  totalCost?: number;
  allocations?: GroupAllocationLite[];
};

type CommissionLite = {
  _id: unknown;
  commissionNo?: string;
  invoiceId?: unknown;
  amount?: number;
  approvalStatus?: string;
  status?: string;
  paidAmount?: number;
};

type CompletionLite = {
  _id: unknown;
  invoiceId?: unknown;
  status?: string;
  completionDate?: Date | string | null;
  recognizedRevenue?: number;
  confirmedAt?: Date | string | null;
};

export type ActualCostBreakdown = {
  directVendorBills: {
    count: number;
    amount: number;
  };
  sharedGroupCostAllocations: {
    count: number;
    amount: number;
  };
  commission: {
    count: number;
    amount: number;
  };
};

export type InvoiceActuals = {
  invoiceId: string;
  invoiceNo: string;
  invoiceDate: string | null;
  isVoided: boolean;
  passengerId: string | null;
  passengerName: string;
  passengerCode: string;
  purposeCode: string;
  purposeName: string;
  agentId: string | null;
  groupId: string | null;
  groupCode: string;
  groupName: string;
  invoiceTotalAmount: number;
  actualSellingPrice: number;
  netServiceValue: number;
  recognizedRevenue: number;
  revenueRecognitionMode: "invoice_issue" | "completion";
  revenueStatus:
    | "recognized_on_issue"
    | "recognized_after_completion"
    | "deferred_until_completion"
    | "completion_confirmed_recognition_pending"
    | "voided";
  revenueDeferred: boolean;
  completion: {
    recordId: string;
    status: string;
    completionDate: string | null;
    recognizedRevenue: number;
    confirmedAt: string | null;
  } | null;
  costs: EstimateCosts;
  actualTotalCost: number;
  actualProfit: number;
  recognizedMarginPct: number | null;
  projectedProfit: number;
  projectedMarginPct: number | null;
  costSources: ActualCostBreakdown;
  sources: {
    vendorBills: Array<{
      billId: string;
      billNo: string;
      serviceType: string;
      description: string;
      amount: number;
      category: EstimateCostKey;
      categoryBasis: string;
    }>;
    groupCosts: Array<{
      costId: string;
      costNo: string;
      groupId: string;
      vendorBillId: string;
      vendorBillNo: string;
      serviceType: string;
      description: string;
      amount: number;
      category: EstimateCostKey;
      categoryBasis: string;
      allocationBasis: "invoice" | "passenger_group";
    }>;
    commissions: Array<{
      commissionId: string;
      commissionNo: string;
      amount: number;
      approvalStatus: string;
      status: string;
    }>;
  };
  warnings: string[];
};

/**
 * Database-derived actuals for a batch of invoices. Every number comes from a
 * stored source document; nothing is estimated or extrapolated here.
 */
export async function computeInvoiceActuals(
  invoiceDocs: InvoiceLite[],
): Promise<Map<string, InvoiceActuals>> {
  const result = new Map<string, InvoiceActuals>();
  if (!invoiceDocs.length) return result;

  const invoices = [...invoiceDocs];
  const invoiceIds = invoices.map((invoice) => String(invoice._id));
  const invoiceIdSet = new Set(invoiceIds);
  const passengerIds = [
    ...new Set(invoices.map((invoice) => String(invoice.passengerId || "")).filter(Boolean)),
  ];
  const groupIds = [
    ...new Set(invoices.map((invoice) => String(invoice.umrahGroupId || "")).filter(Boolean)),
  ];

  const passengerDocs = passengerIds.length
    ? ((await Passenger.find({ _id: { $in: passengerIds } })
        .select("fullName paxCode")
        .lean()) as Array<{ _id: unknown; fullName?: string; paxCode?: string }>)
    : [];
  const groupDocs = groupIds.length
    ? ((await UmrahGroup.find({ _id: { $in: groupIds } })
        .select("groupCode groupName")
        .lean()) as Array<{ _id: unknown; groupCode?: string; groupName?: string }>)
    : [];
  const passengerMap = new Map(passengerDocs.map((row) => [String(row._id), row]));
  const groupMap = new Map(groupDocs.map((row) => [String(row._id), row]));

  const directBills = invoiceIds.length
    ? ((await VendorBill.find({ invoiceId: { $in: invoiceIds }, isVoided: false })
        .select("billNo invoiceId vendorId serviceType description totalCost isVoided")
        .lean()) as unknown as VendorBillLite[])
    : [];
  const directBillsGrouped = new Map<string, VendorBillLite[]>();
  for (const bill of directBills) {
    const invoiceId = String(bill.invoiceId || "");
    if (!invoiceId) continue;
    const list = directBillsGrouped.get(invoiceId) || [];
    list.push(bill);
    directBillsGrouped.set(invoiceId, list);
  }

  const groupCosts = (
    passengerIds.length
      ? ((await TravelGroupCost.find({
          $or: [
            { "allocations.invoiceId": { $in: invoiceIds } },
            { "allocations.passengerId": { $in: passengerIds } },
          ],
        })
          .select(
            "costNo groupId vendorBillId serviceType description totalCost allocations",
          )
          .lean()) as unknown as GroupCostLite[])
      : []
  );

  const commissionDocs = invoiceIds.length
    ? ((await TravelCommission.find({
        invoiceId: { $in: invoiceIds },
        approvalStatus: "approved",
        status: { $in: ["payable", "partially_paid", "paid"] },
      })
        .select("commissionNo invoiceId amount approvalStatus status paidAmount")
        .lean()) as unknown as CommissionLite[])
    : [];

  const completionDocs = invoiceIds.length
    ? ((await TravelCompletionRecord.find({ invoiceId: { $in: invoiceIds } })
        .select("invoiceId status completionDate recognizedRevenue confirmedAt")
        .lean()) as unknown as CompletionLite[])
    : [];

  const memberDocs = passengerIds.length
    ? ((await UmrahGroupMember.find({ passengerId: { $in: passengerIds } })
        .select("passengerId groupId invoiceId")
        .lean()) as Array<{ passengerId?: unknown; groupId?: unknown; invoiceId?: unknown }>)
    : [];

  const groupInvoices = passengerIds.length
    ? ((await TravelInvoice.find({
        passengerId: { $in: passengerIds },
        isVoided: false,
        umrahGroupId: { $ne: null },
      })
        .select("passengerId umrahGroupId")
        .lean()) as Array<{ _id: unknown; passengerId?: unknown; umrahGroupId?: unknown }>)
    : [];

  const memberByGroupPassenger = new Map<string, string>();
  for (const member of memberDocs) {
    if (!member.groupId || !member.passengerId) continue;
    memberByGroupPassenger.set(
      `${String(member.groupId)}:${String(member.passengerId)}`,
      String(member.invoiceId || ""),
    );
  }
  const groupInvoiceIdsByPassenger = new Map<string, string[]>();
  for (const inv of groupInvoices) {
    if (!inv.passengerId || !inv.umrahGroupId) continue;
    const key = `${String(inv.umrahGroupId)}:${String(inv.passengerId)}`;
    const current = groupInvoiceIdsByPassenger.get(key) || [];
    current.push(String(inv._id));
    groupInvoiceIdsByPassenger.set(key, current);
  }

  const groupCostsByInvoice = new Map<string, GroupCostLite[]>();
  const groupCostsByPassenger = new Map<string, GroupCostLite[]>();
  for (const cost of groupCosts) {
    const seenInvoiceIds = new Set<string>();
    const seenPassengerIds = new Set<string>();
    for (const allocation of cost.allocations || []) {
      const allocationInvoiceId = String(allocation.invoiceId || "");
      if (allocationInvoiceId) {
        if (!seenInvoiceIds.has(allocationInvoiceId)) {
          seenInvoiceIds.add(allocationInvoiceId);
          const list = groupCostsByInvoice.get(allocationInvoiceId) || [];
          list.push(cost);
          groupCostsByInvoice.set(allocationInvoiceId, list);
        }
      } else if (allocation.passengerId) {
        const passengerId = String(allocation.passengerId);
        if (!seenPassengerIds.has(passengerId)) {
          seenPassengerIds.add(passengerId);
          const list = groupCostsByPassenger.get(passengerId) || [];
          list.push(cost);
          groupCostsByPassenger.set(passengerId, list);
        }
      }
    }
  }

  const groupBillIds = [
    ...new Set(groupCosts.map((cost) => String(cost.vendorBillId || "")).filter(Boolean)),
  ];
  const extraGroupBills = groupBillIds.length
    ? ((await VendorBill.find({ _id: { $in: groupBillIds } })
        .select("billNo invoiceId vendorId serviceType description totalCost isVoided")
        .lean()) as unknown as VendorBillLite[])
    : [];
  const billMap = new Map<string, VendorBillLite>();
  for (const bill of directBills) billMap.set(String(bill._id), bill);
  for (const bill of extraGroupBills) billMap.set(String(bill._id), bill);

  const commissionsByInvoice = new Map<string, CommissionLite[]>();
  for (const commission of commissionDocs) {
    const invoiceId = String(commission.invoiceId || "");
    if (!invoiceIdSet.has(invoiceId)) continue;
    const list = commissionsByInvoice.get(invoiceId) || [];
    list.push(commission);
    commissionsByInvoice.set(invoiceId, list);
  }
  const completionByInvoice = new Map<string, CompletionLite>();
  for (const completion of completionDocs) {
    const invoiceId = String(completion.invoiceId || "");
    if (invoiceId) completionByInvoice.set(invoiceId, completion);
  }

  for (const invoice of invoices) {
    const invoiceId = String(invoice._id);
    const passengerId = String(invoice.passengerId || "");
    const groupId = String(invoice.umrahGroupId || "");
    const passenger = passengerMap.get(passengerId);
    const group = groupMap.get(groupId);
    const isVoided = Boolean(invoice.isVoided);
    const warnings: string[] = [];
    const costs = emptyEstimateCosts();
    const sources: InvoiceActuals["sources"] = {
      vendorBills: [],
      groupCosts: [],
      commissions: [],
    };

    // --- Direct costs: one non-voided VendorBill linked by invoiceId.
    const directBillsForInvoice = directBillsGrouped.get(invoiceId) || [];
    let directBillTotal = 0;
    for (const bill of directBillsForInvoice) {
      const amount = roundMoney(Number(bill.totalCost || 0));
      if (amount === 0) continue;
      const mapping = resolveCostCategory(bill.serviceType, bill.description);
      costs[mapping.category] = roundMoney(costs[mapping.category] + amount);
      directBillTotal = roundMoney(directBillTotal + amount);
      sources.vendorBills.push({
        billId: String(bill._id),
        billNo: String(bill.billNo || ""),
        serviceType: String(bill.serviceType || ""),
        description: String(bill.description || ""),
        amount,
        category: mapping.category,
        categoryBasis: mapping.basis,
      });
    }

    // --- Shared group costs: use explicit allocations for this invoice. A group
    // cost whose vendor bill already carries an invoiceId is never used, because
    // the bill itself is the single source for that vendor bill.
    const candidateGroupCosts = new Map<string, GroupCostLite>();
    for (const cost of groupCostsByInvoice.get(invoiceId) || []) {
      candidateGroupCosts.set(String(cost._id), cost);
    }
    for (const cost of groupCostsByPassenger.get(passengerId) || []) {
      candidateGroupCosts.set(String(cost._id), cost);
    }

    let sharedGroupTotal = 0;
    let sharedGroupCount = 0;
    for (const cost of candidateGroupCosts.values()) {
      const costId = String(cost._id);
      const costGroupId = String(cost.groupId || "");
      const matchingAllocations = (cost.allocations || []).filter((allocation) => {
        const allocationInvoiceId = String(allocation.invoiceId || "");
        if (allocationInvoiceId) return allocationInvoiceId === invoiceId;
        if (!passengerId || String(allocation.passengerId || "") !== passengerId) return false;
        const key = `${costGroupId}:${passengerId}`;
        const memberInvoiceId = memberByGroupPassenger.get(key);
        if (memberInvoiceId) return memberInvoiceId === invoiceId;
        if (!groupId || groupId !== costGroupId) return false;
        const candidateIds = groupInvoiceIdsByPassenger.get(key) || [];
        return candidateIds.length === 1 && candidateIds[0] === invoiceId;
      });
      if (!matchingAllocations.length) continue;

      const bill = billMap.get(String(cost.vendorBillId || ""));
      const costNo = String(cost.costNo || costId);
      if (!bill) {
        warnings.push(`group_cost_bill_missing:${costNo}`);
        continue;
      }
      if (bill.isVoided) {
        warnings.push(`group_cost_bill_voided:${costNo}`);
        continue;
      }
      if (bill.invoiceId) {
        // The vendor bill is already the one authoritative source. Do not use
        // the group allocation as a second source for this vendor bill.
        warnings.push(`group_cost_allocation_skipped_bill_linked:${costNo}`);
        continue;
      }

      const amount = roundMoney(
        matchingAllocations.reduce((sum, allocation) => sum + Number(allocation.amount || 0), 0),
      );
      if (amount <= 0) continue;
      const serviceType = String(cost.serviceType || bill.serviceType || "");
      const description = String(cost.description || bill.description || "");
      const mapping = resolveCostCategory(serviceType, description);
      costs[mapping.category] = roundMoney(costs[mapping.category] + amount);
      sharedGroupTotal = roundMoney(sharedGroupTotal + amount);
      sharedGroupCount += 1;
      const hasInvoiceAllocation = matchingAllocations.some(
        (allocation) => String(allocation.invoiceId || "") === invoiceId,
      );
      sources.groupCosts.push({
        costId,
        costNo,
        groupId: costGroupId,
        vendorBillId: String(cost.vendorBillId || ""),
        vendorBillNo: String(bill.billNo || ""),
        serviceType,
        description,
        amount,
        category: mapping.category,
        categoryBasis: mapping.basis,
        allocationBasis: hasInvoiceAllocation ? "invoice" : "passenger_group",
      });
    }

    // --- Agent commission: approved payable/paid commissions are the expense.
    // Pending approval, rejected and reversed commissions are excluded. Payouts
    // settle the payable and therefore do not change the commission expense.
    let commissionTotal = 0;
    for (const commission of commissionsByInvoice.get(invoiceId) || []) {
      const amount = roundMoney(Number(commission.amount || 0));
      if (amount <= 0) continue;
      commissionTotal = roundMoney(commissionTotal + amount);
      sources.commissions.push({
        commissionId: String(commission._id),
        commissionNo: String(commission.commissionNo || ""),
        amount,
        approvalStatus: String(commission.approvalStatus || ""),
        status: String(commission.status || ""),
      });
    }
    costs.agentCommission = commissionTotal;

    const actualTotalCost = sumMoney(ESTIMATE_COST_KEYS.map((key) => costs[key]));

    // --- Revenue: selling price is the invoice total amount; recognized revenue
    // is the tax-excluded service value, and only when recognition conditions
    // are satisfied for completion-mode invoices.
    const invoiceTotalAmount = roundMoney(Number(invoice.totalAmount || 0));
    const netServiceValue = isVoided
      ? 0
      : roundMoney(Math.max(0, Number(invoice.subtotal || 0) - Number(invoice.discount || 0)));
    const actualSellingPrice = isVoided ? 0 : invoiceTotalAmount;
    const mode: "invoice_issue" | "completion" =
      invoice.revenueRecognitionMode === "completion" ? "completion" : "invoice_issue";
    const completion = completionByInvoice.get(invoiceId) || null;
    const hasConfirmedCompletion = completion?.status === "confirmed";
    const revenueRecognizedAt = invoice.revenueRecognizedAt
      ? new Date(invoice.revenueRecognizedAt)
      : null;
    const hasRecognizedAt =
      Boolean(revenueRecognizedAt) && !Number.isNaN((revenueRecognizedAt as Date).getTime());

    let recognizedRevenue = 0;
    let revenueStatus: InvoiceActuals["revenueStatus"];
    let revenueDeferred = false;
    if (isVoided) {
      revenueStatus = "voided";
      warnings.push("invoice_voided");
    } else if (mode === "completion") {
      if (hasConfirmedCompletion && hasRecognizedAt) {
        recognizedRevenue = netServiceValue;
        revenueStatus = "recognized_after_completion";
      } else if (hasConfirmedCompletion) {
        recognizedRevenue = 0;
        revenueStatus = "completion_confirmed_recognition_pending";
        revenueDeferred = true;
        warnings.push("revenue_recognition_pending");
      } else {
        recognizedRevenue = 0;
        revenueStatus = "deferred_until_completion";
        revenueDeferred = true;
        if (hasRecognizedAt) warnings.push("revenue_recognized_without_confirmed_completion");
      }
    } else {
      recognizedRevenue = netServiceValue;
      revenueStatus = "recognized_on_issue";
      if (hasRecognizedAt) warnings.push("completion_mode_revenue_recognized_after_issue");
    }

    const actualProfit = roundMoney(recognizedRevenue - actualTotalCost);
    const projectedProfit = roundMoney(actualSellingPrice - actualTotalCost);

    result.set(invoiceId, {
      invoiceId,
      invoiceNo: String(invoice.invoiceNo || ""),
      invoiceDate: toIso(invoice.invoiceDate),
      isVoided,
      passengerId: passengerId || null,
      passengerName: String(passenger?.fullName || ""),
      passengerCode: String(passenger?.paxCode || ""),
      purposeCode: String(invoice.purposeCode || ""),
      purposeName: String(invoice.purposeName || ""),
      agentId: invoice.agentId ? String(invoice.agentId) : null,
      groupId: groupId || null,
      groupCode: String(group?.groupCode || ""),
      groupName: String(group?.groupName || ""),
      invoiceTotalAmount,
      actualSellingPrice,
      netServiceValue,
      recognizedRevenue,
      revenueRecognitionMode: mode,
      revenueStatus,
      revenueDeferred,
      completion: completion
        ? {
            recordId: String(completion._id),
            status: String(completion.status || ""),
            completionDate: toIso(completion.completionDate),
            recognizedRevenue: roundMoney(Number(completion.recognizedRevenue || 0)),
            confirmedAt: toIso(completion.confirmedAt),
          }
        : null,
      costs,
      actualTotalCost,
      actualProfit,
      recognizedMarginPct: marginPercent(actualProfit, recognizedRevenue),
      projectedProfit,
      projectedMarginPct: marginPercent(projectedProfit, actualSellingPrice),
      costSources: {
        directVendorBills: {
          count: sources.vendorBills.length,
          amount: directBillTotal,
        },
        sharedGroupCostAllocations: {
          count: sharedGroupCount,
          amount: sharedGroupTotal,
        },
        commission: {
          count: sources.commissions.length,
          amount: commissionTotal,
        },
      },
      sources,
      warnings: [...new Set(warnings)],
    });
  }

  return result;
}

export type EstimateVariance = {
  estimateId: string;
  estimateNo: string;
  estimateStatus: string;
  estimateVersion: number;
  estimatedSellingPrice: number;
  estimatedTotalCost: number;
  estimatedProfit: number;
  estimatedMarginPct: number | null;
  actualSellingPrice: number;
  recognizedRevenue: number;
  actualTotalCost: number;
  actualProfit: number;
  projectedProfit: number;
  recognizedMarginPct: number | null;
  projectedMarginPct: number | null;
  costVariance: number;
  costVariancePct: number | null;
  costVarianceStatus: "over" | "under" | "on_target";
  sellingPriceVariance: number;
  projectedProfitVariance: number;
  projectedProfitVarianceStatus: "above" | "below" | "on_target";
  realizedProfitVariance: number;
  realizedProfitVarianceStatus: "above" | "below" | "on_target";
  marginVariancePct: number | null;
};

function varianceStatus(
  value: number,
  tolerance = ESTIMATE_VARIANCE_TOLERANCE,
): "above" | "below" | "on_target" {
  if (value > tolerance) return "above";
  if (value < -tolerance) return "below";
  return "on_target";
}

/**
 * Compare actuals with an approved current estimate. Returns null when there is
 * no approved current estimate or no invoice actuals: no estimate is fabricated.
 */
export function buildEstimateVariance(
  estimate: EstimateRecord | null | undefined,
  actuals: InvoiceActuals | null | undefined,
): EstimateVariance | null {
  if (!estimate || !actuals) return null;
  if (!estimate.isCurrent || estimate.status !== "approved") return null;
  const estimatedSellingPrice = roundMoney(Number(estimate.estimatedSellingPrice || 0));
  const estimatedTotalCost = roundMoney(Number(estimate.totalEstimatedCost || 0));
  const estimatedProfit = roundMoney(
    Number(estimate.estimatedProfit ?? estimatedSellingPrice - estimatedTotalCost),
  );
  const costVariance = roundMoney(actuals.actualTotalCost - estimatedTotalCost);
  const projectedProfitVariance = roundMoney(actuals.projectedProfit - estimatedProfit);
  const realizedProfitVariance = roundMoney(actuals.actualProfit - estimatedProfit);
  const estimatedMarginPct = marginPercent(estimatedProfit, estimatedSellingPrice);
  const projectedMarginVariance =
    estimatedMarginPct !== null && actuals.projectedMarginPct !== null
      ? roundMoney(actuals.projectedMarginPct - estimatedMarginPct)
      : null;
  return {
    estimateId: String(estimate._id),
    estimateNo: String(estimate.estimateNo || ""),
    estimateStatus: String(estimate.status || ""),
    estimateVersion: Number(estimate.version || 1),
    estimatedSellingPrice,
    estimatedTotalCost,
    estimatedProfit,
    estimatedMarginPct,
    actualSellingPrice: actuals.actualSellingPrice,
    recognizedRevenue: actuals.recognizedRevenue,
    actualTotalCost: actuals.actualTotalCost,
    actualProfit: actuals.actualProfit,
    projectedProfit: actuals.projectedProfit,
    recognizedMarginPct: actuals.recognizedMarginPct,
    projectedMarginPct: actuals.projectedMarginPct,
    costVariance,
    costVariancePct:
      estimatedTotalCost > 0 ? roundMoney((costVariance / estimatedTotalCost) * 100) : null,
    costVarianceStatus:
      costVariance > ESTIMATE_VARIANCE_TOLERANCE
        ? "over"
        : costVariance < -ESTIMATE_VARIANCE_TOLERANCE
          ? "under"
          : "on_target",
    sellingPriceVariance: roundMoney(actuals.actualSellingPrice - estimatedSellingPrice),
    projectedProfitVariance,
    projectedProfitVarianceStatus: varianceStatus(projectedProfitVariance),
    realizedProfitVariance,
    realizedProfitVarianceStatus: varianceStatus(realizedProfitVariance),
    marginVariancePct: projectedMarginVariance,
  };
}

export function profitStatus(profitRaw: unknown): "profit" | "loss" | "break_even" {
  const profit = Number(profitRaw) || 0;
  if (profit > 0.005) return "profit";
  if (profit < -0.005) return "loss";
  return "break_even";
}

export function pickLatestCurrentEstimate(
  estimates: EstimateRecord[] | undefined,
): EstimateRecord | null {
  const rows = (estimates || []).filter((estimate) => estimate.isCurrent !== false);
  if (!rows.length) return null;
  rows.sort(
    (a, b) =>
      Number(b.version || 0) - Number(a.version || 0) ||
      new Date(String(b.updatedAt || b.createdAt || 0)).getTime() -
        new Date(String(a.updatedAt || a.createdAt || 0)).getTime() ||
      String(b._id).localeCompare(String(a._id)),
  );
  return rows[0];
}

export function pickApprovedCurrentEstimate(
  estimates: EstimateRecord[] | undefined,
): EstimateRecord | null {
  const rows = (estimates || []).filter(
    (estimate) => estimate.isCurrent !== false && estimate.status === "approved",
  );
  if (!rows.length) return null;
  rows.sort(
    (a, b) =>
      Number(b.version || 0) - Number(a.version || 0) ||
      new Date(String(b.approvedAt || b.updatedAt || b.createdAt || 0)).getTime() -
        new Date(String(a.approvedAt || a.updatedAt || a.createdAt || 0)).getTime() ||
      String(b._id).localeCompare(String(a._id)),
  );
  return rows[0];
}
