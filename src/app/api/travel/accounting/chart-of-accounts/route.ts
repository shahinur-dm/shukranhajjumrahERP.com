import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission, hasTravelPermission } from "@/lib/travel/rbac";
import {
  ChartOfAccountsError,
  buildChartOfAccountsView,
  createLedgerAccount,
  initializeDefaultChartOfAccounts,
  type LeanLedgerAccount,
} from "@/lib/travel/chart-of-accounts";
import { LedgerAccount } from "@/models";
import { TravelAccountingConfig } from "@/models/travel";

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
  console.error("chart_of_accounts_error", err);
  return NextResponse.json(
    { error: "chart_of_accounts_failed", message: "The chart of accounts operation failed." },
    { status: 500 },
  );
}

export async function GET() {
  const { session, error } = await requireTravelPermission("travel:finance.view");
  if (error || !session) return error!;
  await connectDB();
  const [accounts, config] = await Promise.all([
    LedgerAccount.find({}).sort({ code: 1 }).lean(),
    TravelAccountingConfig.findOne({ key: "default" }).lean(),
  ]);
  const data = buildChartOfAccountsView(
    accounts as unknown as LeanLedgerAccount[],
    config as unknown as { enabled?: boolean; accounts?: Record<string, unknown>; wallets?: Array<{ walletId?: unknown; ledgerAccountId?: unknown }> } | null,
    hasTravelPermission(session.role, "travel:finance.manage"),
  );
  return NextResponse.json({ data });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    if (body.action === "initialize_default_template") {
      if (body.confirm !== true) {
        return NextResponse.json(
          {
            error: "confirmation_required",
            message: "Set confirm=true to initialize the default chart of accounts template. Existing accounts are never renamed or remapped.",
          },
          { status: 400 },
        );
      }
      const result = await initializeDefaultChartOfAccounts({
        dryRun: body.dryRun === true,
        actorId: session.id,
        actorName: session.name,
      });
      return NextResponse.json({ data: result });
    }
    const account = await createLedgerAccount(body, { id: session.id, name: session.name });
    return NextResponse.json({ data: account }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
