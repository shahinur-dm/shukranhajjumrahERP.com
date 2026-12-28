import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { readSession } from "@/lib/auth";
import { ACTIVE_TICKET_STATUSES } from "@/lib/travel/air-ticket-constants";
import { getManagementExpenseSummary } from "@/lib/travel/management-expenses";
import { roundMoney } from "@/lib/travel/money";
import { Account, Contact, Expense, Payslip, Product, Purchase, Sale } from "@/models";
import { AirTicket } from "@/models/air-tickets";
import { TravelCommission, TravelInvoice, VendorBill } from "@/models/travel";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ type: string }> },
) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { type } = await ctx.params;
  const { searchParams } = new URL(req.url);
  const fromRaw = searchParams.get("from");
  const toRaw = searchParams.get("to");

  await connectDB();

  const dateFilter: Record<string, Date> = {};
  if (fromRaw) dateFilter.$gte = new Date(fromRaw);
  if (toRaw) {
    const end = new Date(toRaw);
    end.setHours(23, 59, 59, 999);
    dateFilter.$lte = end;
  }
  const hasDate = Object.keys(dateFilter).length > 0;

  const salesMatch: Record<string, unknown> = { status: "final" };
  if (hasDate) salesMatch.saleDate = dateFilter;

  let rows: { label: string; value: number }[] = [];

  switch (type) {
    case "profit-loss": {
      const start = fromRaw ? new Date(`${fromRaw}T00:00:00+06:00`) : new Date("2000-01-01T00:00:00.000Z");
      const endExclusive = toRaw
        ? new Date(new Date(`${toRaw}T00:00:00+06:00`).getTime() + 86_400_000)
        : new Date("2100-01-01T00:00:00.000Z");

      const invMatch: Record<string, unknown> = { isVoided: false };
      if (hasDate) invMatch.invoiceDate = dateFilter;

      const tktMatch: Record<string, unknown> = {
        isDeleted: false,
        status: { $in: ACTIVE_TICKET_STATUSES },
      };
      if (hasDate) tktMatch.flightDate = dateFilter;

      const billMatch: Record<string, unknown> = { isVoided: false };
      if (hasDate) billMatch.billDate = dateFilter;

      const commMatch: Record<string, unknown> = { status: { $in: ["approved", "paid"] } };
      if (hasDate) commMatch.createdAt = dateFilter;

      const [
        posSalesAgg,
        purchasesAgg,
        travelInvoices,
        airTickets,
        vendorBills,
        commissions,
        expenseSummary,
        payslipsAll,
        cashAccounts,
      ] = await Promise.all([
        Sale.aggregate([{ $match: salesMatch }, { $group: { _id: null, t: { $sum: "$grandTotal" }, count: { $sum: 1 } } }]),
        Purchase.aggregate([
          { $match: hasDate ? { purchaseDate: dateFilter } : {} },
          { $group: { _id: null, t: { $sum: "$grandTotal" }, count: { $sum: 1 } } },
        ]),
        TravelInvoice.find(invMatch)
          .select("purposeCode totalAmount paidAmount outstandingAmount invoiceDate")
          .lean(),
        AirTicket.find(tktMatch)
          .select("billingMode customerTotalAmount customerPaidAmount customerDueAmount vendorTotalPayable vendorPaidAmount vendorDueAmount flightDate")
          .lean(),
        VendorBill.find(billMatch).select("amount paidAmount outstandingAmount billDate").lean(),
        TravelCommission.find(commMatch).select("amount status createdAt").lean(),
        getManagementExpenseSummary({ start, endExclusive }),
        Payslip.find({
          ...(hasDate ? { periodFrom: { $gte: start, $lt: endExclusive } } : {}),
        })
          .select("slipNo employeeName periodKey periodLabel netPay status paidAt paymentMethod allowances deductions basicSalary")
          .sort({ periodKey: -1, createdAt: -1 })
          .limit(100)
          .lean(),
        Account.find({ type: { $in: ["cash", "bank", "bkash", "nagad", "rocket"] } })
          .select("name type balance accountNumber")
          .sort({ type: 1, name: 1 })
          .lean(),
      ]);

      const posRevenue = roundMoney(posSalesAgg[0]?.t || 0);
      const posPurchaseCost = roundMoney(purchasesAgg[0]?.t || 0);

      let travelInvTotal = 0;
      let travelInvPaid = 0;
      let travelInvDue = 0;
      for (const inv of travelInvoices) {
        travelInvTotal += Number(inv.totalAmount || 0);
        travelInvPaid += Number(inv.paidAmount || 0);
        travelInvDue += Number(inv.outstandingAmount || 0);
      }

      let ticketSalesTotal = 0;
      let ticketSalesPaid = 0;
      let ticketSalesDue = 0;
      let ticketVendorCost = 0;
      let ticketVendorPaid = 0;
      let ticketVendorDue = 0;
      for (const t of airTickets) {
        if (t.billingMode !== "package_included") {
          ticketSalesTotal += Number(t.customerTotalAmount || 0);
          ticketSalesPaid += Number(t.customerPaidAmount || 0);
          ticketSalesDue += Number(t.customerDueAmount || 0);
        }
        ticketVendorCost += Number(t.vendorTotalPayable || 0);
        ticketVendorPaid += Number(t.vendorPaidAmount || 0);
        ticketVendorDue += Number(t.vendorDueAmount || 0);
      }

      let vendorBillsTotal = 0;
      let vendorBillsDue = 0;
      for (const b of vendorBills) {
        vendorBillsTotal += Number(b.amount || 0);
        vendorBillsDue += Number(b.outstandingAmount || 0);
      }

      const commissionTotal = roundMoney(commissions.reduce((s, c) => s + Number(c.amount || 0), 0));

      const totalRevenue = roundMoney(travelInvTotal + ticketSalesTotal + posRevenue);
      const totalCollected = roundMoney(travelInvPaid + ticketSalesPaid + posRevenue);
      const totalReceivable = roundMoney(travelInvDue + ticketSalesDue);

      const directCosts = roundMoney(vendorBillsTotal + ticketVendorCost + commissionTotal + posPurchaseCost);
      const tripDirectExpenses = roundMoney(expenseSummary.tripDirectExpenses);
      const operatingOverhead = roundMoney(expenseSummary.operatingExpenses);
      const payrollExpenses = roundMoney(expenseSummary.payrollExpenses);
      const nonPayrollOperating = roundMoney(expenseSummary.nonPayrollOperatingExpenses);
      const totalExpensesAll = roundMoney(operatingOverhead + tripDirectExpenses);

      const grossProfit = roundMoney(totalRevenue - directCosts - tripDirectExpenses);
      const netProfit = roundMoney(grossProfit - operatingOverhead);
      const grossMarginPct = totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 1000) / 10 : 0;
      const netMarginPct = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 1000) / 10 : 0;

      // 6-Month Rolling Trend (based on Invoices, Air Tickets, & Expense Items)
      const now = new Date();
      const monthBuckets: Array<{
        key: string;
        label: string;
        revenue: number;
        directCost: number;
        expense: number;
        netProfit: number;
      }> = [];
      const bucketMap = new Map<string, (typeof monthBuckets)[number]>();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
        const label = d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
        const row = { key, label, revenue: 0, directCost: 0, expense: 0, netProfit: 0 };
        monthBuckets.push(row);
        bucketMap.set(key, row);
      }

      const monthKeyOf = (dt: unknown) => {
        if (!dt) return "";
        const d = new Date(String(dt));
        if (Number.isNaN(d.getTime())) return "";
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      };

      for (const inv of travelInvoices) {
        const b = bucketMap.get(monthKeyOf(inv.invoiceDate));
        if (b) b.revenue = roundMoney(b.revenue + Number(inv.totalAmount || 0));
      }
      for (const t of airTickets) {
        const b = bucketMap.get(monthKeyOf(t.flightDate));
        if (b) {
          if (t.billingMode !== "package_included") {
            b.revenue = roundMoney(b.revenue + Number(t.customerTotalAmount || 0));
          }
          b.directCost = roundMoney(b.directCost + Number(t.vendorTotalPayable || 0));
        }
      }
      for (const bl of vendorBills) {
        const b = bucketMap.get(monthKeyOf(bl.billDate));
        if (b) b.directCost = roundMoney(b.directCost + Number(bl.amount || 0));
      }
      for (const item of expenseSummary.items) {
        if (!item.included) continue;
        const b = bucketMap.get(item.dhakaDate.slice(0, 7));
        if (b) b.expense = roundMoney(b.expense + Number(item.amount || 0));
      }
      for (const b of monthBuckets) {
        b.netProfit = roundMoney(b.revenue - b.directCost - b.expense);
      }

      rows = [
        { label: "Total Revenue (Umrah / Hajj / Tickets / Sales)", value: totalRevenue },
        { label: "Total Direct Costs (Vendor Bills, Ticket Cost & Commissions)", value: roundMoney(directCosts + tripDirectExpenses) },
        { label: "Gross Profit", value: grossProfit },
        { label: "Operating & Payroll Expenses", value: operatingOverhead },
        { label: "Net Profit", value: netProfit },
      ];

      const paidPayslips = payslipsAll.filter((p) => p.status === "paid");
      const draftPayslips = payslipsAll.filter((p) => p.status !== "paid");

      return NextResponse.json({
        data: rows,
        rows,
        summary: rows,
        analytics: {
          revenue: {
            total: totalRevenue,
            collected: totalCollected,
            receivable: totalReceivable,
            travelInvoices: { count: travelInvoices.length, total: roundMoney(travelInvTotal), paid: roundMoney(travelInvPaid), due: roundMoney(travelInvDue) },
            airTickets: { count: airTickets.length, total: roundMoney(ticketSalesTotal), paid: roundMoney(ticketSalesPaid), due: roundMoney(ticketSalesDue) },
            posSales: { count: Number(posSalesAgg[0]?.count || 0), total: posRevenue },
          },
          directCosts: {
            total: roundMoney(directCosts + tripDirectExpenses),
            vendorBills: { count: vendorBills.length, total: roundMoney(vendorBillsTotal), due: roundMoney(vendorBillsDue) },
            airTicketCosts: { total: roundMoney(ticketVendorCost), paid: roundMoney(ticketVendorPaid), due: roundMoney(ticketVendorDue) },
            commissions: { count: commissions.length, total: commissionTotal },
            purchases: { count: Number(purchasesAgg[0]?.count || 0), total: posPurchaseCost },
            tripDirectExpenses,
          },
          expenses: {
            totalAll: totalExpensesAll,
            operatingOverhead,
            payrollExpenses,
            nonPayrollOperating,
            tripDirectExpenses,
            byCategory: Object.entries(expenseSummary.byCategory)
              .map(([name, amount]) => ({ name, amount: roundMoney(amount) }))
              .sort((a, b) => b.amount - a.amount),
            recentItems: expenseSummary.items.filter((i) => i.included).slice(0, 25),
          },
          payroll: {
            totalSlips: payslipsAll.length,
            paidCount: paidPayslips.length,
            draftCount: draftPayslips.length,
            paidAmount: roundMoney(paidPayslips.reduce((s, p) => s + Number(p.netPay || 0), 0)),
            draftAmount: roundMoney(draftPayslips.reduce((s, p) => s + Number(p.netPay || 0), 0)),
            slips: payslipsAll.slice(0, 15).map((p) => ({
              _id: String(p._id),
              slipNo: p.slipNo,
              employeeName: p.employeeName,
              periodLabel: p.periodLabel || p.periodKey,
              netPay: roundMoney(Number(p.netPay || 0)),
              status: p.status,
              paymentMethod: p.paymentMethod,
            })),
          },
          profit: {
            grossProfit,
            netProfit,
            grossMarginPct,
            netMarginPct,
          },
          accounts: cashAccounts.map((a) => ({
            _id: String(a._id),
            name: a.name,
            type: a.type,
            balance: roundMoney(Number(a.balance || 0)),
          })),
          monthlyTrend: monthBuckets,
        },
      });
    }
    case "stock":
    case "items": {
      const products = await Product.find({ isActive: true }).limit(100).lean();
      rows = products.map((p) => ({
        label: p.name,
        value: (p.stocks || []).reduce((a: number, s: { qty?: number }) => a + (s.qty || 0), 0),
      }));
      break;
    }
    case "customer-supplier": {
      const contacts = await Contact.find().limit(100).lean();
      rows = contacts.map((c) => ({
        label: `${c.name} (${c.type})`,
        value: c.balance || 0,
      }));
      break;
    }
    case "expense": {
      const ex = await Expense.find().sort({ expenseDate: -1 }).limit(50).lean();
      rows = ex.map((e) => ({ label: `${e.category}: ${e.title}`, value: e.amount }));
      break;
    }
    case "sell-payment": {
      const due = await Sale.aggregate([
        { $match: { dueAmount: { $gt: 0 } } },
        { $group: { _id: "$customerName", value: { $sum: "$dueAmount" } } },
      ]);
      rows = due.map((d: { _id: string; value: number }) => ({
        label: d._id || "Unknown",
        value: d.value,
      }));
      break;
    }
    case "purchase-payment": {
      const due = await Purchase.aggregate([
        { $match: { dueAmount: { $gt: 0 } } },
        { $group: { _id: "$supplierName", value: { $sum: "$dueAmount" } } },
      ]);
      rows = due.map((d: { _id: string; value: number }) => ({
        label: d._id || "Unknown",
        value: d.value,
      }));
      break;
    }
    case "balance-sheet":
    case "trial-balance":
    case "cash-flow":
    case "account-report": {
      const accs = await Account.find().lean();
      rows = accs.map((a) => ({ label: a.name, value: a.balance || 0 }));
      break;
    }
    default: {
      const sales = await Sale.aggregate([
        { $match: salesMatch },
        { $group: { _id: null, t: { $sum: "$grandTotal" } } },
      ]);
      rows = [{ label: "Total", value: sales[0]?.t || 0 }];
    }
  }

  return NextResponse.json({ data: rows, rows, summary: rows });
}
