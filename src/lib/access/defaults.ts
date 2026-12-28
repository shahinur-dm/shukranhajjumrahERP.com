import {
  ACTION_LABELS,
  PROTECTED_ACTIONS,
  flattenModules,
  type ActionKey,
  type Grants,
} from "./registry";

export const SYSTEM_ROLE_KEYS = ["admin", "manager", "cashier", "accountant", "viewer"] as const;
export const SYSTEM_ROLE_LABELS: Record<string, string> = {
  admin: "Administrator",
  manager: "Manager",
  cashier: "Cashier",
  accountant: "Accountant",
  viewer: "Auditor / Viewer",
};

const ALL_ACTION_KEYS = Object.keys(ACTION_LABELS) as ActionKey[];

function filterActions(moduleKey: string, wanted: ActionKey[] | "all"): ActionKey[] {
  const node = flattenModules().find((n) => n.key === moduleKey);
  if (!node) return [];
  const supported = node.actions.filter((a) => !PROTECTED_ACTIONS.includes(a));
  if (wanted === "all") return [...supported];
  return supported.filter((a) => wanted.includes(a));
}

function buildGrants(spec: Record<string, ActionKey[] | "all">): Grants {
  const out: Grants = {};
  for (const [key, wanted] of Object.entries(spec)) {
    const actions = filterActions(key, wanted);
    if (actions.length) out[key] = actions;
  }
  return out;
}

function allLeafGrants(except: string[] = []): Grants {
  const out: Grants = {};
  for (const node of flattenModules()) {
    if (except.includes(node.key)) continue;
    const actions = allLeafActions(node.key);
    if (actions.length) out[node.key] = actions;
  }
  return out;
}

function allLeafActions(moduleKey: string): ActionKey[] {
  const node = flattenModules().find((n) => n.key === moduleKey);
  if (!node) return [];
  return node.actions.filter((a) => !PROTECTED_ACTIONS.includes(a));
}

/** Baseline grants — replicate the effective access that existed before the matrix. */
export const DEFAULT_GRANTS: Record<string, Grants> = {
  admin: Object.fromEntries(
    flattenModules().map((node) => [
      node.key,
      node.actions.filter((a) => {
        if (PROTECTED_ACTIONS.includes(a)) return true; // admin keeps protected capabilities
        return true;
      }),
    ]),
  ),
  manager: (() => {
    const g = allLeafGrants(["power-separator"]);
    // SMS configuration was administrator-only before the Power Separator.
    if (g["flight-list"]) g["flight-list"] = g["flight-list"].filter((a) => a !== "configure_sms");
    return g;
  })(),
  // Manager keeps read-only visibility of the user directory (as before) but
  // cannot manage users, roles or permissions (protected capabilities).
  cashier: buildGrants({
    dashboard: "all",
    "field-today": "all",
    passengers: ["view", "create", "edit", "manage_documents", "print", "export"],
    "pending-work": ["view", "edit"],
    "passenger-country": ["view", "export"],
    agents: ["view"],
    "umrah-groups": ["view", "create", "edit", "assign_passenger", "manage_flight", "print", "export"],
    "hajj-management": ["view", "create", "edit", "receive_payment", "print", "export"],
    "flight-list": ["view", "create", "edit", "assign_passenger", "manage_documents", "print", "export"],
    "master-due-list": ["view", "receive_payment", "print", "export"],
    "air-tickets": ["view", "create", "edit", "receive_payment", "manage_flight", "print", "export"],
    invoices: ["view", "create", "receive_payment", "print", "export"],
    customers: ["view", "create", "edit", "print", "export"],
    quotations: ["view", "create", "edit", "print", "export"],
    orders: ["view", "create", "edit", "print", "export"],
    pos: ["view", "create", "edit"],
    attendance: ["view"],
    leaves: ["view", "create"],
    "hr-tasks": ["view", "edit"],
    profile: "all",
  }),
  accountant: buildGrants({
    dashboard: "all",
    passengers: ["view", "print", "export"],
    "pending-work": ["view", "edit"],
    "passenger-country": ["view", "export"],
    agents: ["view", "create", "edit", "manage_documents"],
    vendors: ["view", "create", "edit", "print", "export"],
    purposes: ["view"],
    "umrah-groups": ["view"],
    "hajj-management": ["view"],
    "flight-list": ["view"],
    "master-due-list": ["view", "receive_payment", "print", "export"],
    "air-tickets": ["view", "create", "edit", "receive_payment", "print", "export"],
    invoices: ["view", "create", "receive_payment", "approve_discount", "print", "export"],
    "vendor-finance": "all",
    employees: ["view"],
    leaves: ["view", "create"],
    attendance: ["view"],
    payroll: ["view", "create", "edit", "payroll_approve", "print", "export"],
    "hr-tasks": ["view"],
    "hr-reports": ["view", "print", "export"],
    purchases: ["view", "create", "edit", "print", "export"],
    expenses: ["view", "create", "edit", "print", "export"],
    reports: ["view", "print", "export"],
    "business-settings": ["view"],
    "theme-background": ["view"],
    profile: "all",
  }),
  viewer: buildGrants({
    dashboard: "all",
    "field-today": ["view"],
    passengers: ["view", "print", "export"],
    "pending-work": ["view"],
    "passenger-country": ["view", "export"],
    agents: ["view"],
    vendors: ["view", "print", "export"],
    purposes: ["view"],
    "umrah-groups": ["view", "print", "export"],
    "hajj-management": ["view", "print", "export"],
    "flight-list": ["view", "print", "export"],
    "master-due-list": ["view", "print", "export"],
    "air-tickets": ["view", "print", "export"],
    invoices: ["view", "print", "export"],
    "vendor-finance": ["view", "print", "export"],
    customers: ["view", "print", "export"],
    attendance: ["view"],
    leaves: ["view", "create"],
    "hr-tasks": ["view", "edit"],
    payroll: ["view"],
    reports: ["view", "print", "export"],
    profile: "all",
  }),
};

export function defaultGrantsFor(roleKey: string): Grants {
  if (roleKey === "admin") return DEFAULT_GRANTS.admin;
  return DEFAULT_GRANTS[roleKey] || {};
}

export function allGrantableActions(): ActionKey[] {
  return ALL_ACTION_KEYS.filter((a) => !PROTECTED_ACTIONS.includes(a));
}
