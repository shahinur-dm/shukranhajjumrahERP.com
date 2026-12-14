"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Palette,
  Users,
  ShieldCheck,
  ShieldAlert,
  Loader2,
  Lock,
} from "lucide-react";
import BusinessProfilePanel from "@/components/settings/BusinessProfilePanel";
import ThemePanel from "@/components/settings/ThemePanel";
import UsersPanel from "@/components/settings/UsersPanel";
import AccessPanel from "@/components/settings/AccessPanel";

type Permissions = Record<string, string[]>;
type TabKey = "business" | "theme" | "users" | "access";

const TABS: Array<{ key: TabKey; label: string; moduleKey: string; icon: typeof Building2; hint: string }> = [
  { key: "business", label: "Business Profile", moduleKey: "business-settings", icon: Building2, hint: "Company profile, offices and demo data" },
  { key: "theme", label: "Theme & Background", moduleKey: "theme-background", icon: Palette, hint: "Workspace theme, motion and branding" },
  { key: "users", label: "User Management", moduleKey: "user-management", icon: Users, hint: "Accounts, roles and password resets" },
  { key: "access", label: "Power Separator", moduleKey: "power-separator", icon: ShieldCheck, hint: "Module, submodule and action permissions" },
];

function hasView(perms: Permissions, moduleKey: string) {
  return (perms[moduleKey] || []).includes("view");
}

export default function AdministrationSettingsPage() {
  const router = useRouter();
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [roleLabel, setRoleLabel] = useState("");
  const [tab, setTab] = useState<TabKey | null>(null);
  const [userStats, setUserStats] = useState<{ totalUsers: number; activeUsers: number; inactiveUsers: number; availableRoles: number } | null>(null);
  const [loadError, setLoadError] = useState("");

  const allowedTabs = useMemo(() => {
    if (!perms) return [] as typeof TABS;
    const list = TABS.filter((t) => hasView(perms, t.moduleKey));
    // The standalone profile module also needs Business Profile access to open /settings.
    return list;
  }, [perms]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (!res.ok) throw new Error("session");
        const json = await res.json();
        if (cancelled) return;
        setPerms(json.permissions || {});
        setIsAdmin(Boolean(json.user?.isAdmin));
        setRoleLabel(String(json.user?.roleLabel || ""));
      } catch {
        if (!cancelled) setLoadError("Could not load your access profile.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!perms) return;
    const fromUrl = new URLSearchParams(window.location.search).get("tab") as TabKey | null;
    const saved = (() => {
      try {
        return window.sessionStorage.getItem("shukran_settings_tab") as TabKey | null;
      } catch {
        return null;
      }
    })();
    const valid = (key: string | null): key is TabKey => Boolean(key && allowedTabs.some((t) => t.key === key));
    const next = valid(fromUrl) ? fromUrl : valid(saved) ? saved : allowedTabs[0]?.key || null;
    const timer = setTimeout(() => setTab(next), 0);
    const onPop = () => {
      const t = new URLSearchParams(window.location.search).get("tab") as TabKey | null;
      if (valid(t)) setTab(t);
    };
    window.addEventListener("popstate", onPop);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", onPop);
    };
  }, [perms, allowedTabs]);

  const selectTab = useCallback((key: TabKey) => {
    setTab(key);
    try {
      window.sessionStorage.setItem("shukran_settings_tab", key);
    } catch {
      /* ignore */
    }
    const url = new URL(window.location.href);
    url.searchParams.set("tab", key);
    window.history.replaceState({}, "", url.toString());
  }, []);

  useEffect(() => {
    if (!perms || !hasView(perms, "user-management")) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/settings/users?limit=5&page=1", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) setUserStats(json.summary || null);
      } catch {
        /* summary is optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [perms]);

  const activeTab = allowedTabs.find((t) => t.key === tab) || null;

  return (
    <div className="gp-desk">
      {/* Premium administration hero */}
      <section className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#0B1120] via-[#0F1F3D] to-[#0B355C] px-5 py-6 text-white shadow-[0_24px_60px_-28px_rgba(8,20,45,0.65)] sm:px-7 sm:py-7">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[#0EA5E9]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 left-1/3 h-64 w-64 rounded-full bg-[#6D28D9]/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.24em] text-[#7DD3FC]">Administration Center</p>
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-white sm:text-[2rem]">Administration Settings</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#CBD5E1]">
              Manage your business profile, workspace appearance, users and access permissions from one secured workspace.
            </p>
            {roleLabel ? (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-[#E2E8F0]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#7DD3FC]" /> Signed in as {roleLabel}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            Reload settings
          </button>
        </div>

        <div className="relative mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Total users", value: userStats?.totalUsers ?? "—", tone: "from-[#0EA5E9]/25 to-[#0EA5E9]/5" },
            { label: "Active users", value: userStats?.activeUsers ?? "—", tone: "from-[#10B981]/25 to-[#10B981]/5" },
            { label: "Inactive users", value: userStats?.inactiveUsers ?? "—", tone: "from-[#F59E0B]/25 to-[#F59E0B]/5" },
            { label: "Available roles", value: userStats?.availableRoles ?? "—", tone: "from-[#6D28D9]/25 to-[#6D28D9]/5" },
          ].map((c) => (
            <div key={c.label} className={`rounded-2xl border border-white/10 bg-gradient-to-br ${c.tone} px-4 py-3 backdrop-blur-sm`}>
              <p className="text-[0.66rem] font-bold uppercase tracking-[0.16em] text-[#CBD5E1]">{c.label}</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-white">{c.value}</p>
            </div>
          ))}
        </div>
      </section>

      {loadError ? (
        <div className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          <ShieldAlert className="h-4 w-4" /> {loadError}
        </div>
      ) : null}

      {!perms ? (
        <div className="mt-5 flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-6 text-sm text-[#475569]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading administration settings…
        </div>
      ) : allowedTabs.length === 0 ? (
        <div className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-5 text-sm text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-bold">Access denied</p>
            <p className="mt-1">Your role does not have permission to open any Settings section. Ask an administrator to grant the required permissions.</p>
          </div>
        </div>
      ) : (
        <>
          {/* Modern tabs */}
          <div className="mt-5 flex gap-2 overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white/90 p-1.5 shadow-sm">
            {allowedTabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => selectTab(t.key)}
                  className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                    active
                      ? "bg-gradient-to-r from-[#0B1120] to-[#12325B] text-white shadow-md"
                      : "text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
                  }`}
                >
                  <Icon className={`h-4 w-4 ${active ? "text-[#7DD3FC]" : "text-[#64748B]"}`} />
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="mt-4">
            {!activeTab ? null : tab === "business" ? (
              <BusinessProfilePanel />
            ) : tab === "theme" ? (
              <ThemePanel />
            ) : tab === "users" ? (
              <UsersPanel />
            ) : tab === "access" ? (
              <AccessPanel isAdmin={isAdmin} roleLabel={roleLabel} />
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
