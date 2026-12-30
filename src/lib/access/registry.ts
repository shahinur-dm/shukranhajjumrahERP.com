/**
 * Central access-control registry (client-safe).
 * Module keys are stable identifiers; labels are display-only.
 * Baseline role grants preserve the effective access that existed before the
 * Power Separator was introduced.
 */
export type ActionKey =
  | "view"
  | "create"
  | "edit"
  | "delete"
  | "print"
  | "export"
  | "receive_payment"
  | "approve_discount"
  | "assign_passenger"
  | "manage_flight"
  | "manage_documents"
  | "configure_sms"
  | "payroll_approve"
  | "manage_users"
  | "manage_roles"
  | "manage_permissions"
  | "manage_branding";

export type ModuleNode = {
  key: string;
  label: string;
  description?: string;
  actions: ActionKey[];
  children?: ModuleNode[];
  alwaysAllowed?: boolean;
  protectedModule?: boolean;
};

export const ACTION_LABELS: Record<ActionKey, string> = {
  view: "View",
  create: "Create",
  edit: "Edit",
  delete: "Delete",
  print: "Print",
  export: "Export",
  receive_payment: "Receive Payment",
  approve_discount: "Approve Discount",
  assign_passenger: "Assign Passenger",
  manage_flight: "Manage Flight",
  manage_documents: "Manage Documents",
  configure_sms: "Configure SMS",
  payroll_approve: "Approve Payroll",
  manage_users: "Manage Users",
  manage_roles: "Manage Roles",
  manage_permissions: "Manage Permissions",
  manage_branding: "Manage Branding",
};

/** Hard security boundaries: only the immutable admin role can ever hold these. */
export const PROTECTED_ACTIONS: ActionKey[] = ["manage_users", "manage_roles", "manage_permissions", "manage_branding"];
export const PROTECTED_MODULES = ["user-management", "power-separator"];

export const MODULE_TREE: ModuleNode[] = [
  { key: "dashboard", label: "Dashboard", actions: ["view"] },
  { key: "field-today", label: "Field Today", actions: ["view", "create", "edit"] },
  {
    key: "passengers",
    label: "Passport / Pax",
    actions: ["view", "create", "edit", "delete", "manage_documents", "print", "export"],
  },
  { key: "pending-work", label: "Pending Work", actions: ["view", "edit"] },
  { key: "passenger-country", label: "Passenger by Country", actions: ["view", "export"] },
  { key: "agents", label: "Agents", actions: ["view", "create", "edit", "delete", "manage_documents", "export"] },
  { key: "vendors", label: "Vendors", actions: ["view", "create", "edit", "delete", "print", "export"] },
  { key: "purposes", label: "Work List / Purposes", actions: ["view", "create", "edit", "delete"] },
  {
    key: "umrah-hajj",
    label: "Umrah & Hajj",
    description: "Pilgrimage operations group",
    actions: [],
    children: [
      {
        key: "umrah-groups",
        label: "Umrah Groups",
        actions: ["view", "create", "edit", "delete", "assign_passenger", "manage_flight", "print", "export"],
      },
      {
        key: "hajj-management",
        label: "Hajj Management",
        actions: ["view", "create", "edit", "delete", "receive_payment", "print", "export"],
      },
      {
        key: "flight-list",
        label: "Flight List",
        actions: ["view", "create", "edit", "delete", "assign_passenger", "manage_documents", "configure_sms", "print", "export"],
      },
      {
        key: "master-due-list",
        label: "Master Due List",
        actions: ["view", "receive_payment", "print", "export"],
      },
      {
        key: "air-tickets",
        label: "Air Tickets & Manifest",
        actions: ["view", "create", "edit", "delete", "receive_payment", "manage_flight", "print", "export"],
      },
    ],
  },
  {
    key: "invoices",
    label: "Smart Invoices",
    actions: ["view", "create", "edit", "delete", "receive_payment", "approve_discount", "print", "export"],
  },
  { key: "vendor-finance", label: "Vendor Pay & P&L", actions: ["view", "create", "edit", "delete", "print", "export"] },
  {
    key: "sales-crm",
    label: "Sales & CRM",
    description: "Sales, leads, follow-ups and orders",
    actions: [],
    children: [
      { key: "customers", label: "Customers", actions: ["view", "create", "edit", "delete", "print", "export"] },
      { key: "leads", label: "All Leads", actions: ["view", "create", "edit", "delete", "export"] },
      { key: "follow-ups", label: "Follow-ups", actions: ["view", "create", "edit", "delete"] },
      { key: "client-followups", label: "Client Follow-ups", actions: ["view", "create", "edit", "delete"] },
      { key: "quotations", label: "Quotations", actions: ["view", "create", "edit", "delete", "print", "export"] },
      { key: "proposals", label: "Proposals", actions: ["view", "create", "edit", "delete", "print", "export"] },
      { key: "orders", label: "Orders", actions: ["view", "create", "edit", "delete", "print", "export"] },
      { key: "pos", label: "New Order (POS)", actions: ["view", "create", "edit"] },
    ],
  },
  {
    key: "hr-payroll",
    label: "HR & Payroll",
    description: "Employees, attendance, leave and payroll",
    actions: [],
    children: [
      { key: "employees", label: "Employees", actions: ["view", "create", "edit", "delete", "print", "export"] },
      { key: "leaves", label: "Leaves", actions: ["view", "create", "edit", "delete"] },
      { key: "attendance", label: "Attendance", actions: ["view", "create", "edit"] },
      { key: "payroll", label: "Payroll", actions: ["view", "create", "edit", "payroll_approve", "print", "export"] },
      { key: "hr-tasks", label: "HR Tasks", actions: ["view", "create", "edit", "delete"] },
      { key: "hr-reports", label: "HR Reports", actions: ["view", "print", "export"] },
    ],
  },
  { key: "purchases", label: "Purchases", actions: ["view", "create", "edit", "delete", "print", "export"] },
  { key: "expenses", label: "Expenses", actions: ["view", "create", "edit", "delete", "print", "export"] },
  { key: "reports", label: "Reports", actions: ["view", "print", "export"] },
  {
    key: "settings",
    label: "Settings",
    description: "Administration and access control",
    actions: [],
    children: [
      { key: "business-settings", label: "Business Settings", actions: ["view", "edit"] },
      { key: "theme-background", label: "Theme & Background", actions: ["view", "edit", "manage_branding"] },
      { key: "user-management", label: "User Management", actions: ["view", "manage_users"], protectedModule: true },
      { key: "power-separator", label: "Power Separator", actions: ["view", "manage_permissions", "manage_roles"], protectedModule: true },
    ],
  },
  { key: "profile", label: "Profile", actions: ["view", "edit"], alwaysAllowed: true },
];
// NOTE: protected admin-only actions are declared once (see PROTECTED_ACTIONS).
// power-separator is listed before user-management intentionally? Keep order stable:
// Settings tabs are rendered from this order: Business, Theme, User, Power.

export function flattenModules(tree: ModuleNode[] = MODULE_TREE): ModuleNode[] {
  const out: ModuleNode[] = [];
  for (const node of tree) {
    if (node.children?.length) out.push(...flattenModules(node.children));
    else out.push(node);
  }
  return out;
}

export function leafModuleKeys(): string[] {
  return flattenModules().map((m) => m.key);
}

export function moduleNodeByKey(key: string): ModuleNode | null {
  return flattenModules().find((m) => m.key === key) || null;
}

export type Grants = Record<string, ActionKey[]>;

export const EMPTY_GRANTS: Grants = {};

export function grantsAllow(grants: Grants, moduleKey: string, action: ActionKey): boolean {
  return (grants[moduleKey] || []).includes(action);
}

export function anyGrantsAllow(grants: Grants, modules: string[], action: ActionKey): boolean {
  return modules.some((m) => grantsAllow(grants, m, action));
}

/** All actions that can ever be granted for a module (admin gets these). */
export function allActions(): ActionKey[] {
  return Object.keys(ACTION_LABELS) as ActionKey[];
}

/** Modules that grant access to a page path (any one of them is sufficient). */
export function pageRequirement(pathname: string): string[] | null {
  const p = (pathname || "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (p === "/" || p === "/access-denied" || p.startsWith("/login") || p.startsWith("/inquiry") || p.startsWith("/api/")) return null;
  if (p === "/profile" || p.startsWith("/profile/")) return ["profile"];
  if (p === "/settings" || p.startsWith("/settings/")) {
    return ["business-settings", "theme-background", "user-management", "power-separator"];
  }
  if (p === "/users" || p.startsWith("/users/")) return ["user-management"];
  if (p.startsWith("/dashboard")) return ["dashboard"];
  if (p === "/m" || p.startsWith("/m/")) return ["field-today"];
  if (p.startsWith("/travel/passengers/by-country")) return ["passenger-country"];
  if (p.startsWith("/travel/passengers")) return ["passengers"];
  if (p.startsWith("/travel/pending-work")) return ["pending-work"];
  if (p.startsWith("/travel/agents")) return ["agents"];
  if (p.startsWith("/travel/vendors")) return ["vendors"];
  if (p.startsWith("/travel/purposes")) return ["purposes"];
  if (p.startsWith("/travel/umrah")) return ["umrah-groups"];
  if (p.startsWith("/travel/hajj")) return ["hajj-management"];
  if (p.startsWith("/travel/flights")) return ["flight-list"];
  if (p.startsWith("/travel/due-list")) return ["master-due-list"];
  if (p.startsWith("/travel/air-tickets")) return ["air-tickets"];
  if (p.startsWith("/travel/invoices")) return ["invoices"];
  if (p.startsWith("/travel/finance")) return ["vendor-finance"];
  if (p.startsWith("/travel/management-profit")) return ["vendor-finance"];
  if (p.startsWith("/contacts/customers")) return ["customers"];
  if (p.startsWith("/contacts/employees")) return ["employees"];
  if (p.startsWith("/contacts/payslips")) return ["payroll"];
  if (p.startsWith("/contacts/suppliers") || p.startsWith("/purchases")) return ["purchases"];
  if (p.startsWith("/crm/leads") || p.startsWith("/crm/integrations")) return ["leads"];
  if (p.startsWith("/crm/client-followups")) return ["client-followups"];
  if (p.startsWith("/crm/followups")) return ["follow-ups"];
  if (p.startsWith("/crm/clients")) return ["customers"];
  if (p.startsWith("/crm/proposals") || p.startsWith("/sales/proposals")) return ["proposals"];
  if (p.startsWith("/sales/quotations")) return ["quotations"];
  if (p.startsWith("/sales")) return ["orders"];
  if (p === "/pos" || p.startsWith("/pos/")) return ["pos"];
  if (p.startsWith("/hr/leaves")) return ["leaves"];
  if (p.startsWith("/hr/attendance")) return ["attendance"];
  if (p.startsWith("/hr/tasks")) return ["hr-tasks"];
  if (p.startsWith("/hr/reports")) return ["hr-reports", "reports"];
  if (p.startsWith("/hr/")) return ["payroll"];
  if (p.startsWith("/expenses")) return ["expenses"];
  if (p.startsWith("/reports")) return ["reports"];
  // Legacy/hidden pages that are not part of the permission matrix keep their
  // previous authenticated-only access (they are not linked from navigation).
  return null;
}

export type ApiRequirement = { modules: string[]; action: ActionKey };

const METHOD_ACTION: Record<string, ActionKey> = {
  GET: "view",
  HEAD: "view",
  POST: "create",
  PUT: "edit",
  PATCH: "edit",
  DELETE: "delete",
};

/**
 * Returns the module/action requirement for an API request.
 * `null` means "no module rule" (public, self-service, or legacy API that must
 * keep working for the modules that call it internally).
 */
export function apiRequirement(method: string, pathname: string, search: URLSearchParams | string | null): ApiRequirement | null {
  const m = (method || "GET").toUpperCase();
  const generic = METHOD_ACTION[m] || "view";
  const p = (pathname || "").replace(/\/+$/, "") || "/";
  if (!p.startsWith("/api/")) return null;
  const rest = p.slice(4); // remove "/api", keep the leading slash
  const sp = typeof search === "string" ? new URLSearchParams(search) : search;

  // Public / shared endpoints
  if (
    rest.startsWith("/auth/") ||
    rest === "/locale" ||
    rest === "/favicon" ||
    rest === "/meta" ||
    rest.startsWith("/meta/") ||
    rest.startsWith("/settings/appearance") ||
    rest === "/settings/appearance" ||
    rest === "/travel/sms/cron" ||
    rest === "/seed" ||
    rest.startsWith("/crm/webhooks/") ||
    rest === "/crm/public-inquiry"
  ) {
    return null;
  }

  // Settings / administration APIs
  if (rest === "/settings/branding") return { modules: ["theme-background"], action: "manage_branding" };
  if (rest.startsWith("/settings/users")) {
    return m === "GET" ? { modules: ["user-management"], action: "view" } : { modules: ["user-management"], action: "manage_users" };
  }
  if (rest.startsWith("/settings/access") || rest.startsWith("/settings/roles")) {
    if (rest.includes("/roles")) {
      return m === "GET" ? { modules: ["power-separator"], action: "view" } : { modules: ["power-separator"], action: "manage_roles" };
    }
    if (rest.includes("/restore")) return { modules: ["power-separator"], action: "manage_permissions" };
    if (rest.includes("/overrides")) {
      return m === "GET" ? { modules: ["power-separator"], action: "view" } : { modules: ["power-separator"], action: "manage_permissions" };
    }
    return m === "GET" ? { modules: ["power-separator"], action: "view" } : { modules: ["power-separator"], action: "manage_permissions" };
  }

  // Legacy generic module APIs
  if (rest.startsWith("/modules/")) {
    const id = rest.slice("/modules/".length).split("/")[0];
    if (id === "users") return m === "GET" ? { modules: ["user-management"], action: "view" } : { modules: ["user-management"], action: "manage_users" };
    if (id === "roles") return m === "GET" ? { modules: ["power-separator"], action: "view" } : { modules: ["power-separator"], action: "manage_roles" };
    const legacyMap: Record<string, string> = {
      customers: "customers",
      suppliers: "purchases",
      employees: "employees",
      purchases: "purchases",
      expenses: "expenses",
      sales: "orders",
      "crm-leads": "leads",
      "crm-followups": "follow-ups",
      "crm-clients": "customers",
      "crm-campaigns": "follow-ups",
      "crm-proposals": "proposals",
      payroll: "payroll",
      payslips: "payroll",
      "expense-categories": "expenses",
      "sales-quotes": "quotations",
      "sales-proposals": "proposals",
      "pos-list": "pos",
    };
    const mapped = legacyMap[id];
    if (mapped) return { modules: [mapped], action: generic };
    return null;
  }

  // Travel ERP
  if (rest.startsWith("/travel/")) {
    const parts = rest.split("/").filter(Boolean); // ["travel", ...]
    const sec = parts[1] || "";
    const sub = rest;
    if (sec === "passengers") {
      if (sub.startsWith("/travel/passengers/by-country")) return { modules: ["passengers", "passenger-country"], action: generic };
      if (sub.includes("/document") || sub.includes("/ticket-document")) return { modules: ["passengers"], action: m === "GET" ? "view" : "manage_documents" };
      if (sub.includes("/scan-passport")) return { modules: ["passengers"], action: m === "GET" ? "view" : "create" };
      if (sub.includes("/tasks")) return { modules: ["passengers"], action: generic === "view" ? "view" : "edit" };
      return { modules: ["passengers"], action: generic };
    }
    if (sec === "agents") {
      if (sub.includes("/document")) return { modules: ["agents"], action: m === "GET" ? "view" : "manage_documents" };
      if (m === "GET") return { modules: ["agents", "invoices", "umrah-groups", "hajj-management", "flight-list", "passengers", "pending-work"], action: "view" };
      return { modules: ["agents"], action: generic };
    }
    if (sec === "vendors") {
      if (m === "GET") return { modules: ["vendors", "invoices", "umrah-groups", "hajj-management", "flight-list", "passengers", "vendor-finance", "pending-work"], action: "view" };
      return { modules: ["vendors"], action: generic };
    }
    if (sec === "purposes") {
      // The purpose list is also read by the Smart Invoice form (other modules
      // need the active service list). Purpose-specific sub-APIs stay bound to
      // the purposes module only.
      if (m === "GET" && parts.length === 2) return { modules: ["purposes", "invoices", "umrah-groups", "hajj-management", "flight-list", "passengers", "pending-work"], action: "view" };
      return { modules: ["purposes"], action: generic };
    }
    if (sec === "pending-work") return { modules: ["pending-work"], action: generic === "view" ? "view" : "edit" };
    if (sec === "packages" || sec === "medical-centers") {
      if (m === "GET") return { modules: ["passengers", "invoices", "umrah-groups", "hajj-management", "flight-list", "vendor-finance", "master-due-list"], action: "view" };
      return { modules: ["passengers"], action: generic };
    }
    if (sec === "settings") {
      if (m === "GET") return { modules: ["business-settings", "vendor-finance", "invoices", "flight-list", "umrah-groups", "hajj-management"], action: "view" };
      return { modules: ["business-settings"], action: "edit" };
    }
    if (sec === "demo-seed") return { modules: ["business-settings"], action: "edit" };
    if (sec === "umrah") {
      if (sub.includes("/members")) return { modules: ["umrah-groups"], action: m === "GET" ? "view" : "assign_passenger" };
      if (sub.includes("/flights")) return { modules: ["umrah-groups"], action: "manage_flight" };
      return { modules: ["umrah-groups"], action: generic };
    }
    if (sec === "hajj") {
      if (sub.includes("/pay")) return { modules: ["hajj-management"], action: "receive_payment" };
      return { modules: ["hajj-management"], action: generic };
    }
    if (sec === "flights") {
      if (sub.includes("/export")) return { modules: ["flight-list"], action: "export" };
      if (sub.includes("/passengers")) return { modules: ["flight-list"], action: m === "GET" ? "view" : "assign_passenger" };
      if (sub.includes("/transfer")) return { modules: ["flight-list"], action: "assign_passenger" };
      if (sub.includes("/documents")) return { modules: ["flight-list"], action: m === "GET" ? "view" : "manage_documents" };
      return { modules: ["flight-list"], action: generic };
    }
    if (sec === "due-list") {
      if (sub.includes("/export")) return { modules: ["master-due-list"], action: "export" };
      return { modules: ["master-due-list"], action: generic };
    }
    if (sec === "air-tickets") {
      if (sub.includes("/export")) return { modules: ["air-tickets"], action: "export" };
      if (sub.includes("/payments")) return { modules: ["air-tickets"], action: "receive_payment" };
      if (sub.includes("/refunds")) return { modules: ["air-tickets"], action: "edit" };
      return { modules: ["air-tickets"], action: generic };
    }
    if (sec === "invoices") {
      if (sub.includes("/pdf")) return { modules: ["invoices"], action: "print" };
      if (m === "POST" && parts.length === 3) return { modules: ["invoices"], action: "receive_payment" };
      return { modules: ["invoices"], action: generic };
    }
    if (sec === "finance" || sec === "vendor-bills" || sec === "vendor-payments" || sec === "refunds") {
      return { modules: ["vendor-finance"], action: generic };
    }
    if (sec === "management-profit") {
      return { modules: ["vendor-finance"], action: generic };
    }
    if (sec === "accounting") {
      return { modules: ["vendor-finance"], action: generic };
    }
    if (sec === "payment-accounts") {
      return { modules: ["vendor-finance", "invoices", "hajj-management", "umrah-groups", "flight-list", "master-due-list", "air-tickets"], action: "view" };
    }
    if (sec === "bank-accounts") {
      if (m === "GET") return { modules: ["vendor-finance", "invoices", "hajj-management", "umrah-groups", "air-tickets"], action: "view" };
      return { modules: ["vendor-finance"], action: generic };
    }
    if (sec === "expenses") {
      if (m === "GET") return { modules: ["expenses", "vendor-finance"], action: "view" };
      return { modules: ["expenses"], action: generic };
    }
    if (sec === "sms") {
      if (sub.includes("/cron")) return null;
      return { modules: ["flight-list"], action: m === "GET" ? "view" : "configure_sms" };
    }
    return null;
  }

  if (rest.startsWith("/dashboard")) return { modules: ["dashboard"], action: "view" };
  if (rest === "/today" || rest === "/me/today") return { modules: ["field-today"], action: generic };

  if (rest.startsWith("/contacts")) {
    const type = sp?.get("type") || "";
    if (type === "customer") {
      if (m === "GET") return { modules: ["customers", "orders", "quotations", "proposals", "pos", "invoices"], action: "view" };
      return { modules: ["customers"], action: generic };
    }
    if (type === "supplier") {
      if (m === "GET") return { modules: ["purchases", "expenses", "vendor-finance"], action: "view" };
      return { modules: ["purchases"], action: generic };
    }
    if (type === "employee") {
      if (m === "GET") return { modules: ["employees", "payroll", "leaves", "attendance"], action: "view" };
      return { modules: ["employees"], action: generic };
    }
    return { modules: ["customers", "purchases", "employees"], action: generic };
  }

  if (rest.startsWith("/crm/")) {
    const resource = rest.slice("/crm/".length).split("/")[0];
    const map: Record<string, string> = {
      leads: "leads",
      integrations: "leads",
      mcp: "leads",
      whatsapp: "leads",
      followups: "follow-ups",
      "client-followups": "client-followups",
      clients: "customers",
      deals: "orders",
      campaigns: "follow-ups",
      proposals: "proposals",
    };
    if (resource === "summary") return { modules: ["leads", "follow-ups", "customers", "orders", "proposals", "quotations"], action: "view" };
    const mapped = map[resource];
    if (mapped) return { modules: [mapped], action: generic };
    return null;
  }

  if (rest.startsWith("/sales")) {
    if (rest.includes("/quotation") && !rest.includes("/issue-quotation")) return { modules: ["quotations"], action: generic };
    if (rest.includes("/proposal")) return { modules: ["proposals"], action: generic };
    if ((rest === "/sales" || rest === "/sales/numbers" || /^\/sales\/[^/]+$/.test(rest)) && m === "GET") {
      return { modules: ["orders", "quotations", "proposals", "pos"], action: "view" };
    }
    if (rest === "/sales" && m === "POST") return { modules: ["orders", "pos", "quotations", "proposals"], action: "create" };
    return { modules: ["orders"], action: generic };
  }
  if (rest.startsWith("/pos")) return { modules: ["pos"], action: generic };

  if (rest.startsWith("/hr/leaves")) return { modules: ["leaves"], action: generic };
  if (rest.startsWith("/hr/attendance/punch")) return { modules: ["attendance"], action: "view" };
  if (rest.startsWith("/hr/attendance")) return { modules: ["attendance"], action: generic };
  if (rest.startsWith("/hr/tasks")) return { modules: ["hr-tasks"], action: generic };
  if (rest.startsWith("/hr/reports")) return { modules: ["hr-reports", "reports"], action: generic };
  if (rest.startsWith("/payroll") || rest.startsWith("/payslips")) return { modules: ["payroll"], action: generic };
  if (rest === "/hr" || rest.startsWith("/hr/")) return { modules: ["payroll", "attendance", "leaves"], action: "view" };

  if (rest.startsWith("/purchases")) return { modules: ["purchases"], action: generic };
  if (rest.startsWith("/expenses")) return { modules: ["expenses"], action: generic };
  if (rest.startsWith("/reports")) return { modules: ["reports"], action: generic };
  if (rest.startsWith("/exports/quotations")) return { modules: ["quotations", "proposals"], action: "export" };
  if (rest.startsWith("/exports/")) return null;

  // Legacy / hidden ERP families (products, services, AMC, accounts, etc.) stay
  // authenticated-only; they are not linked from the current navigation.
  return null;
}

export const NAV_MODULE_OVERRIDES: Record<string, string> = {
  "/pos?mode=quotation": "pos",
  "/pos": "pos",
};
