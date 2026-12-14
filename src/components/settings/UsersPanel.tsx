"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Users,
  UserPlus,
  Search,
  Pencil,
  KeyRound,
  Power,
  ShieldCheck,
  X,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  RefreshCw,
} from "lucide-react";
import { ACTION_LABELS, flattenModules, moduleNodeByKey, type ActionKey } from "@/lib/access/registry";

type Row = {
  id: string;
  name: string;
  email: string;
  role: string;
  phone: string;
  isActive: boolean;
  locationIds: string[];
  createdAt: string | null;
  updatedAt: string | null;
};
type RoleOpt = { key: string; name: string; isSystem: boolean; compatRole: string; userCount: number };
type UserForm = { id?: string; name: string; email: string; phone: string; role: string; password: string; confirmPassword: string; isActive: boolean; locationId: string };

const EMPTY_FORM: UserForm = { name: "", email: "", phone: "", role: "viewer", password: "", confirmPassword: "", isActive: true, locationId: "" };

const ERROR_TEXT: Record<string, string> = {
  email_exists: "This login email is already in use.",
  invalid_email: "Enter a valid email address.",
  password_too_short: "Password must be at least 8 characters.",
  password_too_weak: "Password needs at least one letter and one number.",
  password_mismatch: "The two passwords do not match.",
  name_required: "Enter the user's full name.",
  invalid_role: "Choose a valid role.",
  last_admin_protected: "The last active administrator cannot be deactivated or demoted.",
  cannot_deactivate_self: "You cannot deactivate your own account.",
  forbidden: "You do not have permission to perform this action.",
  user_exists: "This user already exists.",
};

const MODULE_LABEL: Record<string, string> = Object.fromEntries(flattenModules().map((m) => [m.key, m.label]));

function initials(name: string) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "U";
}
function fmtDate(value: string | null) {
  if (!value) return "—";
  try {
    return new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "—";
  }
}

export default function UsersPanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(8);
  const [summary, setSummary] = useState<{ totalUsers: number; activeUsers: number; inactiveUsers: number; availableRoles: number } | null>(null);
  const [roles, setRoles] = useState<RoleOpt[]>([]);
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [locations, setLocations] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showRoles, setShowRoles] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<UserForm>(EMPTY_FORM);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [resetFor, setResetFor] = useState<Row | null>(null);
  const [resetPw, setResetPw] = useState({ password: "", confirmPassword: "" });
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState("");
  const [effectiveFor, setEffectiveFor] = useState<Row | null>(null);
  const [effective, setEffective] = useState<Record<string, unknown> | null>(null);
  const [effectiveError, setEffectiveError] = useState("");
  const [effectiveLoading, setEffectiveLoading] = useState(false);
  const [togglingId, setTogglingId] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (debouncedQ) params.set("q", debouncedQ);
      if (roleFilter) params.set("role", roleFilter);
      if (statusFilter) params.set("status", statusFilter);
      const res = await fetch(`/api/settings/users?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setRows(json.data || []);
      setTotal(Number(json.total || 0));
      setSummary(json.summary || null);
      setRoles(json.roles || []);
      setRoleCounts(json.roleCounts || {});
      setLocations(json.locations || []);
      setCanManage(Boolean(json.canManage));
      setError("");
    } catch (err) {
      const code = err instanceof Error ? err.message : "error";
      setError(code === "forbidden" ? "Your role does not have permission to view users." : "Could not load users. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [page, limit, debouncedQ, roleFilter, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const roleName = useCallback((key: string) => roles.find((r) => r.key === key)?.name || key, [roles]);
  const roleOptions = useMemo(() => roles.map((r) => ({ key: r.key, label: r.name })), [roles]);
  const pages = Math.max(1, Math.ceil(total / limit));

  function openAdd() {
    setForm({ ...EMPTY_FORM, role: roles[0]?.key || "viewer" });
    setFormError("");
    setFormOpen(true);
  }
  function openEdit(row: Row) {
    setForm({
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone || "",
      role: row.role,
      password: "",
      confirmPassword: "",
      isActive: row.isActive,
      locationId: row.locationIds?.[0] || "",
    });
    setFormError("");
    setFormOpen(true);
  }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    setFormBusy(true);
    setFormError("");
    try {
      const editing = Boolean(form.id);
      const payload: Record<string, unknown> = {
        name: form.name,
        email: form.email,
        phone: form.phone,
        role: form.role,
        isActive: form.isActive,
        locationIds: form.locationId ? [form.locationId] : [],
      };
      if (!editing) {
        payload.password = form.password;
        payload.confirmPassword = form.confirmPassword;
      } else if (form.password || form.confirmPassword) {
        payload.password = form.password;
        payload.confirmPassword = form.confirmPassword;
      }
      const res = await fetch(editing ? `/api/settings/users/${form.id}` : "/api/settings/users", {
        method: editing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      let okText = editing ? "User updated." : "User created.";
      if (editing && form.password) {
        const pw = await resetPasswordInternal(form.id!, form.password, form.confirmPassword);
        if (pw) okText = "User updated. Password reset and existing sessions invalidated.";
      }
      setFormOpen(false);
      setNotice(okText);
      await load();
    } catch (err) {
      const code = err instanceof Error ? err.message : "error";
      setFormError(ERROR_TEXT[code] || "Could not save the user. Check the details and try again.");
    } finally {
      setFormBusy(false);
    }
  }

  async function resetPasswordInternal(id: string, password: string, confirmPassword?: string) {
    const res = await fetch(`/api/settings/users/${id}/password`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password, confirmPassword: confirmPassword ?? password }),
    });
    if (!res.ok) return false;
    return true;
  }

  async function submitReset(e: React.FormEvent) {
    e.preventDefault();
    if (!resetFor) return;
    setResetBusy(true);
    setResetError("");
    try {
      const ok = await resetPasswordInternal(resetFor.id, resetPw.password, resetPw.confirmPassword);
      if (!ok) {
        setResetError("Password reset failed. Use at least 8 characters with a letter and a number.");
        return;
      }
      setNotice(`Password reset for ${resetFor.name}. Existing sessions for this user were invalidated.`);
      setResetFor(null);
      setResetPw({ password: "", confirmPassword: "" });
      await load();
    } finally {
      setResetBusy(false);
    }
  }

  async function toggleActive(row: Row) {
    if (!canManage) return;
    const next = !row.isActive;
    if (!next && !window.confirm(`Deactivate ${row.name}? They will be signed out and cannot sign in until reactivated.`)) return;
    setTogglingId(row.id);
    setError("");
    try {
      const res = await fetch(`/api/settings/users/${row.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: next }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setNotice(next ? `${row.name} activated.` : `${row.name} deactivated. Their existing sessions stop working immediately.`);
      await load();
    } catch (err) {
      const code = err instanceof Error ? err.message : "error";
      setError(ERROR_TEXT[code] || "Could not change the account status.");
    } finally {
      setTogglingId("");
    }
  }

  async function openEffective(row: Row) {
    setEffectiveFor(row);
    setEffective(null);
    setEffectiveError("");
    setEffectiveLoading(true);
    try {
      const res = await fetch(`/api/settings/users/${row.id}/effective`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setEffective(json);
    } catch {
      setEffectiveError("Could not load effective permissions for this user.");
    } finally {
      setEffectiveLoading(false);
    }
  }

  const overrides = useMemo(() => {
    const acc = effective as { access?: { overrides?: Array<{ key: string; effect: string }> } } | null;
    return acc?.access?.overrides || [];
  }, [effective]);
  const grants = useMemo(() => {
    const acc = effective as { access?: { permissions?: Record<string, string[]> } } | null;
    return acc?.access?.permissions || {};
  }, [effective]);
  const activity = useMemo(() => {
    const acc = effective as { activity?: Array<{ action: string; userName: string; createdAt: string | null; details: string }> } | null;
    return acc?.activity || [];
  }, [effective]);

  return (
    <div className="space-y-4">
      {/* Clickable summary cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { key: "total", label: "Total Users", value: summary?.totalUsers ?? "—", icon: Users, tone: "from-[#0EA5E9] to-[#2563EB]", onClick: () => { setRoleFilter(""); setStatusFilter(""); setQ(""); setPage(1); } },
          { key: "active", label: "Active Users", value: summary?.activeUsers ?? "—", icon: CheckCircle2, tone: "from-[#059669] to-[#0F766E]", onClick: () => { setStatusFilter("active"); setPage(1); } },
          { key: "inactive", label: "Inactive Users", value: summary?.inactiveUsers ?? "—", icon: AlertTriangle, tone: "from-[#B45309] to-[#BE123C]", onClick: () => { setStatusFilter("inactive"); setPage(1); } },
          { key: "roles", label: "Available Roles", value: summary?.availableRoles ?? "—", icon: ShieldCheck, tone: "from-[#6D28D9] to-[#4F46E5]", onClick: () => setShowRoles((v) => !v) },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button key={card.key} type="button" onClick={card.onClick} className="group relative overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
              <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${card.tone}`} />
              <span className="flex items-center justify-between gap-2">
                <span className="text-[0.66rem] font-bold uppercase tracking-[0.14em] text-[#64748B]">{card.label}</span>
                <span className={`rounded-lg bg-gradient-to-br ${card.tone} p-1.5 text-white shadow-sm`}><Icon className="h-3.5 w-3.5" /></span>
              </span>
              <span className="mt-2 block text-2xl font-extrabold tabular-nums text-[#0F172A]">{String(card.value)}</span>
            </button>
          );
        })}
      </div>

      {showRoles ? (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Role distribution</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {roles.map((r) => (
              <span key={r.key} className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-semibold text-[#334155]">
                {r.name} <span className="rounded-full bg-white px-1.5 text-[0.68rem] text-[#64748B]">{roleCounts[r.key] || 0}</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Toolbar */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, email or mobile" aria-label="Search users" className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 pl-9 pr-3 text-sm text-[#0F172A] outline-none transition focus:border-[#0EA5E9] focus:bg-white focus:ring-2 focus:ring-[#0EA5E9]/20" />
          </div>
          <select value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }} aria-label="Filter by role" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#334155] outline-none focus:border-[#0EA5E9]">
            <option value="">All roles</option>
            {roleOptions.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} aria-label="Filter by account status" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#334155] outline-none focus:border-[#0EA5E9]">
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-semibold text-[#334155] transition hover:bg-[#F8FAFC]" title="Refresh">
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
          {canManage ? (
            <button type="button" onClick={openAdd} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-3.5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95">
              <UserPlus className="h-4 w-4" /> Add User
            </button>
          ) : (
            <span className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-xs font-semibold text-[#64748B]">Read-only view</span>
          )}
        </div>
        {(q || roleFilter || statusFilter) ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
            <span>Active filters:</span>
            {q ? <button type="button" onClick={() => setQ("")} className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 font-semibold">Search: {q} ×</button> : null}
            {roleFilter ? <button type="button" onClick={() => setRoleFilter("")} className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 font-semibold">Role: {roleName(roleFilter)} ×</button> : null}
            {statusFilter ? <button type="button" onClick={() => setStatusFilter("")} className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 font-semibold">Status: {statusFilter} ×</button> : null}
          </div>
        ) : null}
        {notice ? <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{notice}</div> : null}
        {error ? <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div> : null}
      </div>

      {/* Directory */}
      <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
        <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3">
          <p className="text-sm font-bold text-[#0F172A]">User Directory <span className="ml-1 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-xs font-semibold text-[#475569]">{total}</span></p>
          <p className="text-xs text-[#64748B]">Last login is not tracked by this ERP — shown as “Not tracked”.</p>
        </div>
        {loading && !rows.length ? (
          <div className="flex items-center gap-2 px-4 py-8 text-sm text-[#475569]"><Loader2 className="h-4 w-4 animate-spin" /> Loading users…</div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-[#64748B]">No users match the current filters.</div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[0.66rem] uppercase tracking-[0.12em] text-[#64748B]">
                    <th className="px-4 py-3 font-bold">User</th>
                    <th className="px-3 py-3 font-bold">Mobile</th>
                    <th className="px-3 py-3 font-bold">Role</th>
                    <th className="px-3 py-3 font-bold">Office / Branch</th>
                    <th className="px-3 py-3 font-bold">Status</th>
                    <th className="px-3 py-3 font-bold">Last Login</th>
                    <th className="px-3 py-3 font-bold">Last Updated</th>
                    <th className="px-4 py-3 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b border-[#F1F5F9] align-middle transition hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white shadow-sm ${row.isActive ? "bg-gradient-to-br from-[#0B1120] to-[#2563EB]" : "bg-gradient-to-br from-[#64748B] to-[#94A3B8]"}`}>{initials(row.name)}</span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[#0F172A]">{row.name}</p>
                            <p className="truncate text-xs text-[#64748B]">{row.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[#334155]">{row.phone || "—"}</td>
                      <td className="px-3 py-3"><span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2.5 py-1 text-[0.68rem] font-bold text-[#0369A1]">{roleName(row.role)}</span></td>
                      <td className="px-3 py-3 text-xs text-[#475569]">{locations.find((l) => l.id === row.locationIds?.[0])?.name || "—"}</td>
                      <td className="px-3 py-3"><span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.68rem] font-bold ${row.isActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}><span className={`h-1.5 w-1.5 rounded-full ${row.isActive ? "bg-emerald-500" : "bg-rose-500"}`} />{row.isActive ? "Active" : "Inactive"}</span></td>
                      <td className="px-3 py-3 text-xs text-[#64748B]">Not tracked</td>
                      <td className="px-3 py-3 text-xs text-[#64748B]">{fmtDate(row.updatedAt)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button type="button" onClick={() => void openEffective(row)} title="View effective permissions" className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#475569] transition hover:bg-[#F0F9FF] hover:text-[#0369A1]"><ShieldCheck className="h-4 w-4" /></button>
                          {canManage ? (
                            <>
                              <button type="button" onClick={() => openEdit(row)} title="Edit user" className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#475569] transition hover:bg-[#F0F9FF] hover:text-[#0369A1]"><Pencil className="h-4 w-4" /></button>
                              <button type="button" onClick={() => { setResetFor(row); setResetPw({ password: "", confirmPassword: "" }); setResetError(""); }} title="Reset password" className="rounded-lg border border-[#E2E8F0] bg-white p-1.5 text-[#475569] transition hover:bg-[#FFFBEB] hover:text-[#B45309]"><KeyRound className="h-4 w-4" /></button>
                              <button type="button" disabled={togglingId === row.id} onClick={() => void toggleActive(row)} title={row.isActive ? "Deactivate user" : "Activate user"} className={`rounded-lg border p-1.5 transition disabled:opacity-40 ${row.isActive ? "border-rose-200 bg-white text-rose-600 hover:bg-rose-50" : "border-emerald-200 bg-white text-emerald-600 hover:bg-emerald-50"}`}>{togglingId === row.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}</button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Mobile cards */}
            <div className="divide-y divide-[#F1F5F9] md:hidden">
              {rows.map((row) => (
                <div key={row.id} className="p-3">
                  <div className="flex items-start gap-3">
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white ${row.isActive ? "bg-gradient-to-br from-[#0B1120] to-[#2563EB]" : "bg-gradient-to-br from-[#64748B] to-[#94A3B8]"}`}>{initials(row.name)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-[#0F172A]">{row.name}</p>
                      <p className="truncate text-xs text-[#64748B]">{row.email}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[0.62rem] font-bold text-[#0369A1]">{roleName(row.role)}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[0.62rem] font-bold ${row.isActive ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>{row.isActive ? "Active" : "Inactive"}</span>
                        {row.phone ? <span className="text-[0.68rem] text-[#64748B]">{row.phone}</span> : null}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => void openEffective(row)} className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155]">Effective permissions</button>
                    {canManage ? (
                      <>
                        <button type="button" onClick={() => openEdit(row)} className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155]">Edit</button>
                        <button type="button" onClick={() => { setResetFor(row); setResetPw({ password: "", confirmPassword: "" }); setResetError(""); }} className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155]">Reset password</button>
                        <button type="button" onClick={() => void toggleActive(row)} className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${row.isActive ? "border-rose-200 text-rose-600" : "border-emerald-200 text-emerald-600"}`}>{row.isActive ? "Deactivate" : "Activate"}</button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        {pages > 1 ? (
          <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-3">
            <p className="text-xs text-[#64748B]">Page {page} of {pages} · {total} users</p>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-40">Previous</button>
              <button type="button" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))} className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-40">Next</button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Add / Edit user modal */}
      {formOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0B1120]/60 p-4 backdrop-blur-sm">
          <form onSubmit={submitForm} className="my-6 w-full max-w-xl rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-2 rounded-t-2xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-5 py-4">
              <div>
                <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-[#7DD3FC]">User account</p>
                <h3 className="text-base font-bold text-white">{form.id ? "Edit User" : "Add New User"}</h3>
              </div>
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg p-1.5 text-white/80 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid gap-3 px-5 py-4 sm:grid-cols-2">
              <label className="block text-xs font-semibold text-[#334155] sm:col-span-2">Full name
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white" />
              </label>
              <label className="block text-xs font-semibold text-[#334155]">Login email
                <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white" />
              </label>
              <label className="block text-xs font-semibold text-[#334155]">Mobile (optional)
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white" />
              </label>
              <label className="block text-xs font-semibold text-[#334155]">Assigned role
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9]">
                  {roleOptions.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-[#334155]">Office / Branch
                <select value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })} className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9]">
                  <option value="">Not assigned</option>
                  {locations.map((l) => <option key={l.id} value={l.id}>{l.name}{l.code ? ` (${l.code})` : ""}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2 self-end rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-semibold text-[#334155]">
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="h-4 w-4 accent-[#0EA5E9]" /> Account active
              </label>
              <label className="block text-xs font-semibold text-[#334155]">{form.id ? "New password (optional)" : "Password"}
                <input required={!form.id} type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="At least 8 characters, letter + number" className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white" />
              </label>
              <label className="block text-xs font-semibold text-[#334155]">Confirm password
                <input required={!form.id || Boolean(form.password)} type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white" />
              </label>
              {form.id ? <p className="text-[0.68rem] leading-relaxed text-[#64748B] sm:col-span-2">Entering a new password here updates it through the secure reset endpoint and invalidates that user&apos;s existing sessions. Passwords are hashed and never returned by any API.</p> : <p className="text-[0.68rem] leading-relaxed text-[#64748B] sm:col-span-2">Passwords are hashed with the existing authentication implementation. New users receive exactly the permissions of their assigned role (plus any overrides an administrator configures later).</p>}
              {formError ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 sm:col-span-2">{formError}</div> : null}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3">
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-semibold text-[#334155]">Cancel</button>
              <button type="submit" disabled={formBusy} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{formBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{form.id ? "Save Changes" : "Create User"}</button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Reset password modal */}
      {resetFor ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0B1120]/60 p-4 backdrop-blur-sm">
          <form onSubmit={submitReset} className="my-16 w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-2 rounded-t-2xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-5 py-4">
              <div>
                <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-[#7DD3FC]">Security</p>
                <h3 className="text-base font-bold text-white">Reset Password</h3>
              </div>
              <button type="button" onClick={() => setResetFor(null)} className="rounded-lg p-1.5 text-white/80 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3 px-5 py-4">
              <p className="text-xs text-[#475569]">Set a new password for <span className="font-bold text-[#0F172A]">{resetFor.name}</span> ({resetFor.email}). Existing sessions for this user are invalidated. The password itself is never stored or shown.</p>
              <label className="block text-xs font-semibold text-[#334155]">New password
                <input required type="password" autoComplete="new-password" value={resetPw.password} onChange={(e) => setResetPw({ ...resetPw, password: e.target.value })} placeholder="At least 8 characters, letter + number" className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white" />
              </label>
              <label className="block text-xs font-semibold text-[#334155]">Confirm new password
                <input required type="password" autoComplete="new-password" value={resetPw.confirmPassword} onChange={(e) => setResetPw({ ...resetPw, confirmPassword: e.target.value })} className="mt-1 w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white" />
              </label>
              {resetError ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{resetError}</div> : null}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3">
              <button type="button" onClick={() => setResetFor(null)} className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-semibold text-[#334155]">Cancel</button>
              <button type="submit" disabled={resetBusy} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#B45309] to-[#BE123C] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{resetBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}Reset Password</button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Effective permissions modal */}
      {effectiveFor ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0B1120]/60 p-4 backdrop-blur-sm">
          <div className="my-6 w-full max-w-3xl rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-2 rounded-t-2xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-5 py-4">
              <div>
                <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-[#7DD3FC]">Effective access</p>
                <h3 className="text-base font-bold text-white">{effectiveFor.name}</h3>
                <p className="text-xs text-[#CBD5E1]">{effectiveFor.email}</p>
              </div>
              <button type="button" onClick={() => setEffectiveFor(null)} className="rounded-lg p-1.5 text-white/80 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[70vh] overflow-y-auto px-5 py-4">
              {effectiveLoading ? (
                <div className="flex items-center gap-2 py-6 text-sm text-[#475569]"><Loader2 className="h-4 w-4 animate-spin" /> Loading effective permissions…</div>
              ) : effectiveError ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">{effectiveError}</div>
              ) : effective ? (
                <div className="space-y-4">
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-[#64748B]">Role</p><p className="mt-0.5 text-sm font-bold text-[#0F172A]">{String((effective as { access?: { roleName?: string } }).access?.roleName || "—")}</p></div>
                    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-[#64748B]">Source</p><p className="mt-0.5 text-xs font-semibold text-[#0F172A]">{String((effective as { access?: { source?: string } }).access?.source || "—")}</p></div>
                    <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-[#64748B]">Last login</p><p className="mt-0.5 text-xs font-semibold text-[#0F172A]">Not tracked</p></div>
                  </div>
                  {overrides.length ? (
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">User overrides</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {overrides.map((o) => (
                          <span key={o.key} className={`rounded-full border px-2.5 py-1 text-[0.68rem] font-bold ${o.effect === "allow" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"}`}>{o.key} · {o.effect}</span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Allowed modules and actions</p>
                    {Object.keys(grants).length === 0 ? (
                      <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">No module access is currently granted.</p>
                    ) : (
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        {Object.entries(grants).map(([moduleKey, actions]) => {
                          const node = moduleNodeByKey(moduleKey);
                          return (
                            <div key={moduleKey} className="rounded-xl border border-[#E2E8F0] bg-white p-3">
                              <p className="text-sm font-bold text-[#0F172A]">{MODULE_LABEL[moduleKey] || node?.label || moduleKey}</p>
                              <div className="mt-1.5 flex flex-wrap gap-1">
                                {actions.map((a) => (
                                  <span key={a} className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[0.62rem] font-semibold text-[#0369A1]">{ACTION_LABELS[a as ActionKey] || a}</span>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Recorded activity (latest 20)</p>
                    {activity.length === 0 ? (
                      <p className="mt-1.5 text-xs text-[#64748B]">No recorded user/account activity yet.</p>
                    ) : (
                      <div className="mt-1.5 space-y-1.5">
                        {activity.map((a, i) => (
                          <div key={`${a.action}-${i}`} className="flex flex-wrap items-baseline gap-x-2 rounded-lg border border-[#F1F5F9] bg-[#F8FAFC] px-3 py-2 text-xs">
                            <span className="font-mono text-[0.66rem] text-[#64748B]">{fmtDate(a.createdAt)}</span>
                            <span className="font-bold text-[#0F172A]">{a.action}</span>
                            <span className="text-[#64748B]">by {a.userName || "system"}</span>
                            {a.details ? <span className="max-w-full truncate text-[#475569]" title={a.details}>{a.details.length > 80 ? `${a.details.slice(0, 80)}…` : a.details}</span> : null}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="text-[0.68rem] text-[#64748B]">Effective access is computed server-side from the role grants and authorised user overrides every time a protected request is made. The browser never supplies permission values.</p>
                </div>
              ) : null}
            </div>
            <div className="flex items-center justify-end border-t border-[#E2E8F0] px-5 py-3">
              <button type="button" onClick={() => setEffectiveFor(null)} className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-semibold text-[#334155]">Close</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
