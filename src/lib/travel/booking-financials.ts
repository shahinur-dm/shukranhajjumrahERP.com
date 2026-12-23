import { roundMoney, sumMoney } from "@/lib/travel/money";
import { estimatedPackageCostPerPassenger, packageContribution, sanitizeCostComponents } from "@/lib/travel/profit-engine";
import {
  HajjRegistration,
  HajjSeason,
  PassengerServiceCost,
  TravelCommission,
  TravelGroupCost,
  TravelInvoice,
  UmrahGroup,
  VendorBill,
} from "@/models/travel";

export async function bookingFinancialDrilldown(input: {
  invoiceId?: string;
  passengerId?: string;
  umrahGroupId?: string;
  hajjRegistrationId?: string;
}) {
  const invoice = input.invoiceId
    ? await TravelInvoice.findById(input.invoiceId).lean()
    : null;
  const invoiceId = invoice ? String((invoice as { _id: unknown })._id) : "";
  const passengerId = input.passengerId || (invoice ? String((invoice as { passengerId?: unknown }).passengerId || "") : "");

  const [commissions, bills, serviceCosts, groupCosts] = await Promise.all([
    invoiceId
      ? TravelCommission.find({ invoiceId, approvalStatus: { $ne: "rejected" }, status: { $ne: "reversed" } }).lean()
      : [],
    passengerId
      ? VendorBill.find({ passengerId, isVoided: false }).lean()
      : [],
    passengerId ? PassengerServiceCost.find({ passengerId, isVoided: { $ne: true } }).lean() : [],
    input.umrahGroupId ? TravelGroupCost.find({ groupId: input.umrahGroupId }).lean() : [],
  ]);

  const gross = roundMoney(Number((invoice as { subtotal?: number } | null)?.subtotal || 0));
  const discount = roundMoney(Number((invoice as { discount?: number } | null)?.discount || 0));
  const net = roundMoney(Number((invoice as { totalAmount?: number } | null)?.totalAmount || 0));
  const paid = roundMoney(Number((invoice as { paidAmount?: number } | null)?.paidAmount || 0));
  const due = roundMoney(Number((invoice as { outstandingAmount?: number } | null)?.outstandingAmount || 0));
  const commission = sumMoney(commissions.map((row) => Number((row as { amount?: number }).amount || 0)));
  const vendorCosts = sumMoney(bills.map((row) => Number((row as { totalCost?: number }).totalCost || 0)));
  const recordedActual = sumMoney(
    serviceCosts
      .filter((row) => (row as { costStatus?: string }).costStatus === "verified")
      .map((row) => Number((row as { actualCost?: number }).actualCost || 0) + Number((row as { additionalFee?: number }).additionalFee || 0)),
  );
  const missingCosts = serviceCosts.some((row) => ["missing", "unverified"].includes(String((row as { costStatus?: string }).costStatus || "")));
  const allocatedGroup = sumMoney(
    groupCosts.flatMap((cost) =>
      ((cost as { allocations?: Array<{ passengerId?: unknown; amount?: number }> }).allocations || [])
        .filter((alloc) => String(alloc.passengerId || "") === passengerId)
        .map((alloc) => Number(alloc.amount || 0)),
    ),
  );

  let estimatedDirect = 0;
  if (input.umrahGroupId) {
    const group = await UmrahGroup.findById(input.umrahGroupId).select("costComponents paxLimit").lean();
    estimatedDirect = estimatedPackageCostPerPassenger(
      sanitizeCostComponents((group as { costComponents?: unknown } | null)?.costComponents),
      Number((group as { paxLimit?: number } | null)?.paxLimit || 1),
    );
  } else if (input.hajjRegistrationId) {
    const reg = await HajjRegistration.findById(input.hajjRegistrationId).select("seasonId").lean();
    const season = reg ? await HajjSeason.findById((reg as { seasonId?: unknown }).seasonId).select("costComponents quota").lean() : null;
    estimatedDirect = estimatedPackageCostPerPassenger(
      sanitizeCostComponents((season as { costComponents?: unknown } | null)?.costComponents),
      Number((season as { quota?: number } | null)?.quota || 1),
    );
  }

  const actualDirect = roundMoney(Math.max(vendorCosts, recordedActual) + allocatedGroup);
  const costsComplete = actualDirect > 0 && !missingCosts;
  const contribution = packageContribution({
    eligibleRevenue: net,
    directCosts: costsComplete ? actualDirect : estimatedDirect,
    commission,
    costsComplete,
  });

  return {
    grossPackageAmount: gross,
    discount,
    netPackageAmount: net,
    paidAmount: paid,
    dueAmount: due,
    agentCommission: commission,
    vendorCosts,
    allocatedGroupCosts: allocatedGroup,
    otherDirectCosts: recordedActual,
    estimatedDirectCosts: estimatedDirect,
    actualDirectCosts: actualDirect,
    estimatedContribution: packageContribution({
      eligibleRevenue: net,
      directCosts: estimatedDirect,
      commission,
      costsComplete: estimatedDirect > 0,
    }).contributionAfterCommission,
    actualRecognizedContribution: costsComplete ? contribution.contributionAfterCommission : null,
    costCompleteness: costsComplete ? "verified" : missingCosts || actualDirect <= 0 ? "missing" : "unverified",
    commissions,
    vendorBills: bills,
    serviceCosts,
  };
}

export async function groupFinancialSummary(groupId: string) {
  const invoices = await TravelInvoice.find({ umrahGroupId: groupId, isVoided: false }).lean();
  const invoiceIds = invoices.map((inv) => inv._id);
  const passengerIds = invoices.map((inv) => (inv as { passengerId?: unknown }).passengerId).filter(Boolean);
  const [commissions, bills, groupCosts, serviceCosts, group] = await Promise.all([
    invoiceIds.length ? TravelCommission.find({ invoiceId: { $in: invoiceIds }, approvalStatus: { $ne: "rejected" } }).lean() : [],
    passengerIds.length ? VendorBill.find({ passengerId: { $in: passengerIds }, isVoided: false }).lean() : [],
    TravelGroupCost.find({ groupId }).lean(),
    passengerIds.length ? PassengerServiceCost.find({ passengerId: { $in: passengerIds } }).lean() : [],
    UmrahGroup.findById(groupId).select("costComponents paxLimit").lean(),
  ]);
  const totalDiscounts = sumMoney(invoices.map((inv) => Number((inv as { discount?: number }).discount || 0)));
  const netBilled = sumMoney(invoices.map((inv) => Number((inv as { totalAmount?: number }).totalAmount || 0)));
  const collections = sumMoney(invoices.map((inv) => Number((inv as { paidAmount?: number }).paidAmount || 0)));
  const outstanding = sumMoney(invoices.map((inv) => Number((inv as { outstandingAmount?: number }).outstandingAmount || 0)));
  const commissionTotal = sumMoney(commissions.map((row) => Number((row as { amount?: number }).amount || 0)));
  const vendorPayables = sumMoney(bills.map((row) => Number((row as { outstandingAmount?: number }).outstandingAmount || 0)));
  const actualDirect = sumMoney([
    ...bills.map((row) => Number((row as { totalCost?: number }).totalCost || 0)),
    ...groupCosts.map((row) => Number((row as { totalCost?: number }).totalCost || 0)),
  ]);
  const estimatedDirect = roundMoney(
    estimatedPackageCostPerPassenger(
      sanitizeCostComponents((group as { costComponents?: unknown } | null)?.costComponents),
      Math.max(1, invoices.length || Number((group as { paxLimit?: number } | null)?.paxLimit || 1)),
    ) * Math.max(1, invoices.length),
  );
  const missing = serviceCosts.some((row) => ["missing", "unverified"].includes(String((row as { costStatus?: string }).costStatus || ""))) || actualDirect <= 0;
  const contribution = packageContribution({
    eligibleRevenue: netBilled,
    directCosts: missing ? estimatedDirect : actualDirect,
    commission: commissionTotal,
    costsComplete: !missing,
  });
  return {
    totalBookedPassengers: invoices.length,
    totalPackageSales: sumMoney(invoices.map((inv) => Number((inv as { subtotal?: number }).subtotal || 0))),
    totalDiscounts,
    netBilledAmount: netBilled,
    totalCollections: collections,
    totalOutstanding: outstanding,
    estimatedDirectCosts: estimatedDirect,
    actualDirectCosts: actualDirect,
    agentCommissions: commissionTotal,
    vendorPayables,
    estimatedGroupProfit: packageContribution({
      eligibleRevenue: netBilled,
      directCosts: estimatedDirect,
      commission: commissionTotal,
      costsComplete: estimatedDirect > 0,
    }).contributionAfterCommission,
    recognizedGroupContribution: missing ? null : contribution.contributionAfterCommission,
    profitMargin: missing ? null : contribution.marginPercent,
    costCompleteness: missing ? "missing" : "verified",
  };
}
