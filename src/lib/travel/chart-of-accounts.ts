import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { TRAVEL_ACCOUNT_ROLES } from "@/lib/travel/accounting";
import { roundMoney } from "@/lib/travel/money";
import { JournalEntry, LedgerAccount } from "@/models";
import { TravelAccountingConfig } from "@/models/travel";
import templateData from "./chart-of-accounts-template.json";

export const ACCOUNT_TYPES = ["asset", "liability", "equity", "income", "expense"] as const;
export type CoaAccountType = (typeof ACCOUNT_TYPES)[number];

export type CoaTemplateAccount = {
  code: string;
  name: string;
  nameBn?: string;
  type: CoaAccountType;
  category: string;
  allowPosting?: boolean;
  description?: string;
};

/** Shared with tools/setup-chart-of-accounts.mjs; the JSON file is the single source of truth. */
export const CHART_OF_ACCOUNTS_TEMPLATE = templateData as unknown as CoaTemplateAccount[];
export const CHART_OF_ACCOUNTS_TEMPLATE_NAME = "Default Shukran Travel Chart of Accounts";

export type LeanLedgerAccount = {
  _id: unknown;
  code: string;
  name: string;
  nameBn?: string | null;
  type: string;
  openingBalance?: number | null;
  openingBalanceDate?: Date | string | null;
  balance?: number | null;
  parentId?: unknown | null;
  description?: string | null;
  isSystem?: boolean | null;
  allowPosting?: boolean | null;
  protectedAccount?: boolean | null;
  isActive?: boolean | null;
  createdBy?: unknown;
  updatedBy?: unknown;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

type AccountingConfigLite = {
  enabled?: boolean;
  accounts?: Record<string, unknown>;
  wallets?: Array<{ walletId?: unknown; ledgerAccountId?: unknown }>;
};

export type AuditActor = { id: string; name: string };

export class ChartOfAccountsError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "ChartOfAccountsError";
    this.code = code;
    this.status = status;
  }
}

type TemplateConflict = {
  entry: CoaTemplateAccount;
  existing: { _id: string; code: string; name: string; type: string; isActive: boolean };
};

export type TemplateEvaluation = {
  missing: CoaTemplateAccount[];
  conflicts: TemplateConflict[];
  presentByCode: CoaTemplateAccount[];
  presentByName: CoaTemplateAccount[];
  presentCount: number;
};

export type CoaWarning = {
  code: string;
  message: string;
  severity: "warning" | "info";
  accountId?: string;
  accountCode?: string;
};

export type AccountView = {
  _id: string;
  id: string;
  code: string;
  name: string;
  nameBn: string;
  type: string;
  openingBalance: number;
  openingBalanceDate: string | null;
  balance: number;
  parentId: string | null;
  description: string;
  isSystem: boolean;
  allowPosting: boolean;
  protectedAccount: boolean;
  isActive: boolean;
  mappedRoles: string[];
  isMapped: boolean;
  hasChildren: boolean;
  activeChildCount: number;
  createdAt: string | null;
  updatedAt: string | null;
};

export type AccountTreeNode = AccountView & { children: AccountTreeNode[] };

export type TypeSummary = {
  count: number;
  active: number;
  inactive: number;
  balance: number;
  openingBalance: number;
};

export type ChartOfAccountsView = {
  accounts: AccountView[];
  tree: AccountTreeNode[];
  summary: {
    total: number;
    active: number;
    inactive: number;
    mapped: number;
    balance: number;
    openingBalance: number;
    byType: Record<string, TypeSummary>;
  };
  warnings: CoaWarning[];
  template: {
    name: string;
    total: number;
    presentCount: number;
    missingCount: number;
    conflictCount: number;
    missing: CoaTemplateAccount[];
    conflicts: TemplateConflict[];
    categories: Array<{ category: string; total: number; present: number; missing: number; conflicts: number }>;
  };
  mapping: {
    configured: boolean;
    enabled: boolean;
    mappedAccountCount: number;
    note: string;
  };
  canManage: boolean;
};

function asTrimmedString(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function isoDate(value: unknown): string | null {
  if (!value) return null;
  const date = new Date(value as string | Date);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeCode(value: unknown): string {
  const code = asTrimmedString(value);
  if (!/^\d{4}$/.test(code)) {
    throw new ChartOfAccountsError("invalid_account_code", "Account code must be exactly 4 digits (e.g. 1001).");
  }
  return code;
}

function normalizeType(value: unknown): CoaAccountType {
  const type = asTrimmedString(value) as CoaAccountType;
  if (!ACCOUNT_TYPES.includes(type)) {
    throw new ChartOfAccountsError("invalid_account_type", "Account type must be asset, liability, equity, income or expense.");
  }
  return type;
}

function normalizeName(value: unknown): string {
  const name = asTrimmedString(value);
  if (!name) throw new ChartOfAccountsError("account_name_required", "Account name is required.");
  if (name.length > 160) throw new ChartOfAccountsError("account_name_too_long", "Account name must be 160 characters or fewer.");
  return name;
}

function normalizeOptionalText(value: unknown, max: number, field: string): string {
  const text = asTrimmedString(value);
  if (text.length > max) throw new ChartOfAccountsError(`invalid_${field}`, `${field} must be ${max} characters or fewer.`);
  return text;
}

function normalizeBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new ChartOfAccountsError(`invalid_${field}`, `${field} must be true or false.`);
  }
  return value;
}

function normalizeParentId(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const parentId = asTrimmedString(value);
  if (!parentId) return null;
  if (!mongoose.isValidObjectId(parentId)) {
    throw new ChartOfAccountsError("parent_not_found", "Selected parent account does not exist.");
  }
  return parentId;
}

function toAuditAccount(account: LeanLedgerAccount | null) {
  if (!account) return null;
  return {
    id: String(account._id),
    code: account.code,
    name: account.name,
    nameBn: account.nameBn || "",
    type: account.type,
    openingBalance: Number(account.openingBalance || 0),
    openingBalanceDate: isoDate(account.openingBalanceDate),
    balance: Number(account.balance || 0),
    parentId: account.parentId ? String(account.parentId) : null,
    description: account.description || "",
    isSystem: Boolean(account.isSystem),
    allowPosting: account.allowPosting !== false,
    protectedAccount: Boolean(account.protectedAccount),
    isActive: account.isActive !== false,
  };
}

async function loadAccounts(): Promise<LeanLedgerAccount[]> {
  return (await LedgerAccount.find({}).sort({ code: 1 }).lean()) as unknown as LeanLedgerAccount[];
}

async function loadAccountingConfig(): Promise<AccountingConfigLite | null> {
  return (await TravelAccountingConfig.findOne({ key: "default" }).lean()) as unknown as AccountingConfigLite | null;
}

function mappingRoleMap(config: AccountingConfigLite | null): Map<string, string[]> {
  const map = new Map<string, string[]>();
  if (!config) return map;
  const add = (id: unknown, label: string) => {
    const key = String(id || "");
    if (!key || !mongoose.isValidObjectId(key)) return;
    const roles = map.get(key) || [];
    if (!roles.includes(label)) roles.push(label);
    map.set(key, roles);
  };
  const accounts = (config.accounts || {}) as Record<string, unknown>;
  for (const role of TRAVEL_ACCOUNT_ROLES) add(accounts[role], String(role));
  for (const wallet of config.wallets || []) add(wallet.ledgerAccountId, `wallet:${String(wallet.walletId || "")}`);
  return map;
}

function assertUniqueCode(accounts: LeanLedgerAccount[], code: string, excludeId?: string) {
  const duplicate = accounts.find((account) => String(account._id) !== excludeId && String(account.code).trim() === code);
  if (duplicate) {
    throw new ChartOfAccountsError("duplicate_code", `Account code ${code} already exists (${duplicate.name}).`, 409);
  }
}

function assertUniqueName(accounts: LeanLedgerAccount[], type: string, name: string, excludeId?: string) {
  const key = name.trim().toLowerCase();
  const duplicate = accounts.find(
    (account) =>
      String(account._id) !== excludeId &&
      String(account.type) === type &&
      String(account.name).trim().toLowerCase() === key,
  );
  if (duplicate) {
    throw new ChartOfAccountsError("duplicate_name", `An account named "${name}" already exists for type ${type} (code ${duplicate.code}).`, 409);
  }
}

function resolveParent(
  accounts: LeanLedgerAccount[],
  parentId: string,
  type: string,
  accountId: string | null,
): LeanLedgerAccount {
  const parent = accounts.find((account) => String(account._id) === parentId);
  if (!parent) throw new ChartOfAccountsError("parent_not_found", "Selected parent account does not exist.");
  if (accountId && parentId === accountId) {
    throw new ChartOfAccountsError("parent_self", "An account cannot be its own parent.");
  }
  if (String(parent.type) !== type) {
    throw new ChartOfAccountsError("parent_type_mismatch", "Parent account must have the same account type.");
  }
  if (parent.isActive === false) {
    throw new ChartOfAccountsError("parent_inactive", "Selected parent account is inactive.");
  }
  if (accountId) {
    const seen = new Set<string>();
    let cursor: LeanLedgerAccount | undefined = parent;
    while (cursor) {
      const cursorId = String(cursor._id);
      if (cursorId === accountId) {
        throw new ChartOfAccountsError("parent_cycle", "This parent selection would create a hierarchy cycle.");
      }
      if (seen.has(cursorId)) break;
      seen.add(cursorId);
      const nextId: string = cursor.parentId ? String(cursor.parentId) : "";
      cursor = nextId ? accounts.find((account) => String(account._id) === nextId) : undefined;
    }
  }
  return parent;
}

function assertReadOnlyFields(input: Record<string, unknown>, existing: LeanLedgerAccount) {
  if (input.isSystem !== undefined && Boolean(input.isSystem) !== Boolean(existing.isSystem)) {
    throw new ChartOfAccountsError("immutable_field", "The system flag cannot be changed through the API.", 400);
  }
  if (input.protectedAccount !== undefined && Boolean(input.protectedAccount) !== Boolean(existing.protectedAccount)) {
    throw new ChartOfAccountsError("immutable_field", "The protected flag cannot be changed through the API.", 400);
  }
  if (input.balance !== undefined && Number(input.balance) !== Number(existing.balance || 0)) {
    throw new ChartOfAccountsError("balance_read_only", "The cached balance is maintained by postings and cannot be edited directly.", 400);
  }
  if (input.openingBalance !== undefined && Number(input.openingBalance) !== Number(existing.openingBalance || 0)) {
    throw new ChartOfAccountsError(
      "opening_balance_use_opening_balances_workflow",
      "Opening balances are managed through the Opening Balances workflow.",
      400,
    );
  }
  if (input.openingBalanceDate !== undefined) {
    const incoming = input.openingBalanceDate ? new Date(String(input.openingBalanceDate)).getTime() : null;
    const current = existing.openingBalanceDate ? new Date(existing.openingBalanceDate as string | Date).getTime() : null;
    const same = (incoming === null && current === null) || (incoming !== null && current !== null && incoming === current);
    if (!same) {
      throw new ChartOfAccountsError(
        "opening_balance_use_opening_balances_workflow",
        "Opening balance dates are managed through the Opening Balances workflow.",
        400,
      );
    }
  }
}

export function evaluateTemplate(accounts: LeanLedgerAccount[]): TemplateEvaluation {
  const byCode = new Map(accounts.map((account) => [String(account.code).trim(), account]));
  const byTypeName = new Map(
    accounts.map((account) => [`${String(account.type)}:${String(account.name).trim().toLowerCase()}`, account]),
  );
  const missing: CoaTemplateAccount[] = [];
  const conflicts: TemplateConflict[] = [];
  const presentByCode: CoaTemplateAccount[] = [];
  const presentByName: CoaTemplateAccount[] = [];

  for (const entry of CHART_OF_ACCOUNTS_TEMPLATE) {
    const codeMatch = byCode.get(entry.code);
    if (codeMatch) {
      if (String(codeMatch.type) === entry.type) {
        presentByCode.push(entry);
      } else {
        conflicts.push({
          entry,
          existing: {
            _id: String(codeMatch._id),
            code: String(codeMatch.code),
            name: String(codeMatch.name),
            type: String(codeMatch.type),
            isActive: codeMatch.isActive !== false,
          },
        });
      }
      continue;
    }
    const nameMatch = byTypeName.get(`${entry.type}:${entry.name.trim().toLowerCase()}`);
    if (nameMatch) {
      presentByName.push(entry);
      continue;
    }
    missing.push(entry);
  }

  return {
    missing,
    conflicts,
    presentByCode,
    presentByName,
    presentCount: presentByCode.length + presentByName.length,
  };
}

function buildTree(views: AccountView[]): AccountTreeNode[] {
  const byId = new Map(views.map((view) => [view._id, view]));
  const childrenByParent = new Map<string, AccountView[]>();
  const roots: AccountView[] = [];
  for (const view of views) {
    if (view.parentId && byId.has(view.parentId) && view.parentId !== view._id) {
      const siblings = childrenByParent.get(view.parentId) || [];
      siblings.push(view);
      childrenByParent.set(view.parentId, siblings);
    } else {
      roots.push(view);
    }
  }
  const byCode = (a: AccountView, b: AccountView) => a.code.localeCompare(b.code, "en", { numeric: true });
  roots.sort(byCode);
  for (const siblings of childrenByParent.values()) siblings.sort(byCode);

  const visited = new Set<string>();
  const build = (view: AccountView): AccountTreeNode => {
    visited.add(view._id);
    const children = (childrenByParent.get(view._id) || [])
      .filter((child) => !visited.has(child._id))
      .map((child) => build(child));
    return { ...view, children };
  };

  const tree: AccountTreeNode[] = [];
  for (const root of roots) {
    if (!visited.has(root._id)) tree.push(build(root));
  }
  // Orphans/cycles are still shown instead of silently disappearing.
  for (const view of [...views].sort(byCode)) {
    if (!visited.has(view._id)) tree.push(build(view));
  }
  return tree;
}

function findCycleIds(accounts: LeanLedgerAccount[]): Set<string> {
  const byId = new Map(accounts.map((account) => [String(account._id), account]));
  const cycleIds = new Set<string>();
  for (const account of accounts) {
    const seen = new Map<string, number>();
    const path: string[] = [];
    let cursor: LeanLedgerAccount | undefined = account;
    while (cursor) {
      const cursorId = String(cursor._id);
      const seenAt = seen.get(cursorId);
      if (seenAt !== undefined) {
        for (let i = seenAt; i < path.length; i += 1) cycleIds.add(path[i]);
        break;
      }
      seen.set(cursorId, path.length);
      path.push(cursorId);
      const parentId: string = cursor.parentId ? String(cursor.parentId) : "";
      cursor = parentId ? byId.get(parentId) : undefined;
    }
  }
  return cycleIds;
}

function collectWarnings(
  accounts: LeanLedgerAccount[],
  config: AccountingConfigLite | null,
  evaluation: TemplateEvaluation,
): CoaWarning[] {
  const warnings: CoaWarning[] = [];
  const byId = new Map(accounts.map((account) => [String(account._id), account]));
  const childrenByParent = new Map<string, LeanLedgerAccount[]>();
  for (const account of accounts) {
    if (!account.parentId) continue;
    const parentId = String(account.parentId);
    const children = childrenByParent.get(parentId) || [];
    children.push(account);
    childrenByParent.set(parentId, children);
  }

  for (const account of accounts) {
    const id = String(account._id);
    const parentId = account.parentId ? String(account.parentId) : "";
    if (!parentId) continue;
    if (parentId === id) {
      warnings.push({
        code: "parent_self",
        message: `Account ${account.code} ${account.name} lists itself as its parent.`,
        severity: "warning",
        accountId: id,
        accountCode: String(account.code),
      });
      continue;
    }
    const parent = byId.get(parentId);
    if (!parent) {
      warnings.push({
        code: "orphan_parent",
        message: `Account ${account.code} ${account.name} references a parent account that no longer exists.`,
        severity: "warning",
        accountId: id,
        accountCode: String(account.code),
      });
      continue;
    }
    if (String(parent.type) !== String(account.type)) {
      warnings.push({
        code: "parent_type_mismatch",
        message: `Account ${account.code} ${account.name} has a parent of a different account type.`,
        severity: "warning",
        accountId: id,
        accountCode: String(account.code),
      });
    }
    if (parent.isActive === false && account.isActive !== false) {
      warnings.push({
        code: "inactive_parent",
        message: `Active account ${account.code} ${account.name} belongs to inactive parent ${parent.code} ${parent.name}.`,
        severity: "warning",
        accountId: id,
        accountCode: String(account.code),
      });
    }
  }

  for (const id of findCycleIds(accounts)) {
    const account = byId.get(id);
    if (!account) continue;
    warnings.push({
      code: "hierarchy_cycle",
      message: `Account ${account.code} ${account.name} is part of a parent-child cycle.`,
      severity: "warning",
      accountId: id,
      accountCode: String(account.code),
    });
  }

  const nameGroups = new Map<string, LeanLedgerAccount[]>();
  for (const account of accounts) {
    const key = `${String(account.type)}:${String(account.name).trim().toLowerCase()}`;
    const group = nameGroups.get(key) || [];
    group.push(account);
    nameGroups.set(key, group);
  }
  for (const group of nameGroups.values()) {
    if (group.length < 2) continue;
    for (const account of group) {
      warnings.push({
        code: "duplicate_name",
        message: `Account name "${account.name}" is duplicated within type ${account.type} (codes ${group.map((row) => row.code).join(", ")}).`,
        severity: "warning",
        accountId: String(account._id),
        accountCode: String(account.code),
      });
    }
  }

  for (const [parentId, children] of childrenByParent) {
    if (children.length === 0) continue;
    const parent = byId.get(parentId);
    if (!parent || parent.allowPosting === false) continue;
    warnings.push({
      code: "header_allows_posting",
      message: `Account ${parent.code} ${parent.name} has child accounts but still allows direct posting.`,
      severity: "info",
      accountId: parentId,
      accountCode: String(parent.code),
    });
  }

  if (config) {
    const accountMap = (config.accounts || {}) as Record<string, unknown>;
    for (const role of TRAVEL_ACCOUNT_ROLES) {
      const accountId = String(accountMap[role] || "");
      if (!accountId) {
        if (config.enabled) {
          warnings.push({
            code: "mapping_role_missing",
            message: `Accounting mapping role "${role}" is not assigned.`,
            severity: "warning",
          });
        }
        continue;
      }
      const account = byId.get(accountId);
      if (!account) {
        warnings.push({
          code: "mapping_account_missing",
          message: `Mapping role "${role}" references a ledger account that no longer exists.`,
          severity: "warning",
        });
        continue;
      }
      if (account.isActive === false) {
        warnings.push({
          code: "mapping_account_inactive",
          message: `Mapping role "${role}" uses inactive account ${account.code} ${account.name}.`,
          severity: "warning",
          accountId,
          accountCode: String(account.code),
        });
      }
      if (account.allowPosting === false) {
        warnings.push({
          code: "mapped_account_no_posting",
          message: `Mapping role "${role}" uses account ${account.code} ${account.name}, which has direct posting disabled; existing posting code does not enforce allowPosting yet.`,
          severity: "warning",
          accountId,
          accountCode: String(account.code),
        });
      }
    }
    for (const wallet of config.wallets || []) {
      const accountId = String(wallet.ledgerAccountId || "");
      if (!accountId) continue;
      const label = `Wallet mapping ${String(wallet.walletId || "")}`;
      const account = byId.get(accountId);
      if (!account) {
        warnings.push({
          code: "mapping_account_missing",
          message: `${label} references a ledger account that no longer exists.`,
          severity: "warning",
        });
        continue;
      }
      if (account.isActive === false) {
        warnings.push({
          code: "mapping_account_inactive",
          message: `${label} uses inactive account ${account.code} ${account.name}.`,
          severity: "warning",
          accountId,
          accountCode: String(account.code),
        });
      }
      if (account.allowPosting === false) {
        warnings.push({
          code: "mapped_account_no_posting",
          message: `${label} uses account ${account.code} ${account.name}, which has direct posting disabled; existing posting code does not enforce allowPosting yet.`,
          severity: "warning",
          accountId,
          accountCode: String(account.code),
        });
      }
    }
  }

  for (const entry of evaluation.presentByCode) {
    const account = accounts.find((row) => String(row.code).trim() === entry.code);
    if (account && account.isActive === false) {
      warnings.push({
        code: "default_account_inactive",
        message: `Default account ${account.code} ${account.name} is inactive.`,
        severity: "warning",
        accountId: String(account._id),
        accountCode: String(account.code),
      });
    }
  }

  return warnings;
}

export function buildChartOfAccountsView(
  accounts: LeanLedgerAccount[],
  config: AccountingConfigLite | null,
  canManage: boolean,
): ChartOfAccountsView {
  const mapping = mappingRoleMap(config);
  const evaluation = evaluateTemplate(accounts);
  const childrenByParent = new Map<string, LeanLedgerAccount[]>();
  for (const account of accounts) {
    if (!account.parentId) continue;
    const parentId = String(account.parentId);
    const children = childrenByParent.get(parentId) || [];
    children.push(account);
    childrenByParent.set(parentId, children);
  }

  const views: AccountView[] = accounts
    .map((account) => {
      const id = String(account._id);
      const children = childrenByParent.get(id) || [];
      const roles = mapping.get(id) || [];
      return {
        _id: id,
        id,
        code: String(account.code),
        name: String(account.name),
        nameBn: String(account.nameBn || ""),
        type: String(account.type),
        openingBalance: Number(account.openingBalance || 0),
        openingBalanceDate: isoDate(account.openingBalanceDate),
        balance: Number(account.balance || 0),
        parentId: account.parentId ? String(account.parentId) : null,
        description: String(account.description || ""),
        isSystem: Boolean(account.isSystem),
        allowPosting: account.allowPosting !== false,
        protectedAccount: Boolean(account.protectedAccount),
        isActive: account.isActive !== false,
        mappedRoles: roles,
        isMapped: roles.length > 0,
        hasChildren: children.length > 0,
        activeChildCount: children.filter((child) => child.isActive !== false).length,
        createdAt: isoDate(account.createdAt),
        updatedAt: isoDate(account.updatedAt),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));

  const byType: Record<string, TypeSummary> = {};
  for (const type of ACCOUNT_TYPES) {
    byType[type] = { count: 0, active: 0, inactive: 0, balance: 0, openingBalance: 0 };
  }
  for (const view of views) {
    const bucket = byType[view.type] || (byType[view.type] = { count: 0, active: 0, inactive: 0, balance: 0, openingBalance: 0 });
    bucket.count += 1;
    if (view.isActive) bucket.active += 1;
    else bucket.inactive += 1;
    bucket.balance = roundMoney(bucket.balance + view.balance);
    bucket.openingBalance = roundMoney(bucket.openingBalance + view.openingBalance);
  }

  const templateCategories = Array.from(new Set(CHART_OF_ACCOUNTS_TEMPLATE.map((entry) => entry.category))).map((category) => {
    const entries = CHART_OF_ACCOUNTS_TEMPLATE.filter((entry) => entry.category === category);
    const missing = evaluation.missing.filter((entry) => entry.category === category).length;
    const conflicts = evaluation.conflicts.filter((conflict) => conflict.entry.category === category).length;
    return {
      category,
      total: entries.length,
      present: entries.length - missing - conflicts,
      missing,
      conflicts,
    };
  });

  return {
    accounts: views,
    tree: buildTree(views),
    summary: {
      total: views.length,
      active: views.filter((view) => view.isActive).length,
      inactive: views.filter((view) => !view.isActive).length,
      mapped: views.filter((view) => view.isMapped).length,
      balance: roundMoney(views.reduce((sum, view) => sum + view.balance, 0)),
      openingBalance: roundMoney(views.reduce((sum, view) => sum + view.openingBalance, 0)),
      byType,
    },
    warnings: collectWarnings(accounts, config, evaluation),
    template: {
      name: CHART_OF_ACCOUNTS_TEMPLATE_NAME,
      total: CHART_OF_ACCOUNTS_TEMPLATE.length,
      presentCount: evaluation.presentCount,
      missingCount: evaluation.missing.length,
      conflictCount: evaluation.conflicts.length,
      missing: evaluation.missing,
      conflicts: evaluation.conflicts,
      categories: templateCategories,
    },
    mapping: {
      configured: Boolean(config),
      enabled: Boolean(config?.enabled),
      mappedAccountCount: mapping.size,
      note: "Existing accounting mapping references are preserved. Initializing the template creates missing accounts only; it does not rename existing accounts or remap roles.",
    },
    canManage,
  };
}

export async function createLedgerAccount(
  input: Record<string, unknown>,
  actor: AuditActor,
): Promise<LeanLedgerAccount> {
  if (mongoose.connection.readyState !== 1) await connectDB();
  const code = normalizeCode(input.code);
  const name = normalizeName(input.name);
  const type = normalizeType(input.type);
  const nameBn = input.nameBn !== undefined ? normalizeOptionalText(input.nameBn, 160, "name_bn") : "";
  const description = input.description !== undefined ? normalizeOptionalText(input.description, 1000, "description") : "";
  const allowPosting = normalizeBoolean(input.allowPosting, "allow_posting") ?? true;
  const isActive = normalizeBoolean(input.isActive, "is_active") ?? true;
  const parentId = normalizeParentId(input.parentId);

  if (input.isSystem === true || input.protectedAccount === true) {
    throw new ChartOfAccountsError("immutable_field", "System and protected flags are managed by the default template only.");
  }
  if (
    Number(input.balance || 0) !== 0 ||
    Number(input.openingBalance || 0) !== 0 ||
    (input.openingBalanceDate !== undefined && input.openingBalanceDate !== null && input.openingBalanceDate !== "")
  ) {
    throw new ChartOfAccountsError(
      "opening_balance_use_opening_balances_workflow",
      "Opening balances and cached balances are managed through the Opening Balances workflow.",
    );
  }

  const accounts = await loadAccounts();
  assertUniqueCode(accounts, code);
  assertUniqueName(accounts, type, name);
  if (parentId) resolveParent(accounts, parentId, type, null);

  try {
    const created = await LedgerAccount.create({
      code,
      name,
      nameBn,
      type,
      openingBalance: 0,
      openingBalanceDate: null,
      balance: 0,
      parentId: parentId ? new mongoose.Types.ObjectId(parentId) : null,
      description,
      isSystem: false,
      allowPosting,
      protectedAccount: false,
      isActive,
      createdBy: actor.id,
      updatedBy: actor.id,
    });
    const lean = created.toObject() as unknown as LeanLedgerAccount;
    await recordTravelAudit({
      module: "accounting",
      entityType: "LedgerAccount",
      entityId: String(lean._id),
      action: "create_account",
      summary: `Created ledger account ${code} ${name}`,
      meta: { before: null, after: toAuditAccount(lean) },
      actorId: actor.id,
      actorName: actor.name,
    });
    return lean;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) {
      throw new ChartOfAccountsError("duplicate_code", `Account code ${code} already exists.`, 409);
    }
    throw err;
  }
}

export async function updateLedgerAccount(
  id: string,
  input: Record<string, unknown>,
  actor: AuditActor,
): Promise<{ account: LeanLedgerAccount; unchanged: boolean; action: string }> {
  if (!mongoose.isValidObjectId(id)) {
    throw new ChartOfAccountsError("invalid_account_id", "Invalid ledger account id.");
  }
  if (mongoose.connection.readyState !== 1) await connectDB();
  const accounts = await loadAccounts();
  const existing = accounts.find((account) => String(account._id) === id);
  if (!existing) throw new ChartOfAccountsError("account_not_found", "Ledger account not found.", 404);

  const config = await loadAccountingConfig();
  const mapping = mappingRoleMap(config);
  const mappedRoles = mapping.get(id) || [];
  const protectedFlags = Boolean(existing.isSystem) || Boolean(existing.protectedAccount);

  assertReadOnlyFields(input, existing);

  const currentCode = String(existing.code).trim();
  const currentName = String(existing.name);
  const currentNameBn = String(existing.nameBn || "");
  const currentDescription = String(existing.description || "");
  const currentType = String(existing.type);
  const currentParentId = existing.parentId ? String(existing.parentId) : null;
  const currentAllowPosting = existing.allowPosting !== false;
  const currentIsActive = existing.isActive !== false;

  const nextCode = input.code !== undefined ? normalizeCode(input.code) : currentCode;
  const nextName = input.name !== undefined ? normalizeName(input.name) : currentName;
  const nextNameBn = input.nameBn !== undefined ? normalizeOptionalText(input.nameBn, 160, "name_bn") : currentNameBn;
  const nextDescription = input.description !== undefined ? normalizeOptionalText(input.description, 1000, "description") : currentDescription;
  const nextType = input.type !== undefined ? normalizeType(input.type) : currentType;
  const nextAllowPosting =
    input.allowPosting !== undefined ? normalizeBoolean(input.allowPosting, "allow_posting") ?? currentAllowPosting : currentAllowPosting;
  const nextIsActive =
    input.isActive !== undefined ? normalizeBoolean(input.isActive, "is_active") ?? currentIsActive : currentIsActive;
  const nextParentId = input.parentId !== undefined ? normalizeParentId(input.parentId) : currentParentId;

  const codeChanged = nextCode !== currentCode;
  const nameChanged = nextName !== currentName;
  const nameBnChanged = nextNameBn !== currentNameBn;
  const descriptionChanged = nextDescription !== currentDescription;
  const typeChanged = nextType !== currentType;
  const allowPostingChanged = nextAllowPosting !== currentAllowPosting;
  const isActiveChanged = nextIsActive !== currentIsActive;
  const parentChanged = nextParentId !== currentParentId;

  if (
    !codeChanged &&
    !nameChanged &&
    !nameBnChanged &&
    !descriptionChanged &&
    !typeChanged &&
    !allowPostingChanged &&
    !isActiveChanged &&
    !parentChanged
  ) {
    return { account: existing, unchanged: true, action: "no_change" };
  }

  if (protectedFlags && (codeChanged || typeChanged)) {
    throw new ChartOfAccountsError("protected_account", "Account code and type cannot be changed for a system or protected account.", 403);
  }

  if (codeChanged) assertUniqueCode(accounts, nextCode, id);
  if (nameChanged || typeChanged) assertUniqueName(accounts, nextType, nextName, id);

  if (typeChanged) {
    if (mappedRoles.length) {
      throw new ChartOfAccountsError(
        "account_in_use_by_mapping",
        "This account is referenced by the accounting mapping. Remap it before changing its type.",
        409,
      );
    }
    const children = accounts.filter((account) => account.parentId && String(account.parentId) === id);
    if (children.length) {
      throw new ChartOfAccountsError("account_has_children", "Change or remove child accounts before changing this account's type.", 409);
    }
    if (Number(existing.openingBalance || 0) !== 0 || Number(existing.balance || 0) !== 0) {
      throw new ChartOfAccountsError("account_has_financial_activity", "Accounts with balances or approved openings cannot change type.", 409);
    }
    const hasPosted = await JournalEntry.exists({
      status: "posted",
      "lines.accountId": new mongoose.Types.ObjectId(id),
    });
    if (hasPosted) {
      throw new ChartOfAccountsError("account_has_financial_activity", "Accounts with posted journal entries cannot change type.", 409);
    }
  }

  if (isActiveChanged && nextIsActive === false) {
    if (protectedFlags) {
      throw new ChartOfAccountsError("protected_account", "System and protected accounts cannot be deactivated.", 403);
    }
    if (mappedRoles.length) {
      throw new ChartOfAccountsError(
        "account_in_use_by_mapping",
        "This account is referenced by the accounting mapping and cannot be deactivated.",
        409,
      );
    }
    const activeChildren = accounts.filter(
      (account) => account.parentId && String(account.parentId) === id && account.isActive !== false,
    );
    if (activeChildren.length) {
      throw new ChartOfAccountsError("account_has_active_children", "Deactivate or reparent active child accounts first.", 409);
    }
  }

  if (allowPostingChanged && nextAllowPosting === false && mappedRoles.length > 0) {
    throw new ChartOfAccountsError(
      "account_in_use_by_mapping",
      "This account is referenced by the accounting mapping. Remap it before disabling direct posting.",
      409,
    );
  }

  if (nextParentId) {
    if (nextParentId === id) {
      throw new ChartOfAccountsError("parent_self", "An account cannot be its own parent.");
    }
    const activating = currentIsActive === false && nextIsActive === true;
    if (parentChanged || typeChanged || activating) {
      resolveParent(accounts, nextParentId, nextType, id);
    }
  }

  const $set: Record<string, unknown> = {};
  if (codeChanged) $set.code = nextCode;
  if (nameChanged) $set.name = nextName;
  if (nameBnChanged) $set.nameBn = nextNameBn;
  if (descriptionChanged) $set.description = nextDescription;
  if (typeChanged) $set.type = nextType;
  if (allowPostingChanged) $set.allowPosting = nextAllowPosting;
  if (isActiveChanged) $set.isActive = nextIsActive;
  if (parentChanged) $set.parentId = nextParentId ? new mongoose.Types.ObjectId(nextParentId) : null;
  $set.updatedBy = actor.id;

  let updated: LeanLedgerAccount;
  try {
    updated = (await LedgerAccount.findByIdAndUpdate(id, { $set }, { new: true, runValidators: true }).lean()) as unknown as LeanLedgerAccount;
  } catch (err: unknown) {
    if ((err as { code?: number })?.code === 11000) {
      throw new ChartOfAccountsError("duplicate_code", `Account code ${nextCode} already exists.`, 409);
    }
    throw err;
  }
  if (!updated) throw new ChartOfAccountsError("account_not_found", "Ledger account not found.", 404);

  const action = isActiveChanged ? (nextIsActive ? "activate_account" : "deactivate_account") : "update_account";
  const summary =
    action === "activate_account"
      ? `Activated ledger account ${nextCode} ${nextName}`
      : action === "deactivate_account"
        ? `Deactivated ledger account ${nextCode} ${nextName}`
        : `Updated ledger account ${nextCode} ${nextName}`;
  await recordTravelAudit({
    module: "accounting",
    entityType: "LedgerAccount",
    entityId: id,
    action,
    summary,
    meta: {
      before: toAuditAccount(existing),
      after: toAuditAccount(updated),
      changes: Object.keys($set).filter((key) => key !== "updatedBy"),
    },
    actorId: actor.id,
    actorName: actor.name,
  });
  return { account: updated, unchanged: false, action };
}

export type InitializeTemplateResult = {
  dryRun: boolean;
  template: string;
  totalTemplate: number;
  existingCount: number;
  conflictCount: number;
  wouldCreate: Array<{ code: string; name: string; type: string; category: string }>;
  created: Array<{ _id: string; code: string; name: string; type: string }>;
  createdCount: number;
  skippedByCode: number;
  skippedByName: number;
  conflicts: TemplateConflict[];
  skippedRace: number;
};

export async function initializeDefaultChartOfAccounts(options: {
  dryRun: boolean;
  actorId: string;
  actorName: string;
}): Promise<InitializeTemplateResult> {
  if (mongoose.connection.readyState !== 1) await connectDB();
  const accounts = await loadAccounts();
  const evaluation = evaluateTemplate(accounts);
  const wouldCreate = evaluation.missing.map((entry) => ({
    code: entry.code,
    name: entry.name,
    type: entry.type,
    category: entry.category,
  }));
  const base = {
    dryRun: options.dryRun,
    template: CHART_OF_ACCOUNTS_TEMPLATE_NAME,
    totalTemplate: CHART_OF_ACCOUNTS_TEMPLATE.length,
    existingCount: evaluation.presentCount,
    conflictCount: evaluation.conflicts.length,
    wouldCreate,
    skippedByCode: evaluation.presentByCode.length,
    skippedByName: evaluation.presentByName.length,
    conflicts: evaluation.conflicts,
  };

  if (options.dryRun) {
    return { ...base, created: [], createdCount: 0, skippedRace: 0 };
  }

  const created: InitializeTemplateResult["created"] = [];
  let skippedRace = 0;

  for (const entry of evaluation.missing) {
    try {
      const doc = await LedgerAccount.create({
        code: entry.code,
        name: entry.name,
        nameBn: entry.nameBn || "",
        type: entry.type,
        openingBalance: 0,
        openingBalanceDate: null,
        balance: 0,
        parentId: null,
        description: entry.description || "",
        isSystem: true,
        allowPosting: entry.allowPosting !== false,
        protectedAccount: true,
        isActive: true,
        createdBy: options.actorId,
        updatedBy: options.actorId,
      });
      const lean = doc.toObject() as unknown as LeanLedgerAccount;
      created.push({ _id: String(lean._id), code: entry.code, name: entry.name, type: entry.type });
      await recordTravelAudit({
        module: "accounting",
        entityType: "LedgerAccount",
        entityId: String(lean._id),
        action: "create_default_account",
        summary: `Created default system ledger account ${entry.code} ${entry.name}`,
        meta: { template: CHART_OF_ACCOUNTS_TEMPLATE_NAME, category: entry.category, before: null, after: toAuditAccount(lean) },
        actorId: options.actorId,
        actorName: options.actorName,
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        skippedRace += 1;
        continue;
      }
      throw err;
    }
  }

  if (created.length > 0) {
    await recordTravelAudit({
      module: "accounting",
      entityType: "LedgerAccount",
      entityId: "default-chart-of-accounts-template",
      action: "initialize_default_template",
      summary: `Initialized ${CHART_OF_ACCOUNTS_TEMPLATE_NAME} (${created.length} account(s) created)`,
      meta: {
        template: CHART_OF_ACCOUNTS_TEMPLATE_NAME,
        created: created.map((row) => ({ id: row._id, code: row.code, name: row.name })),
        skippedExistingByCode: evaluation.presentByCode.length,
        skippedExistingByName: evaluation.presentByName.length,
        skippedRace,
        conflicts: evaluation.conflicts.map((conflict) => ({
          code: conflict.entry.code,
          name: conflict.entry.name,
          type: conflict.entry.type,
          existingCode: conflict.existing.code,
          existingType: conflict.existing.type,
        })),
      },
      actorId: options.actorId,
      actorName: options.actorName,
    });
  }

  return { ...base, created, createdCount: created.length, skippedRace };
}
