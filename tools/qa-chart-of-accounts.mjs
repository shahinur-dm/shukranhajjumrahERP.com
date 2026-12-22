#!/usr/bin/env node
/**
 * Optional Chart of Accounts API QA. Run only against staging.
 *
 * It creates uniquely named QA accounts, exercises validation, then deactivates the
 * QA accounts it created. There is no delete endpoint, so inactive QA rows remain in
 * staging by design. No existing account is modified except a read-only protected-account
 * deactivation attempt that must be rejected.
 *
 * Required environment:
 *   QA_CONFIRM_STAGING=1
 *   ERP_EMAIL / ERP_PASSWORD   (or CHART_QA_EMAIL / CHART_QA_PASSWORD)
 * Optional:
 *   ERP_BASE_URL (default http://localhost:3000)
 *
 * Usage:
 *   $env:QA_CONFIRM_STAGING="1"
 *   $env:ERP_EMAIL="<staging admin account>"
 *   $env:ERP_PASSWORD="<password>"
 *   node tools/qa-chart-of-accounts.mjs
 */
const BASE = (process.env.ERP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const EMAIL = process.env.CHART_QA_EMAIL || process.env.ERP_EMAIL || "";
const PASSWORD = process.env.CHART_QA_PASSWORD || process.env.ERP_PASSWORD || "";

if (process.env.QA_CONFIRM_STAGING !== "1") {
  console.error("Refusing to run: set QA_CONFIRM_STAGING=1 after confirming ERP_BASE_URL points to staging.");
  process.exit(1);
}
if (!EMAIL || !PASSWORD) {
  console.error("Set ERP_EMAIL/ERP_PASSWORD (or CHART_QA_EMAIL/CHART_QA_PASSWORD) for an authorized staging finance manager.");
  process.exit(1);
}

let cookie = "";
const createdIds = [];
const results = [];

function check(name, condition, detail = "") {
  const pass = Boolean(condition);
  results.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  return pass;
}

async function request(method, pathname, body) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok && res.status === 401) {
    try {
      const text = await res.text();
      return { status: res.status, ok: res.ok, json: text ? JSON.parse(text) : null };
    } catch {
      return { status: res.status, ok: res.ok, json: null };
    }
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, json };
}

async function login() {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`Login failed with status ${res.status}`);
  const cookies = res.headers.getSetCookie?.() || [];
  cookie = cookies.map((value) => value.split(";")[0]).join("; ");
  if (!cookie) throw new Error("Login succeeded but no auth cookie was returned.");
}

async function createAccount(payload) {
  const res = await request("POST", "/api/travel/accounting/chart-of-accounts", payload);
  const id = res.json?.data?._id;
  if (res.ok && id) createdIds.push(String(id));
  return res;
}

function pickCodes(existingCodes) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const base = 9000 + Math.floor(Math.random() * 800);
    const codes = [base, base + 1, base + 2, base + 3].map((value) => String(value));
    if (codes.every((code) => !existingCodes.has(code))) return codes;
  }
  throw new Error("Could not find four free 4-digit QA account codes.");
}

async function cleanup() {
  for (const id of [...createdIds].reverse()) {
    try {
      await request("PATCH", `/api/travel/accounting/chart-of-accounts/${id}`, { isActive: false });
    } catch {
      // Cleanup is best-effort; QA records are already clearly named.
    }
  }
}

async function main() {
  console.log(`Chart of Accounts QA against ${BASE}`);
  console.log("Note: QA rows are deactivated, not deleted (the module intentionally has no delete).");
  await login();

  const initial = await request("GET", "/api/travel/accounting/chart-of-accounts");
  if (!initial.ok) throw new Error(`GET chart-of-accounts failed with status ${initial.status}`);
  const data = initial.json.data;
  if (!data.canManage) {
    throw new Error("The QA user needs travel:finance.manage permission to run write tests.");
  }
  const existingCodes = new Set(data.accounts.map((account) => String(account.code)));
  const [parentCode, childCode, grandchildCode, extraCode] = pickCodes(existingCodes);
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const parentName = `QA CoA Parent ${stamp}`;
  const childName = `QA CoA Child ${stamp}`;
  const grandchildName = `QA CoA Grandchild ${stamp}`;

  try {
    const parentRes = await createAccount({
      code: parentCode,
      name: parentName,
      type: "asset",
      allowPosting: true,
    });
    check("create parent account", parentRes.status === 201, `status=${parentRes.status}`);
    const parentId = parentRes.json?.data?._id ? String(parentRes.json.data._id) : "";
    if (!parentId) throw new Error("Parent account id missing; cannot continue hierarchy tests.");

    const childRes = await createAccount({
      code: childCode,
      name: childName,
      type: "asset",
      parentId,
    });
    check("create child under parent", childRes.status === 201, `status=${childRes.status}`);
    const childId = childRes.json?.data?._id ? String(childRes.json.data._id) : "";
    if (!childId) throw new Error("Child account id missing; cannot continue hierarchy tests.");

    const grandchildRes = await createAccount({
      code: grandchildCode,
      name: grandchildName,
      type: "asset",
      parentId: childId,
    });
    check("create grandchild across hierarchy levels", grandchildRes.status === 201, `status=${grandchildRes.status}`);
    const grandchildId = grandchildRes.json?.data?._id ? String(grandchildRes.json.data._id) : "";

    const afterCreate = await request("GET", "/api/travel/accounting/chart-of-accounts");
    const storedChild = afterCreate.json?.data?.accounts?.find((account) => account._id === childId);
    check(
      "GET returns hierarchy parent linkage",
      Boolean(storedChild) && storedChild.parentId === parentId,
      `parentId=${storedChild?.parentId || "(missing)"}`,
    );

    const invalidCode = await createAccount({
      code: "12AB",
      name: `QA Invalid Code ${stamp}`,
      type: "asset",
    });
    check(
      "invalid code format rejected",
      invalidCode.status === 400 && invalidCode.json?.error === "invalid_account_code",
      `status=${invalidCode.status} error=${invalidCode.json?.error}`,
    );

    const duplicateCode = await createAccount({
      code: parentCode,
      name: `QA Duplicate Code ${stamp}`,
      type: "asset",
    });
    check(
      "duplicate code rejected",
      duplicateCode.status === 409 && duplicateCode.json?.error === "duplicate_code",
      `status=${duplicateCode.status} error=${duplicateCode.json?.error}`,
    );

    const duplicateName = await createAccount({
      code: extraCode,
      name: parentName,
      type: "asset",
    });
    check(
      "duplicate name within same type rejected",
      duplicateName.status === 409 && duplicateName.json?.error === "duplicate_name",
      `status=${duplicateName.status} error=${duplicateName.json?.error}`,
    );

    const selfParent = await request("PATCH", `/api/travel/accounting/chart-of-accounts/${parentId}`, {
      parentId,
    });
    check(
      "account cannot be its own parent",
      selfParent.status === 400 && selfParent.json?.error === "parent_self",
      `status=${selfParent.status} error=${selfParent.json?.error}`,
    );

    const cycle = await request("PATCH", `/api/travel/accounting/chart-of-accounts/${parentId}`, {
      parentId: childId,
    });
    check(
      "hierarchy cycle rejected",
      cycle.status === 400 && cycle.json?.error === "parent_cycle",
      `status=${cycle.status} error=${cycle.json?.error}`,
    );

    const deactivateParent = await request("PATCH", `/api/travel/accounting/chart-of-accounts/${parentId}`, {
      isActive: false,
    });
    check(
      "parent with active child cannot be deactivated",
      deactivateParent.status === 409 && deactivateParent.json?.error === "account_has_active_children",
      `status=${deactivateParent.status} error=${deactivateParent.json?.error}`,
    );

    const deactivateGrandchild = await request(
      "PATCH",
      `/api/travel/accounting/chart-of-accounts/${grandchildId}`,
      { isActive: false },
    );
    check(
      "leaf account can be deactivated",
      deactivateGrandchild.status === 200 && deactivateGrandchild.json?.data?.isActive === false,
      `status=${deactivateGrandchild.status}`,
    );

    const underInactive = await createAccount({
      code: extraCode,
      name: `QA Inactive Parent Child ${stamp}`,
      type: "asset",
      parentId: grandchildId,
    });
    check(
      "create under inactive parent rejected",
      underInactive.status === 400 && underInactive.json?.error === "parent_inactive",
      `status=${underInactive.status} error=${underInactive.json?.error}`,
    );

    const reactivate = await request("PATCH", `/api/travel/accounting/chart-of-accounts/${grandchildId}`, {
      isActive: true,
    });
    check(
      "inactive account can be reactivated",
      reactivate.status === 200 && reactivate.json?.data?.isActive === true,
      `status=${reactivate.status}`,
    );

    const protectedAccount = data.accounts.find(
      (account) => (account.isSystem || account.protectedAccount) && account.isActive,
    );
    if (protectedAccount) {
      const protectedAttempt = await request(
        "PATCH",
        `/api/travel/accounting/chart-of-accounts/${protectedAccount._id}`,
        { isActive: false },
      );
      check(
        "system/protected account cannot be deactivated",
        protectedAttempt.status === 403 && protectedAttempt.json?.error === "protected_account",
        `code=${protectedAccount.code} status=${protectedAttempt.status} error=${protectedAttempt.json?.error}`,
      );
    } else {
      console.log(
        "SKIP system/protected account test — no active system/protected account exists. " +
          "Run the default template initialization first to include this check.",
      );
    }
  } finally {
    await cleanup();
  }

  const failed = results.filter((row) => !row.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) {
    console.log("Failed checks:");
    for (const row of failed) console.log(`  - ${row.name}${row.detail ? ` (${row.detail})` : ""}`);
    process.exitCode = 1;
  }
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await cleanup();
  process.exitCode = 1;
});
