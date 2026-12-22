import { NextResponse } from "next/server";
import { requireSession } from "@/lib/rbac";
import { ensureAccessRoles, resolveUserAccess } from "@/lib/access/server";
import { grantsAllow, type ActionKey } from "@/lib/access/registry";

export async function requireAirTicketAccess(action: ActionKey) {
  const { session, error } = await requireSession();
  if (error || !session) return { session: null, permissions: null, error: error! };

  await ensureAccessRoles();
  const access = await resolveUserAccess(session.id, session.sessionVersion);
  if (!access || !access.isActive) {
    return { session: null, permissions: null, error: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  }

  const allowed = access.isAdmin || grantsAllow(access.grants, "air-tickets", action);
  if (!allowed) {
    return { session: null, permissions: null, error: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  }

  const has = (act: ActionKey) => access.isAdmin || grantsAllow(access.grants, "air-tickets", act);
  return {
    session,
    permissions: {
      canView: has("view"),
      canCreate: has("create"),
      canEdit: has("edit"),
      canDelete: has("delete"),
      canReceivePayment: has("receive_payment"),
      canManageFlight: has("manage_flight"),
      canPrint: has("print"),
      canExport: has("export"),
      canManageVendorFinance: access.isAdmin || grantsAllow(access.grants, "vendor-finance", "edit"),
    },
    error: null,
  };
}
