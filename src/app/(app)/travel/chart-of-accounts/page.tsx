"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Pencil, Plus, Power, RefreshCw, Search, Sparkles } from "lucide-react";
import { AlertBanner, Field, FilterBar, Modal, PageHeader } from "@/components/ui";
import { fmtDate, moneyTk } from "@/components/travel/TravelUI";

type AccountType = "asset" | "liability" | "equity" | "income" | "expense";

const ACCOUNT_TYPE_ORDER: AccountType[] = ["asset", "liability", "equity", "income", "expense"];
const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  asset: "Asset",
  liability: "Liability",
  equity: "Equity",
  income: "Income",
  expense: "Expense",
};

type AccountRow = {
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
};

type AccountNode = AccountRow & { children?: AccountNode[] };
type TreeRow = AccountNode & { depth: number };

type TemplateEntry = { code: string; name: string; type: string; category: string; allowPosting?: boolean };
type TemplateConflict = {
  entry: TemplateEntry;
  existing: { _id: string; code: string; name: string; type: string; isActive: boolean };
};
type CoaWarning = { code: string; message: string; severity: "warning" | "info"; accountId?: string; accountCode?: string };
type TypeSummary = { count: number; active: number; inactive: number; balance: number; openingBalance: number };

type CoaData = {
  accounts: AccountRow[];
  tree: AccountNode[];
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
    missing: TemplateEntry[];
    conflicts: TemplateConflict[];
    categories: Array<{ category: string; total: number; present: number; missing: number; conflicts: number }>;
  };
  mapping: { configured: boolean; enabled: boolean; mappedAccountCount: number; note: string };
  canManage: boolean;
};

type AccountForm = {
  code: string;
  name: string;
  nameBn: string;
  type: AccountType;
  parentId: string;
  description: string;
  allowPosting: boolean;
};

function emptyForm(): AccountForm {
  return { code: "", name: "", nameBn: "", type: "asset", parentId: "", description: "", allowPosting: true };
}

function flattenTree(nodes: AccountNode[], depth = 0, out: TreeRow[] = []): TreeRow[] {
  for (const node of nodes) {
    out.push({ ...node, depth });
    if (node.children?.length) flattenTree(node.children, depth + 1, out);
  }
  return out;
}

function errorMessage(err: unknown, fallback: string) {
  return err instanceof Error ? err.message : fallback;
}

const BADGE = "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide";

export default function ChartOfAccountsPage() {
  const [data, setData] = useState<CoaData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [activeFilter, setActiveFilter] = useState("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AccountForm>(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const [busyId, setBusyId] = useState("");
  const [initializing, setInitializing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/travel/accounting/chart-of-accounts", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Failed to load the chart of accounts.");
      setData(json.data as CoaData);
    } catch (err) {
      setError(errorMessage(err, "Failed to load the chart of accounts."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const editing = useMemo(
    () => (editingId && data ? data.accounts.find((account) => account._id === editingId) || null : null),
    [data, editingId],
  );
  const editingLocked = Boolean(editing && (editing.isSystem || editing.protectedAccount));

  const accountById = useMemo(() => {
    const map = new Map<string, AccountRow>();
    for (const account of data?.accounts || []) map.set(account._id, account);
    return map;
  }, [data]);

  const allRows = useMemo(() => flattenTree(data?.tree || []), [data]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (typeFilter !== "all" && row.type !== typeFilter) return false;
      if (activeFilter === "active" && !row.isActive) return false;
      if (activeFilter === "inactive" && row.isActive) return false;
      if (!query) return true;
      return (
        row.code.toLowerCase().includes(query) ||
        row.name.toLowerCase().includes(query) ||
        row.nameBn.toLowerCase().includes(query)
      );
    });
  }, [allRows, search, typeFilter, activeFilter]);

  const descendantsOfEditing = useMemo(() => {
    const ids = new Set<string>();
    if (!editingId || !data) return ids;
    let changed = true;
    while (changed) {
      changed = false;
      for (const account of data.accounts) {
        if (!account.parentId) continue;
        if (account.parentId !== editingId && !ids.has(account.parentId)) continue;
        if (!ids.has(account._id)) {
          ids.add(account._id);
          changed = true;
        }
      }
    }
    return ids;
  }, [data, editingId]);

  const parentOptions = useMemo(() => {
    if (!data) return [];
    const currentParentId = editing?.parentId || "";
    return data.accounts
      .filter((account) => {
        if (account.type !== form.type) return false;
        if (editingId && account._id === editingId) return false;
        if (descendantsOfEditing.has(account._id)) return false;
        if (account.isActive === false && account._id !== currentParentId) return false;
        return true;
      })
      .sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  }, [data, editing, editingId, form.type, descendantsOfEditing]);

  const missingTemplate = data?.template.missing || [];
  const templateConflicts = data?.template.conflicts || [];
  const templateNeedsAttention =
    Boolean(data) &&
    (missingTemplate.length > 0 ||
      templateConflicts.length > 0 ||
      (data?.warnings || []).some((warning) => warning.code === "default_account_inactive"));
  const visibleWarnings = data?.warnings || [];

  function clearFilters() {
    setSearch("");
    setTypeFilter("all");
    setActiveFilter("all");
  }

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setFormError("");
    setModalOpen(true);
  }

  function openEdit(row: AccountRow) {
    setEditingId(row._id);
    setForm({
      code: row.code,
      name: row.name,
      nameBn: row.nameBn || "",
      type: row.type as AccountType,
      parentId: row.parentId || "",
      description: row.description || "",
      allowPosting: row.allowPosting,
    });
    setFormError("");
    setModalOpen(true);
  }

  function closeModal() {
    if (saving) return;
    setModalOpen(false);
    setEditingId(null);
    setFormError("");
  }

  async function saveAccount(e: FormEvent) {
    e.preventDefault();
    if (!data?.canManage) {
      setFormError("Finance manage permission is required to change the chart of accounts.");
      return;
    }
    setSaving(true);
    setFormError("");
    setError("");
    setMessage("");
    try {
      const payload = {
        code: form.code.trim(),
        name: form.name.trim(),
        nameBn: form.nameBn.trim(),
        type: form.type,
        parentId: form.parentId || null,
        description: form.description.trim(),
        allowPosting: form.allowPosting,
      };
      const res = await fetch(
        editingId
          ? `/api/travel/accounting/chart-of-accounts/${editingId}`
          : "/api/travel/accounting/chart-of-accounts",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Could not save the account.");
      setMessage(
        editingId
          ? `Account ${payload.code} ${payload.name} updated.`
          : `Account ${payload.code} ${payload.name} created.`,
      );
      setModalOpen(false);
      setEditingId(null);
      await load();
    } catch (err) {
      setFormError(errorMessage(err, "Could not save the account."));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(row: AccountRow, isActive: boolean) {
    if (!isActive) {
      const confirmed = window.confirm(
        `Deactivate ${row.code} ${row.name}? Existing journals and balances stay intact; no account is deleted.`,
      );
      if (!confirmed) return;
    }
    setBusyId(row._id);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`/api/travel/accounting/chart-of-accounts/${row._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Account status update failed.");
      setMessage(
        isActive
          ? `${row.code} ${row.name} activated.`
          : `${row.code} ${row.name} deactivated. Existing postings were not changed.`,
      );
      await load();
    } catch (err) {
      setError(errorMessage(err, "Account status update failed."));
    } finally {
      setBusyId("");
    }
  }

  async function initializeTemplate() {
    if (!data?.canManage) {
      setError("Finance manage permission is required to initialize the default template.");
      return;
    }
    if (missingTemplate.length === 0) {
      setMessage("No missing default template accounts to create.");
      return;
    }
    const confirmed = window.confirm(
      `Create ${missingTemplate.length} missing default system account(s)? Existing accounts are preserved; nothing is renamed or remapped.`,
    );
    if (!confirmed) return;
    const typed = window.prompt("Type INITIALIZE to confirm creating the default Chart of Accounts template.");
    if (typed !== "INITIALIZE") {
      setError("Initialization cancelled. Type INITIALIZE exactly to proceed.");
      return;
    }
    setInitializing(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/travel/accounting/chart-of-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "initialize_default_template", confirm: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Template initialization failed.");
      const createdCount = Number(json.data?.createdCount || 0);
      const conflictCount = Number(json.data?.conflictCount || 0);
      setMessage(
        `Default template processed: ${createdCount} account(s) created.${
          conflictCount ? ` ${conflictCount} code conflict(s) were left unchanged.` : ""
        } Existing accounts were not renamed or remapped.`,
      );
      await load();
    } catch (err) {
      setError(errorMessage(err, "Template initialization failed."));
    } finally {
      setInitializing(false);
    }
  }

  const summary = data?.summary;

  return (
    <div className="gp-desk">
      <PageHeader
        kicker="Shukran Air International · Accounting"
        title="Chart of Accounts"
        subtitle="Ledger hierarchy, opening balances, posting flags and the default travel accounting template."
        stats={
          summary
            ? [
                { label: "Accounts", value: summary.total },
                { label: "Active", value: summary.active },
                { label: "Template", value: `${data?.template.presentCount || 0}/${data?.template.total || 0}` },
              ]
            : undefined
        }
        actions={
          <>
            <Link href="/travel/accounting-controls" className="gp-btn gp-btn-ghost">
              <ArrowLeft className="h-4 w-4" /> Controls
            </Link>
            <Link href="/travel/opening-balances" className="gp-btn gp-btn-ghost">
              Opening Balances
            </Link>
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => void load()} disabled={loading}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </button>
            {data?.canManage ? (
              <button type="button" className="gp-btn gp-btn-primary" onClick={openCreate}>
                <Plus className="h-4 w-4" /> New Account
              </button>
            ) : null}
          </>
        }
      />

      {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}
      {message ? <AlertBanner tone="success" message={message} onClose={() => setMessage("")} /> : null}

      {loading && !data ? <div className="dash-panel p-6 text-sm text-[#64748B]">Loading chart of accounts...</div> : null}

      {templateNeedsAttention ? (
        <section className="dash-panel mb-4 space-y-3 border-l-4 border-l-amber-500 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="max-w-3xl">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]">
                <AlertTriangle className="h-4 w-4 text-amber-600" /> Default Chart of Accounts Template
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
                {missingTemplate.length > 0
                  ? `${missingTemplate.length} of ${data?.template.total || 0} default system account(s) are missing.`
                  : "All default template accounts are present."}
                {templateConflicts.length > 0 ? ` ${templateConflicts.length} code conflict(s) need review.` : ""}{" "}
                Existing accounts are never renamed, remapped, or modified by this action.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {data?.canManage ? (
                <button
                  type="button"
                  className="gp-btn gp-btn-primary text-xs"
                  disabled={initializing || missingTemplate.length === 0}
                  title={
                    missingTemplate.length === 0
                      ? "No missing template accounts to initialize."
                      : "Requires confirmation and creates missing system accounts only."
                  }
                  onClick={() => void initializeTemplate()}
                >
                  <Sparkles className="h-4 w-4" /> {initializing ? "Initializing..." : "Initialize default template"}
                </button>
              ) : (
                <span className="text-[11px] font-semibold text-[#64748B]">Finance manage permission required.</span>
              )}
            </div>
          </div>

          {missingTemplate.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {missingTemplate.map((entry) => (
                <div key={entry.code} className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs">
                  <span className="font-mono font-bold text-[#0F172A]">{entry.code}</span>{" "}
                  <span className="font-semibold text-[#0F172A]">{entry.name}</span>
                  <div className="mt-0.5 text-[11px] text-[#64748B]">
                    {entry.category} · {ACCOUNT_TYPE_LABELS[entry.type] || entry.type}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {templateConflicts.length > 0 ? (
            <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {templateConflicts.map((conflict) => (
                <p key={conflict.entry.code}>
                  Template code <span className="font-mono font-bold">{conflict.entry.code}</span> ({conflict.entry.name},{" "}
                  {conflict.entry.type}) is already used by {conflict.existing.code} {conflict.existing.name} (
                  {conflict.existing.type}). It was left unchanged.
                </p>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {visibleWarnings.length > 0 ? (
        <section className="dash-panel mb-4 space-y-2 p-4">
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#0F172A]">
            <AlertTriangle className="h-4 w-4 text-amber-600" /> Validation warnings
            <span className="text-xs font-medium text-[#64748B]">({visibleWarnings.length})</span>
          </h2>
          <ul className="max-h-44 space-y-1 overflow-y-auto pr-1 text-xs leading-relaxed text-[#475569]">
            {visibleWarnings.map((warning, index) => (
              <li key={`${warning.code}-${warning.accountId || ""}-${index}`} className="flex gap-2">
                <span
                  className={`mt-0.5 shrink-0 rounded px-1 text-[10px] font-bold uppercase ${
                    warning.severity === "info" ? "bg-sky-100 text-sky-700" : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {warning.severity === "info" ? "Info" : "Check"}
                </span>
                <span>{warning.message}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {data ? (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {ACCOUNT_TYPE_ORDER.map((type) => {
            const bucket = data.summary.byType[type] || { count: 0, active: 0, inactive: 0, balance: 0, openingBalance: 0 };
            return (
              <button
                type="button"
                key={type}
                onClick={() => setTypeFilter(typeFilter === type ? "all" : type)}
                title={`Filter accounts by ${ACCOUNT_TYPE_LABELS[type]} type`}
                className={`dash-panel p-3 text-left transition ${
                  typeFilter === type ? "ring-2 ring-[#0EA5E9]" : ""
                }`}
              >
                <p className="text-[11px] font-extrabold uppercase tracking-wide text-[#64748B]">
                  {ACCOUNT_TYPE_LABELS[type]}
                </p>
                <p className="mt-1 text-lg font-extrabold leading-none text-[#0F172A]">{bucket.count}</p>
                <p className="mt-1 text-[11px] text-[#64748B]">
                  Active {bucket.active} · Inactive {bucket.inactive}
                </p>
                <p className="mt-1 text-xs font-semibold text-[#0F172A]">Balance {moneyTk(bucket.balance)}</p>
              </button>
            );
          })}
        </div>
      ) : null}

      <FilterBar>
        <Field label="Search">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
            <input
              className="gp-input pl-8"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Code, name or Bengali name"
            />
          </div>
        </Field>
        <Field label="Account type">
          <select className="gp-input" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="all">All types</option>
            {ACCOUNT_TYPE_ORDER.map((type) => (
              <option key={type} value={type}>
                {ACCOUNT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select className="gp-input" value={activeFilter} onChange={(e) => setActiveFilter(e.target.value)}>
            <option value="all">All accounts</option>
            <option value="active">Active only</option>
            <option value="inactive">Inactive only</option>
          </select>
        </Field>
        <div className="flex items-end">
          <button type="button" className="gp-btn gp-btn-ghost" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      </FilterBar>

      <section className="dash-panel space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F172A]">Ledger Accounts</h2>
            <p className="text-xs text-[#64748B]">
              Showing {rows.length} of {data?.accounts.length || 0} accounts. Balances are the ledger&apos;s cached
              balances; opening balances are managed through the Opening Balances workflow.
            </p>
          </div>
          <p className="text-[11px] text-[#64748B]">
            {data?.mapping.mappedAccountCount || 0} account(s) referenced by the accounting mapping.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="gp-table min-w-[1150px]">
            <thead>
              <tr>
                <th>Code</th>
                <th>Account</th>
                <th>Type</th>
                <th>Parent</th>
                <th>Flags</th>
                <th className="text-right">Opening Balance</th>
                <th className="text-right">Balance</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td colSpan={9} className="text-center text-xs text-slate-500">
                    Loading accounts...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center text-xs text-slate-500">
                    No accounts match the current filters.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const parent = row.parentId ? accountById.get(row.parentId) : null;
                  const protectedAccount = row.isSystem || row.protectedAccount;
                  const deactivateBlocked = protectedAccount || row.isMapped || row.activeChildCount > 0;
                  const parentInactive = row.parentId ? accountById.get(row.parentId)?.isActive === false : false;
                  const deactivateTitle = protectedAccount
                    ? "System and protected accounts cannot be deactivated."
                    : row.isMapped
                      ? "This account is referenced by the accounting mapping."
                      : row.activeChildCount > 0
                        ? "Deactivate or reparent active child accounts first."
                        : "Deactivate account";
                  return (
                    <tr key={row._id} className={row.isActive ? "" : "opacity-70"}>
                      <td className="font-mono font-bold">{row.code}</td>
                      <td>
                        <div style={{ paddingLeft: `${row.depth * 18}px` }}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.depth > 0 ? <span className="text-[#94A3B8]">↳</span> : null}
                            <span className="font-semibold text-[#0F172A]">{row.name}</span>
                          </div>
                          {row.nameBn ? <div className="mt-0.5 text-[11px] text-[#64748B]">{row.nameBn}</div> : null}
                        </div>
                      </td>
                      <td>{ACCOUNT_TYPE_LABELS[row.type] || row.type}</td>
                      <td className="text-xs text-[#64748B]">
                        {parent ? `${parent.code} ${parent.name}` : "—"}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {row.isSystem ? (
                            <span className={`${BADGE} border-slate-300 bg-slate-100 text-slate-700`}>System</span>
                          ) : null}
                          {row.protectedAccount ? (
                            <span className={`${BADGE} border-amber-300 bg-amber-50 text-amber-700`}>Protected</span>
                          ) : null}
                          {!row.allowPosting ? (
                            <span className={`${BADGE} border-rose-300 bg-rose-50 text-rose-700`}>No posting</span>
                          ) : null}
                          {row.isMapped ? (
                            <span
                              title={row.mappedRoles.join(", ")}
                              className={`${BADGE} border-sky-300 bg-sky-50 text-sky-700`}
                            >
                              Mapped
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="text-right">
                        <div className="gp-money">{moneyTk(row.openingBalance)}</div>
                        {row.openingBalanceDate ? (
                          <div className="text-[11px] text-[#64748B]">{fmtDate(row.openingBalanceDate)}</div>
                        ) : null}
                      </td>
                      <td className="gp-money text-right font-bold">{moneyTk(row.balance)}</td>
                      <td>
                        {row.isActive ? (
                          <span className={`${BADGE} border-emerald-300 bg-emerald-50 text-emerald-700`}>Active</span>
                        ) : (
                          <span className={`${BADGE} border-slate-300 bg-slate-100 text-slate-500`}>Inactive</span>
                        )}
                      </td>
                      <td className="text-right">
                        {data?.canManage ? (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                              onClick={() => openEdit(row)}
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </button>
                            {row.isActive ? (
                              <button
                                type="button"
                                className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                                disabled={busyId === row._id || deactivateBlocked}
                                title={deactivateTitle}
                                onClick={() => void toggleActive(row, false)}
                              >
                                <Power className="h-3.5 w-3.5" /> {busyId === row._id ? "..." : "Deactivate"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="gp-btn gp-btn-ghost px-2 py-1 text-[11px]"
                                disabled={busyId === row._id || parentInactive}
                                title={parentInactive ? "Parent account is inactive." : "Activate account"}
                                onClick={() => void toggleActive(row, true)}
                              >
                                <Power className="h-3.5 w-3.5" /> {busyId === row._id ? "..." : "Activate"}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">View only</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <p className="text-[11px] leading-relaxed text-[#64748B]">{data?.mapping.note}</p>
      </section>

      <Modal
        open={modalOpen}
        title={editingId ? `Edit Ledger Account${editing ? ` · ${editing.code}` : ""}` : "New Ledger Account"}
        onClose={closeModal}
        wide
      >
        <form onSubmit={saveAccount} className="space-y-3">
          {formError ? <AlertBanner tone="error" message={formError} /> : null}
          {editingLocked ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              This is a system or protected account. Its code and type are locked; it cannot be deactivated.
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code *">
              <input
                required
                className="gp-input font-mono"
                value={form.code}
                maxLength={4}
                placeholder="e.g. 1234"
                disabled={editingLocked}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
              />
            </Field>
            <Field label="Type *">
              <select
                required
                className="gp-input"
                value={form.type}
                disabled={editingLocked}
                onChange={(e) => setForm({ ...form, type: e.target.value as AccountType, parentId: "" })}
              >
                {ACCOUNT_TYPE_ORDER.map((type) => (
                  <option key={type} value={type}>
                    {ACCOUNT_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Name *">
              <input
                required
                className="gp-input"
                value={form.name}
                maxLength={160}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </Field>
            <Field label="Name (Bangla)">
              <input
                className="gp-input"
                value={form.nameBn}
                maxLength={160}
                onChange={(e) => setForm({ ...form, nameBn: e.target.value })}
              />
            </Field>
            <Field label="Parent account">
              <select
                className="gp-input"
                value={form.parentId}
                onChange={(e) => setForm({ ...form, parentId: e.target.value })}
              >
                <option value="">No parent (top level)</option>
                {parentOptions.map((account) => (
                  <option key={account._id} value={account._id}>
                    {account.code} {account.name}
                    {account.isActive === false ? " (inactive)" : ""}
                  </option>
                ))}
              </select>
            </Field>
            <div className="space-y-1.5">
              <span className="gp-field-label">Direct posting</span>
              <label className="flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#334155]">
                <input
                  type="checkbox"
                  checked={form.allowPosting}
                  onChange={(e) => setForm({ ...form, allowPosting: e.target.checked })}
                />
                Allow posting directly to this account
              </label>
            </div>
          </div>

          <Field label="Description">
            <textarea
              className="gp-input"
              rows={2}
              value={form.description}
              maxLength={1000}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>

          {editing ? (
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs leading-relaxed text-[#475569]">
              <p>
                Opening balance: <span className="font-bold text-[#0F172A]">{moneyTk(editing.openingBalance)}</span>
                {editing.openingBalanceDate ? ` as of ${fmtDate(editing.openingBalanceDate)}` : ""}. Cached balance:{" "}
                <span className="font-bold text-[#0F172A]">{moneyTk(editing.balance)}</span>.
              </p>
              <p className="mt-1">
                Opening balances are read-only here. Use the{" "}
                <Link href="/travel/opening-balances" className="font-semibold text-[#0EA5E9] underline">
                  Opening Balances
                </Link>{" "}
                workflow for approved changes.
              </p>
            </div>
          ) : (
            <p className="text-xs text-[#64748B]">
              New accounts start with a zero opening balance. Use the Opening Balances workflow after creation.
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={closeModal} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={saving}>
              {saving ? "Saving..." : editingId ? "Save changes" : "Create account"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
