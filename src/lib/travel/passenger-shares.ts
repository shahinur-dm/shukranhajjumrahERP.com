import { roundMoney } from "@/lib/travel/money";

export type ShareLike = {
  _id?: unknown;
  passengerId?: unknown;
  passengerName?: string;
  paxCode?: string;
  totalAmount: number;
  paidAmount?: number;
  outstandingAmount?: number;
  paymentStatus?: string;
  [key: string]: unknown;
};

export type ShareAllocation = {
  shareId: string;
  passengerId: string;
  passengerName: string;
  amount: number;
};

export type RequestedShareAllocation = {
  shareId?: string;
  passengerId?: string;
  amount: number;
};

export type ShareAllocationKind = "payment" | "refund";

function shareAvailable(share: ShareLike, kind: ShareAllocationKind) {
  if (kind === "refund") return roundMoney(Math.max(0, Number(share.paidAmount || 0)));
  const outstanding = share.outstandingAmount !== undefined
    ? Number(share.outstandingAmount)
    : roundMoney(Number(share.totalAmount || 0) - Number(share.paidAmount || 0));
  return roundMoney(Math.max(0, outstanding));
}

function shareIdentity(share: ShareLike) {
  return {
    shareId: String(share._id || ""),
    passengerId: String(share.passengerId || ""),
    passengerName: String(share.passengerName || ""),
  };
}

/**
 * Resolves a total payment/refund amount into passenger-share allocations.
 * Explicit allocations must cover the full amount without duplicates or over-allocation.
 * Without explicit allocations, shares are consumed in invoice order (FIFO).
 */
export function resolveShareAllocations(
  shares: ShareLike[],
  totalAmount: number,
  kind: ShareAllocationKind,
  requested?: RequestedShareAllocation[] | null,
): { allocations: ShareAllocation[]; policy: "manual" | "auto_share_order" | "invoice_single" } {
  const total = roundMoney(totalAmount);
  if (!shares || shares.length === 0) {
    return { allocations: [], policy: "invoice_single" };
  }
  if (total <= 0) throw new Error("invalid_amount");

  const normalized = shares.map((share) => ({
    key: String(share._id || ""),
    passengerId: String(share.passengerId || ""),
    name: String(share.passengerName || ""),
    available: shareAvailable(share, kind),
  }));

  if (Array.isArray(requested) && requested.length > 0) {
    const seenShare = new Set<string>();
    const seenPassenger = new Set<string>();
    const allocations: ShareAllocation[] = [];
    for (const item of requested) {
      const amount = roundMoney(Number(item.amount || 0));
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("invalid_share_allocation");
      const shareId = String(item.shareId || "").trim();
      const passengerId = String(item.passengerId || "").trim();
      if (shareId) {
        if (seenShare.has(shareId)) throw new Error("duplicate_share_allocation");
        seenShare.add(shareId);
      }
      if (passengerId) {
        if (seenPassenger.has(passengerId)) throw new Error("duplicate_share_allocation");
        seenPassenger.add(passengerId);
      }
      const target = normalized.find((share) =>
        (shareId && share.key === shareId) || (!shareId && passengerId && share.passengerId === passengerId),
      );
      if (!target) throw new Error("share_not_found");
      if (amount > target.available + 0.005) throw new Error(kind === "refund" ? "refund_exceeds_share_paid" : "payment_exceeds_share_outstanding");
      allocations.push({ ...shareIdentity(shares[normalized.indexOf(target)]), amount });
    }
    const allocatedTotal = roundMoney(allocations.reduce((sum, allocation) => sum + allocation.amount, 0));
    if (Math.abs(allocatedTotal - total) > 0.01) throw new Error("share_allocation_total_mismatch");
    return { allocations, policy: "manual" };
  }

  let remaining = total;
  const allocations: ShareAllocation[] = [];
  for (let index = 0; index < shares.length && remaining > 0.005; index += 1) {
    const available = shareAvailable(shares[index], kind);
    if (available <= 0) continue;
    const amount = roundMoney(Math.min(available, remaining));
    if (amount <= 0) continue;
    allocations.push({ ...shareIdentity(shares[index]), amount });
    remaining = roundMoney(remaining - amount);
  }
  if (remaining > 0.01) throw new Error(kind === "refund" ? "refund_exceeds_share_paid" : "payment_exceeds_share_outstanding");
  return { allocations, policy: "auto_share_order" };
}

/** Applies resolved allocations to a mutable share array. */
export function applyShareAllocations<T extends ShareLike>(
  shares: T[],
  allocations: ShareAllocation[],
  kind: ShareAllocationKind,
): T[] {
  for (const allocation of allocations) {
    const share = shares.find((row) => String(row._id || "") === allocation.shareId);
    if (!share) throw new Error("share_not_found");
    const paid = roundMoney(Number(share.paidAmount || 0));
    const total = roundMoney(Number(share.totalAmount || 0));
    const nextPaid = kind === "refund" ? roundMoney(paid - allocation.amount) : roundMoney(paid + allocation.amount);
    if (nextPaid < -0.005) throw new Error("refund_exceeds_share_paid");
    if (nextPaid > total + 0.005) throw new Error("payment_exceeds_share_outstanding");
    const nextOutstanding = roundMoney(Math.max(0, total - nextPaid));
    share.paidAmount = Math.max(0, nextPaid);
    share.outstandingAmount = nextOutstanding;
    share.paymentStatus = nextOutstanding <= 0.005 ? "paid" : share.paidAmount > 0.005 ? "partial" : "unpaid";
  }
  return shares;
}

export function assertShareTotalsMatchParent(
  parent: { subtotal: number; discount: number; tax: number; totalAmount: number; paidAmount: number; outstandingAmount: number },
  shares: ShareLike[],
) {
  if (!shares.length) return;
  const totalField = (key: "subtotal" | "discount" | "tax" | "totalAmount" | "paidAmount" | "outstandingAmount") =>
    roundMoney(shares.reduce((sum, share) => sum + Number(share[key] || 0), 0));
  const expected = {
    subtotal: totalField("subtotal"),
    discount: totalField("discount"),
    tax: totalField("tax"),
    totalAmount: totalField("totalAmount"),
    paidAmount: totalField("paidAmount"),
    outstandingAmount: totalField("outstandingAmount"),
  };
  for (const key of Object.keys(expected) as Array<keyof typeof expected>) {
    if (Math.abs(roundMoney(Number(parent[key] || 0)) - expected[key]) > 0.01) {
      throw new Error(`share_totals_mismatch_${key}`);
    }
  }
}
