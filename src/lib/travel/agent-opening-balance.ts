import { postTravelJournal } from "@/lib/travel/accounting";
import { roundMoney } from "@/lib/travel/money";
import { TravelAgent } from "@/models/travel";

export type OpeningBalanceDirection = "agent_owes" | "advance_held";

/**
 * Updates an agent's opening balance safely and posts any balanced GL delta
 * when Travel Accounting is enabled. Reverts TravelAgent fields if GL posting fails.
 */
export async function applyAgentOpeningBalanceDelta(params: {
  agentId: string;
  targetSignedBalance: number;
  effectiveDate?: Date | null;
  referenceNo?: string;
  actorId: string;
  actorName: string;
  reasonMemo: string;
}) {
  const existing = (await TravelAgent.findOne({ _id: params.agentId, isDeleted: false }).lean()) as {
    _id: unknown;
    agentCode: string;
    name: string;
    openingBalance?: number;
    openingBalanceType?: string;
    openingBalanceDate?: Date | null;
    openingBalanceRef?: string;
  } | null;
  if (!existing) throw new Error("not_found");

  const prevSigned = roundMoney(existing.openingBalance || 0);
  const nextSigned = roundMoney(params.targetSignedBalance);
  const delta = roundMoney(nextSigned - prevSigned);

  const nextType: OpeningBalanceDirection | undefined =
    nextSigned > 0 ? "agent_owes" : nextSigned < 0 ? "advance_held" : undefined;

  const nextDate =
    nextSigned === 0
      ? null
      : params.effectiveDate !== undefined
        ? params.effectiveDate
        : existing.openingBalanceDate || new Date();
  const nextRef =
    nextSigned === 0
      ? ""
      : params.referenceNo !== undefined
        ? String(params.referenceNo).trim().slice(0, 120)
        : existing.openingBalanceRef || "";

  const updateOps: Record<string, unknown> = {
    $set: {
      openingBalance: nextSigned,
      openingBalanceDate: nextDate,
      openingBalanceRef: nextRef,
      updatedBy: params.actorId,
      ...(nextType ? { openingBalanceType: nextType } : {}),
    },
  };
  if (!nextType) {
    updateOps.$unset = { openingBalanceType: 1 };
  }

  const updated = await TravelAgent.findOneAndUpdate({ _id: params.agentId, isDeleted: false }, updateOps, {
    new: true,
  });

  if (delta !== 0) {
    const absDelta = roundMoney(Math.abs(delta));
    const refLabel = nextRef || existing.agentCode;
    try {
      await postTravelJournal({
        postingKey: `agent-opening-adj:${params.agentId}:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action: "opening_balance",
        sourceType: "TravelAgent",
        sourceId: params.agentId,
        sourceNo: refLabel,
        entryDate: nextDate || new Date(),
        memo: params.reasonMemo,
        lines:
          delta > 0
            ? [
                { role: "receivable", debit: absDelta, memo: `Opening receivable adj ${existing.agentCode}` },
                { role: "openingEquity", credit: absDelta, memo: `Opening equity adj ${existing.agentCode}` },
              ]
            : [
                { role: "openingEquity", debit: absDelta, memo: `Opening advance equity adj ${existing.agentCode}` },
                { role: "advances", credit: absDelta, memo: `Opening advance held adj ${existing.agentCode}` },
              ],
        meta: {
          agentId: params.agentId,
          agentCode: existing.agentCode,
          prevSigned,
          nextSigned,
          delta,
          referenceNo: refLabel,
        },
        actorId: params.actorId,
        actorName: params.actorName,
        optional: true,
      });
    } catch (err) {
      const revertOps: Record<string, unknown> = {
        $set: {
          openingBalance: prevSigned,
          openingBalanceDate: existing.openingBalanceDate || null,
          openingBalanceRef: existing.openingBalanceRef || "",
        },
      };
      if (existing.openingBalanceType) {
        (revertOps.$set as Record<string, unknown>).openingBalanceType = existing.openingBalanceType;
      } else {
        revertOps.$unset = { openingBalanceType: 1 };
      }
      await TravelAgent.updateOne({ _id: params.agentId }, revertOps);
      throw err;
    }
  }

  return {
    agent: updated,
    prevSigned,
    nextSigned,
    delta,
    nextType: nextType || null,
  };
}
