import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { ensureDefaultAccountingMapping } from "@/lib/travel/accounting-setup";
import { TRAVEL_ACCOUNT_ROLES, type TravelAccountRole } from "@/lib/travel/accounting";
import {
  configuredRecognitionServices,
  normalizeRecognitionMode,
  RECOGNITION_SERVICE_KEYS,
  validateRecognitionServices,
  type RecognitionMode,
  type RecognitionServices,
} from "@/lib/travel/recognition-policy";
import { Account, LedgerAccount } from "@/models";
import { TravelAccountingConfig } from "@/models/travel";

const EXPECTED_TYPES: Record<TravelAccountRole, string[]> = {
  receivable: ["asset"],
  advances: ["liability"],
  payable: ["liability"],
  revenue: ["income"],
  ticketRevenue: ["income"],
  discount: ["expense", "income"],
  taxPayable: ["liability"],
  directCost: ["expense"],
  commissionExpense: ["expense"],
  commissionPayable: ["liability"],
  commissionRecoveryReceivable: ["asset"],
  openingEquity: ["equity"],
  salesPaymentClearing: ["asset", "liability", "equity"],
  salaryExpense: ["expense"],
  salaryPayable: ["liability"],
  employeeAdvances: ["asset"],
  otherDeductionsPayable: ["liability"],
  officeExpense: ["expense"],
  deferredRevenue: ["liability"],
};

export async function GET() {
  const { error } = await requireTravelPermission("travel:finance.view");
  if (error) return error;
  await connectDB();
  const [config, ledgerAccounts, wallets] = await Promise.all([
    TravelAccountingConfig.findOne({ key: "default" }).lean(),
    LedgerAccount.find({}).select("code name nameBn type isActive balance").sort({ code: 1 }).lean(),
    Account.find({}).select("name type accountNumber isActive balance").lean(),
  ]);
  return NextResponse.json({ data: { config, ledgerAccounts, wallets } });
}

export async function PUT(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = await req.json().catch(() => ({}));
  const enabled = Boolean(body.enabled);
  const accounts = (body.accounts || {}) as Record<string, string>;
  const walletRows = Array.isArray(body.wallets) ? body.wallets : [];
  const recognitionInput =
    body.recognition && typeof body.recognition === "object" && !Array.isArray(body.recognition)
      ? (body.recognition as Record<string, unknown>)
      : {};
  const existingRecognition = (await TravelAccountingConfig.findOne({ key: "default" })
    .select("recognition")
    .lean()) as { recognition?: { approvedAt?: Date | string | null; approvalReference?: string | null; services?: Partial<Record<string, string | null>> | null; mode?: string | null } } | null;
  const recognitionProvided = Object.keys(recognitionInput).length > 0;
  const serviceInputProvided =
    recognitionInput.services !== undefined || recognitionInput.serviceModes !== undefined;
  let recognitionServices: RecognitionServices;
  if (serviceInputProvided) {
    const parsedServices = validateRecognitionServices(recognitionInput.services ?? recognitionInput.serviceModes);
    if (!parsedServices.ok) {
      return NextResponse.json({ error: parsedServices.error, message: parsedServices.message }, { status: 400 });
    }
    recognitionServices = parsedServices.services;
  } else if (recognitionInput.mode !== undefined) {
    // Legacy callers use one global mode. Apply it to every service so the
    // historical completion-mode behavior remains intact after the migration
    // to per-service recognition settings.
    const globalMode: RecognitionMode = normalizeRecognitionMode(recognitionInput.mode);
    recognitionServices = Object.fromEntries(
      RECOGNITION_SERVICE_KEYS.map((key) => [key, globalMode]),
    ) as RecognitionServices;
  } else {
    recognitionServices = configuredRecognitionServices(existingRecognition?.recognition ?? null);
  }
  const recognitionMode: RecognitionMode = recognitionInput.mode !== undefined
    ? normalizeRecognitionMode(recognitionInput.mode)
    : recognitionProvided
      ? (Object.values(recognitionServices).includes("completion") ? "completion" : "invoice_issue")
      : normalizeRecognitionMode(existingRecognition?.recognition?.mode);
  const hasCompletion =
    recognitionMode === "completion" || Object.values(recognitionServices).includes("completion");
  const approvalReference = hasCompletion
    ? String(recognitionInput.approvalReference ?? existingRecognition?.recognition?.approvalReference ?? "").trim()
    : "";

  const ledgerIds = [...new Set([...TRAVEL_ACCOUNT_ROLES.map((role) => String(accounts[role] || "")).filter(Boolean), ...walletRows.map((w: { ledgerAccountId?: unknown }) => String(w.ledgerAccountId || ""))])];
  if (ledgerIds.some((id) => !id)) return NextResponse.json({ error: "accounting_mapping_incomplete" }, { status: 400 });
  const ledgerDocs = await LedgerAccount.find({ _id: { $in: ledgerIds } }).lean();
  if (ledgerDocs.length !== ledgerIds.length) return NextResponse.json({ error: "accounting_mapping_incomplete", message: "One or more selected ledger accounts do not exist." }, { status: 400 });
  if (String(accounts.discount || "") && String(accounts.discount) === String(accounts.directCost || "")) {
    return NextResponse.json(
      {
        error: "discount_direct_cost_same_account",
        message: "Discount and direct cost must use different ledger accounts.",
      },
      { status: 400 },
    );
  }
  if (enabled) {
    for (const role of TRAVEL_ACCOUNT_ROLES) {
      const id = String(accounts[role] || "");
      if (!id) return NextResponse.json({ error: "accounting_mapping_incomplete", message: `Missing mapping for ${role}.` }, { status: 400 });
      const doc = ledgerDocs.find((a) => String(a._id) === id);
      if (!doc) return NextResponse.json({ error: "accounting_mapping_incomplete" }, { status: 400 });
      if (doc.allowPosting === false) return NextResponse.json({ error: "accounting_mapping_posting_not_allowed", message: `${role} cannot use a ledger account that is not allowed for direct posting.` }, { status: 400 });
      if (!EXPECTED_TYPES[role].includes(String(doc.type))) {
        return NextResponse.json({ error: "accounting_mapping_type_mismatch", message: `${role} must use a ${EXPECTED_TYPES[role].join("/")} ledger account.` }, { status: 400 });
      }
    }
    const cashAccounts = await Account.find({ isActive: { $ne: false } }).select("_id type name").lean();
    for (const wallet of cashAccounts) {
      const mapped = walletRows.find((w: { walletId?: unknown }) => String(w.walletId) === String(wallet._id));
      if (!mapped?.ledgerAccountId) {
        return NextResponse.json({ error: "accounting_wallet_mapping_missing", message: `Active wallet ${wallet.name} needs a GL cash/bank mapping.` }, { status: 400 });
      }
    }
  }
  for (const w of walletRows) {
    const ledger = ledgerDocs.find((a) => String(a._id) === String(w.ledgerAccountId));
    if (!ledger || ledger.type !== "asset") return NextResponse.json({ error: "accounting_mapping_type_mismatch" }, { status: 400 });
  }

  const doc = await TravelAccountingConfig.findOneAndUpdate(
    { key: "default" },
    {
      $set: {
        enabled,
        accounts: Object.fromEntries(TRAVEL_ACCOUNT_ROLES.map((role) => [role, accounts[role] || null])),
        wallets: walletRows.map((w: { walletId?: unknown; ledgerAccountId?: unknown }) => ({ walletId: w.walletId, ledgerAccountId: w.ledgerAccountId })),
        recognition: {
          mode: recognitionMode,
          services: recognitionServices,
          approvedAt: hasCompletion
            ? (existingRecognition?.recognition?.approvedAt ?? new Date())
            : null,
          approvedBy: hasCompletion ? session.id : null,
          approvalReference,
          note: String(recognitionInput.note || "").trim(),
        },
        updatedBy: session.id,
        updatedByName: session.name,
      },
    },
    { upsert: true, new: true },
  ).lean();
  await recordTravelAudit({
    module: "accounting",
    entityType: "TravelAccountingConfig",
    entityId: "default",
    action: enabled ? "enable_mapping" : "disable_mapping",
    summary: `Travel accounting posting mapping ${enabled ? "enabled" : "disabled"}`,
    meta: { accounts, walletCount: walletRows.length },
    actorId: session.id,
    actorName: session.name,
  });
  return NextResponse.json({ data: doc });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:finance.manage");
  if (error || !session) return error!;
  await connectDB();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action !== "auto_enable") {
    return NextResponse.json({ error: "invalid_action", message: "Unsupported action." }, { status: 400 });
  }
  const doc = await ensureDefaultAccountingMapping({
    actorId: session.id,
    actorName: session.name,
    forceEnable: true,
  });
  return NextResponse.json({ data: doc });
}
