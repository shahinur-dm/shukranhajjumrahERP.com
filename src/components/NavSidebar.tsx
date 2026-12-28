"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations, useLocale } from "next-intl";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { flattenNav, navForRole, type NavItem } from "@/lib/navigation";

const NAV_HREFS = [...new Set(flattenNav().map((n) => n.href.split("?")[0]))];

function hrefPath(href: string) {
  return href.split("?")[0];
}

function hrefMode(href: string) {
  const q = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
  return q ? new URLSearchParams(q).get("mode") : null;
}

function navLabel(t: ReturnType<typeof useTranslations>, locale: string, key: string) {
  try {
    const value = t(key);
    if (value && value !== key) return value;
  } catch {
    /* missing key */
  }
  if (key === "nav.challanList") return locale === "bn" ? "সব চালান" : "All Challan";
  if (key === "nav.sellReturnForm") return locale === "bn" ? "সেল রিটার্ন" : "Sell Return";
  if (key === "nav.sellReturnList") return locale === "bn" ? "সেল রিটার্ন তালিকা" : "Sell Return List";
  if (key === "nav.customerPayment") return locale === "bn" ? "কাস্টমার পেমেন্ট" : "Customer Payment";
  if (key === "nav.supplierPayment") return locale === "bn" ? "সাপ্লায়ার পেমেন্ট" : "Supplier Payment";
  if (key === "nav.allLeads") return locale === "bn" ? "সব লিড" : "All Leads";
  if (key === "nav.clients") return locale === "bn" ? "ক্লায়েন্ট" : "Clients";
  if (key === "nav.dealsPipeline") return locale === "bn" ? "ডিল পাইপলাইন" : "Deals Pipeline";
  if (key === "nav.salesCrm") return locale === "bn" ? "সেলস ও সিআরএম" : "Sales & CRM";
  if (key === "nav.serviceRecords") return locale === "bn" ? "সার্ভিস রেকর্ড" : "Service records";
  if (key === "nav.technicalService") return locale === "bn" ? "টেকনিক্যাল সার্ভিস" : "Technical service";
  if (key === "nav.projectInstall") return locale === "bn" ? "প্রজেক্ট ও ইনস্টলেশন" : "Project & Installation";
  if (key === "nav.hrPayroll") return locale === "bn" ? "এইচআর ও পে-রোল" : "HR & Payroll";
  if (key === "nav.businessDev") return locale === "bn" ? "বিজনেস ডেভ" : "Business Dev";
  if (key === "nav.hrAccount") return locale === "bn" ? "অ্যাকাউন্ট" : "Account";
  if (key === "nav.arm") return locale === "bn" ? "এআরএম" : "ARM";
  if (key === "nav.payroll") return locale === "bn" ? "পে-রোল" : "Payroll";
  if (key === "nav.salaries") return locale === "bn" ? "স্যালারি" : "Salaries";
  if (key === "nav.payslips") return locale === "bn" ? "পেস্লিপ" : "Payslips";
  if (key === "nav.hrTasks") return "Tasks";
  if (key === "nav.hrReports") return "HR Reports";
  if (key === "nav.listProposals") return locale === "bn" ? "প্রস্তাবনা" : "Proposals";
  if (key === "nav.addProposal") return locale === "bn" ? "প্রস্তাবনা যোগ" : "Add Proposal";
  if (key === "nav.newOrder") return locale === "bn" ? "নতুন অর্ডার" : "New order";
  if (key === "nav.fieldToday") return locale === "bn" ? "ফিল্ড আজকে" : "Field today";
  if (key === "nav.housesDue") return locale === "bn" ? "ডিউ সার্ভিস" : "Due service";
  if (key === "nav.serviceHistory") return locale === "bn" ? "সার্ভিস হিস্ট্রি" : "Service history";
  if (key === "nav.upcomingService") return locale === "bn" ? "আপকামিং সার্ভিস" : "Upcoming service";
  if (key === "nav.dueService") return locale === "bn" ? "ডিউ সার্ভিস" : "Due service";
  if (key === "nav.customers") return locale === "bn" ? "কাস্টমার" : "Customers";
  if (key === "nav.travelPassengers") return "Passport / Pax";
  if (key === "nav.travelPendingWork") return "Pending Work";
  if (key === "nav.travelByCountry") return "Passenger by Country";
  if (key === "nav.travelAgents") return "Agents";
  if (key === "nav.travelVendors") return locale === "bn" ? "ভেন্ডর ব্যবস্থাপনা" : "Vendors";
  if (key === "nav.travelPurposes") return locale === "bn" ? "কাজের তালিকা / উদ্দেশ্য" : "Work List / Purposes";
  if (key === "nav.travelUmrahHajj") return locale === "bn" ? "ওমরাহ ও হজ্জ" : "Umrah & Hajj";
  if (key === "nav.travelUmrah") return locale === "bn" ? "ওমরাহ গ্রুপ" : "Umrah Groups";
  if (key === "nav.travelHajj") return locale === "bn" ? "হজ্জ ব্যবস্থাপনা" : "Hajj Management";
  if (key === "nav.travelInvoices") return locale === "bn" ? "স্মার্ট ইনভয়েস" : "Smart Invoices";
  if (key === "nav.travelFinance") return locale === "bn" ? "ভেন্ডর পেমেন্ট ও লাভ-ক্ষতি" : "Vendor Pay & P&L";
  return key;
}

/** Longest matching href wins so /sales and /sales/quotations cannot both be active. */
function isNavActive(href: string | undefined, pathname: string, posMode?: string | null) {
  if (!href) return false;
  const path = hrefPath(href);
  const mode = hrefMode(href);
  if (pathname === "/pos") {
    if (posMode === "challan") return path === "/sales/challans";
    if (posMode === "proposal") return path === "/sales/proposals/add" || mode === "proposal";
    if (posMode === "quotation") return path === "/pos" && mode === "quotation";
    return path === "/pos" && !mode;
  }
  if (path === "/sales/returns" && pathname.startsWith("/sales/returns/")) return false;
  if (path === "/sales/returns/add" && pathname.startsWith("/sales/returns/") && pathname !== "/sales/returns") {
    return true;
  }
  if (pathname === path) return true;
  if (path === "/") return false;
  if (!pathname.startsWith(`${path}/`)) return false;
  return !NAV_HREFS.some(
    (other) =>
      other !== path &&
      other.startsWith(`${path}/`) &&
      (pathname === other || pathname.startsWith(`${other}/`)),
  );
}

function childIsActive(item: NavItem, pathname: string, posMode?: string | null): boolean {
  return !!item.children?.some(
    (c) => isNavActive(c.href, pathname, posMode) || childIsActive(c, pathname, posMode),
  );
}

function NavLeaf({
  item,
  pathname,
  posMode,
  collapsed,
}: {
  item: NavItem;
  pathname: string;
  posMode?: string | null;
  collapsed?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const Icon = item.icon;
  const active = isNavActive(item.href, pathname, posMode);
  const label = navLabel(t, locale, item.labelKey);

  return (
    <Link
      href={item.href!}
      title={label}
      className={cn(
        "group relative flex min-h-8 items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-1.5 text-[0.8125rem] font-semibold leading-tight tracking-[-0.005em] transition-all duration-150",
        active
          ? "border-[#38BDF8]/50 bg-[#0EA5E9] text-white font-bold shadow-sm"
          : "text-slate-100 hover:border-[#38BDF8]/20 hover:bg-white/[0.08] hover:text-white",
        collapsed && "justify-center px-0",
      )}
    >
      {active && !collapsed ? (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r bg-white" aria-hidden />
      ) : null}
      {Icon ? (
        <Icon className={cn("h-4 w-4 shrink-0 stroke-[1.8]", active ? "text-white" : "text-[#38BDF8]/85 group-hover:text-[#38BDF8]")} />
      ) : null}
      {!collapsed && (
        <span className="min-w-0 truncate leading-tight">
          {label}
        </span>
      )}
    </Link>
  );
}

function NestedNavGroup({
  child,
  item,
  pathname,
  posMode,
  collapsed,
}: {
  child: NavItem;
  item: NavItem;
  pathname: string;
  posMode?: string | null;
  collapsed?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const ChildIcon = child.icon || item.icon;
  const parentActive = isNavActive(child.href, pathname, posMode);
  const hasActiveChild = !!child.children?.some((n) => isNavActive(n.href, pathname, posMode));
  const [isOpen, setIsOpen] = useState(() => parentActive || hasActiveChild || !!child.defaultOpen);

  useEffect(() => {
    if (!(parentActive || hasActiveChild)) return;
    const timer = setTimeout(() => setIsOpen(true), 0);
    return () => clearTimeout(timer);
  }, [parentActive, hasActiveChild]);

  const label = navLabel(t, locale, child.labelKey);

  return (
    <div className="space-y-0.5">
      <div className="flex items-center gap-1">
        {child.href ? (
          <Link
            href={child.href}
            title={label}
            className={cn(
              "flex flex-1 min-h-7 items-center gap-2 rounded-lg border border-transparent px-2 py-1 text-[0.8rem] font-semibold leading-tight tracking-[-0.005em] transition-all duration-150",
              parentActive
                ? "border-[#38BDF8]/50 bg-[#0EA5E9] text-white font-bold shadow-sm"
                : "text-slate-100 hover:border-[#38BDF8]/20 hover:bg-white/[0.08] hover:text-white",
            )}
          >
            {ChildIcon ? (
              <ChildIcon className={cn("h-3.5 w-3.5 shrink-0 stroke-[1.8]", parentActive ? "text-white" : "text-[#38BDF8]/85")} />
            ) : null}
            <span className="min-w-0 truncate leading-tight">{label}</span>
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            className="flex flex-1 min-h-7 items-center justify-between gap-1 rounded-lg px-2 py-1 text-left text-[0.78rem] font-semibold tracking-wide text-slate-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
            title={label}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {ChildIcon ? <ChildIcon className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]/85" /> : null}
              <span className="truncate">{label}</span>
            </div>
            <ChevronDown
              className={cn(
                "h-3 w-3 shrink-0 text-[#38BDF8]/80 transition-transform duration-200",
                !isOpen && "-rotate-90",
              )}
            />
          </button>
        )}
        {child.href && (
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            className="flex h-6 w-6 items-center justify-center rounded text-[#38BDF8]/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            title={isOpen ? (locale === "bn" ? "সঙ্কুচিত করুন" : "Collapse") : (locale === "bn" ? "প্রসারিত করুন" : "Expand")}
            aria-label={isOpen ? "Collapse" : "Expand"}
          >
            <ChevronDown
              className={cn(
                "h-3 w-3 transition-transform duration-200",
                !isOpen && "-rotate-90",
              )}
            />
          </button>
        )}
      </div>

      {isOpen && !collapsed && (
        <div className="ml-[0.85rem] space-y-0.5 border-l border-[#38BDF8]/25 pl-2">
          {child.children?.map((nested) => {
            if (!nested.href) return null;
            const active = isNavActive(nested.href, pathname, posMode);
            const NestedIcon = nested.icon || ChildIcon;
            const nestedLabel = navLabel(t, locale, nested.labelKey);
            return (
              <Link
                key={nested.href}
                href={nested.href}
                title={nestedLabel}
                className={cn(
                  "flex min-h-7 items-center gap-2 rounded-lg border border-transparent px-2 py-1 text-[0.8rem] font-semibold leading-tight tracking-[-0.005em] transition-all duration-150",
                  active
                    ? "border-[#38BDF8]/50 bg-[#0EA5E9] text-white font-bold shadow-sm"
                    : "text-slate-300 hover:border-[#38BDF8]/20 hover:bg-white/[0.08] hover:text-white",
                )}
              >
                {NestedIcon ? (
                  <NestedIcon className={cn("h-3.5 w-3.5 shrink-0 stroke-[1.8]", active ? "text-white" : "text-[#38BDF8]/80")} />
                ) : null}
                <span className="min-w-0 truncate leading-tight">{nestedLabel}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NavGroup({
  item,
  pathname,
  posMode,
  collapsed,
  onExpandSidebar,
  open,
  onToggle,
}: {
  item: NavItem;
  pathname: string;
  posMode?: string | null;
  collapsed?: boolean;
  onExpandSidebar?: () => void;
  /** Controlled by NavSidebar so only one top-level group is open at a time. */
  open: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const Icon = item.icon;
  const childActive = childIsActive(item, pathname, posMode);

  const handleHeaderClick = () => {
    if (collapsed && onExpandSidebar) {
      onExpandSidebar();
      if (!open) onToggle();
      return;
    }
    onToggle();
  };

  const label = navLabel(t, locale, item.labelKey);

  return (
    <div>
      <button
        type="button"
        onClick={handleHeaderClick}
        className={cn(
          "group flex min-h-8 w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-1.5 text-left text-[0.8125rem] font-semibold leading-tight tracking-[-0.005em] transition-all duration-150 cursor-pointer",
          childActive
            ? "border-[#38BDF8]/30 bg-[rgba(14,165,233,0.18)] text-white"
            : "text-slate-100 hover:border-[#38BDF8]/20 hover:bg-white/[0.08] hover:text-white",
          collapsed && "justify-center px-0",
        )}
        title={label}
        aria-expanded={open}
      >
        {Icon ? (
          <Icon
            className={cn(
              "h-4 w-4 shrink-0 stroke-[1.8]",
              childActive ? "text-[#38BDF8]" : "text-[#38BDF8]/85 group-hover:text-[#38BDF8]",
            )}
          />
        ) : null}
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 truncate leading-tight">
              {label}
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-[#38BDF8]/80 transition-transform duration-200",
                !open && "-rotate-90",
              )}
            />
          </>
        )}
      </button>

      {open && !collapsed && (
        <div className="ml-[1.05rem] mt-1 space-y-0.5 border-l border-[#38BDF8]/25 pl-2">
          {item.children?.map((child) => {
            if (child.children?.length) {
              return (
                <NestedNavGroup
                  key={child.labelKey}
                  child={child}
                  item={item}
                  pathname={pathname}
                  posMode={posMode}
                  collapsed={collapsed}
                />
              );
            }
            if (!child.href) return null;
            const ChildIcon = child.icon || item.icon;
            const active = isNavActive(child.href, pathname, posMode);
            const childLabel = navLabel(t, locale, child.labelKey);
            return (
              <Link
                key={child.href}
                href={child.href}
                title={childLabel}
                className={cn(
                  "flex min-h-7 items-center gap-2 rounded-lg border border-transparent px-2 py-1 text-[0.8rem] font-semibold leading-tight tracking-[-0.005em] transition-all duration-150",
                  active
                    ? "border-[#38BDF8]/50 bg-[#0EA5E9] text-white font-bold shadow-sm"
                    : "text-slate-300 hover:border-[#38BDF8]/20 hover:bg-white/[0.08] hover:text-white",
                )}
              >
                {ChildIcon ? (
                  <ChildIcon className={cn("h-3.5 w-3.5 shrink-0 stroke-[1.8]", active ? "text-white" : "text-[#38BDF8]/80")} />
                ) : null}
                <span className="min-w-0 truncate leading-tight">{childLabel}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function NavSidebar({
  role,
  tree: treeProp,
  collapsed,
  onExpandSidebar,
}: {
  role?: string;
  tree?: NavItem[];
  collapsed?: boolean;
  onExpandSidebar?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const posMode = searchParams.get("mode");
  const tree = treeProp ?? navForRole(role || "admin");

  /**
   * Single source of truth for the top-level accordion: the labelKey of the
   * one open group, or null when every group is closed. Nested groups keep
   * their own independent state.
   */
  const [openGroupId, setOpenGroupId] = useState<string | null>(() => {
    const active = tree.find((item) => item.children?.length && childIsActive(item, pathname, posMode));
    if (active?.labelKey) return active.labelKey;
    const defaultGroup = tree.find((item) => item.children?.length && item.defaultOpen);
    return defaultGroup?.labelKey ?? null;
  });

  const activeGroupId =
    tree.find((item) => item.children?.length && childIsActive(item, pathname, posMode))?.labelKey ?? null;

  // Direct navigation/refresh to a submenu page (e.g. Flight List) opens its
  // parent group. This only reacts to route/search changes — manually opening
  // another group or closing this group while staying on the page is never
  // overridden by the active route.
  useEffect(() => {
    if (!activeGroupId) return;
    const timer = setTimeout(() => setOpenGroupId(activeGroupId), 0);
    return () => clearTimeout(timer);
  }, [activeGroupId, pathname, posMode]);

  const toggleGroup = (groupId: string) => {
    setOpenGroupId((current) => (current === groupId ? null : groupId));
  };

  return (
    <nav className="erp-nav-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
      {tree.map((item) => {
        if (!item.children?.length) {
          return (
            <NavLeaf
              key={item.labelKey}
              item={item}
              pathname={pathname}
              posMode={posMode}
              collapsed={collapsed}
            />
          );
        }
        return (
          <NavGroup
            key={item.labelKey}
            item={item}
            pathname={pathname}
            posMode={posMode}
            collapsed={collapsed}
            onExpandSidebar={onExpandSidebar}
            open={openGroupId === item.labelKey}
            onToggle={() => toggleGroup(item.labelKey)}
          />
        );
      })}
    </nav>
  );
}
