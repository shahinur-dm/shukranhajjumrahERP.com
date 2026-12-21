import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { roundMoney } from "@/lib/travel/money";
import { getTravelAccountingConfig, type TravelAccountingConfigDoc } from "@/lib/travel/accounting";
import { getInvoiceEligibility, type InvoiceEligibility } from "@/lib/travel/profit-eligibility";
import { JournalEntry } from "@/models";
import {
  Passenger,
  TravelCommission,
  TravelInvoice,
  VendorBill,
} from "@/models/travel";

function dateRange(req: NextRequest) {
  const now = new Date();
  const defFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const defTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));
  const fromRaw = req.nextUrl.searchParams.get("from");
  const toRaw = req.nextUrl.searchParams.get("to");
  const from = fromRaw ? new Date(`${fromRaw}T00:00:00.000Z`) : defFrom;
  const to = toRaw ? new Date(`${toRaw}T23:59:59.999Z`) : defTo;
  return { from, to, fromRaw: fromRaw || from.toISOString().slice(0, 10), toRaw: toRaw || to.toISOString().slice(0, 10) };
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

  const { from, to, fromRaw, toRaw } = dateRange(req);
  const agentId = req.nextUrl.searchParams.get("agentId") || "";
  const purposeFilter = req.nextUrl.searchParams.get("purposeCode") || "";
  const query: Record<string, unknown> = { isVoided: false, purposeCode: { $in: ["air_ticket", "umrah", "hajj"] } };
  if (agentId) query.agentId = agentId;
  if (purposeFilter) query.purposeCode = purposeFilter;

  const invoices = await TravelInvoice.find(query)
    .select("invoiceNo passengerId purposeCode clientType agentId totalAmount paidAmount outstandingAmount paymentStatus invoiceDate umrahGroupId hajjRegistrationId")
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
      if (e.eligible && e.eligibilityDate && e.eligibilityDate.getTime() >= from.getTime() && e.eligibilityDate.getTime() <= to.getTime()) {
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
  const billIds = bills.map((b) => String(b._id));
  const [invoiceJournals, billJournals, commissionJournals, passengers] = await Promise.all([
    eligibleIds.length
      ? JournalEntry.find({ sourceType: "TravelInvoice", sourceId: { $in: eligibleIds }, status: "posted" }).lean()
      : Promise.resolve([]),
    billIds.length
      ? JournalEntry.find({ sourceType: "VendorBill", sourceId: { $in: billIds }, status: "posted" }).lean()
      : Promise.resolve([]),
    commissionRows.length
      ? JournalEntry.find({ sourceType: "TravelCommission", sourceId: { $in: commissionRows.map((c) => String(c._id)) }, status: "posted", action: "accrual" }).lean()
      : Promise.resolve([]),
    eligible.length ? Passenger.find({ _id: { $in: eligible.map((i) => i.passengerId) } }).select("fullName paxCode").lean() : Promise.resolve([]),
  ]);

  const passengerMap = new Map(passengers.map((p) => [String(p._id), p]));
  const revenueByInvoice = new Map<string, number>();
  for (const j of invoiceJournals) {
    const id = String(j.sourceId || "");
    if (!eligibleIds.includes(id)) continue;
    let amount = 0;
    for (const revId of accounts.revenueIds) amount += journalNetForAccount(j as never, revId, "credit-minus-debit");
    if (accounts.discountId) amount -= journalNetForAccount(j as never, accounts.discountId, "debit-minus-credit");
    revenueByInvoice.set(id, roundMoney((revenueByInvoice.get(id) || 0) + amount));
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

  const missingData: Array<{ invoiceId: string; invoiceNo: string; flags: string[]; linkedBills: number; commissionRecords: number }> = [];
  const items = eligibilityRows.map(({ invoice, eligibility }) => {
    const id = String(invoice._id);
    const linkedBills = bills.filter((b) => String(b.invoiceId) === id);
    const linkedCommissions = commissionDocsByInvoice.get(id) || [];
    const revenue = roundMoney(revenueByInvoice.get(id) || 0);
    const directCost = roundMoney(costByInvoice.get(id) || 0);
    const commissionExpense = roundMoney(commissionByInvoice.get(id) || 0);
    const flags: string[] = [];
    if (!linkedBills.length) flags.push("missing_cost");
    else if (directCost <= 0 && linkedBills.some((b) => Number(b.totalCost || 0) > 0)) flags.push("cost_not_posted");
    if (["umrah", "hajj"].includes(String(invoice.purposeCode)) && invoice.clientType === "agent" && invoice.agentId && !linkedCommissions.length) {
      flags.push("missing_commission");
    }
    if (revenue <= 0) flags.push("revenue_not_posted");
    if (["umrah", "hajj"].includes(String(invoice.purposeCode)) && linkedCommissions.length && commissionExpense <= 0) {
      flags.push("commission_not_posted");
    }
    if (flags.length) {
      missingData.push({ invoiceId: id, invoiceNo: invoice.invoiceNo, flags, linkedBills: linkedBills.length, commissionRecords: linkedCommissions.length });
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
      commissionExpense,
      margin: roundMoney(revenue - directCost - commissionExpense),
      flags,
      costSource: "posted JournalEntry lines; invoices without vendor bills are flagged rather than treated as zero cost",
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

  return NextResponse.json({
    data: {
      period: { from: fromRaw, to: toRaw },
      ruleStatus: "PROPOSED — pending client approval",
      rule: {
        eligibility: "Later of package completion/delivery and full settlement of the relevant passenger invoice/share.",
        packageCompletion: "Umrah: UmrahGroup.status === 'completed' (effective returnDate or last update). Hajj: completion event is not defined in legacy data; Hajj items are not recognized in this provisional report.",
        ticket: "Standalone air-ticket invoice requires linked ticket task with ticketDeliveredAt. Package-included tickets are not standalone sales; the ticket cost is counted once inside the package via its vendor bill.",
        amounts: "Revenue, direct cost, sales discounts and commission expense are read from posted travel JournalEntry lines mapped to the approved travel control accounts. Receipts, advances, vendor payments and commission payouts are balance-sheet movements and are not margin.",
        missingData: "Missing costs/commissions are flagged, not silently treated as zero.",
      },
      source: "posted_journals",
      summary: {
        eligibleInvoices: items.length,
        ...totals,
        missingCost: missingData.filter((m) => m.flags.some((f) => f.includes("cost"))).length,
        missingCommission: missingData.filter((m) => m.flags.some((f) => f.includes("commission"))).length,
        itemsWithFlags: missingData.length,
        excludedByReason: excludedReasons,
      },
      items,
      missingData,
    },
  });
}
