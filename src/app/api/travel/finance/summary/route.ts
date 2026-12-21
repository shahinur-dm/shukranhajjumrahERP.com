import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ensureTravelDefaults } from "@/lib/travel/defaults";
import { roundMoney } from "@/lib/travel/money";
import { requireTravelPermission } from "@/lib/travel/rbac";
import {
  TravelAuditLog,
  TravelExpense,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  TravelRefund,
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
  const mode = sp.get("mode") === "daily" ? "daily" : "monthly";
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
    expAgg,
    custRefundAgg,
    vendRefundAgg,
    liveReceivableAgg,
    livePayableAgg,
    auditLogs,
  ] = await Promise.all([
    TravelInvoice.aggregate([
      { $match: { isVoided: false, ...dateFilter("invoiceDate") } },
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
      { $match: { isReversed: false, ...dateFilter("paymentDate") } },
      { $group: { _id: null, vendorPayments: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    TravelExpense.aggregate([
      { $match: { isVoided: false, ...dateFilter("expenseDate") } },
      { $group: { _id: null, operatingExpenses: { $sum: "$amount" }, count: { $sum: 1 } } },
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
      { $match: { isVoided: false, outstandingAmount: { $gt: 0 } } },
      { $group: { _id: null, accountsReceivable: { $sum: "$outstandingAmount" } } },
    ]),
    VendorBill.aggregate([
      { $match: { isVoided: false, outstandingAmount: { $gt: 0 } } },
      { $group: { _id: null, accountsPayable: { $sum: "$outstandingAmount" } } },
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
  const operatingExpenses = roundMoney(expAgg[0]?.operatingExpenses || 0);
  const customerRefunds = roundMoney(custRefundAgg[0]?.total || 0);
  const vendorRefunds = roundMoney(vendRefundAgg[0]?.total || 0);

  // Accrual-basis Revenue & Profit/Loss (does not confuse cash collections with earned revenue)
  const recognizedRevenue = roundMoney(invoicedSales - customerRefunds);
  const netVendorCost = roundMoney(vendorCostIncurred - vendorRefunds);
  const grossProfit = roundMoney(recognizedRevenue - netVendorCost);
  const netProfitLoss = roundMoney(grossProfit - operatingExpenses);

  // Cash-basis movement shown separately for transparent reconciliation
  const netCashFlow = roundMoney(
    totalCashCollections + vendorRefunds - vendorPayments - operatingExpenses - customerRefunds,
  );

  const accountsReceivable = roundMoney(liveReceivableAgg[0]?.accountsReceivable || 0);
  const accountsPayable = roundMoney(livePayableAgg[0]?.accountsPayable || 0);

  return NextResponse.json({
    data: {
      period: { mode, label: bounds.label, start: bounds.start, end: bounds.end },
      accountingBasis: "Accrual P&L (Recognized Revenue vs Vendor Cost Incurred & Operating Expenses) + Separate Cash Flow",
      accrual: {
        invoicedSales,
        totalDiscounts,
        customerRefunds,
        recognizedRevenue,
        vendorCostIncurred,
        vendorRefunds,
        netVendorCost,
        grossProfit,
        operatingExpenses,
        netProfitLoss,
      },
      cashFlow: {
        cashCollections: totalCashCollections,
        invoicePaymentCollections: cashCollections,
        agentReceiptCashCollections: receiptCashCollections,
        vendorPayments,
        operatingExpenses,
        customerRefunds,
        vendorRefunds,
        netCashFlow,
      },
      balances: {
        accountsReceivable,
        accountsPayable,
      },
      auditLogs,
    },
  });
}
