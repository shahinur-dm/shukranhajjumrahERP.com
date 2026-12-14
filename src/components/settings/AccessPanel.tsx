"use client";

import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Search,
  Save,
  RotateCcw,
  Eye,
  Users as UsersIcon,
  Plus,
  Pencil,
  Trash2,
  Lock,
  X,
  Loader2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  History,
  UserCog,
  Check,
} from "lucide-react";
import {
  ACTION_LABELS,
  MODULE_TREE,
  PROTECTED_ACTIONS,
  PROTECTED_MODULES,
  flattenModules,
  type ActionKey,
  type ModuleNode,
} from "@/lib/access/registry";
import { DEFAULT_GRANTS, SYSTEM_ROLE_KEYS } from "@/lib/access/defaults";

type Grants = Record<string, string[]>;
type Role = { key: string; name: string; description: string; isSystem: boolean; compatRole: string; grants: Grants; userNameCount?: number };
type Override = { key: string; effect: "allow" | "deny" };
type UserRow = { id: string; name: string; email: string; role: string; isActive: boolean; overrides: Override[] };
type AccessData = {
  version: number;
  modules: ModuleNode[];
  roles: Role[];
  users: UserRow[];
  baselines: Record<string, Grants>;
  audit: Array<{ id: string; userName: string; action: string; entityType: string; entityId: string; details: string; createdAt: string | null }>;
  canManagePermissions: boolean;
  canManageRoles: boolean;
};

const LEAF = flattenModules();
const COMPAT_LABELS: Record<string, string> = { viewer: "Viewer (read-only base)", cashier: "Cashier", accountant: "Accountant", manager: "Manager" };

function cloneGrants(g: Grants): Grants {
  const out: Grants = {};
  for (const [k, v] of Object.entries(g || {})) out[k] = [...v];
  return out;
}
function cloneRoleDraft(input: Record<string, Grants>): Record<string, Grants> {
  const out: Record<string, Grants> = {};
  for (const [roleKey, g] of Object.entries(input || {})) out[roleKey] = cloneGrants(g);
  return out;
}
function normalizeRoleGrants(raw: unknown): Grants {
  const out: Grants = {};
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  for (const node of LEAF) {
    const list = Array.isArray(src[node.key]) ? (src[node.key] as unknown[]).map(String) : [];
    const filtered = list.filter((a) => node.actions.includes(a as ActionKey) && !PROTECTED_ACTIONS.includes(a as ActionKey));
    if (filtered.length) out[node.key] = filtered;
  }
  return out;
}
function moduleAllowed(grants: Grants, moduleKey: string) {
  return (grants[moduleKey] || []).length > 0;
}
function applyOverrideDraft(roleGrants: Grants, overrides: Override[]): Grants {
  const out = cloneGrants(roleGrants);
  const allow = overrides.filter((o) => o.effect === "allow");
  const deny = overrides.filter((o) => o.effect === "deny");
  for (const o of allow) {
    const [moduleKey, action] = o.key.split(":");
    if (!LEAF.some((m) => m.key === moduleKey) || PROTECTED_MODULES.includes(moduleKey)) continue;
    const set = new Set(out[moduleKey] || []);
    if (!action) set.add("view");
    else {
      if (PROTECTED_ACTIONS.includes(action as ActionKey)) continue;
      set.add("view");
      set.add(action);
    }
    out[moduleKey] = [...set];
  }
  for (const o of deny) {
    const [moduleKey, action] = o.key.split(":");
    if (action) {
      out[moduleKey] = (out[moduleKey] || []).filter((a) => a !== action);
      if (!out[moduleKey]?.length) delete out[moduleKey];
    } else delete out[moduleKey];
  }
  return out;
}
function adminGrants(): Grants {
  const out: Grants = {};
  for (const node of LEAF) out[node.key] = [...node.actions];
  return out;
}

const card = "rounded-2xl border border-[#E2E8F0] bg-white shadow-sm";
const btn = "inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-45";
const btnPrimary = "inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45";

export default function AccessPanel({ isAdmin, roleLabel }: { isAdmin: boolean; roleLabel: string }) {
  const router = useRouter();
  const [data, setData] = useState<AccessData | null>(null);
  const [draft, setDraft] = useState<Record<string, Grants>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<"matrix" | "overrides" | "audit">("matrix");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoreRoles, setRestoreRoles] = useState<string[]>([]);
  const [bulkRole, setBulkRole] = useState("");
  const [advancedRole, setAdvancedRole] = useState<string | null>(null);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [roleForm, setRoleForm] = useState({ name: "", description: "", compatRole: "viewer", cloneFrom: "" });
  const [roleEdit, setRoleEdit] = useState<Role | null>(null);
  const [roleError, setRoleError] = useState("");
  const [overrideUser, setOverrideUser] = useState("");
  const [overrideDraft, setOverrideDraft] = useState<Override[]>([]);
  const [overrideMsg, setOverrideMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [overrideSaving, setOverrideSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/settings/access", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      const next = json as AccessData;
      setData(next);
      const nextDraft: Record<string, Grants> = {};
      for (const role of next.roles) nextDraft[role.key] = role.key === "admin" ? adminGrants() : normalizeRoleGrants(role.grants);
      setDraft(nextDraft);
      setExpanded((prev) => {
        const out = { ...prev };
        for (const node of next.modules) if (node.children?.length && out[node.key] === undefined) out[node.key] = true;
        return out;
      });
      setLoadError("");
      setMessage(null);
    } catch (err) {
      const code = err instanceof Error ? err.message : "error";
      setLoadError(code === "forbidden" ? "Only roles with Power Separator access can view this page." : "Could not load access-control data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const roleList = data?.roles || [];
  const editableRoles = roleList.filter((r) => r.key !== "admin");
  const filteredColumns = useMemo(() => (roleFilter ? roleList.filter((r) => r.key === roleFilter) : roleList), [roleList, roleFilter]);
  const dirtyRoles = useMemo(() => {
    if (!data) return [] as string[];
    const out: string[] = [];
    for (const role of data.roles) {
      if (role.key === "admin") continue;
      if (JSON.stringify(normalizeRoleGrants(draft[role.key] || {})) !== JSON.stringify(normalizeRoleGrants(role.grants))) out.push(role.key);
    }
    return out;
  }, [data, draft]);
  const dirty = dirtyRoles.length > 0;

  const diff = useMemo(() => {
    if (!data) return [] as Array<{ role: string; roleName: string; added: string[]; removed: string[] }>;
    const out: Array<{ role: string; roleName: string; added: string[]; removed: string[] }> = [];
    for (const role of data.roles) {
      if (role.key === "admin") continue;
      const before = normalizeRoleGrants(role.grants);
      const after = draft[role.key] || {};
      const added: string[] = [];
      const removed: string[] = [];
      for (const node of LEAF) {
        const b = before[node.key] || [];
        const a = (after[node.key] || []).filter((x) => !PROTECTED_ACTIONS.includes(x as ActionKey));
        for (const act of a) if (!b.includes(act)) added.push(`${node.label} · ${ACTION_LABELS[act as ActionKey] || act}`);
        for (const act of b) if (!a.includes(act)) removed.push(`${node.label} · ${ACTION_LABELS[act as ActionKey] || act}`);
      }
      if (added.length || removed.length) out.push({ role: role.key, roleName: role.name, added, removed });
    }
    return out;
  }, [data, draft]);

  const visibleRows = useMemo(() => {
    if (!data) return [] as ModuleNode[];
    const q = search.trim().toLowerCase();
    if (!q) return data.modules;
    const match = (node: ModuleNode): boolean => {
      if (node.label.toLowerCase().includes(q) || node.key.toLowerCase().includes(q)) return true;
      return Boolean(node.children?.some(match));
    };
    return data.modules.filter(match);
  }, [data, search]);

  function mutate(roleKey: string, moduleKey: string, updater: (actions: string[]) => string[] | null) {
    if (roleKey === "admin" || PROTECTED_MODULES.includes(moduleKey)) return;
    setDraft((prev) => {
      const next = cloneRoleDraft(prev);
      const roleGrants = next[roleKey] || {};
      const actions = updater([...(roleGrants[moduleKey] || [])]);
      const after = { ...roleGrants };
      if (actions === null) delete after[moduleKey];
      else {
        const node = LEAF.find((m) => m.key === moduleKey);
        const filtered = node ? actions.filter((a) => node.actions.includes(a as ActionKey)) : actions;
        if (filtered.length) after[moduleKey] = filtered;
        else delete after[moduleKey];
      }
      next[roleKey] = after;
      return next;
    });
    setMessage(null);
  }
  function toggleModule(roleKey: string, moduleKey: string, on: boolean) {
    mutate(roleKey, moduleKey, () => (on ? ["view"] : null));
  }
  function toggleAction(roleKey: string, moduleKey: string, action: ActionKey, on: boolean) {
    mutate(roleKey, moduleKey, (actions) => {
      if (action === "view") return on ? ["view", ...actions.filter((a) => a !== "view")] : null;
      const set = new Set(actions);
      if (on) { set.add("view"); set.add(action); }
      else { set.delete(action); if (!set.size) return null; }
      return [...set];
    });
  }
  function setParent(roleKey: string, node: ModuleNode, on: boolean) {
    for (const child of node.children || []) {
      if (PROTECTED_MODULES.includes(child.key)) continue;
      mutate(roleKey, child.key, () => (on ? ["view"] : null));
    }
  }
  function parentState(roleKey: string, node: ModuleNode): "all" | "some" | "none" {
    const children = node.children || [];
    const on = children.filter((c) => moduleAllowed(draft[roleKey] || {}, c.key)).length;
    if (!on) return "none";
    return on === children.length ? "all" : "some";
  }

  async function savePermissions() {
    if (!data) return;
    setSaving(true);
    setMessage(null);
    try {
      const roles = editableRoles
        .filter((r) => dirtyRoles.includes(r.key))
        .map((r) => ({ key: r.key, grants: normalizeRoleGrants(draft[r.key] || {}) }));
      if (!roles.length) {
        setMessage({ kind: "ok", text: "No changes to save." });
        return;
      }
      const res = await fetch("/api/settings/access", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: data.version, roles }),
      });
      const json = await res.json();
      if (res.status === 409) {
        setMessage({ kind: "err", text: "Permissions were changed by another administrator. Reload and re-apply your changes." });
        return;
      }
      if (!res.ok) throw new Error(json.error || "error");
      setMessage({ kind: "ok", text: `Permissions saved. Version ${json.version}. Affected sessions enforce the new access on their next request.` });
      router.refresh();
      await load();
    } catch {
      setMessage({ kind: "err", text: "Could not save permissions. No changes were applied." });
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    if (!data) return;
    const nextDraft: Record<string, Grants> = {};
    for (const role of data.roles) nextDraft[role.key] = role.key === "admin" ? adminGrants() : normalizeRoleGrants(role.grants);
    setDraft(nextDraft);
    setMessage({ kind: "ok", text: "Unsaved permission changes discarded." });
  }

  async function restoreDefaults() {
    if (!restoreRoles.length) return;
    setBusy(true);
    try {
      const res = await fetch("/api/settings/access/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ roles: restoreRoles }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setRestoreOpen(false);
      setRestoreRoles([]);
      setMessage({ kind: "ok", text: "Approved baseline permissions restored for the selected roles." });
      router.refresh();
      await load();
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error && err.message === "role_in_use" ? "Role is in use." : "Could not restore defaults." });
    } finally {
      setBusy(false);
    }
  }

  function bulkSelectAll() {
    if (!bulkRole) return;
    setDraft((prev) => {
      const next = cloneRoleDraft(prev);
      const roleGrants: Grants = {};
      for (const node of LEAF) {
        if (PROTECTED_MODULES.includes(node.key)) continue;
        roleGrants[node.key] = ["view"];
      }
      next[bulkRole] = roleGrants;
      return next;
    });
    setMessage(null);
  }
  function bulkClear() {
    if (!bulkRole) return;
    const name = roleList.find((r) => r.key === bulkRole)?.name || bulkRole;
    if (!window.confirm(`Clear ALL module access for role "${name}"? This is a draft until you press Save Permissions.`)) return;
    setDraft((prev) => {
      const preserved: Grants = {};
      const savedRole = data?.roles.find((r) => r.key === bulkRole);
      for (const m of PROTECTED_MODULES) if (savedRole?.grants[m]) preserved[m] = [...savedRole.grants[m]];
      return { ...prev, [bulkRole]: preserved };
    });
    setMessage(null);
  }

  // ---- Role management ----------------------------------------------------
  async function createRole(e: React.FormEvent) {
    e.preventDefault();
    setRoleError("");
    try {
      const res = await fetch("/api/settings/access/roles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(roleForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setRoleForm({ name: "", description: "", compatRole: "viewer", cloneFrom: "" });
      setRoleError("");
      setMessage({ kind: "ok", text: "Custom role created. Configure its permissions in the matrix." });
      await load();
    } catch (err) {
      const code = err instanceof Error ? err.message : "error";
      setRoleError(code === "role_name_exists" ? "A role with this name already exists." : "Could not create the role.");
    }
  }
  async function saveRoleEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!roleEdit) return;
    setRoleError("");
    try {
      const res = await fetch(`/api/settings/access/roles/${roleEdit.key}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: roleEdit.name, description: roleEdit.description, compatRole: roleEdit.compatRole }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setRoleEdit(null);
      setMessage({ kind: "ok", text: "Custom role updated." });
      await load();
    } catch {
      setRoleError("Could not update the role.");
    }
  }
  async function deleteRole(role: Role) {
    if (!window.confirm(`Delete role "${role.name}"? This only succeeds when no users are assigned to it.`)) return;
    setRoleError("");
    try {
      const res = await fetch(`/api/settings/access/roles/${role.key}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setMessage({ kind: "ok", text: "Custom role deleted." });
      await load();
    } catch (err) {
      const code = err instanceof Error ? err.message : "error";
      setRoleError(code === "role_in_use" ? "This role still has assigned users. Reassign them first." : "Could not delete the role.");
    }
  }

  // ---- Overrides ----------------------------------------------------------
  function selectOverrideUser(userId: string) {
    setOverrideUser(userId);
    const user = data?.users.find((u) => u.id === userId);
    setOverrideDraft((user?.overrides || []).map((o) => ({ key: o.key, effect: o.effect })));
    setOverrideMsg(null);
  }
  function setOverride(key: string, effect: "allow" | "deny" | "") {
    setOverrideDraft((prev) => {
      const without = prev.filter((o) => o.key !== key);
      return effect ? [...without, { key, effect }] : without;
    });
    setOverrideMsg(null);
  }
  function overrideValue(key: string): "allow" | "deny" | "" {
    return overrideDraft.find((o) => o.key === key)?.effect || "";
  }
  const overrideUserRow = data?.users.find((u) => u.id === overrideUser) || null;
  const overrideRole = data?.roles.find((r) => r.key === overrideUserRow?.role) || null;
  const overrideEffective = useMemo(() => {
    if (!overrideRole) return {} as Grants;
    const base = overrideRole.key === "admin" ? adminGrants() : normalizeRoleGrants(overrideRole.grants);
    return applyOverrideDraft(base, overrideDraft);
  }, [overrideRole, overrideDraft]);

  async function saveOverrides() {
    if (!data || !overrideUserRow) return;
    setOverrideSaving(true);
    setOverrideMsg(null);
    try {
      const res = await fetch("/api/settings/access", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: data.version, overrides: [{ userId: overrideUserRow.id, overrides: overrideDraft }] }),
      });
      const json = await res.json();
      if (res.status === 409) {
        setOverrideMsg({ kind: "err", text: "Permissions changed by another administrator. Reload and try again." });
        return;
      }
      if (!res.ok) throw new Error(json.error || "error");
      setOverrideMsg({ kind: "ok", text: `Overrides saved for ${overrideUserRow.name}. Effective on their next protected request.` });
      await load();
      const refreshed = (await (await fetch("/api/settings/access", { cache: "no-store" })).json()) as AccessData;
      const fresh = refreshed.users?.find((u) => u.id === overrideUserRow.id);
      setOverrideDraft((fresh?.overrides || []).map((o) => ({ key: o.key, effect: o.effect })));
    } catch {
      setOverrideMsg({ kind: "err", text: "Could not save overrides." });
    } finally {
      setOverrideSaving(false);
    }
  }

  if (loading && !data) {
    return <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-6 text-sm text-[#475569]"><Loader2 className="h-4 w-4 animate-spin" /> Loading access control…</div>;
  }
  if (loadError || !data) {
    return <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm font-semibold text-amber-900">{loadError || "Access control is unavailable."}</div>;
  }

  const canEdit = data.canManagePermissions && data.canManageRoles && isAdmin;

  return (
    <div className="space-y-4">
      {message ? (
        <div className={`rounded-xl border px-4 py-3 text-sm font-semibold ${message.kind === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>{message.text}</div>
      ) : null}

      {/* Header row */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0F172A]"><ShieldCheck className="h-5 w-5 text-[#0284C7]" /> Power Separator — Role &amp; Module Access Control</h2>
            <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
              Manage which modules and actions each user role can access. Checked means module access is allowed, subject to action-level and data-scope restrictions. Every save is enforced by the sidebar, page routes and backend APIs.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[0.68rem]">
              <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 font-semibold text-[#475569]">Permission version {data.version}</span>
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800"><Lock className="h-3 w-3" /> Administrator role is immutable</span>
              <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2.5 py-1 font-semibold text-[#0369A1]">Signed in as {roleLabel || "Administrator"}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setRolesOpen(true)} className={btn}><UserCog className="h-3.5 w-3.5" /> Manage Roles</button>
            <button type="button" disabled={!dirty || saving || !canEdit} onClick={() => setDiffOpen(true)} className={btn}><Eye className="h-3.5 w-3.5" /> View Changes{dirty ? ` (${dirtyRoles.length})` : ""}</button>
            <button type="button" disabled={!canEdit} onClick={() => { setRestoreRoles([]); setRestoreOpen(true); }} className={btn}><RotateCcw className="h-3.5 w-3.5" /> Restore Defaults</button>
            <button type="button" disabled={!canEdit || saving || !dirty} onClick={() => void savePermissions()} className={btnPrimary}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save Permissions</button>
            <button type="button" disabled={!dirty || saving} onClick={discard} className={btn}>Discard Changes</button>
          </div>
        </div>
        {dirty ? <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"><AlertTriangle className="h-3.5 w-3.5" /> Unsaved permission changes for {dirtyRoles.length} role(s). Nothing changes until you press Save Permissions.</div> : null}
        {!canEdit ? <div className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#475569]">Read-only view. Changing permissions and roles requires the protected administrator capabilities.</div> : null}
      </section>

      {/* Sub tabs */}
      <div className="flex gap-2 overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white/90 p-1.5 shadow-sm">
        {[
          { key: "matrix" as const, label: "Permission Matrix", icon: ShieldCheck },
          { key: "overrides" as const, label: "User Overrides", icon: UsersIcon },
          { key: "audit" as const, label: "Audit History", icon: History },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button key={t.key} type="button" onClick={() => setTab(t.key)} className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${active ? "bg-gradient-to-r from-[#0B1120] to-[#12325B] text-white shadow-sm" : "text-[#475569] hover:bg-[#F1F5F9]"}`}>
              <Icon className={`h-4 w-4 ${active ? "text-[#7DD3FC]" : "text-[#64748B]"}`} /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === "matrix" ? (
        <>
          <div className={`${card} p-3`}>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search modules and submodules" aria-label="Search modules" className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-2.5 pl-9 pr-3 text-sm text-[#0F172A] outline-none focus:border-[#0EA5E9] focus:bg-white focus:ring-2 focus:ring-[#0EA5E9]/20" />
              </div>
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Filter roles" className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#334155] outline-none focus:border-[#0EA5E9]">
                <option value="">All roles</option>
                {roleList.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
              </select>
              <button type="button" className={btn} onClick={() => setExpanded(Object.fromEntries(data.modules.filter((m) => m.children?.length).map((m) => [m.key, true])))}>Expand All</button>
              <button type="button" className={btn} onClick={() => setExpanded({})}>Collapse All</button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-2">
              <span className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Bulk actions</span>
              <select value={bulkRole} onChange={(e) => setBulkRole(e.target.value)} aria-label="Role for bulk actions" className="rounded-xl border border-[#E2E8F0] bg-white px-2.5 py-2 text-xs font-medium text-[#334155] outline-none focus:border-[#0EA5E9]">
                <option value="">Select role…</option>
                {editableRoles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
              </select>
              <button type="button" disabled={!bulkRole || !canEdit} onClick={bulkSelectAll} className={btn}>Select All Allowed Modules</button>
              <button type="button" disabled={!bulkRole || !canEdit} onClick={bulkClear} className={`${btn} !border-rose-200 !text-rose-600 hover:!bg-rose-50`}>Clear Role Access</button>
              <button type="button" disabled={!canEdit} onClick={() => { setAdvancedRole(bulkRole || editableRoles[0]?.key || null); }} className={btn}><SlidersHorizontal className="h-3.5 w-3.5" /> Advanced Permissions</button>
              <span className="ml-auto text-[0.68rem] text-[#64748B]">Legend: <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5"><Lock className="inline h-3 w-3" /> protected</span> · parent rows are tri-state</span>
            </div>
          </div>

          <div className={`${card} overflow-hidden`}>
            <div className="max-h-[64vh] overflow-auto">
              <table className="w-full min-w-[900px] border-separate border-spacing-0 text-left text-sm">
                <thead>
                  <tr>
                    <th className="sticky left-0 top-0 z-20 border-b border-r border-[#E2E8F0] bg-[#F8FAFC] px-3 py-3 text-[0.66rem] font-bold uppercase tracking-[0.1em] text-[#64748B]">Module</th>
                    {filteredColumns.map((role) => (
                      <th key={role.key} className="sticky top-0 z-10 border-b border-[#E2E8F0] bg-[#F8FAFC] px-2 py-2 text-center align-bottom">
                        <span className="block text-xs font-bold text-[#0F172A]">{role.name}</span>
                        <span className="mt-0.5 block text-[0.6rem] font-medium text-[#64748B]">{role.key === "admin" ? "Full access (locked)" : role.isSystem ? "Built-in role" : "Custom role"}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((node) => {
                    const isParent = Boolean(node.children?.length);
                    const isOpen = expanded[node.key] !== false;
                    const rowCells = (n: ModuleNode, depth: number) => (
                      <tr key={n.key} className={isParent ? "bg-[#F8FAFC]" : "bg-white"}>
                        <td className="sticky left-0 z-10 border-b border-r border-[#F1F5F9] bg-inherit px-3 py-2.5">
                          <div className="flex items-center gap-1.5" style={{ paddingLeft: depth * 16 }}>
                            {isParent ? (
                              <button type="button" onClick={() => setExpanded((prev) => ({ ...prev, [n.key]: !isOpen }))} className="rounded p-0.5 text-[#64748B] hover:bg-[#E2E8F0]" aria-label={isOpen ? "Collapse" : "Expand"}>
                                {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                              </button>
                            ) : <span className="inline-block w-4" />}
                            <span className={`text-sm ${isParent ? "font-bold text-[#0F172A]" : "font-semibold text-[#334155]"}`}>{n.label}</span>
                            {PROTECTED_MODULES.includes(n.key) ? <Lock className="h-3 w-3 text-amber-600" /> : null}
                          </div>
                          {n.description ? <p className="mt-0.5 text-[0.62rem] text-[#94A3B8]" style={{ paddingLeft: depth * 16 + 20 }}>{n.description}</p> : null}
                        </td>
                        {filteredColumns.map((role) => {
                          const locked = role.key === "admin";
                          if (isParent) {
                            const state = parentState(role.key, n);
                            const checked = state === "all";
                            const indeterminate = state === "some";
                            const hasProtectedChild = (n.children || []).some((c) => PROTECTED_MODULES.includes(c.key));
                            return (
                              <td key={role.key} className="border-b border-[#F1F5F9] px-2 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`${n.label} for ${role.name}`}
                                  checked={checked}
                                  ref={(el) => { if (el) el.indeterminate = indeterminate; }}
                                  disabled={locked || !canEdit || hasProtectedChild}
                                  onChange={(e) => setParent(role.key, n, e.target.checked)}
                                  className="h-4 w-4 accent-[#0EA5E9] disabled:opacity-40"
                                />
                              </td>
                            );
                          }
                          const allowed = moduleAllowed(draft[role.key] || {}, n.key);
                          return (
                            <td key={role.key} className="border-b border-[#F1F5F9] px-2 py-2.5 text-center">
                              <input
                                type="checkbox"
                                aria-label={`${n.label} for ${role.name}`}
                                checked={allowed}
                                disabled={locked || !canEdit || PROTECTED_MODULES.includes(n.key)}
                                onChange={(e) => toggleModule(role.key, n.key, e.target.checked)}
                                className="h-4 w-4 accent-[#0EA5E9] disabled:opacity-40"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                    return (
                      <Fragment key={node.key}>
                        {rowCells(node, 0)}
                        {isParent && isOpen ? node.children!.map((child) => rowCells(child, 1)) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[0.68rem] text-[#64748B]">
              <span>{visibleRows.length} top-level modules · {LEAF.length} configurable modules · {data.roles.length} roles</span>
              <span>Admin column and protected capabilities are always locked. Unknown privileges are denied by default.</span>
            </div>
          </div>
        </>
      ) : null}

      {tab === "overrides" ? (
        <div className={`${card} p-4`}>
          <h3 className="text-sm font-bold text-[#0F172A]">User-specific permission overrides</h3>
          <p className="mt-1 text-xs leading-relaxed text-[#64748B]">
            By default a user inherits their role. An authorised administrator can explicitly Allow or Deny individual modules/actions for a single user. Effective order: hard security restrictions → role grants → explicit user overrides (deny wins). Administrator accounts are immutable.
          </p>
          {!canEdit ? <div className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#475569]">Read-only: changing user overrides requires administrator permission.</div> : null}
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="text-xs font-semibold text-[#334155]">User
              <select value={overrideUser} onChange={(e) => selectOverrideUser(e.target.value)} className="mt-1 block min-w-[240px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-sm font-medium text-[#0F172A] outline-none focus:border-[#0EA5E9]">
                <option value="">Select a user…</option>
                {data.users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name} — {data.roles.find((r) => r.key === u.role)?.name || u.role}{u.isActive ? "" : " (inactive)"}</option>
                ))}
              </select>
            </label>
            {overrideUserRow ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2.5 py-1 text-[0.68rem] font-bold text-[#0369A1]">Inherits: {overrideRole?.name || overrideUserRow.role}</span>
                <button type="button" disabled={!canEdit || overrideSaving} onClick={() => void saveOverrides()} className={btnPrimary}>{overrideSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save User Overrides</button>
                <button type="button" className={btn} disabled={!canEdit || overrideSaving} onClick={() => { setOverrideDraft([]); setOverrideMsg(null); }}>Clear Overrides</button>
              </div>
            ) : null}
          </div>
          {overrideMsg ? <div className={`mt-3 rounded-xl border px-3 py-2 text-xs font-semibold ${overrideMsg.kind === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>{overrideMsg.text}</div> : null}
          {overrideUserRow ? (
            overrideUserRow.role === "admin" ? (
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"><Lock className="mr-1 inline h-3.5 w-3.5" /> Administrator accounts always have full access and cannot be overridden.</div>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[0.62rem] uppercase tracking-[0.1em] text-[#64748B]">
                      <th className="px-3 py-2 font-bold">Module</th>
                      <th className="px-3 py-2 font-bold">Module access override</th>
                      <th className="px-3 py-2 font-bold">Action overrides</th>
                      <th className="px-3 py-2 font-bold">Effective</th>
                    </tr>
                  </thead>
                  <tbody>
                    {LEAF.map((node) => {
                      const roleAllowed = moduleAllowed(overrideRole ? (overrideRole.key === "admin" ? adminGrants() : normalizeRoleGrants(overrideRole.grants)) : {}, node.key);
                      const eff = overrideEffective[node.key] || [];
                      return (
                        <tr key={node.key} className="border-b border-[#F1F5F9] align-top">
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-[#0F172A]">{node.label}</p>
                            <p className="text-[0.62rem] text-[#94A3B8]">{roleAllowed ? "Allowed by role" : "Denied by role"}{PROTECTED_MODULES.includes(node.key) ? " · protected" : ""}</p>
                          </td>
                          <td className="px-3 py-2.5">
                            <select value={overrideValue(node.key)} disabled={!canEdit || PROTECTED_MODULES.includes(node.key)} onChange={(e) => setOverride(node.key, e.target.value as "allow" | "deny" | "")} aria-label={`${node.label} module override`} className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1.5 text-xs font-medium text-[#334155] outline-none focus:border-[#0EA5E9] disabled:opacity-45">
                              <option value="">Inherit</option>
                              <option value="allow">Allow</option>
                              <option value="deny">Deny</option>
                            </select>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1.5">
                              {node.actions.map((a) => {
                                const key = `${node.key}:${a}`;
                                const isProtected = PROTECTED_ACTIONS.includes(a);
                                return (
                                  <label key={a} className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[0.62rem] font-semibold ${isProtected ? "border-[#FEF3C7] bg-[#FFFBEB] text-amber-800" : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]"}`} title={isProtected ? "Protected capability — administrator only" : undefined}>
                                    {isProtected ? <Lock className="h-2.5 w-2.5" /> : null}
                                    {ACTION_LABELS[a]}
                                    <select value={overrideValue(key)} disabled={!canEdit || isProtected} onChange={(e) => setOverride(key, e.target.value as "allow" | "deny" | "")} aria-label={`${node.label} ${ACTION_LABELS[a]} override`} className="rounded border border-[#E2E8F0] bg-white px-1 py-0.5 text-[0.58rem] font-medium text-[#334155] outline-none disabled:opacity-45">
                                      <option value="">Inherit</option>
                                      <option value="allow">Allow</option>
                                      <option value="deny">Deny</option>
                                    </select>
                                  </label>
                                );
                              })}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            {eff.length ? (
                              <div className="flex flex-wrap gap-1">
                                {eff.map((a) => (
                                  <span key={a} className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[0.6rem] font-bold text-emerald-700">{ACTION_LABELS[a as ActionKey] || a}</span>
                                ))}
                              </div>
                            ) : <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[0.6rem] font-semibold text-[#64748B]">No access</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : null}
        </div>
      ) : null}

      {tab === "audit" ? (
        <div className={`${card} overflow-hidden`}>
          <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F172A]">Settings &amp; security audit history</h3>
              <p className="text-xs text-[#64748B]">Actor, affected role/user, action, timestamp and non-sensitive change summary. Audit records are append-only from the application and cannot be edited here.</p>
            </div>
            <button type="button" onClick={() => void load()} className={btn}><Loader2 className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh</button>
          </div>
          {data.audit.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[#64748B]">No recorded access-control activity yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[0.62rem] uppercase tracking-[0.1em] text-[#64748B]">
                    <th className="px-3 py-2 font-bold">When</th>
                    <th className="px-3 py-2 font-bold">Actor</th>
                    <th className="px-3 py-2 font-bold">Action</th>
                    <th className="px-3 py-2 font-bold">Entity</th>
                    <th className="px-3 py-2 font-bold">Change summary</th>
                  </tr>
                </thead>
                <tbody>
                  {data.audit.map((a) => (
                    <tr key={a.id} className="border-b border-[#F1F5F9] align-top">
                      <td className="whitespace-nowrap px-3 py-2 text-[0.68rem] text-[#64748B]">{a.createdAt ? new Date(a.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}</td>
                      <td className="px-3 py-2 text-xs font-semibold text-[#334155]">{a.userName || "system"}</td>
                      <td className="px-3 py-2"><span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 font-mono text-[0.62rem] font-semibold text-[#0369A1]">{a.action}</span></td>
                      <td className="px-3 py-2 text-xs text-[#475569]">{a.entityType}{a.entityId ? ` · ${a.entityId}` : ""}</td>
                      <td className="max-w-[420px] px-3 py-2 text-[0.68rem] text-[#64748B]"><span className="line-clamp-2 break-words" title={a.details}>{a.details || "—"}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* View changes modal */}
      {diffOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0B1120]/60 p-4 backdrop-blur-sm">
          <div className="my-8 w-full max-w-2xl rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex items-center justify-between rounded-t-2xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-5 py-4">
              <h3 className="text-base font-bold text-white">Permission Changes Preview</h3>
              <button type="button" onClick={() => setDiffOpen(false)} className="rounded-lg p-1.5 text-white/80 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[65vh] overflow-y-auto space-y-3 px-5 py-4">
              {diff.length === 0 ? <p className="text-sm text-[#64748B]">No effective changes.</p> : diff.map((d) => (
                <div key={d.role} className="rounded-xl border border-[#E2E8F0] p-3">
                  <p className="text-sm font-bold text-[#0F172A]">{d.roleName} <span className="font-mono text-[0.66rem] font-normal text-[#64748B]">{d.role}</span></p>
                  {d.added.length ? <p className="mt-1.5 text-xs"><span className="font-bold text-emerald-700">+ Added:</span> <span className="text-[#334155]">{d.added.join(", ")}</span></p> : null}
                  {d.removed.length ? <p className="mt-1 text-xs"><span className="font-bold text-rose-700">− Removed:</span> <span className="text-[#334155]">{d.removed.join(", ")}</span></p> : null}
                </div>
              ))}
              <p className="text-[0.68rem] text-[#64748B]">Saving is conflict-safe: if another administrator saved first, the save is rejected and you must reload. No change is persisted until Save Permissions succeeds.</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3">
              <button type="button" onClick={() => setDiffOpen(false)} className={btn}>Close</button>
              <button type="button" disabled={!canEdit || saving} onClick={() => { setDiffOpen(false); void savePermissions(); }} className={btnPrimary}><Save className="h-3.5 w-3.5" /> Save Permissions</button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Restore defaults modal */}
      {restoreOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0B1120]/60 p-4 backdrop-blur-sm">
          <div className="my-10 w-full max-w-lg rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex items-center justify-between rounded-t-2xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-5 py-4">
              <h3 className="text-base font-bold text-white">Restore Default Permissions</h3>
              <button type="button" onClick={() => setRestoreOpen(false)} className="rounded-lg p-1.5 text-white/80 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[60vh] space-y-3 overflow-y-auto px-5 py-4">
              <p className="text-xs text-[#475569]">Select the roles whose permissions should return to the approved built-in baseline. User records, passenger data, invoices and business data are not touched. The Administrator role is never modified.</p>
              {editableRoles.map((role) => {
                const baseline = (SYSTEM_ROLE_KEYS as readonly string[]).includes(role.key) ? DEFAULT_GRANTS[role.key] || {} : DEFAULT_GRANTS[role.compatRole] || {};
                const changed = JSON.stringify(normalizeRoleGrants(role.grants)) !== JSON.stringify(normalizeRoleGrants(baseline));
                return (
                  <label key={role.key} className="flex cursor-pointer items-start gap-2 rounded-xl border border-[#E2E8F0] px-3 py-2.5 text-sm">
                    <input type="checkbox" checked={restoreRoles.includes(role.key)} onChange={(e) => setRestoreRoles((prev) => (e.target.checked ? [...prev, role.key] : prev.filter((k) => k !== role.key)))} className="mt-0.5 h-4 w-4 accent-[#0EA5E9]" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-[#0F172A]">{role.name} <span className="font-mono text-[0.64rem] font-normal text-[#64748B]">{role.key}</span></span>
                      <span className={`text-xs ${changed ? "text-amber-700" : "text-[#64748B]"}`}>{changed ? "Differs from baseline — would be changed" : "Already at baseline"}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E2E8F0] px-5 py-3">
              <button type="button" onClick={() => setRestoreOpen(false)} className={btn}>Cancel</button>
              <button type="button" disabled={!restoreRoles.length || busy} onClick={() => void restoreDefaults()} className={btnPrimary}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />} Restore Selected Roles</button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Advanced permissions modal */}
      {advancedRole ? (() => {
        const role = roleList.find((r) => r.key === advancedRole);
        if (!role) return null;
        return (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0B1120]/60 p-4 backdrop-blur-sm">
            <div className="my-6 w-full max-w-3xl rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
              <div className="flex items-center justify-between gap-2 rounded-t-2xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-5 py-4">
                <div>
                  <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-[#7DD3FC]">Advanced Permissions</p>
                  <h3 className="text-base font-bold text-white">{role.name}</h3>
                </div>
                <button type="button" onClick={() => setAdvancedRole(null)} className="rounded-lg p-1.5 text-white/80 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
              </div>
              <div className="max-h-[68vh] overflow-y-auto px-5 py-4">
                <p className="mb-3 text-xs text-[#64748B]">Only actions supported by each module are shown. Enabling any action also enables View so the module remains usable. Turning View off clears the module. Protected admin capabilities are locked and never granted to this role.</p>
                <div className="space-y-2">
                  {LEAF.map((node) => {
                    const actions = (draft[role.key] || {})[node.key] || [];
                    return (
                      <div key={node.key} className="rounded-xl border border-[#E2E8F0] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-bold text-[#0F172A]">{node.label} {PROTECTED_MODULES.includes(node.key) ? <Lock className="ml-1 inline h-3 w-3 text-amber-600" /> : null}</p>
                          <button type="button" disabled={!canEdit || role.key === "admin" || PROTECTED_MODULES.includes(node.key)} onClick={() => toggleModule(role.key, node.key, !moduleAllowed(draft[role.key] || {}, node.key))} className="rounded-lg border border-[#E2E8F0] bg-white px-2 py-1 text-[0.66rem] font-semibold text-[#334155] disabled:opacity-40">{moduleAllowed(draft[role.key] || {}, node.key) ? "Disable module" : "Enable module"}</button>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {node.actions.map((a) => {
                            const protectedAction = PROTECTED_ACTIONS.includes(a);
                            const checked = actions.includes(a);
                            return (
                              <label key={a} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-1 text-[0.68rem] font-semibold ${protectedAction ? "cursor-not-allowed border-amber-200 bg-amber-50 text-amber-800" : checked ? "border-[#0EA5E9] bg-[#F0F9FF] text-[#0369A1]" : "border-[#E2E8F0] bg-white text-[#475569]"}`}>
                                <input type="checkbox" checked={checked} disabled={!canEdit || role.key === "admin" || protectedAction || PROTECTED_MODULES.includes(node.key)} onChange={(e) => toggleAction(role.key, node.key, a, e.target.checked)} className="h-3.5 w-3.5 accent-[#0EA5E9]" />
                                {protectedAction ? <Lock className="h-2.5 w-2.5" /> : null}{ACTION_LABELS[a]}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-[#E2E8F0] px-5 py-3">
                <p className="text-[0.68rem] text-[#64748B]">Changes are kept in the draft matrix until Save Permissions.</p>
                <button type="button" onClick={() => setAdvancedRole(null)} className={btn}>Done</button>
              </div>
            </div>
          </div>
        );
      })() : null}

      {/* Roles management modal */}
      {rolesOpen ? (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0B1120]/60 p-4 backdrop-blur-sm">
          <div className="my-6 w-full max-w-2xl rounded-2xl border border-[#E2E8F0] bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-2 rounded-t-2xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-5 py-4">
              <div>
                <p className="text-[0.62rem] font-bold uppercase tracking-[0.2em] text-[#7DD3FC]">Role management</p>
                <h3 className="text-base font-bold text-white">Roles</h3>
              </div>
              <button type="button" onClick={() => { setRolesOpen(false); setRoleEdit(null); setRoleError(""); }} className="rounded-lg p-1.5 text-white/80 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <div className="max-h-[68vh] space-y-3 overflow-y-auto px-5 py-4">
              {roleError ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{roleError}</div> : null}
              {roleList.map((role) => (
                <div key={role.key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F172A]">{role.name} <span className="font-mono text-[0.64rem] font-normal text-[#64748B]">{role.key}</span></p>
                    <p className="text-xs text-[#64748B]">{role.description || "No description"} · {role.userNameCount || 0} user(s) · {role.isSystem ? "Built-in" : "Custom"} · base {role.compatRole}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {role.isSystem ? <span className="inline-flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-[0.62rem] font-semibold text-[#64748B]"><Lock className="h-3 w-3" /> Protected</span> : (
                      <>
                        <button type="button" onClick={() => { setRoleEdit(role); setRoleError(""); }} className={btn}><Pencil className="h-3 w-3" /> Edit</button>
                        <button type="button" onClick={() => void deleteRole(role)} className={`${btn} !border-rose-200 !text-rose-600`}><Trash2 className="h-3 w-3" /> Delete</button>
                      </>
                    )}
                  </div>
                </div>
              ))}
              {roleEdit ? (
                <form onSubmit={saveRoleEdit} className="rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] p-3">
                  <p className="text-sm font-bold text-[#0F172A]">Edit custom role <span className="font-mono text-xs font-normal">{roleEdit.key}</span></p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <label className="text-xs font-semibold text-[#334155]">Display name
                      <input required value={roleEdit.name} onChange={(e) => setRoleEdit({ ...roleEdit, name: e.target.value })} className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-sm" />
                    </label>
                    <label className="text-xs font-semibold text-[#334155]">Legacy compatibility base
                      <select value={roleEdit.compatRole} onChange={(e) => setRoleEdit({ ...roleEdit, compatRole: e.target.value })} className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-sm">
                        {Object.entries(COMPAT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </label>
                    <label className="text-xs font-semibold text-[#334155] sm:col-span-2">Description
                      <input value={roleEdit.description} onChange={(e) => setRoleEdit({ ...roleEdit, description: e.target.value })} className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-sm" />
                    </label>
                  </div>
                  <div className="mt-2 flex justify-end gap-2">
                    <button type="button" onClick={() => setRoleEdit(null)} className={btn}>Cancel</button>
                    <button type="submit" className={btnPrimary}><Save className="h-3 w-3" /> Save Role</button>
                  </div>
                </form>
              ) : null}
              <form onSubmit={createRole} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <p className="text-sm font-bold text-[#0F172A]">Create custom role</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-[#334155]">Role name
                    <input required value={roleForm.name} onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })} placeholder="e.g. Reservation Officer" className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-sm" />
                  </label>
                  <label className="text-xs font-semibold text-[#334155]">Description
                    <input value={roleForm.description} onChange={(e) => setRoleForm({ ...roleForm, description: e.target.value })} className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-sm" />
                  </label>
                  <label className="text-xs font-semibold text-[#334155]">Legacy compatibility base
                    <select value={roleForm.compatRole} onChange={(e) => setRoleForm({ ...roleForm, compatRole: e.target.value })} className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-sm">
                      {Object.entries(COMPAT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-semibold text-[#334155]">Clone permissions from
                    <select value={roleForm.cloneFrom} onChange={(e) => setRoleForm({ ...roleForm, cloneFrom: e.target.value })} className="mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2 text-sm">
                      <option value="">Minimal (Dashboard + Profile)</option>
                      {roleList.filter((r) => r.key !== "admin").map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}
                    </select>
                  </label>
                </div>
                <p className="mt-2 text-[0.66rem] text-[#64748B]">Stable internal key is generated once. Built-in roles keep their identifiers. A role still assigned to users cannot be deleted; no user is reassigned automatically. Protected admin modules/capabilities are never cloned.</p>
                <div className="mt-2 flex justify-end">
                  <button type="submit" className={btnPrimary}><Plus className="h-3 w-3" /> Create Role</button>
                </div>
              </form>
              <p className="text-[0.66rem] text-[#64748B]">Custom roles use the configured matrix for module/action access. The legacy compatibility base keeps existing internal helpers (e.g. payment/discount rules) working and is chosen explicitly by an administrator.</p>
            </div>
            <div className="flex justify-end border-t border-[#E2E8F0] px-5 py-3">
              <button type="button" onClick={() => { setRolesOpen(false); setRoleEdit(null); setRoleError(""); }} className={btn}>Close</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
