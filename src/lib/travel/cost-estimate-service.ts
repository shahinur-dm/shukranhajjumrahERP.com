import { isValidObjectId, type ClientSession } from "mongoose";
import { runInTransaction } from "@/lib/db";
import { nextTravelCode, recordTravelAudit } from "@/lib/travel/defaults";
import { normalizePurposeCode } from "@/lib/travel/purpose-schema";
import {
  estimateTotals,
  type EstimateCosts,
  type EstimateRecord,
} from "@/lib/travel/cost-estimates";
import {
  Passenger,
  TravelAgent,
  TravelInvoice,
  TravelPackage,
  UmrahGroup,
  WorkPurpose,
} from "@/models/travel";
import { TravelCostEstimate as Estimate } from "@/models/accounting";

type EstimateDoc = EstimateRecord & {
  _id: unknown;
  estimateNo?: string;
  version?: number;
  supersedes?: unknown;
  isCurrent?: boolean;
  status?: string;
  estimatedSellingPrice?: number;
  estimatedCosts?: unknown;
  totalEstimatedCost?: number;
  estimatedProfit?: number;
  approvalHistory?: unknown[];
  submittedBy?: unknown;
  toObject(): Record<string, unknown>;
  set(values: Record<string, unknown>): unknown;
  save(options?: Record<string, unknown>): Promise<unknown>;
};

export class CostEstimateError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 400, message?: string) {
    super(message || costEstimateErrorMessage(code));
    this.name = "CostEstimateError";
    this.code = code;
    this.status = status;
  }
}

export const COST_ESTIMATE_ERROR_MESSAGES: Record<string, string> = {
  title_required: "Estimate title is required.",
  invalid_estimated_selling_price: "Estimated selling price must be a non-negative number.",
  invalid_estimated_costs: "Every estimated cost must be a non-negative number.",
  invalid_estimated_amounts: "Estimated amounts are invalid.",
  estimated_selling_price_required: "Enter an estimated selling price greater than zero before submitting.",
  estimated_costs_required: "Enter at least one positive estimated cost before submitting.",
  invalid_invoice_id: "Invalid invoice reference.",
  invoice_not_found: "Linked invoice was not found.",
  invoice_voided: "A voided invoice cannot be used as a new or changed estimate link.",
  invalid_passenger_id: "Invalid passenger reference.",
  passenger_not_found: "Passenger was not found.",
  purpose_not_found: "Purpose/service code was not found.",
  invalid_package_id: "Invalid package reference.",
  package_not_found: "Package was not found.",
  invalid_umrah_group_id: "Invalid group reference.",
  umrah_group_not_found: "Umrah group was not found.",
  invalid_agent_id: "Invalid agent reference.",
  agent_not_found: "Agent was not found.",
  invalid_revise_from_id: "Invalid revise-from estimate reference.",
  revise_from_estimate_not_found: "The estimate being revised was not found.",
  estimate_not_found: "Cost estimate was not found.",
  estimate_not_draft: "Only draft estimates can be edited.",
  estimate_not_pending_approval: "Only a pending-approval estimate can be reviewed.",
  estimate_not_submitted: "The estimate has no submitter and cannot be approved.",
  maker_checker_required: "A different authorized user must approve the submitted estimate.",
  approval_reference_required: "Approval reference is required.",
  rejection_reason_required: "Rejection reason is required.",
  estimate_approval_conflict: "The estimate changed while it was being approved. Reload and review the latest state.",
};

export function costEstimateErrorMessage(code: string): string {
  if (code.startsWith("invalid_estimated_cost")) {
    return "Every estimated cost must be a non-negative number.";
  }
  return COST_ESTIMATE_ERROR_MESSAGES[code] || "The cost estimate operation could not be completed.";
}

export function estimateErrorPayload(error: unknown): {
  status: number;
  body: { error: string; message: string };
} {
  if (error instanceof CostEstimateError) {
    return {
      status: error.status,
      body: { error: error.code, message: error.message || costEstimateErrorMessage(error.code) },
    };
  }
  if (error instanceof Error) {
    const code = error.message;
    if (code.startsWith("invalid_estimated_cost") || code === "invalid_estimated_selling_price") {
      return {
        status: 400,
        body: { error: "invalid_estimated_amounts", message: costEstimateErrorMessage(code) },
      };
    }
  }
  console.error("cost estimate operation failed", error);
  return {
    status: 500,
    body: {
      error: "cost_estimate_failed",
      message: "The cost estimate operation could not be completed. Please retry.",
    },
  };
}

function cleanText(value: unknown, max = 1000): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .trim()
    .slice(0, max);
}

function hasOwn(target: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function valueFor(
  body: Record<string, unknown>,
  existing: Record<string, unknown> | null,
  key: string,
): unknown {
  if (hasOwn(body, key)) return body[key];
  if (existing && existing[key] !== undefined) return existing[key];
  return undefined;
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === "";
}

function normalizeAmountError(error: unknown): CostEstimateError {
  const code = error instanceof Error ? error.message : "invalid_estimated_amounts";
  if (code === "invalid_estimated_selling_price") {
    return new CostEstimateError(code, 400, costEstimateErrorMessage(code));
  }
  if (code.startsWith("invalid_estimated_cost")) {
    return new CostEstimateError("invalid_estimated_costs", 400, costEstimateErrorMessage("invalid_estimated_costs"));
  }
  return new CostEstimateError("invalid_estimated_amounts", 400, costEstimateErrorMessage("invalid_estimated_amounts"));
}

type InvoiceReference = {
  _id: unknown;
  passengerId?: unknown;
  purposeCode?: string;
  agentId?: unknown;
  umrahGroupId?: unknown;
  isVoided?: boolean;
};

async function resolveInvoiceReference(
  raw: unknown,
  explicit: boolean,
): Promise<InvoiceReference | null> {
  if (isBlank(raw)) return null;
  const id = String(raw).trim();
  if (!isValidObjectId(id)) throw new CostEstimateError("invalid_invoice_id", 400);
  const invoice = (await TravelInvoice.findById(id)
    .select("passengerId purposeCode agentId umrahGroupId isVoided")
    .lean()) as InvoiceReference | null;
  if (!invoice) throw new CostEstimateError("invoice_not_found", 404);
  if (explicit && invoice.isVoided) throw new CostEstimateError("invoice_voided", 409);
  return invoice;
}

async function resolvePassengerReference(raw: unknown): Promise<string> {
  const id = String(raw).trim();
  if (!isValidObjectId(id)) throw new CostEstimateError("invalid_passenger_id", 400);
  const passenger = await Passenger.findOne({ _id: id, isDeleted: false }).select("_id").lean();
  if (!passenger) throw new CostEstimateError("passenger_not_found", 404);
  return String(passenger._id);
}

async function resolvePurposeReference(raw: unknown): Promise<string> {
  const code = normalizePurposeCode(raw);
  if (!code) return "";
  const purpose = await WorkPurpose.findOne({ code }).select("code").lean();
  if (!purpose) throw new CostEstimateError("purpose_not_found", 404);
  return String(purpose.code || code);
}

async function resolvePackageReference(raw: unknown): Promise<string | null> {
  if (isBlank(raw)) return null;
  const id = String(raw).trim();
  if (!isValidObjectId(id)) throw new CostEstimateError("invalid_package_id", 400);
  const pkg = await TravelPackage.findById(id).select("_id").lean();
  if (!pkg) throw new CostEstimateError("package_not_found", 404);
  return String(pkg._id);
}

async function resolveGroupReference(raw: unknown): Promise<string | null> {
  if (isBlank(raw)) return null;
  const id = String(raw).trim();
  if (!isValidObjectId(id)) throw new CostEstimateError("invalid_umrah_group_id", 400);
  const group = await UmrahGroup.findOne({ _id: id, isDeleted: false }).select("_id").lean();
  if (!group) throw new CostEstimateError("umrah_group_not_found", 404);
  return String(group._id);
}

async function resolveAgentReference(raw: unknown): Promise<string | null> {
  if (isBlank(raw)) return null;
  const id = String(raw).trim();
  if (!isValidObjectId(id)) throw new CostEstimateError("invalid_agent_id", 400);
  const agent = await TravelAgent.findOne({ _id: id, isDeleted: false }).select("_id").lean();
  if (!agent) throw new CostEstimateError("agent_not_found", 404);
  return String(agent._id);
}

type ResolvedEstimateFields = {
  title: string;
  invoiceId: string | null;
  passengerId: string | null;
  agentId: string | null;
  purposeCode: string;
  serviceType: string;
  packageId: string | null;
  umrahGroupId: string | null;
  notes: string;
  estimatedSellingPrice: number;
  estimatedCosts: EstimateCosts;
  totalEstimatedCost: number;
  estimatedProfit: number;
};

function mergedCostInput(body: Record<string, unknown>, existing: Record<string, unknown> | null) {
  if (hasOwn(body, "estimatedCosts")) {
    const incoming = body.estimatedCosts;
    if (incoming === null || incoming === undefined) return {};
    if (
      existing &&
      existing.estimatedCosts &&
      typeof existing.estimatedCosts === "object" &&
      typeof incoming === "object" &&
      !Array.isArray(incoming)
    ) {
      const base = { ...(existing.estimatedCosts as Record<string, unknown>) };
      return { ...base, ...(incoming as Record<string, unknown>) };
    }
    return incoming;
  }
  return existing?.estimatedCosts !== undefined ? existing.estimatedCosts : {};
}

/**
 * Resolve one payload against an optional existing estimate. References are
 * validated against the database; missing values are inherited when an
 * existing estimate is supplied (revision or PATCH).
 */
async function resolveEstimateFields(
  body: Record<string, unknown>,
  existing: Record<string, unknown> | null,
): Promise<ResolvedEstimateFields> {
  const title = cleanText(valueFor(body, existing, "title"), 240);
  if (!title) throw new CostEstimateError("title_required", 400);

  const invoiceExplicit = hasOwn(body, "invoiceId");
  const invoiceRaw = valueFor(body, existing, "invoiceId");
  const invoice = await resolveInvoiceReference(invoiceRaw, invoiceExplicit);
  const invoiceId = invoice ? String(invoice._id) : null;

  const passengerRaw = valueFor(body, existing, "passengerId");
  let passengerId: string | null;
  if (passengerRaw === undefined) {
    passengerId = invoice?.passengerId ? String(invoice.passengerId) : null;
  } else if (isBlank(passengerRaw)) {
    passengerId = null;
  } else {
    passengerId = await resolvePassengerReference(passengerRaw);
  }

  const agentRaw = valueFor(body, existing, "agentId");
  let agentId: string | null;
  if (agentRaw === undefined) {
    agentId = invoice?.agentId ? String(invoice.agentId) : null;
  } else if (isBlank(agentRaw)) {
    agentId = null;
  } else {
    agentId = await resolveAgentReference(agentRaw);
  }

  const purposeRaw = valueFor(body, existing, "purposeCode");
  let purposeCode: string;
  if (purposeRaw === undefined) {
    purposeCode = invoice?.purposeCode ? String(invoice.purposeCode) : "";
  } else {
    purposeCode = await resolvePurposeReference(purposeRaw);
  }

  const serviceRaw = valueFor(body, existing, "serviceType");
  const serviceType =
    serviceRaw === undefined
      ? invoice?.purposeCode
        ? String(invoice.purposeCode)
        : ""
      : cleanText(serviceRaw, 120);

  const packageRaw = valueFor(body, existing, "packageId");
  const packageId = packageRaw === undefined ? null : await resolvePackageReference(packageRaw);

  const groupRaw = valueFor(body, existing, "umrahGroupId");
  let umrahGroupId: string | null;
  if (groupRaw === undefined) {
    umrahGroupId = invoice?.umrahGroupId ? String(invoice.umrahGroupId) : null;
  } else {
    umrahGroupId = await resolveGroupReference(groupRaw);
  }

  const notes = cleanText(valueFor(body, existing, "notes"), 4000);
  const sellingRaw = valueFor(body, existing, "estimatedSellingPrice");
  const costsRaw = mergedCostInput(body, existing);

  let totals: ReturnType<typeof estimateTotals>;
  try {
    totals = estimateTotals(sellingRaw, costsRaw);
  } catch (error) {
    throw normalizeAmountError(error);
  }

  return {
    title,
    invoiceId,
    passengerId,
    agentId,
    purposeCode,
    serviceType,
    packageId,
    umrahGroupId,
    notes,
    ...totals,
  };
}

async function collectEstimateChain(
  start: EstimateDoc,
  session?: ClientSession,
): Promise<EstimateDoc[]> {
  const docs = new Map<string, EstimateDoc>();
  let current: EstimateDoc | null = start;
  while (current) {
    const key = String(current._id);
    if (docs.has(key)) break;
    docs.set(key, current);
    if (!current.supersedes) break;
    const parent = (await Estimate.findById(current.supersedes).session(
      session || null,
    )) as unknown as EstimateDoc | null;
    if (!parent) break;
    current = parent;
  }
  let frontier = [...docs.keys()];
  while (frontier.length) {
    const children = (await Estimate.find({ supersedes: { $in: frontier } }).session(
      session || null,
    )) as unknown as EstimateDoc[];
    const next: string[] = [];
    for (const child of children) {
      const key = String(child._id);
      if (!docs.has(key)) {
        docs.set(key, child);
        next.push(key);
      }
    }
    frontier = next;
  }
  return [...docs.values()];
}

export async function createCostEstimate(input: {
  body: Record<string, unknown>;
  actorId: string;
  actorName: string;
}): Promise<{ estimate: Record<string, unknown>; deduplicated: boolean }> {
  const body = input.body || {};
  const idempotencyKey = cleanText(body.idempotencyKey, 200);
  if (idempotencyKey) {
    const existing = await Estimate.findOne({ idempotencyKey }).lean();
    if (existing) return { estimate: existing as unknown as Record<string, unknown>, deduplicated: true };
  }
  const reviseFromId = cleanText(body.reviseFromId ?? body.reviseFromEstimateId, 60);

  try {
    const created = await runInTransaction(async (session) => {
      let reviseFrom: EstimateDoc | null = null;
      let chain: EstimateDoc[] = [];
      if (reviseFromId) {
        if (!isValidObjectId(reviseFromId)) {
          throw new CostEstimateError("invalid_revise_from_id", 400);
        }
        reviseFrom = (await Estimate.findById(reviseFromId).session(
          session || null,
        )) as unknown as EstimateDoc | null;
        if (!reviseFrom) throw new CostEstimateError("revise_from_estimate_not_found", 404);
        chain = await collectEstimateChain(reviseFrom, session);
      }

      const existing =
        reviseFrom !== null
          ? (reviseFrom.toObject() as unknown as Record<string, unknown>)
          : null;
      const fields = await resolveEstimateFields(body, existing);
      const estimateNo = await nextTravelCode("travel_cost_estimate_no", "SHU-CE", session);
      const version = reviseFrom
        ? Math.max(1, ...chain.map((row) => Number(row.version || 1))) + 1
        : 1;
      const now = new Date();

      if (reviseFrom) {
        const supersedeIds = chain
          .filter(
            (row) =>
              row.isCurrent || String(row._id) === String(reviseFrom ? reviseFrom._id : ""),
          )
          .map((row) => row._id);
        if (supersedeIds.length) {
          await Estimate.updateMany(
            { _id: { $in: supersedeIds } },
            {
              $set: {
                isCurrent: false,
                status: "superseded",
                updatedBy: input.actorId,
              },
              $push: {
                approvalHistory: {
                  action: "superseded",
                  by: input.actorId,
                  byName: input.actorName,
                  at: now,
                  note: `Superseded by new revision ${estimateNo}`,
                },
              },
            },
            session ? { session } : undefined,
          );
        }
      }

      const [createdDoc] = await Estimate.create(
        [
          {
            estimateNo,
            title: fields.title,
            invoiceId: fields.invoiceId,
            passengerId: fields.passengerId,
            agentId: fields.agentId,
            purposeCode: fields.purposeCode,
            serviceType: fields.serviceType,
            packageId: fields.packageId,
            umrahGroupId: fields.umrahGroupId,
            version,
            supersedes: reviseFrom ? reviseFrom._id : null,
            isCurrent: true,
            status: "draft",
            estimatedSellingPrice: fields.estimatedSellingPrice,
            estimatedCosts: fields.estimatedCosts,
            totalEstimatedCost: fields.totalEstimatedCost,
            estimatedProfit: fields.estimatedProfit,
            notes: fields.notes,
            approvalReference: "",
            approvalHistory: [],
            idempotencyKey: idempotencyKey || undefined,
            createdBy: input.actorId,
            updatedBy: input.actorId,
          },
        ],
        session ? { session, ordered: true } : { ordered: true },
      );

      const created = createdDoc as unknown as EstimateDoc;
      await recordTravelAudit({
        module: "cost_estimates",
        entityType: "TravelCostEstimate",
        entityId: String(created._id),
        action: reviseFrom ? "create_revision" : "create_draft",
        summary: reviseFrom
          ? `Created revision v${version} ${estimateNo} (${fields.title}) from ${String(reviseFrom.estimateNo || reviseFromId)}`
          : `Created estimate draft ${estimateNo} (${fields.title})`,
        meta: {
          estimateNo,
          title: fields.title,
          invoiceId: fields.invoiceId,
          passengerId: fields.passengerId,
          purposeCode: fields.purposeCode,
          serviceType: fields.serviceType,
          version,
          supersedes: reviseFrom ? String(reviseFrom._id) : null,
          estimatedSellingPrice: fields.estimatedSellingPrice,
          totalEstimatedCost: fields.totalEstimatedCost,
          estimatedProfit: fields.estimatedProfit,
        },
        actorId: input.actorId,
        actorName: input.actorName,
        session,
      });

      return created.toObject() as unknown as Record<string, unknown>;
    });
    return { estimate: created, deduplicated: false };
  } catch (error) {
    if (idempotencyKey && (error as { code?: number })?.code === 11000) {
      const winner = await Estimate.findOne({ idempotencyKey }).lean();
      if (winner) {
        return { estimate: winner as unknown as Record<string, unknown>, deduplicated: true };
      }
    }
    throw error;
  }
}

export async function updateCostEstimate(input: {
  id: string;
  body: Record<string, unknown>;
  actorId: string;
  actorName: string;
}): Promise<{ estimate: Record<string, unknown>; deduplicated: boolean }> {
  if (!isValidObjectId(input.id)) throw new CostEstimateError("estimate_not_found", 404);
  const estimate = (await Estimate.findById(input.id)) as unknown as EstimateDoc | null;
  if (!estimate) throw new CostEstimateError("estimate_not_found", 404);
  if (estimate.status !== "draft") throw new CostEstimateError("estimate_not_draft", 409);
  const fields = await resolveEstimateFields(
    input.body || {},
    estimate.toObject() as unknown as Record<string, unknown>,
  );
  estimate.set({
    title: fields.title,
    invoiceId: fields.invoiceId,
    passengerId: fields.passengerId,
    agentId: fields.agentId,
    purposeCode: fields.purposeCode,
    serviceType: fields.serviceType,
    packageId: fields.packageId,
    umrahGroupId: fields.umrahGroupId,
    notes: fields.notes,
    estimatedSellingPrice: fields.estimatedSellingPrice,
    estimatedCosts: fields.estimatedCosts,
    totalEstimatedCost: fields.totalEstimatedCost,
    estimatedProfit: fields.estimatedProfit,
    updatedBy: input.actorId,
  });
  await estimate.save();
  await recordTravelAudit({
    module: "cost_estimates",
    entityType: "TravelCostEstimate",
    entityId: String(estimate._id),
    action: "update_draft",
    summary: `Updated estimate draft ${String(estimate.estimateNo || estimate._id)} (${fields.title})`,
    meta: {
      estimateNo: estimate.estimateNo,
      title: fields.title,
      estimatedSellingPrice: fields.estimatedSellingPrice,
      totalEstimatedCost: fields.totalEstimatedCost,
      estimatedProfit: fields.estimatedProfit,
    },
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return { estimate: estimate.toObject() as unknown as Record<string, unknown>, deduplicated: false };
}

export async function submitCostEstimate(input: {
  id: string;
  actorId: string;
  actorName: string;
}): Promise<{ estimate: Record<string, unknown>; deduplicated: boolean }> {
  if (!isValidObjectId(input.id)) throw new CostEstimateError("estimate_not_found", 404);
  const estimate = (await Estimate.findById(input.id)) as unknown as EstimateDoc | null;
  if (!estimate) throw new CostEstimateError("estimate_not_found", 404);
  if (estimate.status !== "draft") throw new CostEstimateError("estimate_not_draft", 409);

  let totals: ReturnType<typeof estimateTotals>;
  try {
    totals = estimateTotals(estimate.estimatedSellingPrice, estimate.estimatedCosts);
  } catch (error) {
    throw normalizeAmountError(error);
  }
  if (!(totals.estimatedSellingPrice > 0)) {
    throw new CostEstimateError("estimated_selling_price_required", 400);
  }
  if (!(totals.totalEstimatedCost > 0)) {
    throw new CostEstimateError("estimated_costs_required", 400);
  }

  const now = new Date();
  estimate.set({
    estimatedSellingPrice: totals.estimatedSellingPrice,
    estimatedCosts: totals.estimatedCosts,
    totalEstimatedCost: totals.totalEstimatedCost,
    estimatedProfit: totals.estimatedProfit,
    status: "pending_approval",
    submittedBy: input.actorId,
    submittedAt: now,
    updatedBy: input.actorId,
    approvalHistory: [
      ...((estimate.approvalHistory as unknown[]) || []),
      {
        action: "submitted",
        by: input.actorId,
        byName: input.actorName,
        at: now,
        note: "Submitted for independent approval",
      },
    ],
  });
  await estimate.save();
  await recordTravelAudit({
    module: "cost_estimates",
    entityType: "TravelCostEstimate",
    entityId: String(estimate._id),
    action: "submit",
    summary: `Submitted estimated cost ${String(estimate.estimateNo || estimate._id)} for approval`,
    meta: {
      estimateNo: estimate.estimateNo,
      invoiceId: estimate.invoiceId ? String(estimate.invoiceId) : null,
      estimatedSellingPrice: totals.estimatedSellingPrice,
      totalEstimatedCost: totals.totalEstimatedCost,
      estimatedProfit: totals.estimatedProfit,
    },
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return { estimate: estimate.toObject() as unknown as Record<string, unknown>, deduplicated: false };
}

export async function approveCostEstimate(input: {
  id: string;
  approvalReference: string;
  note?: string;
  actorId: string;
  actorName: string;
}): Promise<{ estimate: Record<string, unknown>; deduplicated: boolean }> {
  if (!isValidObjectId(input.id)) throw new CostEstimateError("estimate_not_found", 404);
  const initial = (await Estimate.findById(input.id)) as unknown as EstimateDoc | null;
  if (!initial) throw new CostEstimateError("estimate_not_found", 404);
  if (initial.status === "approved") {
    return { estimate: initial.toObject() as unknown as Record<string, unknown>, deduplicated: true };
  }
  if (initial.status !== "pending_approval") {
    throw new CostEstimateError("estimate_not_pending_approval", 409);
  }
  if (!initial.submittedBy) throw new CostEstimateError("estimate_not_submitted", 409);
  if (String(initial.submittedBy) === String(input.actorId)) {
    throw new CostEstimateError("maker_checker_required", 403);
  }
  const approvalReference = cleanText(input.approvalReference, 200);
  if (!approvalReference) throw new CostEstimateError("approval_reference_required", 400);

  let totals: ReturnType<typeof estimateTotals>;
  try {
    totals = estimateTotals(initial.estimatedSellingPrice, initial.estimatedCosts);
  } catch (error) {
    throw normalizeAmountError(error);
  }
  if (!(totals.estimatedSellingPrice > 0)) {
    throw new CostEstimateError("estimated_selling_price_required", 400);
  }
  if (!(totals.totalEstimatedCost > 0)) {
    throw new CostEstimateError("estimated_costs_required", 400);
  }

  const now = new Date();
  const note = cleanText(input.note, 1000) || "Approved estimated cost baseline.";
  const updated = await Estimate.findOneAndUpdate(
    {
      _id: input.id,
      status: "pending_approval",
      submittedBy: { $ne: input.actorId },
    },
    {
      $set: {
        status: "approved",
        approvalReference,
        approvedBy: input.actorId,
        approvedAt: now,
        estimatedSellingPrice: totals.estimatedSellingPrice,
        estimatedCosts: totals.estimatedCosts,
        totalEstimatedCost: totals.totalEstimatedCost,
        estimatedProfit: totals.estimatedProfit,
        updatedBy: input.actorId,
      },
      $push: {
        approvalHistory: {
          action: "approved",
          by: input.actorId,
          byName: input.actorName,
          at: now,
          reference: approvalReference,
          note,
        },
      },
    },
    { new: true },
  );

  if (!updated) {
    const latest = await Estimate.findById(input.id).lean();
    if (!latest) throw new CostEstimateError("estimate_not_found", 404);
    if (latest.status === "approved") {
      return { estimate: latest as unknown as Record<string, unknown>, deduplicated: true };
    }
    if (latest.status !== "pending_approval") {
      throw new CostEstimateError("estimate_not_pending_approval", 409);
    }
    if (latest.submittedBy && String(latest.submittedBy) === String(input.actorId)) {
      throw new CostEstimateError("maker_checker_required", 403);
    }
    throw new CostEstimateError("estimate_approval_conflict", 409);
  }

  await recordTravelAudit({
    module: "cost_estimates",
    entityType: "TravelCostEstimate",
    entityId: String(updated._id),
    action: "approve",
    summary: `Approved estimated cost ${String(updated.estimateNo || updated._id)} with reference ${approvalReference}`,
    meta: {
      estimateNo: updated.estimateNo,
      invoiceId: updated.invoiceId ? String(updated.invoiceId) : null,
      approvalReference,
      estimatedSellingPrice: totals.estimatedSellingPrice,
      totalEstimatedCost: totals.totalEstimatedCost,
      estimatedProfit: totals.estimatedProfit,
    },
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return { estimate: updated.toObject() as unknown as Record<string, unknown>, deduplicated: false };
}

export async function rejectCostEstimate(input: {
  id: string;
  reason: string;
  actorId: string;
  actorName: string;
}): Promise<{ estimate: Record<string, unknown>; deduplicated: boolean }> {
  if (!isValidObjectId(input.id)) throw new CostEstimateError("estimate_not_found", 404);
  const reason = cleanText(input.reason, 1000);
  if (!reason) throw new CostEstimateError("rejection_reason_required", 400);
  const initial = (await Estimate.findById(input.id)) as unknown as EstimateDoc | null;
  if (!initial) throw new CostEstimateError("estimate_not_found", 404);
  if (initial.status !== "pending_approval") {
    throw new CostEstimateError("estimate_not_pending_approval", 409);
  }
  const now = new Date();
  const updated = await Estimate.findOneAndUpdate(
    { _id: input.id, status: "pending_approval" },
    {
      $set: {
        status: "rejected",
        rejectedBy: input.actorId,
        rejectedAt: now,
        rejectionReason: reason,
        updatedBy: input.actorId,
      },
      $push: {
        approvalHistory: {
          action: "rejected",
          by: input.actorId,
          byName: input.actorName,
          at: now,
          note: reason,
        },
      },
    },
    { new: true },
  );
  if (!updated) {
    const latest = await Estimate.findById(input.id).lean();
    if (!latest) throw new CostEstimateError("estimate_not_found", 404);
    if (latest.status !== "pending_approval") {
      throw new CostEstimateError("estimate_not_pending_approval", 409);
    }
    throw new CostEstimateError("estimate_approval_conflict", 409);
  }
  await recordTravelAudit({
    module: "cost_estimates",
    entityType: "TravelCostEstimate",
    entityId: String(updated._id),
    action: "reject",
    summary: `Rejected estimated cost ${String(updated.estimateNo || updated._id)}: ${reason}`,
    meta: {
      estimateNo: updated.estimateNo,
      invoiceId: updated.invoiceId ? String(updated.invoiceId) : null,
      reason,
    },
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return { estimate: updated.toObject() as unknown as Record<string, unknown>, deduplicated: false };
}

