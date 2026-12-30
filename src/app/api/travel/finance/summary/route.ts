import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { getInvoiceEligibility } from "@/lib/travel/profit-eligibility";
import { operatingProfit, packageContribution } from "@/lib/travel/profit-engine";
import { getManagementExpenseSummary } from "@/lib/travel/management-expenses";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  TravelAuditLog,
  TravelCommission,
  TravelCommissionPayout,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  TravelRefund,
  TravelVendor,
  VendorBill,
  VendorPayment,
} from "@/models/travel";

function rangeBounds(mode: string, dateParam?: string, fromParam?: string, toParam?: string) {
  if (fromParam && toParam) {
    return {
      start: new Date(`${fromParam}T00:00:00.000Z`),
      end: new Date(`${toParam}T23:59:59.999Z`),
      label: `${fromParam} to ${toParam}`,
    };
  }
  const ref = dateParam ? new Date(dateParam) : new Date();
  if (mode === "yearly") {
    const y = ref.getFullYear();
    return {
      start: new Date(`${y}-01-01T00:00:00.000Z`),
      end: new Date(`${y}-12-31T23:59:59.999Z`),
      label: String(y),
    };
  }
  if (mode === "daily") {
    const y = ref.getFullYear();
    const m = String(ref.getMonth() + 1).padStart(2, "0");
    const d = String(ref.getDate()).padStart(2, "0");
    const dayStr = `${y}-${m}-${d}`;
    return {
      start: new Date(`${dayStr}T00:00:00.000Z`),
      end: new Date(`${dayStr}T23:59:59.999Z`),
      label: dayStr,
    };
  }
  // Monthly default
  const y = ref.getFullYear();
  const m = String(ref.getMonth() + 1).padStart(2, "0");
  const lastDay = new Date(y, ref.getMonth() + 1, 0).getDate();
  return {
    start: new Date(`${y}-${m}-01T00:00:00.000Z`),
    end: new Date(`${y}-${m}-${String(lastDay).padStart(2, "0")}T23:59:59.999Z`),
    label: `${y}-${m}`,
  };
}

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  await ensureTravelDefaults();

  const sp = req.nextUrl.searchParams;
  const requestedMode = sp.get("mode");
  const mode = requestedMode === "daily" || requestedMode === "yearly" ? requestedMode : "monthly";
  const bounds = rangeBounds(
    mode,
    sp.get("date") || undefined,
    sp.get("from") || undefined,
    sp.get("to") || undefined,
  );

  const dateFilter = (field: string) => ({ [field]: { $gte: bounds.start, $lte: bounds.end } });

  const [
    invAgg,
    payAgg,
    receiptAgg,
    billAgg,
    vPayAgg,
    commPayAgg,
    custRefundAgg,
    vendRefundAgg,
    liveReceivableAgg,
    livePayableAgg,
    liveVendorAdvanceAgg,
    auditLogs,
  ] = await Promise.all([
    TravelInvoice.aggregate([
      { $match: { isVoided: false, $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }], ...dateFilter("invoiceDate") } },
      {
        $group: {
          _id: null,
          invoicedSales: { $sum: "$totalAmount" },
          totalDiscounts: { $sum: "$discount" },
          totalTax: { $sum: "$tax" },
          invoiceCount: { $sum: 1 },
        },
      },
    ]),
    TravelPayment.aggregate([
      { $match: { isReversed: false, ...dateFilter("paymentDate") } },
      { $group: { _id: null, cashCollections: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    TravelReceipt.aggregate([
      { $match: { status: "posted", ...dateFilter("paymentDate") } },
      { $group: { _id: null, cashCollections: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    VendorBill.aggregate([
      { $match: { isVoided: false, ...dateFilter("billDate") } },
      { $group: { _id: null, vendorCostIncurred: { $sum: "$totalCost" }, count: { $sum: 1 } } },
    ]),
    VendorPayment.aggregate([
      { $match: { isReversed: false, paymentType: { $ne: "advance_apply" }, ...dateFilter("paymentDate") } },
      { $group: { _id: null, vendorPayments: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    TravelCommissionPayout.aggregate([
      { $match: { status: "posted", ...dateFilter("paymentDate") } },
      { $group: { _id: null, commissionPayouts: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    TravelRefund.aggregate([
      { $match: { refundType: "customer_refund", ...dateFilter("refundDate") } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    TravelRefund.aggregate([
      { $match: { refundType: "vendor_refund", ...dateFilter("refundDate") } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }], outstandingAmount: { $gt: 0 } } },
      { $group: { _id: null, accountsReceivable: { $sum: "$outstandingAmount" } } },
    ]),
    VendorBill.aggregate([
      { $match: { isVoided: false, outstandingAmount: { $gt: 0 } } },
      { $group: { _id: null, accountsPayable: { $sum: "$outstandingAmount" } } },
    ]),
    TravelVendor.aggregate([
      { $match: { isDeleted: false, advanceBalance: { $gt: 0 } } },
      { $group: { _id: null, vendorAdvancesHeld: { $sum: "$advanceBalance" } } },
    ]),
    TravelAuditLog.find().sort({ createdAt: -1 }).limit(25).lean(),
  ]);

  const invoicedSales = roundMoney(invAgg[0]?.invoicedSales || 0);
  const totalDiscounts = roundMoney(invAgg[0]?.totalDiscounts || 0);
  const cashCollections = roundMoney(payAgg[0]?.cashCollections || 0);
  const receiptCashCollections = roundMoney(receiptAgg[0]?.cashCollections || 0);
  const totalCashCollections = roundMoney(cashCollections + receiptCashCollections);
  const vendorCostIncurred = roundMoney(billAgg[0]?.vendorCostIncurred || 0);
  const vendorPayments = roundMoney(vPayAgg[0]?.vendorPayments || 0);
  const commissionPayouts = roundMoney(commPayAgg[0]?.commissionPayouts || 0);
  const customerRefunds = roundMoney(custRefundAgg[0]?.total || 0);
  const vendorRefunds = roundMoney(vendRefundAgg[0]?.total || 0);

  const periodInvoices = await TravelInvoice.find({
    isVoided: false,
    $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }],
    invoiceDate: { $lte: bounds.end },
  }).select("_id totalAmount").lean();
  let recognizedRevenue = 0;
  for (const invoice of periodInvoices) {
    const eligibility = await getInvoiceEligibility(String(invoice._id));
    if (!eligibility?.eligible || !eligibility.eligibilityDate) continue;
    const eligibleAt = new Date(eligibility.eligibilityDate).getTime();
    if (eligibleAt < bounds.start.getTime() || eligibleAt > bounds.end.getTime()) continue;
    recognizedRevenue = roundMoney(recognizedRevenue + Number(invoice.totalAmount || 0));
  }
  recognizedRevenue = roundMoney(Math.max(0, recognizedRevenue - customerRefunds));

  const accruedCommissions = await TravelCommission.find({
    approvalStatus: "approved",
    status: { $in: ["payable", "partially_paid", "paid"] },
    accrualPostedAt: { $gte: bounds.start, $lte: bounds.end },
  }).select("amount").lean();
  const commissionExpense = roundMoney(accruedCommissions.reduce((sum, row) => sum + Number(row.amount || 0), 0));
  const commissionPayable = roundMoney(
    (await TravelCommission.find({
      approvalStatus: "approved",
      status: { $in: ["payable", "partially_paid"] },
    }).select("outstandingAmount").lean()).reduce((sum, row) => sum + Number(row.outstandingAmount || 0), 0),
  );

  const expenseSummary = await getManagementExpenseSummary({
    start: bounds.start,
    endExclusive: new Date(bounds.end.getTime() + 1),
  });
  const operatingExpenses = roundMoney(expenseSummary.operatingExpenses);
  const netVendorCost = roundMoney(vendorCostIncurred - vendorRefunds);
  const contribution = packageContribution({
    eligibleRevenue: recognizedRevenue,
    directCosts: netVendorCost,
    commission: commissionExpense,
    costsComplete: true,
  });
  const grossProfit = contribution.grossContributionBeforeCommission;
  const netProfitLoss = operatingProfit({
    contributionAfterCommission: contribution.contributionAfterCommission,
    operatingExpenses,
  });

  // Cash-basis movement shown separately for transparent reconciliation
  const netCashFlow = roundMoney(
    totalCashCollections + vendorRefunds - vendorPayments - commissionPayouts - operatingExpenses - customerRefunds,
  );

  const accountsReceivable = roundMoney(liveReceivableAgg[0]?.accountsReceivable || 0);
  const accountsPayable = roundMoney(livePayableAgg[0]?.accountsPayable || 0);
  const vendorAdvancesHeld = roundMoney(liveVendorAdvanceAgg[0]?.vendorAdvancesHeld || 0);

  return NextResponse.json({
    data: {
      period: { mode, label: bounds.label, start: bounds.start, end: bounds.end },
      accountingBasis: "Provisional recognition preview: revenue is recognized only after completion and full settlement. Booked sales and collections are shown separately. This is operating profit, not profit after tax.",
      accrual: {
        invoicedSales,
        totalDiscounts,
        customerRefunds,
        recognizedRevenue,
        vendorCostIncurred,
        vendorRefunds,
        netVendorCost,
        commissionExpense,
        grossProfit,
        contributionAfterCommission: contribution.contributionAfterCommission,
        operatingExpenses,
        netProfitLoss,
        profitLabel: "Net operating profit",
      },
      cashFlow: {
        cashCollections: totalCashCollections,
        invoicePaymentCollections: cashCollections,
        agentReceiptCashCollections: receiptCashCollections,
        vendorPayments,
        commissionPayouts,
        operatingExpenses,
        customerRefunds,
        vendorRefunds,
        netCashFlow,
      },
      balances: {
        accountsReceivable,
        accountsPayable,
        vendorAdvancesHeld,
        commissionPayable,
      },
      auditLogs,
    },
  });
}
