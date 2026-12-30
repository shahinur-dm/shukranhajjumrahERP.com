import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { roundMoney } from "@/lib/travel/money";
import { getTravelAccountingConfig, type TravelAccountingConfigDoc } from "@/lib/travel/accounting";
import { getInvoiceEligibility, type InvoiceEligibility } from "@/lib/travel/profit-eligibility";
import { getManagementExpenseSummary } from "@/lib/travel/management-expenses";
import { businessDateString, businessDayBounds } from "@/lib/travel/flights";
import { JournalEntry } from "@/models";
import {
  Passenger,
  TravelCommission,
  TravelGroupCost,
  TravelInvoice,
  TravelPayment,
  TravelReceipt,
  VendorBill,
} from "@/models/travel";

function dateRange(req: NextRequest) {
  const now = new Date();
  const todayDhaka = businessDateString(now);
  const currentMonth = todayDhaka.slice(0, 7);
  const [year, month] = currentMonth.split("-").map(Number);
  const defaultFrom = `${currentMonth}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const defaultTo = `${currentMonth}-${String(lastDay).padStart(2, "0")}`;
  const isDateParam = (v: string | null) => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
  const fromRaw = isDateParam(req.nextUrl.searchParams.get("from")) ? req.nextUrl.searchParams.get("from")! : defaultFrom;
  const toRaw = isDateParam(req.nextUrl.searchParams.get("to")) ? req.nextUrl.searchParams.get("to")! : defaultTo;
  const fromBounds = businessDayBounds(fromRaw);
  const toBounds = businessDayBounds(toRaw);
  const from = fromBounds?.start || new Date(`${defaultFrom}T00:00:00+06:00`);
  const toExclusive = toBounds?.end || new Date(`${defaultTo}T00:00:00+06:00`);
  return {
    from,
    toExclusive,
    fromRaw,
    toRaw,
    timezone: "Asia/Dhaka",
  };
}

function accountsFor(config: TravelAccountingConfigDoc) {
  const a = config.accounts || {};
  return {
    revenueIds: new Set([String(a.revenue || ""), String(a.ticketRevenue || "")].filter(Boolean)),
    discountId: a.discount ? String(a.discount) : "",
    directCostId: a.directCost ? String(a.directCost) : "",
    commissionExpenseId: a.commissionExpense ? String(a.commissionExpense) : "",
  };
}

function journalNetForAccount(
  entry: { lines?: Array<{ accountId?: unknown; debit?: number; credit?: number }> },
  accountId: string,
  mode: "credit-minus-debit" | "debit-minus-credit",
) {
  let credit = 0;
  let debit = 0;
  for (const line of entry.lines || []) {
    if (String(line.accountId) !== accountId) continue;
    debit += Number(line.debit || 0);
    credit += Number(line.credit || 0);
  }
  return roundMoney(mode === "credit-minus-debit" ? credit - debit : debit - credit);
}

export async function GET(req: NextRequest) {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();

  const config = await getTravelAccountingConfig();
  if (!config) {
    return NextResponse.json(
      { error: "accounting_not_configured", message: "Approve and activate the travel account mapping before running Management Profit." },
      { status: 503 },
    );
  }
  const accounts = accountsFor(config);
  if (!accounts.revenueIds.size || !accounts.directCostId || !accounts.commissionExpenseId) {
    return NextResponse.json(
      { error: "accounting_mapping_incomplete", message: "Revenue, direct cost and commission expense mapping is required for Management Profit." },
      { status: 503 },
    );
  }

  const { from, toExclusive, fromRaw, toRaw, timezone } = dateRange(req);
  const agentId = req.nextUrl.searchParams.get("agentId") || "";
  const purposeFilter = req.nextUrl.searchParams.get("purposeCode") || "";
  const query: Record<string, unknown> = {
    isVoided: false,
    $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }],
    purposeCode: { $in: ["air_ticket", "umrah", "hajj", "multi_service", "medical", "ttc", "finger", "clearance", "visa"] },
  };
  if (agentId) query.agentId = agentId;
  if (purposeFilter) query.purposeCode = purposeFilter;

  const invoices = await TravelInvoice.find(query)
    .select("invoiceNo passengerId purposeCode clientType agentId subtotal discount totalAmount paidAmount outstandingAmount paymentStatus invoiceDate umrahGroupId hajjRegistrationId")
    .lean();

  const eligibilityRows: Array<{ invoice: typeof invoices[number]; eligibility: InvoiceEligibility }> = [];
  const excludedReasons: Record<string, number> = {};
  for (let i = 0; i < invoices.length; i += 20) {
    const batch = invoices.slice(i, i + 20);
    const results = await Promise.all(batch.map(async (inv) => {
      const eligibility = await getInvoiceEligibility(String(inv._id));
      return { invoice: inv, eligibility };
    }));
    for (const row of results) {
      if (!row.eligibility) continue;
      const e = row.eligibility;
      if (e.eligible && e.eligibilityDate && e.eligibilityDate.getTime() >= from.getTime() && e.eligibilityDate.getTime() < toExclusive.getTime()) {
        eligibilityRows.push({ invoice: row.invoice, eligibility: e });
      } else {
        const key = e.eligible ? "outside_period" : (e.reasons[0] || "not_eligible");
        excludedReasons[key] = (excludedReasons[key] || 0) + 1;
      }
    }
  }

  const eligible = eligibilityRows.map((r) => r.invoice);
  const eligibleIds = eligible.map((i) => String(i._id));
  const commissionRows = eligibleIds.length
    ? await TravelCommission.find({ invoiceId: { $in: eligible.map((i) => i._id) } }).lean()
    : [];
  const bills = eligibleIds.length
    ? await VendorBill.find({ invoiceId: { $in: eligible.map((i) => i._id) }, isVoided: false }).lean()
    : [];
  const sharedCosts = eligibleIds.length
    ? await TravelGroupCost.find({ "allocations.invoiceId": { $in: eligible.map((i) => i._id) } }).lean()
    : [];
  const sharedBillIds = [...new Set(sharedCosts.map((c) => String(c.vendorBillId)))];
  const billIds = bills.map((b) => String(b._id));
  const payments = eligibleIds.length
    ? await TravelPayment.find({ invoiceId: { $in: eligible.map((invoice) => invoice._id) }, isReversed: { $ne: true } }).select("_id invoiceId").lean()
    : [];
  const paymentIds = payments.map((payment) => String(payment._id));
  const paymentInvoiceById = new Map(payments.map((payment) => [String(payment._id), String(payment.invoiceId || "")]));
  const [invoiceJournals, paymentJournals, billJournals, commissionJournals, passengers, sharedBills, sharedBillJournals] = await Promise.all([
    eligibleIds.length
      ? JournalEntry.find({ sourceType: "TravelInvoice", sourceId: { $in: eligibleIds }, status: "posted" }).lean()
      : Promise.resolve([]),
    paymentIds.length
      ? JournalEntry.find({ sourceType: "TravelPayment", sourceId: { $in: paymentIds }, status: "posted" }).lean()
      : Promise.resolve([]),
    billIds.length
      ? JournalEntry.find({ sourceType: "VendorBill", sourceId: { $in: billIds }, status: "posted" }).lean()
      : Promise.resolve([]),
    commissionRows.length
      ? JournalEntry.find({ sourceType: "TravelCommission", sourceId: { $in: commissionRows.map((c) => String(c._id)) }, status: "posted", action: "accrual" }).lean()
      : Promise.resolve([]),
    eligible.length ? Passenger.find({ _id: { $in: eligible.map((i) => i.passengerId) } }).select("fullName paxCode").lean() : Promise.resolve([]),
    sharedBillIds.length
      ? VendorBill.find({ _id: { $in: sharedBillIds }, isVoided: false }).lean()
      : Promise.resolve([]),
    sharedBillIds.length
      ? JournalEntry.find({ sourceType: "VendorBill", sourceId: { $in: sharedBillIds }, status: "posted" }).lean()
      : Promise.resolve([]),
  ]);

  const passengerMap = new Map(passengers.map((p) => [String(p._id), p]));
  const discountSharesDirectCost = Boolean(accounts.discountId && accounts.discountId === accounts.directCostId);
  const discountFromJournal = (entry: { lines?: Array<{ accountId?: unknown; debit?: number; credit?: number; memo?: string }> }) => {
    if (!accounts.discountId && !accounts.directCostId) return 0;
    let amount = 0;
    if (accounts.discountId && !discountSharesDirectCost) {
      amount += journalNetForAccount(entry, accounts.discountId, "debit-minus-credit");
    }
    for (const line of entry.lines || []) {
      const accountId = String(line.accountId || "");
      const onDiscountAccount = Boolean(accounts.discountId) && accountId === accounts.discountId;
      const onDirectCostDiscount = Boolean(accounts.directCostId) && accountId === accounts.directCostId && /discount/i.test(String(line.memo || ""));
      if (discountSharesDirectCost) {
        if (!onDiscountAccount || !/discount/i.test(String(line.memo || ""))) continue;
      } else if (!onDirectCostDiscount) {
        continue;
      }
      amount += Number(line.debit || 0) - Number(line.credit || 0);
    }
    return roundMoney(amount);
  };
  const revenueByInvoice = new Map<string, number>();
  const discountByInvoice = new Map<string, number>();
  for (const j of invoiceJournals) {
    const id = String(j.sourceId || "");
    if (!eligibleIds.includes(id)) continue;
    let amount = 0;
    for (const revId of accounts.revenueIds) amount += journalNetForAccount(j as never, revId, "credit-minus-debit");
    revenueByInvoice.set(id, roundMoney((revenueByInvoice.get(id) || 0) + amount));
    discountByInvoice.set(id, roundMoney((discountByInvoice.get(id) || 0) + discountFromJournal(j as never)));
  }
  for (const j of paymentJournals) {
    const id = paymentInvoiceById.get(String(j.sourceId || "")) || String((j.meta as { invoiceId?: unknown } | undefined)?.invoiceId || "");
    if (!id || !eligibleIds.includes(id)) continue;
    discountByInvoice.set(id, roundMoney((discountByInvoice.get(id) || 0) + discountFromJournal(j as never)));
  }
  for (const invoice of eligible) {
    const id = String(invoice._id);
    const journalDiscount = discountByInvoice.get(id) || 0;
    const invoiceDiscount = roundMoney(Number((invoice as { discount?: number }).discount || 0));
    const discount = journalDiscount > 0 ? journalDiscount : invoiceDiscount;
    revenueByInvoice.set(id, roundMoney((revenueByInvoice.get(id) || 0) - discount));
  }
  const billById = new Map(bills.map((b) => [String(b._id), b]));
  const costByInvoice = new Map<string, number>();
  for (const j of billJournals) {
    const bill = billById.get(String(j.sourceId || ""));
    if (!bill) continue;
    const invId = String(bill.invoiceId || "");
    const amount = journalNetForAccount(j as never, accounts.directCostId, "debit-minus-credit");
    costByInvoice.set(invId, roundMoney((costByInvoice.get(invId) || 0) + amount));
  }
  // Shared group costs are posted once on the vendor bill; each eligible package
  // invoice receives only its explicit passenger allocation, never the whole bill.
  const directBillIds = new Set(bills.map((b) => String(b._id)));
  const sharedBillById = new Map(sharedBills.map((b) => [String(b._id), b]));
  const sharedBillPostedCost = new Map<string, number>();
  for (const j of sharedBillJournals) {
    const billId = String(j.sourceId || "");
    const amount = journalNetForAccount(j as never, accounts.directCostId, "debit-minus-credit");
    sharedBillPostedCost.set(billId, roundMoney((sharedBillPostedCost.get(billId) || 0) + amount));
  }
  const sharedCostByInvoice = new Map<string, {
    amount: number;
    allocationCount: number;
    billIds: string[];
    flags: string[];
  }>();
  for (const shared of sharedCosts) {
    const billId = String(shared.vendorBillId);
    const bill = sharedBillById.get(billId);
    const allocationSum = roundMoney((shared.allocations || []).reduce((sum: number, a: { amount?: number }) => sum + Number(a.amount || 0), 0));
    const allocationIntegrityOk = Math.abs(allocationSum - Number(shared.totalCost || 0)) <= 0.01;
    const billCostOk = bill && Math.abs(Number(bill.totalCost || 0) - Number(shared.totalCost || 0)) <= 0.01;
    const postedCost = sharedBillPostedCost.get(billId) || 0;
    for (const alloc of shared.allocations || []) {
      const invId = String(alloc.invoiceId || "");
      if (!invId || !eligibleIds.includes(invId) || directBillIds.has(billId)) continue;
      const cur = sharedCostByInvoice.get(invId) || { amount: 0, allocationCount: 0, billIds: [], flags: [] };
      sharedCostByInvoice.set(invId, cur);
      cur.allocationCount += 1;
      if (!cur.billIds.includes(billId)) cur.billIds.push(billId);
      if (!bill) {
        if (!cur.flags.includes("shared_cost_bill_missing")) cur.flags.push("shared_cost_bill_missing");
        continue;
      }
      if (!allocationIntegrityOk) {
        if (!cur.flags.includes("shared_allocation_sum_mismatch")) cur.flags.push("shared_allocation_sum_mismatch");
        continue;
      }
      if (!billCostOk) {
        if (!cur.flags.includes("shared_bill_cost_mismatch")) cur.flags.push("shared_bill_cost_mismatch");
        continue;
      }
      if (postedCost <= 0) {
        if (!cur.flags.includes("shared_cost_not_posted")) cur.flags.push("shared_cost_not_posted");
        continue;
      }
      if (Math.abs(postedCost - Number(shared.totalCost || 0)) > 1) {
        if (!cur.flags.includes("shared_cost_posting_mismatch")) cur.flags.push("shared_cost_posting_mismatch");
      }
      cur.amount = roundMoney(cur.amount + Number(alloc.amount || 0));
      sharedCostByInvoice.set(invId, cur);
    }
  }

  const commissionByInvoice = new Map<string, number>();
  const commissionDocsByInvoice = new Map<string, typeof commissionRows>();
  for (const c of commissionRows) {
    const invId = String(c.invoiceId || "");
    commissionDocsByInvoice.set(invId, [...(commissionDocsByInvoice.get(invId) || []), c]);
  }
  const commissionJournalBySource = new Map(commissionJournals.map((j) => [String(j.sourceId), j]));
  for (const [invId, docs] of commissionDocsByInvoice.entries()) {
    let amount = 0;
    for (const c of docs) {
      const j = commissionJournalBySource.get(String(c._id));
      if (j) amount += journalNetForAccount(j as never, accounts.commissionExpenseId, "debit-minus-credit");
    }
    commissionByInvoice.set(invId, roundMoney(amount));
  }

  const missingData: Array<{ invoiceId: string; invoiceNo: string; flags: string[]; linkedBills: number; sharedAllocations?: number; commissionRecords: number }> = [];
  const items = eligibilityRows.map(({ invoice, eligibility }) => {
    const id = String(invoice._id);
    const linkedBills = bills.filter((b) => String(b.invoiceId) === id);
    const linkedShared = sharedCostByInvoice.get(id);
    const linkedCommissions = commissionDocsByInvoice.get(id) || [];
    const revenue = roundMoney(revenueByInvoice.get(id) || 0);
    const sharedCost = roundMoney(linkedShared?.amount || 0);
    const directCost = roundMoney((costByInvoice.get(id) || 0) + sharedCost);
    const commissionExpense = roundMoney(commissionByInvoice.get(id) || 0);
    const flags: string[] = [];
    if (!linkedBills.length && !linkedShared?.allocationCount) flags.push("missing_cost");
    else if (directCost <= 0 && (linkedBills.some((b) => Number(b.totalCost || 0) > 0) || sharedCost > 0)) flags.push("cost_not_posted");
    if (linkedShared?.flags.length) flags.push(...linkedShared.flags);
    if (["umrah", "hajj"].includes(String(invoice.purposeCode)) && invoice.clientType === "agent" && invoice.agentId && !linkedCommissions.length) {
      flags.push("missing_commission");
    }
    if (revenue <= 0) flags.push("revenue_not_posted");
    if (["umrah", "hajj"].includes(String(invoice.purposeCode)) && linkedCommissions.length && commissionExpense <= 0) {
      flags.push("commission_not_posted");
    }
    if (flags.length) {
      missingData.push({
        invoiceId: id,
        invoiceNo: invoice.invoiceNo,
        flags,
        linkedBills: linkedBills.length,
        sharedAllocations: linkedShared?.allocationCount || 0,
        commissionRecords: linkedCommissions.length,
      });
    }
    const pax = passengerMap.get(String(invoice.passengerId));
    return {
      invoiceId: id,
      invoiceNo: invoice.invoiceNo,
      passenger: pax ? { fullName: pax.fullName, paxCode: pax.paxCode } : null,
      purposeCode: invoice.purposeCode,
      clientType: invoice.clientType,
      agentId: invoice.agentId || null,
      eligibilityDate: eligibility.eligibilityDate,
      settlementDate: eligibility.settlementDate,
      completionDate: eligibility.completionDate,
      completionSource: eligibility.completionSource,
      revenue,
      directCost,
      sharedCost,
      sharedAllocationCount: linkedShared?.allocationCount || 0,
      sharedBillIds: linkedShared?.billIds || [],
      commissionExpense,
      margin: roundMoney(revenue - directCost - commissionExpense),
      flags,
      costSource: "Posted VendorBill direct-cost lines plus explicit shared group-cost allocations; invoices without vendor bills/shared allocations are flagged rather than treated as zero cost",
    };
  });

  const totals = items.reduce(
    (acc, it) => {
      acc.revenue = roundMoney(acc.revenue + it.revenue);
      acc.directCost = roundMoney(acc.directCost + it.directCost);
      acc.commissionExpense = roundMoney(acc.commissionExpense + it.commissionExpense);
      acc.margin = roundMoney(acc.margin + it.margin);
      if (it.purposeCode === "air_ticket") {
        acc.ticketRevenue = roundMoney(acc.ticketRevenue + it.revenue);
        acc.ticketCost = roundMoney(acc.ticketCost + it.directCost);
        acc.ticketMargin = roundMoney(acc.ticketMargin + it.margin);
        acc.ticketCount += 1;
      } else {
        acc.packageRevenue = roundMoney(acc.packageRevenue + it.revenue);
        acc.packageCost = roundMoney(acc.packageCost + it.directCost);
        acc.packageCommission = roundMoney(acc.packageCommission + it.commissionExpense);
        acc.packageMargin = roundMoney(acc.packageMargin + it.margin);
        acc.packageCount += 1;
      }
      return acc;
    },
    {
      revenue: 0, directCost: 0, commissionExpense: 0, margin: 0,
      ticketRevenue: 0, ticketCost: 0, ticketMargin: 0, ticketCount: 0,
      packageRevenue: 0, packageCost: 0, packageCommission: 0, packageMargin: 0, packageCount: 0,
    },
  );

  const [
    expenseSummary,
    invoicePaymentAgg,
    agentReceiptAgg,
    receivableAgg,
    advanceAgg,
    payableAgg,
    commissionPayableAgg,
  ] = await Promise.all([
    getManagementExpenseSummary({ start: from, endExclusive: toExclusive }),
    TravelPayment.aggregate([
      { $match: { isReversed: false, paymentDate: { $gte: from, $lt: toExclusive } } },
      { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    TravelReceipt.aggregate([
      { $match: { status: "posted", paymentDate: { $gte: from, $lt: toExclusive } } },
      { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
    ]),
    TravelInvoice.aggregate([
      { $match: { isVoided: false, $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }], outstandingAmount: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: "$outstandingAmount" }, count: { $sum: 1 } } },
    ]),
    TravelReceipt.aggregate([
      { $match: { status: "posted", unallocatedAmount: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: "$unallocatedAmount" }, count: { $sum: 1 } } },
    ]),
    VendorBill.aggregate([
      { $match: { isVoided: false, outstandingAmount: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: "$outstandingAmount" }, count: { $sum: 1 } } },
    ]),
    TravelCommission.aggregate([
      { $match: { approvalStatus: "approved", status: { $in: ["payable", "partially_paid"] }, outstandingAmount: { $gt: 0 } } },
      { $group: { _id: null, total: { $sum: "$outstandingAmount" }, count: { $sum: 1 } } },
    ]),
  ]);

  const invoicePaymentCollections = roundMoney(invoicePaymentAgg[0]?.total || 0);
  const agentReceiptCollections = roundMoney(agentReceiptAgg[0]?.total || 0);
  const totalCollections = roundMoney(invoicePaymentCollections + agentReceiptCollections);
  const serviceMargin = totals.margin;
  const operatingProfit = roundMoney(
    serviceMargin - expenseSummary.operatingExpenses - expenseSummary.tripDirectExpenses,
  );
  const accountsReceivable = roundMoney(receivableAgg[0]?.total || 0);
  const unallocatedAdvance = roundMoney(advanceAgg[0]?.total || 0);
  const vendorPayable = roundMoney(payableAgg[0]?.total || 0);
  const commissionPayable = roundMoney(commissionPayableAgg[0]?.total || 0);

  return NextResponse.json({
    data: {
      period: { from: fromRaw, to: toRaw, timezone },
      ruleStatus: "PROPOSED — pending client approval",
      scopeNote: agentId
        ? "Agent filter limits eligible service margin to that agent. Overhead, collections and balance metrics are company-wide."
        : "Company-wide eligible service margin, overhead, collections and balance metrics.",
      rule: {
        eligibility: "Later of package completion/delivery and full settlement of the relevant passenger invoice/share, assessed with Asia/Dhaka month boundaries.",
        packageCompletion: "Umrah: UmrahGroup.status === 'completed' (effective returnDate or last update). Hajj: completion event is not defined in legacy data; Hajj items are not recognized in this provisional report.",
        ticket: "Standalone air-ticket invoice requires linked ticket task with ticketDeliveredAt. Package-included tickets are not standalone sales; the ticket cost is counted once inside the package via its vendor bill.",
        amounts: "Eligible service revenue, direct costs, discounts and commission expense are read from posted travel JournalEntry lines mapped to approved travel control accounts. Receipts, advances, vendor payments and commission payouts are balance-sheet movements and are not service margin.",
        overhead: "Office expenses and payroll are taken from recorded Expense, TravelExpense and paid Payslip sources in the Dhaka period. Payslip salary/bonus is counted once; an Expense linked to a payslip is excluded. Exact duplicate Expense/TravelExpense rows are counted once and reported separately. Trip-cost-classified expenses reduce operating profit as direct trip costs.",
        missingData: "Missing costs/commissions are flagged, not silently treated as zero.",
      },
      glPolicy: {
        serviceMargin: "Posted travel GL journals (approved mapping required).",
        overhead: "Source-document recognition pending approved production mapping for office/payroll GL posting.",
        timingDifference: "Management profit includes recorded office expenses/payroll in the Dhaka period. Until those sources are posted to GL under an approved policy, the GL P&L will differ by the unposted overhead amount.",
      },
      source: "posted_journals_plus_recorded_expenses_payroll",
      summary: {
        eligibleInvoices: items.length,
        ...totals,
        serviceMargin,
        sharedGroupCost: roundMoney(items.reduce((sum, it) => sum + Number(it.sharedCost || 0), 0)),
        operatingExpenses: expenseSummary.operatingExpenses,
        tripDirectExpenses: expenseSummary.tripDirectExpenses,
        payrollExpenses: expenseSummary.payrollExpenses,
        nonPayrollOperatingExpenses: expenseSummary.nonPayrollOperatingExpenses,
        operatingProfit,
        monthlyOperatingProfitLoss: operatingProfit,
        duplicateSuppressedCount: expenseSummary.duplicateSuppressedCount,
        duplicateSuppressedAmount: expenseSummary.duplicateSuppressedAmount,
        periodInvoicePaymentCollections: invoicePaymentCollections,
        periodAgentReceiptCollections: agentReceiptCollections,
        periodCollections: totalCollections,
        accountsReceivable,
        unallocatedAdvance,
        vendorPayable,
        commissionPayable,
        missingCost: missingData.filter((m) => m.flags.some((f) => f.includes("cost"))).length,
        missingCommission: missingData.filter((m) => m.flags.some((f) => f.includes("commission"))).length,
        itemsWithFlags: missingData.length,
        excludedByReason: excludedReasons,
      },
      balances: {
        asOf: new Date().toISOString(),
        accountsReceivable,
        unallocatedAdvance,
        vendorPayable,
        commissionPayable,
      },
      expenses: expenseSummary,
      items,
      missingData,
    },
  });
}
