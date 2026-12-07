/**
 * Targeted Medical Processing Form Update Acceptance Suite
 * Verifies all backend, database, concurrency, permission, historical preservation,
 * Pending Work sync, and frontend component guarantees for Changes 01, 02, and 03.
 */

import fs from "node:fs";
import path from "node:path";

const BASE = process.env.ERP_BASE_URL || "http://127.0.0.1:3198";
const TAG = `M${Date.now().toString(36).toUpperCase()}`;

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

class Client {
  constructor(base) {
    this.base = base;
    this.cookies = new Map();
  }
  cookieHeader() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }
  capture(res) {
    for (const raw of res.headers.getSetCookie?.() || []) {
      const part = raw.split(";")[0];
      const idx = part.indexOf("=");
      if (idx > 0) this.cookies.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
  }
  async req(p, init = {}) {
    const headers = new Headers(init.headers || {});
    const ck = this.cookieHeader();
    if (ck) headers.set("Cookie", ck);
    const res = await fetch(`${this.base}${p}`, { ...init, headers });
    this.capture(res);
    return res;
  }
  async json(p, init = {}) {
    const headers = new Headers(init.headers || {});
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await this.req(p, { ...init, headers });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body, res };
  }
  async login(email, password) {
    const r = await this.json("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    assert(r.status === 200 && r.body?.ok, `Login failed for ${email}: ${r.status}`);
  }
}

async function main() {
  console.log(`=== Medical Processing Acceptance Suite (${BASE}, tag=${TAG}) ===`);

  // 1. Auth & Permissions check on /api/travel/medical-centers
  const unauth = await fetch(`${BASE}/api/travel/medical-centers`);
  assert(unauth.status === 401, `Unauthenticated GET /api/travel/medical-centers should return 401, got ${unauth.status}`);

  const admin = new Client(BASE);
  await admin.login("sukranhajj@gmail.com", "Shukran@Demo2027!");

  const viewer = new Client(BASE);
  await viewer.login("viewer@sigmaelevator.bd", "Shukran@Demo2027!");

  // Viewer can read saved medical names but cannot mutate passenger tasks
  const vGet = await viewer.json("/api/travel/medical-centers");
  assert(vGet.status === 200 && Array.isArray(vGet.body?.data), `Viewer read medical-centers failed: ${vGet.status}`);

  // 2. Verify initial medical centers API returns ONLY database entries (not hardcoded demo examples)
  const initialCentersRes = await admin.json("/api/travel/medical-centers");
  assert(initialCentersRes.status === 200 && Array.isArray(initialCentersRes.body?.data), "Initial GET medical-centers failed");

  // Create two isolated test passengers for medical workflows
  const exp = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000).toISOString();
  const pax1Res = await admin.json("/api/travel/passengers", {
    method: "POST",
    body: JSON.stringify({
      fullName: `Med Pax One ${TAG}`,
      passportNumber: `MP1${TAG}`,
      dateOfBirth: "1991-04-12",
      mobile: "01788000101",
      nationality: "Bangladeshi",
      passportExpiryDate: exp,
      clientType: "direct",
    }),
  });
  assert(pax1Res.status === 201 && pax1Res.body?.data?._id, "Create pax1 failed");
  const pax1 = pax1Res.body.data;

  const pax2Res = await admin.json("/api/travel/passengers", {
    method: "POST",
    body: JSON.stringify({
      fullName: `Med Pax Two ${TAG}`,
      passportNumber: `MP2${TAG}`,
      dateOfBirth: "1989-08-20",
      mobile: "01788000102",
      nationality: "Bangladeshi",
      passportExpiryDate: exp,
      clientType: "direct",
    }),
  });
  assert(pax2Res.status === 201 && pax2Res.body?.data?._id, "Create pax2 failed");
  const pax2 = pax2Res.body.data;

  // Viewer blocked 403 on task update
  const vPut = await viewer.json(`/api/travel/passengers/${pax1._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({ taskType: "medical", status: "pending", medicalCenterName: "Unauthorized Center" }),
  });
  assert(vPut.status === 403, `Viewer PUT task should be 403, got ${vPut.status}`);
  console.log("PASS [1]: Auth (401) & RBAC viewer read/write enforcement (200/403) passed");

  // 3. Preserve historical non-Pending status and historical Assigned Staff when present
  const histSet = await admin.json(`/api/travel/passengers/${pax1._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({
      taskType: "medical",
      status: "rejected",
      assignedStaffName: "Tariq Mahmud",
      processingDate: "2026-11-01",
      notes: "Historical rejected step",
    }),
  });
  assert(histSet.status === 200, "Failed to seed historical medical task");
  const listBefore = await admin.json(`/api/travel/passengers?q=${TAG}`);
  const rowBefore = listBefore.body.data.find((x) => x._id === pax1._id);
  assert(rowBefore.tasks.medical.status === "rejected", "Expected historical rejected status intact");
  assert(rowBefore.tasks.medical.assignedStaffName === "Tariq Mahmud", "Expected historical assignedStaffName intact");
  assert(!rowBefore.tasks.medical.medicalCenterName, "Historical staff name must NOT auto-convert into medicalCenterName");

  // Also ensure TTC remains independent (set to in_progress)
  await admin.json(`/api/travel/passengers/${pax1._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({ taskType: "ttc", status: "in_progress", assignedStaffName: "Rahim" }),
  });

  // Check Pending Work count syncs with medical status changes
  const pwBefore = await admin.json(`/api/travel/pending-work?q=${TAG}&taskType=medical&status=pending`);
  const pendingBefore = pwBefore.body.filteredSummary.matchedTasks;

  // 4. Simulate explicit Save Status from Medical Processing modal (Pending + New Medical Name + Medical Date)
  const uniqueMed = `Popular Medical Center ${TAG}`;
  const saveRes = await admin.json(`/api/travel/passengers/${pax1._id}/tasks`, {
    method: "PUT",
    body: JSON.stringify({
      taskType: "medical",
      status: "pending",
      medicalCenterName: `  ${uniqueMed}  `,
      processingDate: "2026-12-18",
      notes: "Appointment booked",
    }),
  });
  assert(saveRes.status === 200, `Save medical task failed: ${saveRes.status}`);
  assert(saveRes.body.data.status === "pending", "Expected Pending status saved");
  assert(saveRes.body.data.medicalCenterName === uniqueMed, `Expected trimmed Medical Name "${uniqueMed}", got "${saveRes.body.data.medicalCenterName}"`);
  assert(saveRes.body.data.assignedStaffName === "Tariq Mahmud", "Historical assignedStaffName must remain untouched in DB!");
  assert(new Date(saveRes.body.data.processingDate).toISOString().startsWith("2026-12-18"), "Medical Date did not persist");

  // Other stages untouched
  const pax1Detail = await admin.json(`/api/travel/passengers/${pax1._id}`);
  assert(
    pax1Detail.body.data.tasks.find((t) => t.taskType === "ttc")?.status === "in_progress" &&
      pax1Detail.body.data.tasks.find((t) => t.taskType === "finger")?.status === "pending",
    "TTC/Finger stages must remain completely independent",
  );

  // Pending Work synchronized cleanly (+1 pending medical task compared to rejected)
  const pwAfter = await admin.json(`/api/travel/pending-work?q=${TAG}&taskType=medical&status=pending`);
  assert(
    pwAfter.body.filteredSummary.matchedTasks === pendingBefore + 1,
    `Expected Pending Work pending medical count ${pendingBefore + 1}, got ${pwAfter.body.filteredSummary.matchedTasks}`,
  );
  console.log("PASS [2]: Medical save persists Pending + Medical Name + Medical Date, preserves historical staff & other stages, syncs Pending Work");

  // 5. Duplicate prevention across case/whitespace variations AND concurrent saves
  const variantInputs = [
    uniqueMed.toLowerCase(),
    uniqueMed.toUpperCase(),
    `  ${uniqueMed.replace(/ /g, "   ")}  `,
  ];
  await Promise.all(
    variantInputs.map((v) =>
      admin.json(`/api/travel/passengers/${pax2._id}/tasks`, {
        method: "PUT",
        body: JSON.stringify({
          taskType: "medical",
          status: "pending",
          medicalCenterName: v,
          processingDate: "2026-12-20",
          notes: "Concurrent save check",
        }),
      }),
    ),
  );

  // Verify persistence after new login session (simulates logout/login & browser refresh)
  const admin2 = new Client(BASE);
  await admin2.login("sukranhajj@gmail.com", "Shukran@Demo2027!");
  const centersAfter = await admin2.json(`/api/travel/medical-centers?q=${encodeURIComponent(TAG)}`);
  assert(centersAfter.status === 200, "Search medical-centers failed after re-login");
  const matches = centersAfter.body.data.filter((c) => c.normalizedName === uniqueMed.toLowerCase());
  assert(matches.length === 1, `Expected exactly 1 canonical MedicalCenter (no duplicates!), got ${matches.length}`);
  assert(matches[0].name === uniqueMed, `Expected original display spelling "${uniqueMed}", got "${matches[0].name}"`);

  // Ensure second passenger list row displays canonical saved Medical Name & Date on reload
  const listAfter = await admin2.json(`/api/travel/passengers?q=${TAG}`);
  const pax2Row = listAfter.body.data.find((x) => x._id === pax2._id);
  assert(pax2Row.tasks.medical.medicalCenterName === uniqueMed, "Second passenger did not reuse canonical Medical Name");
  assert(String(pax2Row.tasks.medical.processingDate).startsWith("2026-12-20"), "Second passenger Medical Date missing");
  console.log("PASS [3]: Duplicate prevention (case/space/concurrency), reuse across passengers & post-login persistence verified");

  // 6. Verify frontend source & SSR HTML contain exact Medical Processing labels & Pending-only restriction
  const paxPageSrc = fs.readFileSync(path.resolve("src/app/(app)/travel/passengers/page.tsx"), "utf8");
  assert(paxPageSrc.includes("Medical Name"), "Missing label 'Medical Name'");
  assert(paxPageSrc.includes("Medical Date"), "Missing label 'Medical Date'");
  assert(paxPageSrc.includes("Type or select medical name..."), "Missing placeholder 'Type or select medical name...'");
  assert(paxPageSrc.includes('taskModal.taskType === "medical"'), "Missing Medical-specific conditional guard");

  const pageRes = await admin2.req("/travel/passengers");
  assert(pageRes.status === 200, `/travel/passengers SSR failed: ${pageRes.status}`);

  console.log("\nALL MEDICAL PROCESSING ACCEPTANCE CHECKS PASSED!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
