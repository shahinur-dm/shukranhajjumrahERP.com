import { NextResponse } from "next/server";
import type { SessionUser } from "@/lib/auth";
import { requireSession } from "@/lib/rbac";

export type TravelPermission =
  | "travel:passengers.view"
  | "travel:passengers.create"
  | "travel:passengers.edit"
  | "travel:passengers.documents"
  | "travel:agents.view"
  | "travel:agents.manage"
  | "travel:vendors.view"
  | "travel:vendors.manage"
  | "travel:purposes.view"
  | "travel:purposes.manage"
  | "travel:umrah.view"
  | "travel:umrah.manage"
  | "travel:hajj.view"
  | "travel:hajj.manage"
  | "travel:invoices.view"
  | "travel:invoices.create"
  | "travel:payments.record"
  | "travel:finance.view"
  | "travel:finance.manage"
  | "travel:zkteco.manage";

const ALL_PERMS: TravelPermission[] = [
  "travel:passengers.view",
  "travel:passengers.create",
  "travel:passengers.edit",
  "travel:passengers.documents",
  "travel:agents.view",
  "travel:agents.manage",
  "travel:vendors.view",
  "travel:vendors.manage",
  "travel:purposes.view",
  "travel:purposes.manage",
  "travel:umrah.view",
  "travel:umrah.manage",
  "travel:hajj.view",
  "travel:hajj.manage",
  "travel:invoices.view",
  "travel:invoices.create",
  "travel:payments.record",
  "travel:finance.view",
  "travel:finance.manage",
  "travel:zkteco.manage",
];

/**
 * Maps existing ERP roles (admin, manager, accountant, cashier/staff, viewer)
 * to granular Travel Agency ERP permissions without altering protected modules.
 */
const TRAVEL_ROLE_MAP: Record<string, TravelPermission[]> = {
  admin: ALL_PERMS,
  manager: ALL_PERMS.filter((p) => p !== "travel:zkteco.manage"),
  accountant: [
    "travel:passengers.view",
    "travel:agents.view",
    "travel:agents.manage",
    "travel:vendors.view",
    "travel:vendors.manage",
    "travel:purposes.view",
    "travel:umrah.view",
    "travel:hajj.view",
    "travel:invoices.view",
    "travel:invoices.create",
    "travel:payments.record",
    "travel:finance.view",
    "travel:finance.manage",
  ],
  cashier: [
    "travel:passengers.view",
    "travel:passengers.create",
    "travel:passengers.edit",
    "travel:passengers.documents",
    "travel:agents.view",
    "travel:vendors.view",
    "travel:purposes.view",
    "travel:umrah.view",
    "travel:umrah.manage",
    "travel:hajj.view",
    "travel:hajj.manage",
    "travel:invoices.view",
    "travel:invoices.create",
    "travel:payments.record",
  ],
  staff: [
    "travel:passengers.view",
    "travel:passengers.create",
    "travel:passengers.edit",
    "travel:passengers.documents",
    "travel:agents.view",
    "travel:vendors.view",
    "travel:purposes.view",
    "travel:umrah.view",
    "travel:umrah.manage",
    "travel:hajj.view",
    "travel:hajj.manage",
    "travel:invoices.view",
    "travel:invoices.create",
  ],
  viewer: [
    "travel:passengers.view",
    "travel:agents.view",
    "travel:vendors.view",
    "travel:purposes.view",
    "travel:umrah.view",
    "travel:hajj.view",
    "travel:invoices.view",
    "travel:finance.view",
  ],
};

export function hasTravelPermission(role: string, perm: TravelPermission): boolean {
  const perms = TRAVEL_ROLE_MAP[role] || [];
  return perms.includes(perm);
}

export async function requireTravelPermission(perm: TravelPermission): Promise<
  | { session: SessionUser; error: null }
  | { session: null; error: NextResponse }
> {
  const { session, error } = await requireSession();
  if (error || !session) {
    return { session: null, error: error! };
  }
  if (!hasTravelPermission(session.role, perm)) {
    return {
      session: null,
      error: NextResponse.json({ error: "forbidden", required: perm }, { status: 403 }),
    };
  }
  return { session, error: null };
}
