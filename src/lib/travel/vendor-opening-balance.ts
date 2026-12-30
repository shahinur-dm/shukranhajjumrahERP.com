import { postTravelJournal } from "@/lib/travel/accounting";
import { roundMoney } from "@/lib/travel/money";
import { TravelVendor } from "@/models/travel";

export type VendorOpeningDirection = "vendor_payable" | "vendor_receivable";

export function computeVendorBalances(params: {
  openingBalance?: number;
  advanceBalance?: number;
  billBilled?: number;
  billPaid?: number;
  billOutstanding?: number;
  totalCashPaid?: number;
}) {
  const opening = roundMoney(params.openingBalance || 0);
  const advanceBalance = roundMoney(Math.max(0, params.advanceBalance || 0));
  const billBilled = roundMoney(params.billBilled || 0);
  const billPaid = roundMoney(params.billPaid || 0);
  const billOutstanding = roundMoney(params.billOutstanding || 0);
  const totalPaid = roundMoney(params.totalCashPaid !== undefined ? params.totalCashPaid : billPaid);

  const netBalance = roundMoney(opening + billOutstanding - advanceBalance);
  const vendorPayable = netBalance > 0 ? netBalance : 0;
  const adminReceivable = netBalance < 0 ? roundMoney(Math.abs(netBalance)) : 0;

  return {
    openingBalance: opening,
    advanceBalance,
    billBilled,
    totalBilled: roundMoney((opening > 0 ? opening : 0) + billBilled),
    totalPaid,
    billPaid,
    billOutstanding,
    netBalance,
    outstandingBalance: netBalance,
    vendorPayable,
    adminReceivable,
  };
}

/**
 * Updates a vendor's opening balance safely and posts any balanced GL delta
 * when Travel Accounting is enabled. Reverts TravelVendor fields if GL posting fails.
 */
export async function applyVendorOpeningBalanceDelta(params: {
  vendorId: string;
  targetSignedBalance: number;
  effectiveDate?: Date | null;
  referenceNo?: string;
  actorId: string;
  actorName: string;
  reasonMemo: string;
}) {
  const existing = (await TravelVendor.findOne({ _id: params.vendorId, isDeleted: false }).lean()) as {
    _id: unknown;
    vendorCode: string;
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

  const nextType: VendorOpeningDirection | undefined =
    nextSigned > 0 ? "vendor_payable" : nextSigned < 0 ? "vendor_receivable" : undefined;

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

  const updated = await TravelVendor.findOneAndUpdate({ _id: params.vendorId, isDeleted: false }, updateOps, {
    new: true,
  });

  if (delta !== 0) {
    const absDelta = roundMoney(Math.abs(delta));
    const refLabel = nextRef || existing.vendorCode;
    try {
      await postTravelJournal({
        postingKey: `vendor-opening-adj:${params.vendorId}:${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        action: "opening_balance",
        sourceType: "TravelVendor",
        sourceId: params.vendorId,
        sourceNo: refLabel,
        entryDate: nextDate || new Date(),
        memo: params.reasonMemo,
        lines:
          delta > 0
            ? [
                { role: "openingEquity", debit: absDelta, memo: `Vendor opening payable adj ${existing.vendorCode}` },
                { role: "payable", credit: absDelta, memo: `Opening payable ${existing.vendorCode}` },
              ]
            : [
                { role: "receivable", debit: absDelta, memo: `Vendor opening advance/receivable ${existing.vendorCode}` },
                { role: "openingEquity", credit: absDelta, memo: `Vendor opening advance equity ${existing.vendorCode}` },
              ],
        meta: {
          vendorId: params.vendorId,
          vendorCode: existing.vendorCode,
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
      await TravelVendor.updateOne({ _id: params.vendorId }, revertOps);
      throw err;
    }
  }

  return {
    vendor: updated,
    prevSigned,
    nextSigned,
    delta,
    nextType: nextType || null,
  };
}
