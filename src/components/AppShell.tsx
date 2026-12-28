"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, Suspense } from "react";
import { useTranslations, useLocale } from "next-intl";
import {
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  ChevronDown,
  UserCircle,
  Settings,
} from "lucide-react";
import { NavSidebar } from "@/components/NavSidebar";
import { BrandLogo, DualBrandLogos } from "@/components/BrandLogo";
import { BRAND } from "@/lib/brand";
import { navForPermissions, navForRole, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";

const MAX_IMAGE_BYTES = 800_000;

function readImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("invalid"));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      reject(new Error("too_large"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(file);
  });
}

function resolveBreadcrumbs(
  items: NavItem[],
  pathname: string,
  trail: string[] = [],
): string[] | null {
  let bestMatch: { depth: number; len: number; trail: string[] } | null = null;
  for (const item of items) {
    const nextTrail = [...trail, item.labelKey];
    const baseHref = item.href?.split("?")[0];
    if (baseHref && (pathname === baseHref || (baseHref !== "/" && pathname.startsWith(`${baseHref}/`)))) {
      const len = pathname === baseHref ? 10_000 + baseHref.length : baseHref.length;
      if (!bestMatch || len > bestMatch.len) {
        bestMatch = { depth: nextTrail.length, len, trail: nextTrail };
      }
    }
    if (item.children?.length) {
      const deeper = resolveBreadcrumbs(item.children, pathname, nextTrail);
      if (deeper) {
        const len = 5000 + deeper.length;
        if (!bestMatch || len > bestMatch.len) {
          bestMatch = { depth: deeper.length, len, trail: deeper };
        }
      }
    }
  }
  return bestMatch ? bestMatch.trail : null;
}

function safeLabel(t: ReturnType<typeof useTranslations>, locale: string, key: string) {
  try {
    const value = t(key);
    if (value && value !== key) return value;
  } catch {
    /* fallback below */
  }
  const bn = locale === "bn";
  const fallbacks: Record<string, string> = {
    "nav.salesCrm": bn ? "সেলস ও সিআরএম" : "Sales & CRM",
    "nav.serviceRecords": bn ? "সার্ভিস রেকর্ড" : "Service records",
    "nav.hrPayroll": bn ? "এইচআর ও পে-রোল" : "HR & Payroll",
    "nav.newOrder": bn ? "নতুন অর্ডার" : "New order",
    "nav.fieldToday": bn ? "ফিল্ড আজকে" : "Field today",
    "nav.clientFollowups": bn ? "ক্লায়েন্ট ফলো-আপ" : "Client follow-ups",
    "nav.allLeads": bn ? "সব লিড" : "All Leads",
    "nav.listProposals": bn ? "প্রস্তাবনা" : "Proposals",
    "nav.customers": "Customers",
    "nav.travelPassengers": "Passport / Pax",
    "nav.travelPendingWork": "Pending Work",
    "nav.travelByCountry": "Passenger by Country",
    "nav.hrTasks": "Tasks",
    "nav.hrReports": "HR Reports",
  };
  return fallbacks[key] || key.split(".").pop() || key;
}

export function AppShell({
  children,
  userName,
  role,
  roleKey,
  roleLabel,
  permissions,
  logoUrl,
  avatarUrl,
  canUploadBranding,
}: {
  children: React.ReactNode;
  userName: string;
  role: string;
  roleKey?: string;
  roleLabel?: string;
  permissions?: Record<string, string[]>;
  logoUrl?: string;
  avatarUrl?: string;
  canUploadBranding?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const bn = locale === "bn";
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [logo, setLogo] = useState(logoUrl || "");
  const [avatar, setAvatar] = useState(avatarUrl || "");
  const [imageError, setImageError] = useState("");
  const [grants, setGrants] = useState<Record<string, string[]> | null>(permissions || null);
  const [liveRoleLabel, setLiveRoleLabel] = useState(roleLabel || "");
  const [liveIsAdmin, setLiveIsAdmin] = useState<boolean>(role === "admin" || Boolean(roleKey === "admin"));
  const logoInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Refresh the effective permissions on navigation (immediate sync after an
  // administrator changes roles/permissions — no re-login required).
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (cancelled) return;
        if (json?.permissions && typeof json.permissions === "object") setGrants(json.permissions);
        if (json?.user?.roleLabel) setLiveRoleLabel(String(json.user.roleLabel));
        setLiveIsAdmin(Boolean(json?.user?.isAdmin));
      } catch {
        /* keep last known permissions */
      }
    };
    void refresh();
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  useEffect(() => {
    try {
      const saved =
        localStorage.getItem("shukran_sidebar_collapsed") ??
        localStorage.getItem("sigma_sidebar_collapsed");
      if (saved !== null) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCollapsed(saved === "true");
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("shukran_sidebar_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLogo(logoUrl || "");
  }, [logoUrl]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMenuOpen(false);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUserMenuOpen(false);
    document.body.classList.remove("gp-nav-lock");
    if (document.querySelectorAll('[role="dialog"][aria-modal="true"]').length === 0) {
      document.body.style.overflow = "";
      document.documentElement.style.overflow = "";
    }
  }, [pathname]);

  useEffect(() => {
    document.body.classList.toggle("gp-nav-lock", menuOpen);
    return () => document.body.classList.remove("gp-nav-lock");
  }, [menuOpen]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAvatar(avatarUrl || "");
  }, [avatarUrl]);

  useEffect(() => {
    if (!userMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (!userMenuRef.current?.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setUserMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [userMenuOpen]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function persistLogo(dataUrl: string) {
    const res = await fetch("/api/meta", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "business", logoUrl: dataUrl }),
    });
    if (!res.ok) {
      setImageError(bn ? "লোগো সংরক্ষণ হয়নি" : "Could not save logo");
      return;
    }
    setLogo(dataUrl);
    router.refresh();
  }

  async function persistAvatar(dataUrl: string) {
    const res = await fetch("/api/meta", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "profile", avatarUrl: dataUrl }),
    });
    if (!res.ok) {
      setImageError(bn ? "প্রোফাইল ছবি সংরক্ষণ হয়নি" : "Could not save profile image");
      return;
    }
    setAvatar(dataUrl);
    router.refresh();
  }

  async function onPick(kind: "logo" | "avatar", file?: File) {
    if (!file || !canUploadBranding) return;
    setImageError("");
    try {
      const dataUrl = await readImageFile(file);
      if (kind === "logo") {
        setLogo(dataUrl);
        await persistLogo(dataUrl);
      } else {
        setAvatar(dataUrl);
        await persistAvatar(dataUrl);
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      setImageError(
        code === "too_large"
          ? bn
            ? "ছবি ৮০০KB এর কম হতে হবে"
            : "Image must be under 800KB"
          : bn
            ? "শুধু ছবি ফাইল আপলোড করুন"
            : "Please upload an image file",
      );
    }
  }

  const initial = (userName || "A").trim().charAt(0).toUpperCase();
  const roleLabels: Record<string, { bn: string; en: string }> = {
    admin: { bn: "অ্যাডমিন", en: "Admin" },
    manager: { bn: "ম্যানেজার", en: "Manager" },
    cashier: { bn: "ক্যাশিয়ার", en: "Cashier" },
    accountant: { bn: "অ্যাকাউন্ট্যান্ট", en: "Accountant" },
    viewer: { bn: "ভিউয়ার", en: "Viewer" },
  };
  const roleCopy = roleLabels[roleKey || role] || roleLabels[role];
  const adminLabel = liveRoleLabel || (roleCopy ? (bn ? roleCopy.bn : roleCopy.en) : roleKey || role || "Manager");

  const tree = useMemo(
    () => (grants ? navForPermissions(grants) : navForRole(role || "admin")),
    [grants, role],
  );

  const breadcrumbs = useMemo(() => {
    const keys = resolveBreadcrumbs(tree, pathname);
    if (keys?.length) {
      return keys.map((k) => safeLabel(t, locale, k));
    }
    const segs = pathname.split("/").filter(Boolean);
    if (!segs.length) return [safeLabel(t, locale, "nav.dashboard")];
    return segs.slice(0, 2).map((s) => s.replace(/-/g, " "));
  }, [tree, pathname, t, locale]);

  const sidebarBody = (
    <>
      <div
        className={cn(
          "shrink-0 border-b border-white/10 px-3 py-3 transition-all",
          collapsed && "lg:px-2 lg:py-2.5 flex flex-col items-center gap-2",
        )}
      >
        <div className={cn("flex min-w-0 items-center justify-between gap-2 w-full", collapsed && "lg:justify-center")}>
          {collapsed ? (
            canUploadBranding ? (
              <button
                type="button"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#38BDF8]/40 bg-white p-0.5 shadow-sm cursor-pointer"
                onClick={() => logoInputRef.current?.click()}
                title={bn ? "কোম্পানি লোগো আপলোড" : "Upload company logo"}
              >
                <BrandLogo variant="mark" customUrl={logo} className="h-full w-full p-0 rounded-md" />
              </button>
            ) : (
              <BrandLogo
                variant="mark"
                customUrl={logo}
                className="h-9 w-9 border border-[#38BDF8]/40 shadow-sm"
              />
            )
          ) : (
            <div className="min-w-0 flex-1">
              {canUploadBranding ? (
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  title={bn ? "কোম্পানি লোগো আপলোড" : "Upload company logo"}
                  className="block w-full text-left cursor-pointer group"
                >
                  <DualBrandLogos
                    customUrl={logo}
                    className="h-20 w-full rounded-xl border border-[#38BDF8]/40 bg-white px-2.5 py-1.5 shadow-sm transition group-hover:border-[#0EA5E9]"
                  />
                </button>
              ) : (
                <DualBrandLogos
                  customUrl={logo}
                  className="h-20 w-full rounded-xl border border-[#38BDF8]/40 bg-white px-2.5 py-1.5 shadow-sm"
                />
              )}
              <div className="mt-1.5 flex items-center justify-between px-0.5">
                <span className="truncate text-[0.76rem] font-bold tracking-tight text-white">
                  {bn ? BRAND.appNameBn : BRAND.appName}
                </span>
                <span className="shrink-0 rounded bg-[#0EA5E9]/20 px-1.5 py-0.5 text-[0.62rem] font-bold uppercase tracking-wider text-[#38BDF8]">
                  ERP
                </span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={toggleCollapsed}
            className={cn(
              "hidden lg:flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#38BDF8]/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer self-start mt-1",
              collapsed && "hidden",
            )}
            title={bn ? "সাইডবার সঙ্কুচিত করুন" : "Collapse sidebar"}
            aria-label={bn ? "সাইডবার সঙ্কুচিত করুন" : "Collapse sidebar"}
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>
        {collapsed && (
          <button
            type="button"
            onClick={toggleCollapsed}
            className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-[#38BDF8]/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer mt-1"
            title={bn ? "সাইডবার প্রসারিত করুন" : "Expand sidebar"}
            aria-label={bn ? "সাইডবার প্রসারিত করুন" : "Expand sidebar"}
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}
        <input
          ref={logoInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void onPick("logo", e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <p
        className={cn(
          "px-3.5 pt-3 pb-1 text-[0.68rem] font-bold uppercase tracking-[0.1em] text-[#38BDF8]/85",
          collapsed && "lg:hidden",
        )}
      >
        {bn ? "নেভিগেশন ও মডিউল" : "Modules"}
      </p>
      {collapsed && <div className="hidden lg:block my-1 border-t border-white/10 mx-2" />}

      <Suspense fallback={null}>
        <NavSidebar
          role={role}
          tree={tree}
          collapsed={collapsed}
          onExpandSidebar={() => setCollapsed(false)}
        />
      </Suspense>

      <div
        className={cn(
          "mt-auto shrink-0 border-t border-white/10 p-2.5",
          collapsed && "lg:p-2 lg:flex lg:flex-col lg:items-center",
        )}
      >
        {imageError ? <p className="gp-sidebar-error mb-2 px-1 text-[0.75rem]">{imageError}</p> : null}
        <div
          className={cn(
            "flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.05] px-2.5 py-2",
            collapsed && "lg:px-1 lg:justify-center",
          )}
        >
          <button
            type="button"
            className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--gp-primary)] text-xs font-extrabold text-white ring-2 ring-[#38BDF8]/40 cursor-pointer"
            onClick={() => canUploadBranding && avatarInputRef.current?.click()}
            title={canUploadBranding ? (bn ? "প্রোফাইল ছবি আপলোড" : "Upload profile image") : userName}
          >
            {avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={avatar} alt="" className="h-full w-full object-cover" />
            ) : (
              initial
            )}
          </button>
          <div className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
            <p className="truncate text-[0.82rem] font-semibold leading-tight text-white">{userName}</p>
            <p className="truncate text-[0.7rem] font-semibold leading-tight text-[#38BDF8]">{adminLabel}</p>
          </div>
        </div>
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void onPick("avatar", e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
    </>
  );

  return (
    <div className="flex min-h-dvh overflow-x-clip bg-[var(--gp-bg)]">
      <a href="#app-main" className="gp-skip">
        {bn ? "মূল কন্টেন্টে যান" : "Skip to content"}
      </a>
      {menuOpen ? (
        <button
          type="button"
          className="gp-nav-scrim"
          aria-label={bn ? "মেনু বন্ধ" : "Close menu"}
          onClick={() => setMenuOpen(false)}
        />
      ) : null}
      <aside
        id="app-sidebar"
        className={cn(
          "gp-app-sidebar sticky top-0 z-40 flex h-dvh shrink-0 flex-col overflow-hidden bg-[var(--gp-sidebar)] text-white transition-[width] duration-200 ease-in-out",
          collapsed ? "lg:w-[68px] w-[268px]" : "w-[268px]",
          menuOpen && "is-open",
        )}
      >
        {sidebarBody}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="gp-topbar sticky top-0 z-30 flex h-[56px] items-center gap-2.5 border-b border-[var(--gp-line)] px-3 sm:px-5">
          <button
            type="button"
            className="gp-menu-btn"
            aria-expanded={menuOpen}
            aria-controls="app-sidebar"
            aria-label={bn ? "সাইডবার টগল" : "Toggle sidebar"}
            title={
              bn
                ? (collapsed ? "সাইডবার প্রসারিত করুন" : "সাইডবার সঙ্কুচিত করুন")
                : (collapsed ? "Expand sidebar" : "Collapse sidebar")
            }
            onClick={() => {
              if (typeof window !== "undefined" && window.innerWidth < 960) {
                setMenuOpen((open) => !open);
              } else {
                toggleCollapsed();
              }
            }}
          >
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <Link href="/dashboard" className="flex items-center gap-2 min-w-0">
            <DualBrandLogos
              customUrl={logo}
              compact
              className="h-10 w-[116px] sm:h-11 sm:w-[144px] rounded-lg border border-[var(--gp-line-strong)] px-1.5 sm:px-2 shadow-xs"
            />
            <div className="min-w-0 hidden sm:block">
              <p className="truncate text-[0.86rem] font-extrabold leading-tight tracking-tight text-[var(--gp-ink)]">
                {bn ? BRAND.appNameBn : BRAND.appName}
              </p>
              <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-[0.72rem] font-medium text-[var(--gp-text-muted)]">
                <span className="text-[var(--gp-primary-ink)] font-semibold">ERP</span>
                {breadcrumbs.map((crumb, idx) => (
                  <span key={`${crumb}-${idx}`} className="inline-flex items-center gap-1 truncate max-w-[140px]">
                    <ChevronRight className="h-3 w-3 shrink-0 text-[var(--gp-line-strong)]" />
                    <span className={cn("truncate capitalize", idx === breadcrumbs.length - 1 && "text-[var(--gp-ink)] font-semibold")}>
                      {crumb}
                    </span>
                  </span>
                ))}
              </nav>
            </div>
          </Link>

          <div className="sm:hidden min-w-0 flex-1">
            <p className="truncate text-[0.84rem] font-bold text-[var(--gp-ink)]">
              {bn ? BRAND.appNameBn : BRAND.appName}
            </p>
            <p className="truncate text-[0.72rem] text-[var(--gp-text-muted)]">
              {breadcrumbs[breadcrumbs.length - 1]}
            </p>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                aria-expanded={userMenuOpen}
                className="flex h-9 items-center gap-2 rounded-lg border border-[var(--gp-line)] bg-[var(--gp-bg)] px-2 pr-2.5 text-left transition hover:border-[var(--gp-primary)] hover:bg-[var(--gp-primary-soft)] cursor-pointer"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--gp-secondary)] text-[0.7rem] font-bold text-[#38BDF8]">
                  {avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatar} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initial
                  )}
                </span>
                <span className="hidden md:block max-w-[120px] truncate text-xs font-bold text-[var(--gp-ink)]">
                  {userName}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-[var(--gp-text-muted)]" />
              </button>

              {userMenuOpen ? (
                <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-[var(--gp-line)] bg-white p-1.5 shadow-lg z-50">
                  <div className="border-b border-[var(--gp-line)] px-2.5 py-2 mb-1">
                    <p className="truncate text-xs font-bold text-[var(--gp-ink)]">{userName}</p>
                    <p className="truncate text-[0.7rem] font-semibold text-[var(--gp-primary-ink)]">{adminLabel}</p>
                  </div>
                  <Link
                    href="/profile"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[var(--gp-ink)] hover:bg-[var(--gp-primary-soft)]"
                  >
                    <UserCircle className="h-4 w-4 text-[var(--gp-secondary-brown)]" />
                    {bn ? "প্রোফাইল" : "Profile"}
                  </Link>
                  {role === "admin" || role === "manager" || role === "accountant" ? (
                    <Link
                      href="/settings"
                      onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[var(--gp-ink)] hover:bg-[var(--gp-primary-soft)]"
                    >
                      <Settings className="h-4 w-4 text-[var(--gp-secondary-brown)]" />
                      {t("nav.businessSettings")}
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      void logout();
                    }}
                    className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold text-[var(--gp-danger)] hover:bg-[var(--gp-danger-soft)] cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    {t("nav.logout")}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>
        <main id="app-main" className="gp-page min-w-0 px-3 py-3 sm:px-4 lg:px-5">
          {children}
        </main>
      </div>
    </div>
  );
}
