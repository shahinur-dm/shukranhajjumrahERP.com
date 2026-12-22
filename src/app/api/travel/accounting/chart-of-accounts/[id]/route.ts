import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { ChartOfAccountsError, updateLedgerAccount } from "@/lib/travel/chart-of-accounts";

type RouteContext = { params: Promise<{ id: string }> };

function errorResponse(err: unknown) {
  if (err instanceof ChartOfAccountsError) {
    return NextResponse.json({ error: err.code, message: err.message }, { status: err.status });
  }
  if ((err as { code?: number })?.code === 11000) {
    return NextResponse.json(
      { error: "duplicate_code", message: "An account with this code already exists." },
      { status: 409 },
    );
  }
  console.error("chart_of_accounts_update_error", err);
  return NextResponse.json(
    { error: "chart_of_accounts_failed", message: "The chart of accounts update failed." },
    { status: 500 },
  );
}

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const result = await updateLedgerAccount(id, body, { id: session.id, name: session.name });
    return NextResponse.json({ data: result.account, unchanged: result.unchanged, action: result.action });
  } catch (err) {
    return errorResponse(err);
  }
}
