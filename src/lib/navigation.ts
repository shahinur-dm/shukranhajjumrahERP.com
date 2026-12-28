import type { LucideIcon } from "lucide-react";
import { pageRequirement } from "@/lib/access/registry";
import {
  LayoutDashboard,
  Users,
  Truck,
  ShoppingCart,
  Wallet,
  BarChart3,
  Settings,
  UserCircle,
  FileText,
  List,
  Briefcase,
  CalendarDays,
  ScrollText,
  Building2,
  BookOpenCheck,
  UserCheck,
  ListChecks,
  Compass,
  Receipt,
  TrendingUp,
  ClipboardList,
  Globe,
  Plane,
  Ticket,
} from "lucide-react";

export type NavItem = {
  href?: string;
  labelKey: string;
  icon?: LucideIcon;
  moduleId?: string;
  defaultOpen?: boolean;
  children?: NavItem[];
};

/** Slim Sigma desk (~21 links). Hidden leftover routes still work by URL. */
export const NAV_TREE: NavItem[] = [
  { href: "/dashboard", labelKey: "nav.dashboard", icon: LayoutDashboard },
  { href: "/travel/passengers", labelKey: "nav.travelPassengers", icon: BookOpenCheck },
  { href: "/travel/pending-work", labelKey: "nav.travelPendingWork", icon: ClipboardList },
  { href: "/travel/passengers/by-country", labelKey: "nav.travelByCountry", icon: Globe },
  { href: "/travel/agents", labelKey: "nav.travelAgents", icon: UserCheck },
  { href: "/travel/vendors", labelKey: "nav.travelVendors", icon: Building2 },
  { href: "/travel/purposes", labelKey: "nav.travelPurposes", icon: ListChecks },
  {
    href: "/travel/umrah",
    labelKey: "nav.travelUmrahHajj",
    icon: Compass,
    children: [
      { href: "/travel/umrah", labelKey: "nav.travelUmrah", icon: Compass },
      { href: "/travel/hajj", labelKey: "nav.travelHajj", icon: CalendarDays },
      { href: "/travel/flights", labelKey: "nav.travelFlights", icon: Plane },
      { href: "/travel/due-list", labelKey: "nav.travelDueList", icon: Wallet },
      { href: "/travel/air-tickets", labelKey: "nav.travelAirTickets", icon: Ticket },
    ],
  },
  { href: "/travel/invoices", labelKey: "nav.travelInvoices", icon: Receipt },
  { href: "/travel/finance", labelKey: "nav.travelFinance", icon: TrendingUp },
  {
    labelKey: "nav.salesCrm",
    icon: ShoppingCart,
    defaultOpen: true,
    children: [
      { href: "/crm", labelKey: "nav.crmDashboard", icon: TrendingUp, moduleId: "crm-leads" },
      { href: "/contacts/customers", labelKey: "nav.customers", icon: Building2, moduleId: "customers" },
      { href: "/crm/leads", labelKey: "nav.allLeads", moduleId: "crm-leads" },
      { href: "/crm/followups", labelKey: "crm.followups", moduleId: "crm-followups" },
      { href: "/crm/client-followups", labelKey: "nav.clientFollowups", moduleId: "crm-followups" },
      { href: "/crm/integrations", labelKey: "nav.crmIntegrations", icon: Globe, moduleId: "crm-leads" },
      { href: "/pos?mode=quotation", labelKey: "nav.pos", icon: FileText, moduleId: "pos" },
      { href: "/pos", labelKey: "nav.newOrder", icon: ShoppingCart, moduleId: "sales" },
      { href: "/sales/proposals", labelKey: "nav.listProposals", icon: ScrollText, moduleId: "sales-proposals" },
      { href: "/sales/quotations", labelKey: "nav.listQuotations", icon: FileText, moduleId: "sales-quotes" },
      { href: "/sales", labelKey: "nav.allSales", icon: List, moduleId: "sales" },
    ],
  },
  {
    labelKey: "nav.hrPayroll",
    icon: Briefcase,
    children: [
      { href: "/contacts/employees", labelKey: "nav.employees", moduleId: "payroll" },
      { href: "/hr/leaves", labelKey: "nav.leaves", moduleId: "payroll" },
      { href: "/hr/attendance", labelKey: "nav.attendance", moduleId: "payroll" },
      { href: "/hr/payroll", labelKey: "nav.payroll", icon: CalendarDays, moduleId: "payroll" },
      { href: "/contacts/payslips", labelKey: "nav.payslips", icon: Receipt, moduleId: "payroll" },
      { href: "/hr/tasks", labelKey: "nav.hrTasks", icon: ListChecks, moduleId: "hr-tasks" },
      { href: "/hr/reports", labelKey: "nav.hrReports", icon: BarChart3, moduleId: "hr-reports" },
    ],
  },
  {
    labelKey: "nav.purchases",
    icon: Truck,
    children: [
      { href: "/purchases", labelKey: "nav.listPurchases", moduleId: "purchases" },
    ],
  },
  {
    labelKey: "nav.expenses",
    icon: Wallet,
    children: [
      { href: "/expenses", labelKey: "nav.listExpenses", moduleId: "expenses" },
    ],
  },
  {
    labelKey: "nav.reports",
    icon: BarChart3,
    children: [
      { href: "/reports/profit-loss", labelKey: "reports.profitLoss", moduleId: "report-profit-loss" },
    ],
  },
  {
    labelKey: "nav.settings",
    icon: Settings,
    children: [
      { href: "/settings", labelKey: "nav.businessSettings", moduleId: "settings-business" },
    ],
  },
  { href: "/users", labelKey: "nav.users", icon: Users, moduleId: "users" },
  { href: "/profile", labelKey: "nav.profile", icon: UserCircle, moduleId: "profile" },
];

const VIEWER_HREFS = new Set([
  "/dashboard",
  "/travel/passengers",
  "/travel/pending-work",
  "/travel/passengers/by-country",
  "/travel/agents",
  "/travel/vendors",
  "/travel/purposes",
  "/travel/umrah",
  "/travel/hajj",
  "/travel/flights",
  "/travel/due-list",
  "/travel/air-tickets",
  "/travel/invoices",
  "/travel/finance",
  "/contacts/customers",
  "/hr/attendance",
  "/hr/leaves",
  "/hr/tasks",
  "/hr/arm",
  "/reports/profit-loss",
  "/profile",
]);

const CASHIER_HREFS = new Set([
  "/dashboard",
  "/travel/passengers",
  "/travel/pending-work",
  "/travel/passengers/by-country",
  "/travel/agents",
  "/travel/umrah",
  "/travel/hajj",
  "/travel/flights",
  "/travel/due-list",
  "/travel/air-tickets",
  "/travel/invoices",
  "/contacts/customers",
  "/pos?mode=quotation",
  "/pos",
  "/sales/quotations",
  "/sales",
  "/hr/attendance",
  "/hr/leaves",
  "/hr/tasks",
  "/profile",
]);

const ACCOUNTANT_HREFS = new Set([
  "/dashboard",
  "/travel/passengers",
  "/travel/pending-work",
  "/travel/passengers/by-country",
  "/travel/agents",
  "/travel/vendors",
  "/travel/purposes",
  "/travel/umrah",
  "/travel/hajj",
  "/travel/flights",
  "/travel/due-list",
  "/travel/air-tickets",
  "/travel/invoices",
  "/travel/finance",
  "/hr/payroll",
  "/contacts/employees",
  "/hr/leaves",
  "/hr/attendance",
  "/hr/tasks",
  "/hr/reports",
  "/purchases",
  "/expenses",
  "/reports/profit-loss",
  "/settings",
  "/profile",
]);

function hrefAllowed(href: string | undefined, allow: Set<string> | null) {
  if (!href) return true;
  if (!allow) return true;
  return allow.has(href);
}

function filterTree(items: NavItem[], allow: Set<string> | null): NavItem[] {
  const out: NavItem[] = [];
  for (const item of items) {
    const children = item.children ? filterTree(item.children, allow) : undefined;
    const selfOk = hrefAllowed(item.href, allow);
    if (item.href && selfOk) {
      out.push({ ...item, children: children?.length ? children : undefined });
    } else if (children?.length) {
      out.push({ ...item, children });
    }
  }
  return out;
}

export function navForRole(role: string): NavItem[] {
  if (role === "viewer") return filterTree(NAV_TREE, VIEWER_HREFS);
  if (role === "cashier") return filterTree(NAV_TREE, CASHIER_HREFS);
  if (role === "accountant") return filterTree(NAV_TREE, ACCOUNTANT_HREFS);
  return NAV_TREE;
}

/**
 * Permission-driven navigation (Power Separator). A nav item is visible when
 * the user's effective permissions include view access for its module path.
 * Container items are visible when at least one visible child exists.
 */
export function navForPermissions(grants: Record<string, string[]> | null | undefined, tree: NavItem[] = NAV_TREE): NavItem[] {
  if (!grants) return tree;
  const allowed = (href?: string) => {
    if (!href) return true;
    const modules = pageRequirement(href.split("?")[0]);
    if (!modules) return true;
    return modules.some((m) => (grants[m] || []).includes("view"));
  };
  const out: NavItem[] = [];
  for (const item of tree) {
    const children = item.children ? navForPermissions(grants, item.children) : undefined;
    if (item.href && allowed(item.href)) {
      out.push({ ...item, children: children?.length ? children : undefined });
    } else if (children?.length) {
      out.push({ ...item, children });
    }
  }
  return out;
}

export function flattenNav(items: NavItem[] = NAV_TREE): { href: string; moduleId?: string }[] {
  const out: { href: string; moduleId?: string }[] = [];
  for (const item of items) {
    if (item.href) out.push({ href: item.href, moduleId: item.moduleId });
    if (item.children) out.push(...flattenNav(item.children));
  }
  return out;
}
