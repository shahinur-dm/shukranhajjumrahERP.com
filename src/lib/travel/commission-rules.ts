import { recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import {
  calculateCommission,
  commissionBasisAmount,
  COMMISSION_SERVICES,
  type CommissionBasis,
  type CommissionType,
} from "@/lib/travel/profit-engine";
import { TravelAgent, TravelCommissionRule, TravelPackage } from "@/models/travel";

export type CommissionRuleDraft = {
  service: string;
  packageId?: string;
  packageName?: string;
  commissionType: CommissionType;
  commissionValue: number;
  calculationBasis: CommissionBasis;
  effectiveDate?: string;
  active?: boolean;
  additive?: boolean;
  notes?: string;
};

const BASES = new Set(["net_selling", "gross_selling", "service_line"]);

export function normalizeService(value: string) {
  const raw = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (raw === "airticket" || raw === "ticket") return "air_ticket";
  if (raw === "visitvisa") return "visit_visa";
  if (raw === "visa_processing") return "visa";
  return raw || "other";
}

export function validateCommissionRule(draft: CommissionRuleDraft) {
  const service = normalizeService(draft.service);
  if (!service) throw new Error("commission_service_required");
  const commissionType = draft.commissionType === "fixed" ? "fixed" : "percentage";
  const commissionValue = roundMoney(draft.commissionValue);
  if (commissionType === "percentage" && (commissionValue < 0 || commissionValue > 100)) {
    throw new Error("invalid_commission_percentage");
  }
  if (commissionType === "fixed" && commissionValue < 0) throw new Error("invalid_commission_amount");
  const calculationBasis = BASES.has(draft.calculationBasis) ? draft.calculationBasis : "net_selling";
  return {
    service,
    packageId: draft.packageId ? String(draft.packageId) : undefined,
    packageName: String(draft.packageName || "").trim(),
    commissionType,
    commissionValue,
    calculationBasis: calculationBasis as CommissionBasis,
    effectiveDate: draft.effectiveDate ? new Date(draft.effectiveDate) : new Date(),
    active: draft.active !== false,
    additive: Boolean(draft.additive),
    notes: String(draft.notes || "").trim().slice(0, 400),
  };
}

export async function listCommissionRules(agentId: string) {
  return TravelCommissionRule.find({ agentId }).sort({ service: 1, effectiveDate: -1 }).lean();
}

export async function replaceCommissionRules(input: {
  agentId: string;
  rules: CommissionRuleDraft[];
  actorId: string;
  actorName: string;
}) {
  const agent = await TravelAgent.findOne({ _id: input.agentId, isDeleted: false }).lean();
  if (!agent) throw new Error("agent_not_found");
  const cleaned = input.rules.map(validateCommissionRule);
  const seen = new Set<string>();
  for (const rule of cleaned) {
    if (!rule.active || rule.additive) continue;
    const key = `${rule.service}|${rule.packageId || rule.packageName || "*"}`;
    if (seen.has(key)) throw new Error("overlapping_commission_rule");
    seen.add(key);
  }
  await TravelCommissionRule.deleteMany({ agentId: input.agentId });
  const created = cleaned.length
    ? await TravelCommissionRule.insertMany(cleaned.map((rule) => ({ ...rule, agentId: input.agentId, createdBy: input.actorId })))
    : [];
  await recordTravelAudit({
    module: "commissions",
    entityType: "TravelAgent",
    entityId: input.agentId,
    action: "commission_rules_saved",
    summary: `Saved ${created.length} commission rule(s) for agent ${String((agent as { name?: string }).name || input.agentId)}`,
    meta: { count: created.length },
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return created.map((row) => row.toObject());
}

export async function resolveCommissionRule(input: {
  agentId: string;
  service: string;
  packageId?: string;
  packageName?: string;
  onDate?: Date;
}) {
  const service = normalizeService(input.service);
  const onDate = input.onDate || new Date();
  const rules = await TravelCommissionRule.find({
    agentId: input.agentId,
    active: true,
    effectiveDate: { $lte: onDate },
  }).lean();
  const matching = rules.filter((rule) => normalizeService(String(rule.service)) === service || String(rule.service) === "other");
  const packageMatch = matching.find((rule) => {
    if (input.packageId && String(rule.packageId || "") === String(input.packageId)) return true;
    if (input.packageName && String(rule.packageName || "").trim().toLowerCase() === input.packageName.trim().toLowerCase()) return true;
    return false;
  });
  const serviceMatch = matching.find((rule) => !rule.packageId && !rule.packageName && normalizeService(String(rule.service)) === service);
  const fallback = matching.find((rule) => !rule.packageId && !rule.packageName && String(rule.service) === "other");
  const selected = packageMatch || serviceMatch || fallback || null;
  const additive = matching.filter((rule) => rule.additive && String(rule._id) !== String(selected?._id || ""));
  return { selected, additive };
}

export async function previewCommission(input: {
  clientType?: string;
  agentId?: string;
  service: string;
  packageId?: string;
  packageName?: string;
  grossSelling: number;
  discount: number;
  tax?: number;
  serviceLineAmount?: number;
  overrideAmount?: number;
  overrideReason?: string;
}) {
  if (input.clientType !== "agent" || !input.agentId) {
    return {
      applicable: false,
      amount: 0,
      reason: "Direct and walk-in clients have zero commission.",
      rule: null,
    };
  }
  const resolved = await resolveCommissionRule({
    agentId: input.agentId,
    service: input.service,
    packageId: input.packageId,
    packageName: input.packageName,
  });
  if (input.overrideAmount !== undefined) {
    if (!String(input.overrideReason || "").trim()) throw new Error("commission_override_reason_required");
    return {
      applicable: true,
      amount: roundMoney(input.overrideAmount),
      overridden: true,
      overrideReason: String(input.overrideReason).trim(),
      rule: resolved.selected,
      basisAmount: commissionBasisAmount({
        basis: (resolved.selected?.calculationBasis as CommissionBasis) || "net_selling",
        grossSelling: input.grossSelling,
        discount: input.discount,
        tax: input.tax,
        serviceLineAmount: input.serviceLineAmount,
      }),
    };
  }
  if (!resolved.selected) {
    return { applicable: false, amount: 0, reason: "No active commission rule.", rule: null };
  }
  const basis = (resolved.selected.calculationBasis as CommissionBasis) || "net_selling";
  const basisAmount = commissionBasisAmount({
    basis,
    grossSelling: input.grossSelling,
    discount: input.discount,
    tax: input.tax,
    serviceLineAmount: input.serviceLineAmount,
  });
  let amount = calculateCommission(
    {
      commissionType: resolved.selected.commissionType as CommissionType,
      commissionValue: Number(resolved.selected.commissionValue || 0),
    },
    basisAmount,
  );
  for (const extra of resolved.additive) {
    const extraBasis = commissionBasisAmount({
      basis: (extra.calculationBasis as CommissionBasis) || "net_selling",
      grossSelling: input.grossSelling,
      discount: input.discount,
      tax: input.tax,
      serviceLineAmount: input.serviceLineAmount,
    });
    amount = roundMoney(amount + calculateCommission({
      commissionType: extra.commissionType as CommissionType,
      commissionValue: Number(extra.commissionValue || 0),
    }, extraBasis));
  }
  return {
    applicable: amount > 0,
    amount,
    overridden: false,
    rule: resolved.selected,
    basisAmount,
    additiveCount: resolved.additive.length,
  };
}

export async function packageNameForInvoice(invoice: {
  umrahGroupId?: unknown;
  hajjRegistrationId?: unknown;
  serviceDetails?: Record<string, unknown>;
}) {
  const details = invoice.serviceDetails || {};
  const named = String(details.packageName || details.package || "").trim();
  if (named) return named;
  if (invoice.serviceDetails && typeof invoice.serviceDetails.packageId === "string") {
    const pkg = await TravelPackage.findById(invoice.serviceDetails.packageId).select("name").lean();
    if (pkg) return String((pkg as { name?: string }).name || "");
  }
  return "";
}

export { COMMISSION_SERVICES };
