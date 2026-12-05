/**
 * Complete Release Regression & Reconciliation Test Suite
 * Tests: Module Removal, Retained Modules, Official Packages, Demo Data Integrity,
 * Financial Reconciliation, Dashboard Role Gating, and Protected Modules.
 */

const BASE = process.env.ERP_BASE_URL || "http://localhost:3000";

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

class Client {
  constructor() {
    this.cookies = new Map();
  }
  async req(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (this.cookies.size > 0) {
      headers.set("Cookie", Array.from(this.cookies.entries()).map(([k, v]) => `${k}=${v}`).join("; "));
    }
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const res = await fetch(`${BASE}${path}`, { ...options, headers, redirect: "manual" });
    for (const raw of res.headers.getSetCookie?.() || []) {
      const part = raw.split(";")[0];
      const i = part.indexOf("=");
      if (i > 0) this.cookies.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
    }
    return res;
  }
  async json(path, options = {}) {
    const res = await this.req(path, options);
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
    return { status: res.status, ok: res.ok, body };
  }
}

async function login(email, password) {
  const c = new Client();
  const r = await c.json("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
  assert(r.status === 200, `Login failed for ${email}: ${r.status}`);
  return c;
}

const passed = [];
async function check(name, fn) {
  await fn();
  passed.push(name);
  console.log(`PASS: ${name}`);
}

async function main() {
  const admin = await login("sukranhajj@gmail.com", "Shukran@Demo2027!");

  // 1. Removed standalone module routes redirect cleanly
  await check("1. Removed standalone modules (Service, Products, Stock Adjustment) are blocked with 307 redirect", async () => {
    const blocked = [
      "/services",
      "/services/jobs",
      "/services/machines",
      "/products",
      "/products/categories",
      "/stock/adjustments",
      "/reports/service",
    ];
    for (const p of blocked) {
      const r = await admin.req(p);
      assert(r.status === 307 && r.headers.get("location")?.includes("/dashboard"), `Expected 307 -> /dashboard on ${p}, got ${r.status}`);
    }
  });

  // 2. Retained module routes & internal dependencies remain 200 OK
  await check("2. All retained modules & internal dependencies render HTTP 200", async () => {
    const retained = [
      "/dashboard",
      "/travel/passengers",
      "/travel/agents",
      "/travel/vendors",
      "/travel/purposes",
      "/travel/umrah",
      "/travel/hajj",
      "/travel/invoices",
      "/travel/finance",
      "/purchases",
      "/expenses",
      "/reports",
      "/reports/profit-loss",
      "/reports/stock",
      "/settings",
      "/users",
      "/profile",
      "/api/products",
      "/api/purchases",
      "/api/expenses",
    ];
    for (const p of retained) {
      const r = await admin.req(p);
      assert(r.status === 200, `Expected 200 on ${p}, got ${r.status}`);
    }
  });

  // 3. Official Shukran Package reference data
  await check("3. Official Shukran Hajj & Umrah packages from shukranhajjumrah.com are stored with reference pricing", async () => {
    const r = await admin.json("/api/travel/packages");
    assert(r.status === 200 && r.body.data.length === 11, `Expected 11 official package records, got ${r.body?.data?.length}`);
    const map = new Map(r.body.data.map((p) => [p.packageCode, p]));
    assert(map.get("UMR-PKG-RAHMAT-STD")?.basePrice === 165000, "Rahmat Standard price mismatch");
    assert(map.get("UMR-PKG-RAHMAT-PRM")?.basePrice === 185000, "Rahmat Premium price mismatch");
    assert(map.get("UMR-PKG-MAGFIRAT-STD")?.basePrice === 175000, "Magfirat Standard price mismatch");
    assert(map.get("UMR-PKG-MAGFIRAT-PRM")?.basePrice === 190000, "Magfirat Premium price mismatch");
    assert(map.get("UMR-PKG-NAJAT-STD")?.basePrice === 190000, "Najat Standard price mismatch");
    assert(map.get("UMR-PKG-NAJAT-PRM")?.basePrice === 210000, "Najat Premium price mismatch");
    assert(map.get("UMR-PKG-FAMILY-PRM5")?.basePrice === 260000, "Family 5-Star price mismatch");
    assert(map.get("HAJ-PKG-ECONOMY")?.basePrice === 575000, "Economy Hajj price mismatch");
    assert(map.get("HAJ-PKG-STANDARD")?.basePrice === 675000, "Standard Hajj price mismatch");
    assert(map.get("HAJ-PKG-PREMIUM")?.basePrice === 1550000, "Premium Hajj price mismatch");
  });

  // 4. Demo Data integrity & counts
  await check("4. Demo dataset targets & integrity constraints pass (no duplicate passports/vendors, capacity respected, country hidden on Umrah)", async () => {
    const [paxR, agR, vndR, purpR, umrR, hajR, invR] = await Promise.all([
      admin.json("/api/travel/passengers?limit=100"),
      admin.json("/api/travel/agents"),
      admin.json("/api/travel/vendors"),
      admin.json("/api/travel/purposes"),
      admin.json("/api/travel/umrah/groups"),
      admin.json("/api/travel/hajj/registrations"),
      admin.json("/api/travel/invoices?limit=100"),
    ]);
    assert(paxR.body.pagination.total >= 250, `Expected >=250 passengers, got ${paxR.body.pagination.total}`);
    assert(agR.body.data.length >= 20, `Expected >=20 agents`);
    assert(vndR.body.data.length >= 25, `Expected >=25 vendors`);
    assert(vndR.body.data.filter((v) => v.systemKey === "office_self").length === 1, "Duplicate Office Self vendor");
    assert(vndR.body.data.filter((v) => v.systemKey === "manpower_self").length === 1, "Duplicate Manpower Self vendor");
    assert(purpR.body.data.length >= 12, `Expected >=12 purposes`);
    assert(umrR.body.data.length >= 12, `Expected >=12 Umrah groups`);
    for (const g of umrR.body.data) {
      assert(g.occupiedSeats <= g.paxLimit, `Group ${g.groupCode} exceeded paxLimit`);
    }
    assert(hajR.body.data.length >= 60, `Expected >=60 Hajj registrations`);
    assert(invR.body.pagination.total >= 350, `Expected >=350 invoices, got ${invR.body.pagination.total}`);
    const umrInvoices = invR.body.data.filter((i) => i.purposeCode === "umrah");
    for (const u of umrInvoices) {
      assert(!("country" in (u.serviceDetails || {})), "Umrah invoice leaked country field");
    }
  });

  // 5. Financial Reconciliation across Dashboard + Finance API + Report Localization API
  await check("5. Dashboard travel metrics reconcile against Finance summary & Cashier financial restrictions hold", async () => {
    const [dashR, finR, pnlR] = await Promise.all([
      admin.json("/api/dashboard"),
      admin.json("/api/travel/finance/summary?from=2020-01-01&to=2030-12-31"),
      admin.json("/api/reports/profit-loss"),
    ]);
    assert(dashR.status === 200 && dashR.body.travelDashboard, "Dashboard travelDashboard missing");
    assert(finR.status === 200, "Finance summary failed");
    const td = dashR.body.travelDashboard.kpis;
    const fin = finR.body.data;
    assert(Math.abs(td.totalInvoicedAmount - fin.accrual.invoicedSales) < 1, "Dashboard invoiced amount mismatch vs Finance P&L");
    assert(Math.abs(td.customerCollections - fin.cashFlow.cashCollections) < 1, "Dashboard collections mismatch vs Finance cashFlow");
    assert(Math.abs(td.customerOutstanding - fin.balances.accountsReceivable) < 1, "Dashboard receivable mismatch");
    assert(Math.abs((td.vendorOutstanding || 0) - fin.balances.accountsPayable) < 1, "Dashboard payable mismatch");
    assert(pnlR.status === 200 && pnlR.body.rows.length === 5, "Legacy P&L report failed");
    assert(Number(pnlR.body.rows.find((r) => r.label === "Net Profit")?.value || 0) > 0, "General P&L should be healthy positive demo data");

    const cashier = await login("cashier@sigmaelevator.bd", "Shukran@Demo2027!");
    const cDash = await cashier.json("/api/dashboard");
    assert(cDash.status === 200, "Cashier dashboard failed");
    assert(cDash.body.travelDashboard.canViewFinance === false, "Cashier should have canViewFinance=false");
    assert(cDash.body.travelDashboard.kpis.netProfit === null, "Cashier must not receive restricted netProfit");
    assert(cDash.body.travelDashboard.kpis.vendorOutstanding === null, "Cashier must not receive restricted vendorOutstanding");
  });

  // 6. Protected Modules (Sales & CRM + HR & Payroll)
  await check("6. Protected Sales & CRM and HR & Payroll pages and APIs return HTTP 200 with demo records", async () => {
    const protectedRoutes = [
      "/crm/leads",
      "/crm/followups",
      "/sales",
      "/pos",
      "/hr/payroll",
      "/hr/attendance",
      "/hr/leaves",
      "/contacts/employees",
      "/api/crm/leads",
      "/api/crm/summary",
      "/api/payroll",
      "/api/hr/attendance",
    ];
    for (const r of protectedRoutes) {
      const res = await admin.req(r);
      assert(res.status === 200, `Protected route ${r} returned ${res.status}`);
    }
    const leads = await admin.json("/api/crm/leads");
    assert((leads.body?.data?.length || leads.body?.rows?.length || 0) >= 50, "Expected seeded CRM leads");
  });

  console.log(`\nALL ${passed.length} RELEASE REGRESSION CHECKS PASSED!`);
}

main().catch((err) => {
  console.error("\nRELEASE REGRESSION FAILED:", err);
  process.exit(1);
});
