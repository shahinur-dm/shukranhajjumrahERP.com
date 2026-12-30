import { computeAgentReceivablesMap } from "@/lib/travel/agent-balance";
import { getManagementExpenseSummary } from "@/lib/travel/management-expenses";
import { roundMoney } from "@/lib/travel/money";
import { getOperationsKpiOverview } from "@/lib/travel/operations-queries";
import { listPaymentAccounts } from "@/lib/travel/payment-accounts";
import { hasTravelPermission } from "@/lib/travel/rbac";
import {
  HajjRegistration,
  Passenger,
  PassengerTask,
  TravelAgent,
  TravelInvoice,
  TravelPayment,
  TravelRefund,
  TravelVendor,
  UmrahGroup,
  UmrahGroupMember,
  VendorBill,
  VendorPayment,
} from "@/models/travel";

function pctChange(current: number, previous: number): number | null {
  if (!previous || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

export async function buildTravelDashboardData(opts: {
  role: string;
  from?: string | null;
  to?: string | null;
}) {
  const canViewFinance = hasTravelPermission(opts.role, "travel:finance.view");
  const now = new Date();
  const sixMonthsOut = new Date(now);
  sixMonthsOut.setMonth(sixMonthsOut.getMonth() + 6);
  const medicalSoonOut = new Date(now.getTime() + 60 * 86_400_000);

  const rangeStart = opts.from
    ? new Date(`${opts.from}T00:00:00.000Z`)
    : new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const rangeEnd = opts.to ? new Date(`${opts.to}T23:59:59.999Z`) : now;
  const spanMs = Math.max(24 * 60 * 60 * 1000, rangeEnd.getTime() - rangeStart.getTime());
  const prevStart = new Date(rangeStart.getTime() - spanMs);
  const prevEnd = new Date(rangeStart.getTime() - 1);

  const invRange = { $gte: rangeStart, $lte: rangeEnd };
  const prevRange = { $gte: prevStart, $lte: prevEnd };
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);

  const hasExplicitRange = Boolean(opts.from || opts.to);
  const expSummaryStart = hasExplicitRange ? rangeStart : new Date("2000-01-01T00:00:00.000Z");
  const expSummaryEndExclusive = new Date(rangeEnd.getTime() + 1);

  const [
    totalPassengers,
    curPaxCount,
    prevPaxCount,
    expiredPassports,
    expiringSoonPassports,
    medicalExpired,
    medicalExpiringSoon,
    totalAgents,
    activeAgents,
    totalVendors,
    umrahGroups,
    umrahMemberAgg,
    hajjTotalRegs,
    invSummaryAgg,
    curInvAgg,
    prevInvAgg,
    paySummaryAgg,
    curPayAgg,
    prevPayAgg,
    vendorBillAgg,
    vendorPayAgg,
    mgmtExpenses,
    custRefundAgg,
    vendRefundAgg,
    dailyRevAgg,
    dailyPayAgg,
    dailyCostAgg,
    allAgentsList,
    paymentAccountsData,
    dailyPaxAgg,
    monthlyPaxAgg,
    serviceDistAgg,
    invStatusAgg,
    billStatusAgg,
    pendingTaskAgg,
    hajjInstallmentDocs,
    upcomingFlightsDocs,
    dailyRevTodayAgg,
    monthlyRevAgg,
    opsOverview,
  ] = await Promise.all([
    Passenger.countDocuments({ isDeleted: false }),
    Passenger.countDocuments({ isDeleted: false, createdAt: invRange }),
    Passenger.countDocuments({ isDeleted: false, createdAt: prevRange }),
    Passenger.countDocuments({ isDeleted: false, passportExpiryDate: { $lte: now } }),
    Passenger.countDocuments({ isDeleted: false, passportExpiryDate: { $gt: now, $lte: sixMonthsOut } }),
    PassengerTask.aggregate([
      { $match: { taskType: "medical", medicalExpiryDate: { $ne: null, $lte: now } } },
      { $count: "n" },
    ]),
    PassengerTask.aggregate([
      {
        $match: {
          taskType: "medical",
          medicalExpiryDate: { $gt: now, $lte: medicalSoonOut },
        },
      },
      { $count: "n" },
    ]),
    TravelAgent.countDocuments({ isDeleted: false }),
    TravelAgent.countDocuments({ isDeleted: false, status: "active" }),
    TravelVendor.countDocuments({ isDeleted: false }),
    UmrahGroup.find({ isDeleted: false }).sort({ departureDate: 1 }).lean(),
    UmrahGroupMember.aggregate([{ $group: { _id: "$groupId", occupied: { $sum: 1 } } }]),
    HajjRegistration.countDocuments(),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }] } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          totalAmount: { $sum: "$totalAmount" },
          paidAmount: { $sum: "$paidAmount" },
          outstandingAmount: { $sum: "$outstandingAmount" },
        },
      },
    ]),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }], invoiceDate: invRange } },
      { $group: { _id: null, total: { $sum: "$totalAmount" }, count: { $sum: 1 } } },
    ]),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }], invoiceDate: prevRange } },
      { $group: { _id: null, total: { $sum: "$totalAmount" }, count: { $sum: 1 } } },
    ]),
    TravelPayment.aggregate([
      { $match: { isReversed: false } },
      { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    TravelPayment.aggregate([
      { $match: { isReversed: false, paymentDate: invRange } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    TravelPayment.aggregate([
      { $match: { isReversed: false, paymentDate: prevRange } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    VendorBill.aggregate([
      { $match: { isVoided: false } },
      {
        $group: {
          _id: null,
          totalCost: { $sum: "$totalCost" },
          paidAmount: { $sum: "$paidAmount" },
          outstandingAmount: { $sum: "$outstandingAmount" },
        },
      },
    ]),
    VendorPayment.aggregate([
      { $match: { isReversed: false, paymentType: { $ne: "advance_apply" } } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    getManagementExpenseSummary({
      start: expSummaryStart,
      endExclusive: expSummaryEndExclusive,
    }),
    TravelRefund.aggregate([
      { $match: { refundType: "customer_refund" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    TravelRefund.aggregate([
      { $match: { refundType: "vendor_refund" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, invoiceDate: invRange } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$invoiceDate", timezone: "Asia/Dhaka" } },
          total: { $sum: "$totalAmount" },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    TravelPayment.aggregate([
      { $match: { isReversed: false, paymentDate: invRange } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$paymentDate", timezone: "Asia/Dhaka" } },
          total: { $sum: "$amount" },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    VendorBill.aggregate([
      { $match: { isVoided: false, billDate: invRange } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$billDate", timezone: "Asia/Dhaka" } },
          total: { $sum: "$totalCost" },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    TravelAgent.find({ isDeleted: false }).select("_id").lean(),
    canViewFinance ? listPaymentAccounts() : Promise.resolve(null),
    Passenger.aggregate([
      { $match: { isDeleted: false, createdAt: invRange } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Dhaka" } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Passenger.aggregate([
      { $match: { isDeleted: false } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m", date: "$createdAt", timezone: "Asia/Dhaka" } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 12 },
    ]),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }] } },
      {
        $group: {
          _id: "$purposeCode",
          name: { $first: "$purposeName" },
          total: { $sum: "$totalAmount" },
          count: { $sum: 1 },
        },
      },
      { $sort: { total: -1 } },
    ]),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }] } },
      { $group: { _id: "$paymentStatus", total: { $sum: "$totalAmount" }, count: { $sum: 1 } } },
    ]),
    VendorBill.aggregate([
      { $match: { isVoided: false } },
      { $group: { _id: "$status", total: { $sum: "$totalCost" }, count: { $sum: 1 } } },
    ]),
    PassengerTask.aggregate([
      { $match: { status: { $in: ["pending", "in_progress"] } } },
      { $group: { _id: { taskType: "$taskType", status: "$status" }, count: { $sum: 1 } } },
    ]),
    HajjRegistration.find({ remainingAmount: { $gt: 0 } })
      .populate("passengerId", "fullName paxCode mobile")
      .populate("seasonId", "title seasonYear")
      .limit(20)
      .lean(),
    TravelInvoice.find({
      isVoided: false,
      purposeCode: "air_ticket",
      "serviceDetails.flightDate": { $exists: true, $ne: "" },
    })
      .populate("passengerId", "fullName paxCode")
      .sort({ invoiceDate: -1 })
      .limit(12)
      .lean(),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, invoiceDate: { $gte: dayStart } } },
      { $group: { _id: null, total: { $sum: "$totalAmount" } } },
    ]),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, invoiceDate: { $gte: monthStart } } },
      { $group: { _id: null, total: { $sum: "$totalAmount" } } },
    ]),
    getOperationsKpiOverview(),
  ]);

  const occupiedMap = new Map<string, number>();
  for (const row of umrahMemberAgg) occupiedMap.set(String(row._id), Number(row.occupied || 0));

  const activeGroups = umrahGroups.filter((g) => g.status === "open" || g.status === "full" || g.status === "departed");
  const upcomingGroups = umrahGroups
    .filter((g) => g.status === "open" || g.status === "full")
    .map((g) => {
      const occ = occupiedMap.get(String(g._id)) || 0;
      const limit = Number(g.paxLimit || 1);
      return {
        _id: String(g._id),
        groupCode: g.groupCode,
        groupName: g.groupName,
        travelMonth: g.travelMonth,
        departureDate: g.departureDate,
        packageName: g.packageName,
        occupiedSeats: occ,
        paxLimit: limit,
        availableSeats: Math.max(0, limit - occ),
        status: g.status,
      };
    });

  const totalInvoices = Number(invSummaryAgg[0]?.count || 0);
  const totalInvoicedAmount = roundMoney(invSummaryAgg[0]?.totalAmount || 0);
  const customerCollections = roundMoney(paySummaryAgg[0]?.total || 0);
  const customerOutstanding = roundMoney(invSummaryAgg[0]?.outstandingAmount || 0);
  const vendorTotalCost = roundMoney(vendorBillAgg[0]?.totalCost || 0);
  const vendorPaid = roundMoney(vendorPayAgg[0]?.total || 0);
  const vendorOutstanding = roundMoney(vendorBillAgg[0]?.outstandingAmount || 0);
  const totalExpenses = roundMoney(mgmtExpenses.operatingExpenses + mgmtExpenses.tripDirectExpenses);
  const expenseEntryCount = mgmtExpenses.items.filter((i) => i.included).length;
  const operatingExpenses = totalExpenses;
  const custRefunds = roundMoney(custRefundAgg[0]?.total || 0);
  const vendRefunds = roundMoney(vendRefundAgg[0]?.total || 0);

  const recognizedRevenue = roundMoney(totalInvoicedAmount - custRefunds);
  const netVendorCost = roundMoney(vendorTotalCost - vendRefunds);
  const grossProfit = roundMoney(recognizedRevenue - netVendorCost);
  const netProfit = roundMoney(grossProfit - operatingExpenses);

  // Agent Due across all non-deleted agents (single source of truth)
  const agentReceivablesMap = canViewFinance
    ? await computeAgentReceivablesMap(allAgentsList.map((a) => String(a._id)))
    : new Map();
  let agentDue = 0;
  let agentsWithDueCount = 0;
  for (const row of agentReceivablesMap.values()) {
    const out = roundMoney(row.outstandingBalance || 0);
    if (out > 0.005) {
      agentDue = roundMoney(agentDue + out);
      agentsWithDueCount += 1;
    }
  }

  // Live Cash, Bank & Mobile Banking wallet balances (verified ledger totals)
  let cashBalance = 0;
  let bankBalance = 0;
  let mobileBalance = 0;
  let activeBankCount = 0;
  if (paymentAccountsData) {
    cashBalance = roundMoney(paymentAccountsData.cash?.balance || 0);
    for (const acc of paymentAccountsData.banks || []) {
      const bal = roundMoney(acc.balance || 0);
      if (acc.type === "bank") {
        bankBalance = roundMoney(bankBalance + bal);
        activeBankCount += 1;
      } else {
        mobileBalance = roundMoney(mobileBalance + bal);
      }
    }
  }
  const totalCashAndBankBalance = roundMoney(cashBalance + bankBalance + mobileBalance);

  // Build aligned revenue / cost / expense time-series for chart
  const expMap = new Map<string, number>();
  for (const item of mgmtExpenses.items) {
    if (!item.included) continue;
    const t = item.date.getTime();
    if (t < rangeStart.getTime() || t > rangeEnd.getTime()) continue;
    expMap.set(item.dhakaDate, roundMoney((expMap.get(item.dhakaDate) || 0) + item.amount));
  }
  const dateKeys = new Set<string>([
    ...dailyRevAgg.map((d) => String(d._id)),
    ...dailyPayAgg.map((d) => String(d._id)),
    ...dailyCostAgg.map((d) => String(d._id)),
    ...expMap.keys(),
  ]);
  const revMap = new Map(dailyRevAgg.map((d) => [String(d._id), roundMoney(d.total)]));
  const payMap = new Map(dailyPayAgg.map((d) => [String(d._id), roundMoney(d.total)]));
  const costMap = new Map(dailyCostAgg.map((d) => [String(d._id), roundMoney(d.total)]));

  const financialSeries = Array.from(dateKeys)
    .sort()
    .map((date) => ({
      date: date.slice(5),
      revenue: revMap.get(date) || 0,
      collections: payMap.get(date) || 0,
      vendorCost: costMap.get(date) || 0,
      expenses: expMap.get(date) || 0,
    }));

  // Upcoming/overdue Hajj installments list
  const upcomingInstallments: Array<{
    registrationId: string;
    passengerName: string;
    paxCode: string;
    seasonTitle: string;
    title: string;
    dueDate: Date;
    balance: number;
    overdue: boolean;
  }> = [];
  for (const reg of hajjInstallmentDocs) {
    const paxObj = reg.passengerId as { fullName?: string; paxCode?: string } | null;
    const seasonObj = reg.seasonId as { title?: string } | null;
    const insts = Array.isArray(reg.installments) ? reg.installments : [];
    for (const inst of insts as { title: string; dueDate: Date; amountDue: number; amountPaid: number; status: string }[]) {
      if (inst.status === "paid") continue;
      const balance = roundMoney(inst.amountDue - inst.amountPaid);
      if (balance <= 0) continue;
      upcomingInstallments.push({
        registrationId: String(reg._id),
        passengerName: paxObj?.fullName || "Pilgrim",
        paxCode: paxObj?.paxCode || "",
        seasonTitle: seasonObj?.title || "Hajj",
        title: inst.title,
        dueDate: inst.dueDate,
        balance,
        overdue: new Date(inst.dueDate).getTime() < now.getTime(),
      });
      break;
    }
  }
  upcomingInstallments.sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime());

  // Task summary per taskType
  const taskCounts: Record<string, { pending: number; inProgress: number }> = {
    medical: { pending: 0, inProgress: 0 },
    ttc: { pending: 0, inProgress: 0 },
    finger: { pending: 0, inProgress: 0 },
    clearance: { pending: 0, inProgress: 0 },
    ticket: { pending: 0, inProgress: 0 },
  };
  for (const row of pendingTaskAgg) {
    const tType = String(row._id?.taskType || "");
    const st = String(row._id?.status || "");
    if (!taskCounts[tType]) continue;
    if (st === "pending") taskCounts[tType].pending = Number(row.count || 0);
    if (st === "in_progress") taskCounts[tType].inProgress = Number(row.count || 0);
  }

  return {
    canViewFinance,
    kpis: {
      totalPassengers,
      passengerDelta: pctChange(curPaxCount, prevPaxCount),
      umrahGroupsTotal: umrahGroups.length,
      activeUmrahGroups: activeGroups.length,
      upcomingUmrahGroups: upcomingGroups.length,
      hajjPilgrims: hajjTotalRegs,
      totalAgents,
      activeAgents,
      totalVendors,
      totalInvoices,
      totalInvoicedAmount,
      invoiceDelta: pctChange(roundMoney(curInvAgg[0]?.total || 0), roundMoney(prevInvAgg[0]?.total || 0)),
      customerCollections,
      collectionsDelta: pctChange(roundMoney(curPayAgg[0]?.total || 0), roundMoney(prevPayAgg[0]?.total || 0)),
      customerOutstanding,
      vendorOutstanding: canViewFinance ? vendorOutstanding : null,
      vendorTotalCost: canViewFinance ? vendorTotalCost : null,
      vendorPaid: canViewFinance ? vendorPaid : null,
      operatingExpenses: canViewFinance ? operatingExpenses : null,
      totalExpenses: canViewFinance ? totalExpenses : null,
      expenseEntryCount: canViewFinance ? expenseEntryCount : 0,
      agentDue: canViewFinance ? agentDue : null,
      agentsWithDueCount: canViewFinance ? agentsWithDueCount : 0,
      cashBalance: canViewFinance ? cashBalance : null,
      bankBalance: canViewFinance ? bankBalance : null,
      mobileBalance: canViewFinance ? mobileBalance : null,
      activeBankCount: canViewFinance ? activeBankCount : 0,
      totalCashAndBankBalance: canViewFinance ? totalCashAndBankBalance : null,
      grossProfit: canViewFinance ? grossProfit : null,
      netProfit: canViewFinance ? netProfit : null,
      dailyRevenue: roundMoney(dailyRevTodayAgg[0]?.total || 0),
      monthlyRevenue: roundMoney(monthlyRevAgg[0]?.total || 0),
      passportAlerts: expiredPassports + expiringSoonPassports,
      expiredPassports,
      expiringSoonPassports,
      medicalExpired: Number(medicalExpired[0]?.n || 0),
      medicalExpiringSoon: Number(medicalExpiringSoon[0]?.n || 0),
      medicalAlerts: Number(medicalExpired[0]?.n || 0) + Number(medicalExpiringSoon[0]?.n || 0),
      pendingWorkCount: opsOverview.pendingWorkCount,
      pendingWorkPassengers: opsOverview.pendingWorkPassengers,
      pendingWorkOverdue: opsOverview.pendingWorkOverdue,
      knownDestinationCountries: opsOverview.knownDestinationCountries,
      assignedDestinationPassengers: opsOverview.assignedDestinationPassengers,
    },
    sparklines: {
      passengers: dailyPaxAgg.map((d) => ({ date: String(d._id).slice(5), value: Number(d.count || 0) })),
      invoices: dailyRevAgg.map((d) => ({ date: String(d._id).slice(5), value: roundMoney(d.total) })),
      collections: dailyPayAgg.map((d) => ({ date: String(d._id).slice(5), value: roundMoney(d.total) })),
    },
    charts: {
      financialSeries: canViewFinance ? financialSeries : financialSeries.map(({ date, revenue, collections }) => ({ date, revenue, collections, vendorCost: 0, expenses: 0 })),
      serviceDistribution: serviceDistAgg.map((s) => ({
        code: String(s._id || "other"),
        name: String(s.name || s._id || "Other"),
        total: roundMoney(s.total),
        count: Number(s.count || 0),
      })),
      customerPaymentStatus: invStatusAgg.map((s) => ({
        status: String(s._id || "unpaid"),
        total: roundMoney(s.total),
        count: Number(s.count || 0),
      })),
      vendorPaymentStatus: canViewFinance
        ? billStatusAgg.map((s) => ({
            status: String(s._id || "unpaid"),
            total: roundMoney(s.total),
            count: Number(s.count || 0),
          }))
        : [],
      monthlyPassengerGrowth: monthlyPaxAgg.map((m) => ({
        month: String(m._id),
        count: Number(m.count || 0),
      })),
    },
    widgets: {
      upcomingUmrahGroups: upcomingGroups.slice(0, 6),
      upcomingHajjInstallments: upcomingInstallments.slice(0, 8),
      upcomingFlights: upcomingFlightsDocs.slice(0, 6).map((f) => {
        const det = (f.serviceDetails || {}) as Record<string, string>;
        const paxObj = f.passengerId as { fullName?: string; paxCode?: string } | null;
        return {
          invoiceId: String(f._id),
          invoiceNo: f.invoiceNo,
          passengerName: paxObj?.fullName || "Passenger",
          airline: det.airline || "—",
          pnr: det.pnr || "—",
          route: det.route || `${det.departureAirport || "DAC"}-${det.destinationAirport || "JED"}`,
          flightDate: det.flightDate || "",
        };
      }),
      pendingTasks: taskCounts,
    },
  };
}
