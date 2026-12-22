import { roundMoney } from "@/lib/travel/money";

export type CreditShare = {
  _id?: unknown;
  passengerId?: unknown;
  passengerName?: string;
  subtotal?: number;
  discount?: number;
  totalAmount: number;
  paidAmount?: number;
  outstandingAmount?: number;
  paymentStatus?: string;
  [key: string]: unknown;
};

export type CreditShareAllocation = { shareId: string; passengerId: string; passengerName: string; amount: number };
export type RequestedCreditShareAllocation = { shareId?: string; passengerId?: string; amount: number };

export type GroupCreditAllocation = {
  passengerId: string;
  invoiceId: string;
  amount: number;
  weight?: number;
  [key: string]: unknown;
};

export type ResolvedGroupAllocation = { key: string; passengerId: string; invoiceId: string; amount: number };

function toCents(amount: number) { return Math.round(Number(amount || 0) * 100); }
function fromCents(cents: number) { return roundMoney(cents / 100); }

function allocateWithCaps(totalCents: number, targets: Array<{ key: string; weight: number; capCents: number }>) {
  const allocated = new Map<string, number>();
  for (const target of targets) allocated.set(target.key, 0);

  function remainingCents() {
    return totalCents - [...allocated.values()].reduce((sum, cents) => sum + cents, 0);
  }

  let guard = 0;
  while (remainingCents() > 0 && guard < 100000) {
    guard += 1;
    const remaining = remainingCents();
    const active = targets.filter((target) => target.weight > 0 && (allocated.get(target.key) || 0) < target.capCents);
    if (!active.length) throw new Error("credit_allocation_capacity_exceeded");
    const weightSum = active.reduce((sum, target) => sum + target.weight, 0);
    if (weightSum <= 0) throw new Error("credit_allocation_invalid_weight");
    let distributed = 0;
    for (const target of active) {
      const ideal = (remaining * target.weight) / weightSum;
      const floor = Math.floor(ideal);
      const available = target.capCents - (allocated.get(target.key) || 0);
      const amount = Math.min(available, floor);
      if (amount > 0) {
        allocated.set(target.key, (allocated.get(target.key) || 0) + amount);
        distributed += amount;
      }
    }
    if (distributed === 0) {
      const ranked = active.map((target) => ({
        target,
        fraction: ((remaining * target.weight) / weightSum) - Math.floor((remaining * target.weight) / weightSum),
      })).sort((a, b) => b.fraction - a.fraction);
      for (const item of ranked) {
        if (remainingCents() <= 0) break;
        const available = item.target.capCents - (allocated.get(item.target.key) || 0);
        if (available > 0) {
          allocated.set(item.target.key, (allocated.get(item.target.key) || 0) + 1);
          distributed += 1;
        }
      }
    }
    if (distributed === 0) break;
  }
  if (remainingCents() > 0) throw new Error("credit_allocation_capacity_exceeded");
  return allocated;
}

/** Resolve a customer credit note into passenger shares. */
export function resolveShareCreditAllocations(
  shares: CreditShare[],
  amount: number,
  method: "manual" | "proportional" | "original_share" = "proportional",
  requested?: RequestedCreditShareAllocation[] | null,
): { allocations: CreditShareAllocation[]; method: "manual" | "proportional" | "original_share" } {
  const totalCents = toCents(amount);
  if (totalCents <= 0) throw new Error("invalid_amount");
  if (!shares.length) throw new Error("shared_invoice_shares_missing");
  const normalized = shares.map((share) => {
    const outstanding = share.outstandingAmount !== undefined
      ? Number(share.outstandingAmount)
      : roundMoney(Number(share.totalAmount || 0) - Number(share.paidAmount || 0));
    return {
      key: String(share._id || ""),
      passengerId: String(share.passengerId || ""),
      name: String(share.passengerName || ""),
      weight: method === "original_share" ? Math.max(0, Number(share.totalAmount || 0)) : Math.max(0, outstanding),
      capCents: Math.max(0, toCents(outstanding)),
      raw: share,
    };
  });
  if (method === "manual") {
    const allocations: CreditShareAllocation[] = [];
    const seen = new Set<string>();
    for (const request of requested || []) {
      const shareId = String(request.shareId || "").trim();
      const passengerId = String(request.passengerId || "").trim();
      const target = normalized.find((share) => (shareId && share.key === shareId) || (!shareId && passengerId && share.passengerId === passengerId));
      if (!target) throw new Error("share_not_found");
      if (seen.has(target.key)) throw new Error("duplicate_share_allocation");
      seen.add(target.key);
      const cents = toCents(request.amount);
      if (cents <= 0) throw new Error("invalid_share_allocation");
      if (cents > target.capCents) throw new Error("credit_note_exceeds_share_outstanding");
      allocations.push({ shareId: target.key, passengerId: target.passengerId, passengerName: target.name, amount: fromCents(cents) });
    }
    if (!allocations.length) throw new Error("credit_note_allocation_required");
    if ([...allocatedValues(allocations)].reduce((sum, cents) => sum + cents, 0) !== totalCents) throw new Error("credit_note_allocation_total_mismatch");
    return { allocations, method };
  }
  const capTotal = normalized.reduce((sum, share) => sum + share.capCents, 0);
  if (totalCents > capTotal) throw new Error("credit_note_exceeds_outstanding");
  const allocated = allocateWithCaps(totalCents, normalized.map((share) => ({ key: share.key, weight: share.weight, capCents: share.capCents })));
  return {
    allocations: normalized
      .map((share) => {
        const cents = allocated.get(share.key) || 0;
        return cents > 0
          ? { shareId: share.key, passengerId: share.passengerId, passengerName: share.name, amount: fromCents(cents) }
          : null;
      })
      .filter((row): row is CreditShareAllocation => row !== null),
    method,
  };
}

function* allocatedValues(allocations: Array<{ amount: number }>) {
  for (const allocation of allocations) yield toCents(allocation.amount);
}

/** Apply a customer credit to shares (reduces total and outstanding, preserves paid). */
export function applyShareCreditAllocations(shares: CreditShare[], allocations: CreditShareAllocation[]) {
  for (const allocation of allocations) {
    const share = shares.find((row) => String(row._id || "") === allocation.shareId);
    if (!share) throw new Error("share_not_found");
    const total = roundMoney(Number(share.totalAmount || 0) - allocation.amount);
    const outstanding = roundMoney(Number(share.outstandingAmount || 0) - allocation.amount);
    if (total < -0.005 || outstanding < -0.005) throw new Error("credit_note_exceeds_share_outstanding");
    share.discount = roundMoney(Number(share.discount || 0) + allocation.amount);
    share.totalAmount = Math.max(0, total);
    share.outstandingAmount = Math.max(0, outstanding);
    const paid = Number(share.paidAmount || 0);
    share.paymentStatus = share.outstandingAmount <= 0.005 ? "paid" : paid > 0.005 ? "partial" : "unpaid";
  }
  return shares;
}

/** Restore shares when a credit note is reversed. */
export function reverseShareCreditAllocations(shares: CreditShare[], allocations: CreditShareAllocation[]) {
  for (const allocation of allocations) {
    const share = shares.find((row) => String(row._id || "") === allocation.shareId);
    if (!share) throw new Error("share_not_found");
    share.totalAmount = roundMoney(Number(share.totalAmount || 0) + allocation.amount);
    share.discount = Math.max(0, roundMoney(Number(share.discount || 0) - allocation.amount));
    share.outstandingAmount = roundMoney(Number(share.outstandingAmount || 0) + allocation.amount);
    const paid = Number(share.paidAmount || 0);
    share.paymentStatus = share.outstandingAmount <= 0.005 ? "paid" : paid > 0.005 ? "partial" : "unpaid";
  }
  return shares;
}

export function parentFromShares(shares: CreditShare[]) {
  const field = (key: "subtotal" | "discount" | "tax" | "totalAmount" | "paidAmount" | "outstandingAmount") =>
    roundMoney(shares.reduce((sum, share) => sum + Number(share[key] || 0), 0));
  const outstanding = field("outstandingAmount");
  const paid = field("paidAmount");
  return {
    subtotal: field("subtotal"),
    discount: field("discount"),
    tax: field("tax"),
    totalAmount: field("totalAmount"),
    paidAmount: paid,
    outstandingAmount: outstanding,
    paymentStatus: outstanding <= 0.005 ? "paid" : paid > 0.005 ? "partial" : "unpaid",
  };
}

/** Resolve a vendor credit note across shared group-cost allocations. */
export function resolveGroupCreditAllocations(
  allocations: GroupCreditAllocation[],
  amount: number,
  method: "manual" | "proportional" | "equal" | "original_share" = "proportional",
  requested?: Array<{ passengerId?: string; invoiceId?: string; allocationKey?: string; amount: number }> | null,
): { allocations: ResolvedGroupAllocation[]; method: "manual" | "proportional" | "equal" | "original_share" } {
  const totalCents = toCents(amount);
  if (totalCents <= 0) throw new Error("invalid_amount");
  if (!allocations.length) throw new Error("shared_group_allocation_missing");
  const normalized = allocations.map((allocation, index) => {
    const passengerId = String(allocation.passengerId || "");
    const invoiceId = String(allocation.invoiceId || "");
    return {
      key: `${passengerId}:${invoiceId}:${index}`,
      passengerId,
      invoiceId,
      weight: method === "equal" ? 1 : Math.max(0, Number(allocation.amount || allocation.weight || 0)),
      capCents: Math.max(0, toCents(Number(allocation.amount || 0))),
    };
  });
  if (method === "manual") {
    const selected: ResolvedGroupAllocation[] = [];
    const seen = new Set<string>();
    for (const request of requested || []) {
      const key = String(request.allocationKey || `${request.passengerId || ""}:${request.invoiceId || ""}:`).trim();
      const target = normalized.find((row) => row.key === key || (request.passengerId && row.passengerId === String(request.passengerId) && (!request.invoiceId || row.invoiceId === String(request.invoiceId))));
      if (!target) throw new Error("group_cost_allocation_not_found");
      if (seen.has(target.key)) throw new Error("duplicate_group_allocation");
      seen.add(target.key);
      const cents = toCents(request.amount);
      if (cents <= 0) throw new Error("invalid_group_allocation");
      if (cents > target.capCents) throw new Error("vendor_credit_exceeds_group_allocation");
      selected.push({ key: target.key, passengerId: target.passengerId, invoiceId: target.invoiceId, amount: fromCents(cents) });
    }
    if (!selected.length) throw new Error("vendor_credit_allocation_required");
    if ([...allocatedValues(selected)].reduce((sum, cents) => sum + cents, 0) !== totalCents) throw new Error("vendor_credit_allocation_total_mismatch");
    return { allocations: selected, method };
  }
  const capTotal = normalized.reduce((sum, row) => sum + row.capCents, 0);
  if (totalCents > capTotal) throw new Error("vendor_credit_exceeds_group_cost");
  const allocated = allocateWithCaps(totalCents, normalized.map((row) => ({ key: row.key, weight: row.weight, capCents: row.capCents })));
  return {
    allocations: normalized
      .map((row) => {
        const cents = allocated.get(row.key) || 0;
        return cents > 0 ? { key: row.key, passengerId: row.passengerId, invoiceId: row.invoiceId, amount: fromCents(cents) } : null;
      })
      .filter((row): row is ResolvedGroupAllocation => row !== null),
    method,
  };
}

export function applyGroupCreditAllocations(allocations: GroupCreditAllocation[], resolved: ResolvedGroupAllocation[]) {
  for (const allocation of resolved) {
    const target = allocations.find((row) => `${String(row.passengerId || "")}:${String(row.invoiceId || "")}` === `${allocation.passengerId}:${allocation.invoiceId}`);
    if (!target) throw new Error("group_cost_allocation_not_found");
    const next = roundMoney(Number(target.amount || 0) - allocation.amount);
    if (next < -0.005) throw new Error("vendor_credit_exceeds_group_allocation");
    target.amount = Math.max(0, next);
  }
  return allocations;
}

export function reverseGroupCreditAllocations(allocations: GroupCreditAllocation[], resolved: ResolvedGroupAllocation[]) {
  for (const allocation of resolved) {
    const target = allocations.find((row) => `${String(row.passengerId || "")}:${String(row.invoiceId || "")}` === `${allocation.passengerId}:${allocation.invoiceId}`);
    if (!target) throw new Error("group_cost_allocation_not_found");
    target.amount = roundMoney(Number(target.amount || 0) + allocation.amount);
  }
  return allocations;
}
