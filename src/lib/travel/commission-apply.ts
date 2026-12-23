import { createTravelCommission } from "@/lib/travel/commission-service";
import { packageNameForInvoice, previewCommission } from "@/lib/travel/commission-rules";
import { estimatedPackageCostPerPassenger, sanitizeCostComponents } from "@/lib/travel/profit-engine";
import { HajjRegistration, HajjSeason, TravelInvoice, UmrahGroup } from "@/models/travel";

export async function applyCommissionForCreatedInvoice(input: {
  invoice: {
    _id: unknown;
    clientType?: string;
    agentId?: unknown;
    purposeCode?: string;
    subtotal?: number;
    discount?: number;
    tax?: number;
    totalAmount?: number;
    umrahGroupId?: unknown;
    hajjRegistrationId?: unknown;
    serviceDetails?: Record<string, unknown>;
  };
  override?: { amount?: number; reason?: string };
  actorId: string;
  actorName: string;
}) {
  const invoice = input.invoice;
  await snapshotBookingCosts(invoice);
  if (invoice.clientType !== "agent" || !invoice.agentId) return null;
  const packageName = await packageNameForInvoice(invoice);
  const preview = await previewCommission({
    clientType: "agent",
    agentId: String(invoice.agentId),
    service: String(invoice.purposeCode || "other"),
    packageName,
    grossSelling: Number(invoice.subtotal || 0),
    discount: Number(invoice.discount || 0),
    tax: Number(invoice.tax || 0),
    overrideAmount: input.override?.amount,
    overrideReason: input.override?.reason,
  });
  if (!preview.applicable || preview.amount <= 0) return null;
  const rule = preview.rule as { _id?: unknown; commissionType?: string; commissionValue?: number; calculationBasis?: string } | null;
  return createTravelCommission({
    agentId: String(invoice.agentId),
    invoiceId: String(invoice._id),
    amount: preview.amount,
    basisAmount: Number(preview.basisAmount || invoice.totalAmount || 0),
    rate: rule ? Number(rule.commissionValue || 0) : null,
    commissionType: preview.overridden ? "manual" : ((rule?.commissionType as "percentage" | "fixed") || "manual"),
    calculationBasis: rule?.calculationBasis || "net_selling",
    ruleId: rule?._id ? String(rule._id) : undefined,
    ruleSnapshot: rule || null,
    overrideReason: preview.overrideReason || "",
    note: preview.overridden ? `Manual override: ${preview.overrideReason}` : "Applied from agent commission rule",
    idempotencyKey: `commission-invoice-${String(invoice._id)}`,
    allowAnyService: true,
    actorId: input.actorId,
    actorName: input.actorName,
  });
}

async function snapshotBookingCosts(invoice: {
  _id: unknown;
  umrahGroupId?: unknown;
  hajjRegistrationId?: unknown;
}) {
  let components: unknown = [];
  let passengerCount = 1;
  if (invoice.umrahGroupId) {
    const group = await UmrahGroup.findById(invoice.umrahGroupId).select("costComponents paxLimit").lean();
    components = (group as { costComponents?: unknown } | null)?.costComponents || [];
    passengerCount = Number((group as { paxLimit?: number } | null)?.paxLimit || 1);
  } else if (invoice.hajjRegistrationId) {
    const reg = await HajjRegistration.findById(invoice.hajjRegistrationId).select("seasonId").lean();
    if (reg) {
      const season = await HajjSeason.findById((reg as { seasonId?: unknown }).seasonId).select("costComponents quota").lean();
      components = (season as { costComponents?: unknown } | null)?.costComponents || [];
      passengerCount = Number((season as { quota?: number } | null)?.quota || 1);
    }
  }
  const cleaned = sanitizeCostComponents(components);
  if (!cleaned.length) return;
  await TravelInvoice.updateOne(
    { _id: invoice._id, costSnapshot: null },
    {
      $set: {
        costSnapshot: {
          capturedAt: new Date().toISOString(),
          components: cleaned,
          estimatedDirectCostPerPassenger: estimatedPackageCostPerPassenger(cleaned, passengerCount),
          postedToLedger: false,
        },
      },
    },
  );
}
