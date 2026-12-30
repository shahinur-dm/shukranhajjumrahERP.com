import type { ClientSession } from "mongoose";
import { connectDB } from "@/lib/db";
import { TRAVEL_ACCOUNT_ROLES, type TravelAccountRole } from "@/lib/travel/accounting";
import { initializeDefaultChartOfAccounts } from "@/lib/travel/chart-of-accounts";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { configuredRecognitionServices, normalizeRecognitionMode } from "@/lib/travel/recognition-policy";
import { Account, LedgerAccount } from "@/models";
import { TravelAccountingConfig } from "@/models/travel";

const ROLE_TO_COA_CODE: Record<TravelAccountRole, string[]> = {
  receivable: ["1200", "1210"],
  advances: ["2100", "2110"],
  payable: ["2000"],
  revenue: ["4030", "4090", "4001"],
  ticketRevenue: ["4040", "4030", "4090", "4001"],
  discount: ["4080"],
  taxPayable: ["2600"],
  directCost: ["5070", "5010", "5001"],
  commissionExpense: ["5060", "5350"],
  commissionPayable: ["2200", "2600"],
  commissionRecoveryReceivable: ["1500", "1200"],
  openingEquity: ["3000", "3100"],
  salesPaymentClearing: ["3000", "2600"],
  salaryExpense: ["5200"],
  salaryPayable: ["2400", "2600"],
  employeeAdvances: ["1400"],
  otherDeductionsPayable: ["2600"],
  officeExpense: ["5350", "5340"],
  deferredRevenue: ["2150", "2100"],
};

function ledgerCodeForWalletType(walletType: string): string[] {
  const t = String(walletType || "").toLowerCase();
  if (t === "cash") return ["1001"];
  if (t === "bkash" || t === "nagad" || t === "rocket") return ["1003", "1002", "1001"];
  return ["1002", "1001"];
}

/**
 * Ensures the default Shukran Chart of Accounts template is initialized,
 * maps all 19 travel GL roles + every active Cash/Bank/Mobile wallet, and enables
 * double-entry GL auto-posting idempotently without overwriting existing custom mappings.
 */
export async function ensureDefaultAccountingMapping(opts: {
  actorId: string;
  actorName: string;
  forceEnable?: boolean;
}) {
  await connectDB();

  await initializeDefaultChartOfAccounts({
    dryRun: false,
    actorId: opts.actorId,
    actorName: opts.actorName,
  });

  const [ledgerAccounts, wallets, existing] = await Promise.all([
    LedgerAccount.find({ isActive: { $ne: false } }).lean() as Promise<
      Array<{ _id: unknown; code: string; type: string; allowPosting?: boolean }>
    >,
    Account.find({ isActive: { $ne: false } }).select("_id type name").lean() as Promise<
      Array<{ _id: unknown; type: string; name?: string }>
    >,
    TravelAccountingConfig.findOne({ key: "default" }).lean() as Promise<{
      enabled?: boolean;
      accounts?: Record<string, unknown>;
      wallets?: Array<{ walletId: unknown; ledgerAccountId: unknown }>;
      recognition?: Record<string, unknown>;
    } | null>,
  ]);

  const byCode = new Map(ledgerAccounts.map((a) => [String(a.code).trim(), a]));
  const pickAccount = (codes: string[]) => {
    for (const c of codes) {
      const hit = byCode.get(c);
      if (hit && hit.allowPosting !== false) return hit._id;
    }
    return null;
  };

  const accountsMap: Record<string, unknown> = { ...(existing?.accounts || {}) };
  for (const role of TRAVEL_ACCOUNT_ROLES) {
    if (!accountsMap[role]) {
      const foundId = pickAccount(ROLE_TO_COA_CODE[role]);
      if (foundId) accountsMap[role] = foundId;
    }
  }

  const discountAccount = ledgerAccounts.find((account) => String(account._id) === String(accountsMap.discount || ""));
  const salesDiscountId = pickAccount(["4080"]);
  if (
    salesDiscountId &&
    (!accountsMap.discount ||
      String(accountsMap.discount) === String(accountsMap.directCost || "") ||
      String(discountAccount?.code || "") === "5070")
  ) {
    accountsMap.discount = salesDiscountId;
  }

  const walletMap = new Map<string, unknown>();
  for (const w of existing?.wallets || []) {
    if (w.walletId && w.ledgerAccountId) {
      walletMap.set(String(w.walletId), w.ledgerAccountId);
    }
  }
  for (const wallet of wallets) {
    const wid = String(wallet._id);
    if (!walletMap.has(wid)) {
      const lid = pickAccount(ledgerCodeForWalletType(wallet.type));
      if (lid) walletMap.set(wid, lid);
    }
  }

  const walletRows = Array.from(walletMap.entries()).map(([walletId, ledgerAccountId]) => ({
    walletId,
    ledgerAccountId,
  }));

  const enabled = opts.forceEnable === false ? Boolean(existing?.enabled) : true;
  const recognitionServices = configuredRecognitionServices(existing?.recognition ?? null);
  const recognitionMode = normalizeRecognitionMode(existing?.recognition?.mode);

  const updated = await TravelAccountingConfig.findOneAndUpdate(
    { key: "default" },
    {
      $set: {
        enabled,
        accounts: accountsMap,
        wallets: walletRows,
        recognition: {
          ...(existing?.recognition || {}),
          mode: recognitionMode,
          services: recognitionServices,
        },
        updatedBy: opts.actorId,
        updatedByName: opts.actorName,
      },
    },
    { upsert: true, new: true },
  ).lean();

  await recordTravelAudit({
    module: "accounting",
    entityType: "TravelAccountingConfig",
    entityId: "default",
    action: "auto_enable_mapping",
    summary: `Initialized default COA & enabled GL posting (${walletRows.length} wallets mapped)`,
    meta: { walletCount: walletRows.length, enabled },
    actorId: opts.actorId,
    actorName: opts.actorName,
  });

  return updated;
}

/**
 * Keeps newly added Cash/Bank/Mobile wallets mapped in TravelAccountingConfig
 * when GL posting is enabled so payments into newly created bank accounts never fail.
 */
export async function autoMapWalletIfConfigEnabled(
  walletId: unknown,
  walletType: string,
  session?: ClientSession,
) {
  const cfg = (await TravelAccountingConfig.findOne({ key: "default" })
    .session(session || null)
    .select("enabled wallets")
    .lean()) as { enabled?: boolean; wallets?: Array<{ walletId: unknown; ledgerAccountId: unknown }> } | null;
  if (!cfg?.enabled) return;
  const wid = String(walletId);
  if ((cfg.wallets || []).some((w) => String(w.walletId) === wid)) return;

  const codes = ledgerCodeForWalletType(walletType);
  const candidates = (await LedgerAccount.find({
    code: { $in: codes },
    isActive: { $ne: false },
    allowPosting: { $ne: false },
  })
    .session(session || null)
    .select("_id code")
    .lean()) as Array<{ _id: unknown; code?: string }>;
  const ledger =
    codes.map((c) => candidates.find((row) => String(row.code || "").trim() === c)).find(Boolean) ||
    null;
  if (!ledger?._id) return;

  await TravelAccountingConfig.updateOne(
    { key: "default", "wallets.walletId": { $ne: walletId } },
    { $push: { wallets: { walletId, ledgerAccountId: ledger._id } } },
    session ? { session } : undefined,
  );
}
