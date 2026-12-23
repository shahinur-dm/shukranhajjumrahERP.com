import { recordTravelAudit } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { vendorCostTotal } from "@/lib/travel/profit-engine";
import { TravelVendor, TravelVendorRate } from "@/models/travel";
import { normalizeService } from "@/lib/travel/commission-rules";

export type VendorRateDraft = {
  service: string;
  pricingType?: string;
  baseRate?: number;
  fixedAmount?: number;
  percentageCharge?: number;
  percentageBasis?: string;
  additionalFee?: number;
  feeIncludedInCost?: boolean;
  effectiveDate?: string;
  currency?: string;
  active?: boolean;
  notes?: string;
};

export function validateVendorRate(draft: VendorRateDraft) {
  const service = normalizeService(draft.service);
  if (!service) throw new Error("vendor_rate_service_required");
  const percentageCharge = roundMoney(draft.percentageCharge || 0);
  if (percentageCharge < 0 || percentageCharge > 100) throw new Error("invalid_vendor_percentage");
  return {
    service,
    pricingType: String(draft.pricingType || "fixed").trim() || "fixed",
    baseRate: Math.max(0, roundMoney(draft.baseRate || 0)),
    fixedAmount: Math.max(0, roundMoney(draft.fixedAmount || 0)),
    percentageCharge,
    percentageBasis: String(draft.percentageBasis || "net_selling"),
    additionalFee: Math.max(0, roundMoney(draft.additionalFee || 0)),
    feeIncludedInCost: Boolean(draft.feeIncludedInCost),
    effectiveDate: draft.effectiveDate ? new Date(draft.effectiveDate) : new Date(),
    currency: String(draft.currency || "BDT").trim().toUpperCase().slice(0, 8) || "BDT",
    active: draft.active !== false,
    notes: String(draft.notes || "").trim().slice(0, 400),
  };
}

export async function listVendorRates(vendorId: string) {
  return TravelVendorRate.find({ vendorId }).sort({ service: 1, effectiveDate: -1 }).lean();
}

export async function replaceVendorRates(input: {
  vendorId: string;
  rates: VendorRateDraft[];
  actorId: string;
  actorName: string;
}) {
  const vendor = await TravelVendor.findOne({ _id: input.vendorId, isDeleted: false }).lean();
  if (!vendor) throw new Error("vendor_not_found");
  const cleaned = input.rates.map(validateVendorRate);
  await TravelVendorRate.deleteMany({ vendorId: input.vendorId });
  const created = cleaned.length
    ? await TravelVendorRate.insertMany(cleaned.map((rate) => ({ ...rate, vendorId: input.vendorId, createdBy: input.actorId })))
    : [];
  await recordTravelAudit({
    module: "vendors",
    entityType: "TravelVendor",
    entityId: input.vendorId,
    action: "vendor_rates_saved",
    summary: `Saved ${created.length} service rate(s) for vendor ${String((vendor as { name?: string }).name || input.vendorId)}`,
    actorId: input.actorId,
    actorName: input.actorName,
  });
  return created.map((row) => row.toObject());
}

export async function lookupVendorRate(input: { vendorId: string; service: string; basisAmount?: number }) {
  const service = normalizeService(input.service);
  const rate = await TravelVendorRate.findOne({
    vendorId: input.vendorId,
    service,
    active: true,
    effectiveDate: { $lte: new Date() },
  }).sort({ effectiveDate: -1 }).lean();
  if (!rate) return null;
  const base = roundMoney(Number(rate.fixedAmount || 0) || Number(rate.baseRate || 0));
  const percentFee = roundMoney((Math.max(0, Number(input.basisAmount || 0)) * Number(rate.percentageCharge || 0)) / 100);
  const additional = roundMoney(Number(rate.additionalFee || 0) + percentFee);
  const totals = vendorCostTotal({
    baseCost: base,
    additionalFee: additional,
    feeIncludedInCost: Boolean(rate.feeIncludedInCost),
  });
  return { rate, ...totals };
}
