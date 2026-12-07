/**
 * Master Implementation Prompt Verification Suite (Issues 01, 02, 03)
 * - Issue 01: English-only ERP, zero language switcher, forced en locale cookie & HTML lang="en-GB"
 * - Issue 02: Official Dual Logo (Shukran Air International + Separa Overseas RL-2445) & Favicon assets + Invoice PDF
 * - Issue 03: Pending Work & Passenger Search by Country, Dashboard KPI Cards 11 & 12, Sidebar navigation, CSV export, RBAC
 *
 * Targets a running local or preview server via ERP_BASE_URL (default http://127.0.0.1:3000).
 */

import fs from "fs";
import path from "path";

const BASE = process.env.ERP_BASE_URL || "http://127.0.0.1:3000";
const RUN_TAG = `M${Date.now().toString(36).toUpperCase()}`;

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

class CookieClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.cookies = new Map();
  }

  cookieHeader() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  captureSetCookies(res) {
    const getSetCookie = res.headers.getSetCookie?.bind(res.headers);
    const list = getSetCookie ? getSetCookie() : [];
    for (const raw of list) {
      const part = raw.split(";")[0];
      const idx = part.indexOf("=");
      if (idx > 0) {
        const name = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (val) this.cookies.set(name, val);
        else this.cookies.delete(name);
      }
    }
  }

  async req(reqPath, options = {}) {
    const headers = new Headers(options.headers || {});
    if (this.cookies.size > 0 && !headers.has("Cookie")) {
      headers.set("Cookie", this.cookieHeader());
    }
    if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${this.baseUrl}${reqPath}`, {
      ...options,
      headers,
      redirect: "manual",
    });
    this.captureSetCookies(res);
    return res;
  }

  async json(reqPath, options = {}) {
    const res = await this.req(reqPath, options);
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    return { status: res.status, ok: res.ok, headers: res.headers, body: data };
  }
}

async function login(email, password) {
  const client = new CookieClient(BASE);
  const res = await client.json("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  assert(res.status === 200, `Login failed for ${email}: status=${res.status}`);
  return { client, loginBody: res.body };
}

let passCount = 0;
async function test(name, fn) {
  await fn();
  passCount += 1;
  console.log(`PASS [${passCount}]: ${name}`);
}

async function main() {
  console.log(`=== Master Prompt Features Verification against ${BASE} (tag=${RUN_TAG}) ===`);

  // 1. Auth gates on new APIs
  await test("Unauthenticated requests to /api/travel/pending-work & by-country return 401", async () => {
    const anon = new CookieClient(BASE);
    const r1 = await anon.req("/api/travel/pending-work");
    const r2 = await anon.req("/api/travel/passengers/by-country");
    assert(r1.status === 401, `Expected 401 for pending-work, got ${r1.status}`);
    assert(r2.status === 401, `Expected 401 for by-country, got ${r2.status}`);
  });

  const { client: admin, loginBody } = await login("sukranhajj@gmail.com", "Shukran@Demo2027!");

  // 2. Issue 01: English-only enforcement even if client forces NEXT_LOCALE=bn or calls POST /api/locale
  await test("Issue 01: English-only lock, no language switcher UI, NEXT_LOCALE=bn forced to en", async () => {
    assert(loginBody?.user?.locale === "en", `Expected login user.locale === 'en', got ${loginBody?.user?.locale}`);

    const locPost = await admin.json("/api/locale", {
      method: "POST",
      body: JSON.stringify({ locale: "bn" }),
    });
    assert(locPost.status === 200 && locPost.body?.locale === "en", `POST /api/locale must lock to 'en', got ${JSON.stringify(locPost.body)}`);

    // Even sending explicit NEXT_LOCALE=bn cookie must still render English HTML without switchers
    const bnCookieHeader = `${admin.cookieHeader()}; NEXT_LOCALE=bn`;
    const pages = ["/login", "/dashboard", "/travel/passengers", "/travel/pending-work", "/travel/passengers/by-country"];
    for (const p of pages) {
      const res = await fetch(`${BASE}${p}`, {
        headers: { Cookie: bnCookieHeader },
        redirect: "manual",
      });
      assert(res.status === 200, `Expected HTTP 200 on ${p}, got ${res.status}`);
      const html = await res.text();
      assert(html.includes('<html lang="en-GB"'), `Expected <html lang="en-GB" on ${p}`);
      assert(!html.includes("Switch to English"), `Language switcher 'Switch to English' leaked on ${p}`);
      assert(!html.includes("বাংলায় যান"), `Language switcher 'বাংলায় যান' leaked on ${p}`);
      assert(!html.includes("দ্বিভাষিক ওয়ার্কস্পেস"), `Legacy bilingual text leaked on ${p}`);
    }
  });

  // 3. Issue 02: Official Dual Logo & Favicon assets intact & served cleanly
  await test("Issue 02: Official dual-logo & favicon assets return HTTP 200 cleanly", async () => {
    const rootDir = process.cwd();
    const expectedFiles = [
      "public/shukran-logo.png",
      "public/shukran-mark.png",
      "public/favicon.png",
      "public/favicon.ico",
      "src/app/icon.png",
      "src/app/apple-icon.png",
      "src/app/favicon.ico",
    ];
    for (const rel of expectedFiles) {
      const full = path.join(rootDir, rel);
      assert(fs.existsSync(full), `Missing asset: ${rel}`);
      assert(fs.statSync(full).size > 500, `Asset suspiciously small: ${rel}`);
    }
    for (const urlPath of ["/shukran-logo.png", "/shukran-mark.png", "/favicon.png", "/favicon.ico", "/api/favicon"]) {
      const res = await admin.req(urlPath);
      assert(res.status === 200, `GET ${urlPath} failed (${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      assert(buf.length > 500, `Served empty binary for ${urlPath}`);
    }
  });

  // 4. Issue 03: Dashboard Analytics & New KPI Cards (11 Pending Work, 12 Passenger by Country) + Sidebar links
  await test("Issue 03: Dashboard HTML renders Cards 11 & 12 and sidebar links", async () => {
    const dashRes = await admin.req("/dashboard");
    assert(dashRes.status === 200, `Dashboard HTTP ${dashRes.status}`);
    const html = await dashRes.text();
    assert(html.includes("/travel/pending-work"), "Dashboard/Sidebar missing /travel/pending-work");
    assert(html.includes("/travel/passengers/by-country"), "Dashboard/Sidebar missing /travel/passengers/by-country");
    assert(html.includes("Pending Work"), "Dashboard/Sidebar missing 'Pending Work' title");
    assert(html.includes("Passenger by Country"), "Dashboard/Sidebar missing 'Passenger by Country' title");

    // Verify top-level redirects work (HTTP 3xx or Next App Router soft/streaming 200 redirect)
    const rPending = await admin.req("/pending-work");
    const rPendingBody = await rPending.text();
    assert(
      ([301, 302, 303, 307, 308].includes(rPending.status) &&
        rPending.headers.get("location")?.includes("/travel/pending-work")) ||
        (rPending.status === 200 && rPendingBody.includes("/travel/pending-work")),
      `/pending-work redirect failed: ${rPending.status} ${rPending.headers.get("location")}`,
    );
    const rCountry = await admin.req("/passengers/by-country");
    const rCountryBody = await rCountry.text();
    assert(
      ([301, 302, 303, 307, 308].includes(rCountry.status) &&
        rCountry.headers.get("location")?.includes("/travel/passengers/by-country")) ||
        (rCountry.status === 200 && rCountryBody.includes("/travel/passengers/by-country")),
      `/passengers/by-country redirect failed: ${rCountry.status} ${rCountry.headers.get("location")}`,
    );
  });

  // 5. Issue 03 Deep Functional Test: Pending Work + Country Normalization + Distinct Counts + Overdue + Status Update + CSV + Invoice PDF
  await test("Issue 03: Authoritative destination normalization, multi-destination distinct counts, overdue, & task status mutation", async () => {
    // Get purposes for visa & air_ticket
    const purpRes = await admin.json("/api/travel/purposes");
    assert(purpRes.status === 200, "Failed to fetch purposes");
    const purposes = purpRes.body.data || [];
    const visaPurpose = purposes.find((p) => p.code === "visa") || purposes[0];
    const ticketPurpose = purposes.find((p) => p.code === "air_ticket") || purposes[0];
    const umrahPurpose = purposes.find((p) => p.code === "umrah") || purposes[0];

    const futureExp = new Date(Date.now() + 500 * 24 * 60 * 60 * 1000).toISOString();
    const pastDue = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();

    // Create 3 isolated test passengers (different nationalities vs destinations + 1 unassigned)
    const paxA = (
      await admin.json("/api/travel/passengers", {
        method: "POST",
        body: JSON.stringify({
          fullName: `Alpha Test ${RUN_TAG}`,
          passportNumber: `ZA${RUN_TAG}01`,
          dateOfBirth: "1990-02-15",
          mobile: "01799000001",
          nationality: "British",
          passportExpiryDate: futureExp,
          clientType: "direct",
        }),
      })
    ).body.data;

    const paxB = (
      await admin.json("/api/travel/passengers", {
        method: "POST",
        body: JSON.stringify({
          fullName: `Beta Unassigned ${RUN_TAG}`,
          passportNumber: `ZB${RUN_TAG}02`,
          dateOfBirth: "1992-05-10",
          mobile: "01799000002",
          nationality: "Nepalese",
          passportExpiryDate: futureExp,
          clientType: "walk_in",
        }),
      })
    ).body.data;

    assert(paxA?._id && paxB?._id, "Failed to create test passengers");

    try {
      // Snapshot country count BEFORE assigning paxA; then assign paxA BOTH "KSA" (visa) and "Dubai" (air_ticket) -> should normalize to Saudi Arabia + UAE!
      const beforeCountryRes = await admin.json(`/api/travel/passengers/by-country?q=${RUN_TAG}`);
      assert(beforeCountryRes.status === 200, "Failed initial by-country fetch");
      assert(beforeCountryRes.body.summary.knownCountryCount >= 0, "Invalid knownCountryCount");

      // Create invoice 1: KSA Visa for paxA (also verifies invoice PDF logo)
      const inv1Res = await admin.json("/api/travel/invoices", {
        method: "POST",
        body: JSON.stringify({
          passengerId: paxA._id,
          purposeId: visaPurpose._id,
          clientType: "direct",
          sellingAmount: 15000,
          serviceDetails: { country: "KSA", visaCountry: "ksa" },
          paidAmount: 0,
        }),
      });
      assert(inv1Res.status === 201, `Invoice 1 failed: ${inv1Res.status} ${JSON.stringify(inv1Res.body)}`);
      const inv1Id = inv1Res.body.data._id;

      // Create invoice 2: Dubai Air Ticket for paxA
      const inv2Res = await admin.json("/api/travel/invoices", {
        method: "POST",
        body: JSON.stringify({
          passengerId: paxA._id,
          purposeId: ticketPurpose._id,
          clientType: "direct",
          sellingAmount: 65000,
          serviceDetails: {
            pnr: `PNR${RUN_TAG}`,
            airline: "Emirates",
            departureAirport: "DAC",
            destinationAirport: "DXB",
            flightDate: "2027-02-01",
          },
          paidAmount: 0,
        }),
      });
      assert(inv2Res.status === 201, `Invoice 2 failed: ${inv2Res.status}`);

      // Also verify PDF generation works cleanly with new dual-logo
      const pdfRes = await admin.req(`/api/travel/invoices/${inv1Id}/pdf`);
      assert(
        pdfRes.status === 200 && pdfRes.headers.get("content-type")?.includes("application/pdf"),
        `Invoice PDF failed: ${pdfRes.status}`,
      );
      const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
      assert(pdfBytes.subarray(0, 4).toString("ascii") === "%PDF", "Invoice PDF invalid header");

      // Check by-country results for RUN_TAG
      const saRes = await admin.json(`/api/travel/passengers/by-country?q=${RUN_TAG}&country=${encodeURIComponent("saudi arabia")}`);
      const aeRes = await admin.json(`/api/travel/passengers/by-country?q=${RUN_TAG}&country=${encodeURIComponent("united arab emirates")}`);
      const unRes = await admin.json(`/api/travel/passengers/by-country?q=${RUN_TAG}&country=unknown`);
      const allRunRes = await admin.json(`/api/travel/passengers/by-country?q=${RUN_TAG}`);

      assert(saRes.body.rows.some((r) => r.passengerId === paxA._id), "KSA invoice did not normalize to Saudi Arabia");
      assert(aeRes.body.rows.some((r) => r.passengerId === paxA._id), "DXB flight did not normalize to United Arab Emirates");
      assert(unRes.body.rows.some((r) => r.passengerId === paxB._id), "Unassigned paxB should appear under Unknown");
      // Nationality Nepalese must NOT appear as a Destination Country!
      assert(
        !allRunRes.body.countryBreakdown.some((c) => c.countryKey === "nepal" || c.countryKey === "nepalese"),
        "Nationality must never be treated as Destination Country",
      );

      // Update paxA's medical task to overdue in_progress with explicit dueDate
      const putRes = await admin.json(`/api/travel/passengers/${paxA._id}/tasks`, {
        method: "PUT",
        body: JSON.stringify({
          taskType: "medical",
          status: "in_progress",
          assignedStaffName: `Coordinator ${RUN_TAG}`,
          dueDate: pastDue,
          notes: "Medical appointment scheduled",
        }),
      });
      assert(putRes.status === 200, `Task update failed: ${putRes.status}`);

      // Verify Pending Work returns overdue & filtered metrics cleanly without double counting paxA
      const pwOpen = await admin.json(`/api/travel/pending-work?q=${RUN_TAG}&status=all_open`);
      assert(pwOpen.status === 200, `Pending Work API failed: ${pwOpen.status}`);
      assert(pwOpen.body.filteredSummary.matchedPassengers === 2, `Expected 2 distinct passengers, got ${pwOpen.body.filteredSummary.matchedPassengers}`);
      assert(pwOpen.body.filteredSummary.matchedTasks === 10, `Expected 10 open tasks (5 each), got ${pwOpen.body.filteredSummary.matchedTasks}`);
      assert(pwOpen.body.filteredSummary.matchedOverdue === 1, `Expected 1 overdue task (with explicit past dueDate), got ${pwOpen.body.filteredSummary.matchedOverdue}`);

      // Verify overdue filter returns ONLY that 1 task
      const pwOverdue = await admin.json(`/api/travel/pending-work?q=${RUN_TAG}&status=overdue`);
      assert(pwOverdue.body.rows.length === 1 && pwOverdue.body.rows[0].taskType === "medical", "Overdue filter mismatch");

      // Mark medical completed -> open tasks must drop from 10 to 9, overdue drops to 0
      const compRes = await admin.json(`/api/travel/passengers/${paxA._id}/tasks`, {
        method: "PUT",
        body: JSON.stringify({ taskType: "medical", status: "completed" }),
      });
      assert(compRes.status === 200, "Failed to complete medical task");

      const pwAfter = await admin.json(`/api/travel/pending-work?q=${RUN_TAG}&status=all_open`);
      assert(pwAfter.body.filteredSummary.matchedTasks === 9, `Expected 9 open tasks after completion, got ${pwAfter.body.filteredSummary.matchedTasks}`);
      assert(pwAfter.body.filteredSummary.matchedOverdue === 0, "Overdue count should drop to 0 when completed");

      // CSV export checks
      const csvPw = await admin.req(`/api/travel/pending-work?q=${RUN_TAG}&export=csv`);
      const csvPwText = await csvPw.text();
      assert(
        csvPw.status === 200 && csvPw.headers.get("content-type")?.includes("text/csv") && csvPwText.includes(paxA.paxCode),
        "Pending Work CSV export invalid",
      );

      const csvBc = await admin.req(`/api/travel/passengers/by-country?q=${RUN_TAG}&export=csv`);
      const csvBcText = await csvBc.text();
      assert(
        csvBc.status === 200 && csvBc.headers.get("content-type")?.includes("text/csv") && csvBcText.includes("Saudi Arabia"),
        "By-Country CSV export invalid",
      );

      // Ignore umrahPurpose unused var lint cleanly
      void umrahPurpose;
    } finally {
      // Soft-delete test passengers so seeded demo counts stay tidy
      await admin.json(`/api/travel/passengers/${paxA._id}`, { method: "DELETE" }).catch(() => {});
      await admin.json(`/api/travel/passengers/${paxB._id}`, { method: "DELETE" }).catch(() => {});
    }
  });

  // 6. RBAC verification: Viewer cannot mutate tasks (403) but can view read-only endpoints (200)
  await test("Issue 03 RBAC: Non-admin / viewer read-only vs edit enforcement", async () => {
    const { client: viewer } = await login("viewer@sigmaelevator.bd", "Shukran@Demo2027!");
    const pwView = await viewer.json("/api/travel/pending-work");
    assert(pwView.status === 200 && pwView.body.canEditTasks === false, "Viewer should read pending-work with canEditTasks=false");
    const bcView = await viewer.json("/api/travel/passengers/by-country");
    assert(bcView.status === 200, "Viewer should read by-country");
    assert(pwView.body.rows?.length > 0, "Expected seeded pending work row for RBAC check");
    const forbidPut = await viewer.json(`/api/travel/passengers/${pwView.body.rows[0].passengerId}/tasks`, {
      method: "PUT",
      body: JSON.stringify({ taskType: "medical", status: "completed" }),
    });
    assert(forbidPut.status === 403, `Expected 403 when viewer updates task, got ${forbidPut.status}`);
  });

  // 7. Protected modules intact
  await test("Protected Sales & CRM and HR & Payroll APIs & pages remain healthy (HTTP 200)", async () => {
    for (const p of ["/crm/leads", "/sales", "/hr/payroll", "/api/crm/summary", "/api/sales", "/api/payroll"]) {
      const r = await admin.req(p);
      assert(r.status === 200, `Protected route ${p} returned ${r.status}`);
    }
  });

  console.log(`\nALL ${passCount} MASTER PROMPT VERIFICATION CHECKS PASSED!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
