import mongoose from "mongoose";
import { roundMoney } from "@/lib/travel/money";
import { AirTicket } from "@/models/air-tickets";
import { AgentLedgerEntry, TravelAgent, TravelInvoice } from "@/models/travel";

export type AgentReceivableSnapshot = {
  agentId: string;
  name: string;
  agentCode: string;
  openingBalance: number;
  ledgerBill: number;
  ledgerCollected: number;
  invoiceReceivable: number;
  airTicketTotal: number;
  airTicketPaid: number;
  airTicketDue: number;
  totalBilling: number;
  totalCollected: number;
  /** Net outstanding receivable across opening balance + invoice ledger + standalone air tickets. */
  outstandingBalance: number;
  advanceBalance: number;
};

/**
 * Single source of truth for agent receivable/due calculations across Agents,
 * Agent Ledger Details, and the automated Flight List Sheet (`Agent Due` column).
 *
 * Combines:
 * - TravelAgent openingBalance
 * - AgentLedgerEntry debits/credits (all TravelInvoices, receipts, credit notes, adjustments)
 * - Standalone non-cancelled/non-refunded AirTickets billed to the agent
 *   (package_included tickets have customerDueAmount = 0 so zero double-counting)
 */
export async function computeAgentReceivablesMap(
  agentIds: Array<string | mongoose.Types.ObjectId>,
): Promise<Map<string, AgentReceivableSnapshot>> {
  const cleanIds = Array.from(
    new Set(
      agentIds
        .map((id) => String(id || "").trim())
        .filter((id) => id && mongoose.isValidObjectId(id)),
    ),
  );
  const out = new Map<string, AgentReceivableSnapshot>();
  if (!cleanIds.length) return out;

  const objectIds = cleanIds.map((id) => new mongoose.Types.ObjectId(id));

  const [agents, ledgerAgg, invoiceAgg, ticketAgg] = await Promise.all([
    TravelAgent.find({ _id: { $in: objectIds }, isDeleted: false })
      .select("_id name agentCode openingBalance")
      .lean() as Promise<Array<{ _id: unknown; name?: string; agentCode?: string; openingBalance?: number }>>,
    AgentLedgerEntry.aggregate([
      { $match: { agentId: { $in: objectIds }, isReversed: { $ne: true } } },
      {
        $group: {
          _id: "$agentId",
          totalBill: { $sum: "$debit" },
          totalCollected: { $sum: "$credit" },
        },
      },
    ]),
    TravelInvoice.aggregate([
      {
        $match: {
          isVoided: false,
          $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }],
          clientType: "agent",
          agentId: { $in: objectIds },
        },
      },
      { $group: { _id: "$agentId", outstanding: { $sum: "$outstandingAmount" } } },
    ]),
    AirTicket.aggregate([
      {
        $match: {
          isDeleted: false,
          agentId: { $in: objectIds },
          clientType: "agent",
          billingMode: { $ne: "package_included" },
          status: { $nin: ["cancelled", "refunded"] },
        },
      },
      {
        $group: {
          _id: "$agentId",
          ticketTotal: { $sum: "$customerTotalAmount" },
          ticketPaid: { $sum: "$customerPaidAmount" },
          ticketRefunded: { $sum: "$customerRefundedAmount" },
          ticketDue: { $sum: "$customerDueAmount" },
        },
      },
    ]),
  ]);

  const ledgerMap = new Map<string, { totalBill: number; totalCollected: number }>();
  for (const r of ledgerAgg) {
    ledgerMap.set(String(r._id), {
      totalBill: roundMoney(r.totalBill || 0),
      totalCollected: roundMoney(r.totalCollected || 0),
    });
  }

  const invoiceMap = new Map<string, number>();
  for (const r of invoiceAgg) invoiceMap.set(String(r._id), roundMoney(r.outstanding || 0));

  const ticketMap = new Map<string, { total: number; paid: number; due: number }>();
  for (const r of ticketAgg) {
    const netPaid = roundMoney(Math.max(0, Number(r.ticketPaid || 0) - Number(r.ticketRefunded || 0)));
    ticketMap.set(String(r._id), {
      total: roundMoney(r.ticketTotal || 0),
      paid: netPaid,
      due: roundMoney(r.ticketDue || 0),
    });
  }

  for (const a of agents) {
    const id = String(a._id);
    const openingBalance = roundMoney(a.openingBalance || 0);
    const ledg = ledgerMap.get(id) || { totalBill: 0, totalCollected: 0 };
    const tkt = ticketMap.get(id) || { total: 0, paid: 0, due: 0 };
    const ledgerNet = roundMoney(openingBalance + ledg.totalBill - ledg.totalCollected);
    const netTotal = roundMoney(ledgerNet + tkt.due);

    out.set(id, {
      agentId: id,
      name: String(a.name || ""),
      agentCode: String(a.agentCode || ""),
      openingBalance,
      ledgerBill: ledg.totalBill,
      ledgerCollected: ledg.totalCollected,
      invoiceReceivable: invoiceMap.get(id) || 0,
      airTicketTotal: tkt.total,
      airTicketPaid: tkt.paid,
      airTicketDue: tkt.due,
      totalBilling: roundMoney(openingBalance + ledg.totalBill + tkt.total),
      totalCollected: roundMoney(ledg.totalCollected + tkt.paid),
      outstandingBalance: netTotal > 0 ? netTotal : 0,
      advanceBalance: netTotal < 0 ? Math.abs(netTotal) : 0,
    });
  }

  return out;
}
