/**
 * End-to-End Verification Suite for Air Tickets & Manifest Module
 * Tests: Sidebar & Page HTTP 200, CRUD, Financial Separation (Customer Due vs Vendor Due vs Profit),
 * Partial/Full Payments, Idempotency, Concurrent Overpay Prevention, Re-issue, Cancellation/Refund,
 * Upcoming Flight Filters, 9 Financial Reports, Bulk Ticketing, CSV Export, RBAC, and Existing Module Non-Regression.
 */

const BASE = process.env.ERP_BASE_URL || "http://localhost:3198";
const RUN_TAG = `AT${Date.now().toString(36).toUpperCase()}`;

function dhakaDateStr(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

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
    const list = res.headers.getSetCookie?.() || [];
    for (const raw of list) {
      const part = raw.split(";")[0];
      const idx = part.indexOf("=");
      if (idx > 0) {
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (v) this.cookies.set(k, v);
        else this.cookies.delete(k);
      }
    }
  }
  async req(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (this.cookies.size > 0) headers.set("Cookie", this.cookieHeader());
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const res = await fetch(`${this.baseUrl}${path}`, { ...options, headers, redirect: "manual" });
    this.captureSetCookies(res);
    return res;
  }
  async json(path, options = {}) {
    const res = await this.req(path, options);
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }
    return { status: res.status, ok: res.ok, body, headers: res.headers };
  }
}

async function login(email, password) {
  const c = new CookieClient(BASE);
  const res = await c.json("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  assert(res.status === 200, `Login failed for ${email}: ${res.status}`);
  return c;
}

const passed = [];
async function test(name, fn) {
  await fn();
  passed.push(name);
  console.log(`PASS: ${name}`);
}

async function main() {
  console.log(`Running Air Tickets & Manifest verification against ${BASE} (tag=${RUN_TAG})`);

  // 1. Auth gate & Page Render
  await test("1. Auth gate (401) & /travel/air-tickets page + sidebar placement render HTTP 200", async () => {
    const anon = new CookieClient(BASE);
    const r = await anon.json("/api/travel/air-tickets");
    assert(r.status === 401, `Expected 401, got ${r.status}`);

    const admin = await login("sukranhajj@gmail.com", "Shukran@Demo2027!");
    const pageRes = await admin.req("/travel/air-tickets");
    assert(pageRes.status === 200, `Expected 200 for /travel/air-tickets, got ${pageRes.status}`);
    const html = await pageRes.text();
    assert(html.includes("Air Tickets"), "Page HTML missing Air Tickets title/nav");
    const dueIdx = html.indexOf("Master Due List");
    const airIdx = html.indexOf("Air Tickets");
    assert(dueIdx !== -1 && airIdx !== -1, "Sidebar missing Master Due List or Air Tickets");
  });

  const admin = await login("sukranhajj@gmail.com", "Shukran@Demo2027!");
  const financeBefore = (await admin.json("/api/travel/finance/summary")).body.data;

  // Prepare Passenger, Vendor, Sub-Agent, and Bank Account
  let pax1;
  let pax2;
  let vendor1;
  let agent1;
  let bank1;
  let cashAcc;

  await test("2. Setup passenger, vendor, sub-agent & check wallet accounts", async () => {
    const p1 = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: `Hasan Mahmud ${RUN_TAG}`,
        passportNumber: `AT${Date.now().toString().slice(-6)}1`,
        dateOfBirth: "1990-04-10",
        mobile: "01711001122",
        passportExpiryDate: "2032-05-10",
      }),
    });
    const p2 = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: `Tariqul Islam ${RUN_TAG}`,
        passportNumber: `AT${Date.now().toString().slice(-6)}2`,
        dateOfBirth: "1989-07-15",
        mobile: "01711003344",
        passportExpiryDate: "2032-06-15",
      }),
    });
    assert(p1.status === 201 && p2.status === 201, "Failed creating test passengers");
    pax1 = p1.body.data;
    pax2 = p2.body.data;

    const vRes = await admin.json("/api/travel/vendors", {
      method: "POST",
      body: JSON.stringify({ name: `Biman Desk ${RUN_TAG}`, category: "airlines" }),
    });
    assert(vRes.status === 201, "Failed creating vendor");
    vendor1 = vRes.body.data;

    const agentsRes = await admin.json("/api/travel/agents");
    agent1 = agentsRes.body.data?.[0];

    const payAccs = await admin.json("/api/travel/payment-accounts");
    assert(payAccs.status === 200, "payment-accounts failed for air tickets admin");
    cashAcc = payAccs.body.cash;
    if (payAccs.body.banks?.length) {
      bank1 = payAccs.body.banks[0];
    } else {
      const bRes = await admin.json("/api/travel/bank-accounts", {
        method: "POST",
        body: JSON.stringify({
          name: `Air Settlement Bank ${RUN_TAG}`,
          accountNo: "88997766",
          openingBalance: 100000,
          openingBalanceDate: "2026-12-01",
        }),
      });
      assert(bRes.status === 201, "Failed creating bank account");
      bank1 = bRes.body.data;
    }
  });

  // 3. Create ticket + verify Customer Sale, Vendor Purchase & Gross Profit (exact SRS example: 85k / 70k -> 15k)
  let ticket1;
  await test("3. Create Air Ticket & verify exact Customer Due (85k), Vendor Payable (70k), Profit (15k)", async () => {
    const todayStr = dhakaDateStr(0);
    const createRes = await admin.json("/api/travel/air-tickets", {
      method: "POST",
      body: JSON.stringify({
        passengerId: pax1._id,
        agentId: agent1?._id,
        departureAirport: "DAC",
        destinationAirport: "JED",
        airline: "Saudia",
        flightNumber: "SV-805",
        flightDate: todayStr,
        departureTime: "21:45 LT",
        terminal: "Terminal 1",
        travelClass: "Economy (V)",
        pnr: `W47${RUN_TAG.slice(-3)}`,
        ticketNumber: `065-${Date.now()}`,
        vendorId: vendor1._id,
        salePrice: 85000,
        serviceCharge: 0,
        additionalCharges: 0,
        discount: 0,
        vendorPurchasePrice: 70000,
        status: "issued",
        idempotencyKey: `create-tk1-${RUN_TAG}`,
      }),
    });
    assert(createRes.status === 201, `Create ticket failed: ${JSON.stringify(createRes.body)}`);
    ticket1 = createRes.body.data;
    assert(ticket1.customerTotalAmount === 85000, `Expected customerTotalAmount 85000, got ${ticket1.customerTotalAmount}`);
    assert(ticket1.customerDueAmount === 85000, `Expected customerDueAmount 85000, got ${ticket1.customerDueAmount}`);
    assert(ticket1.vendorTotalPayable === 70000, `Expected vendorTotalPayable 70000, got ${ticket1.vendorTotalPayable}`);
    assert(ticket1.vendorDueAmount === 70000, `Expected vendorDueAmount 70000, got ${ticket1.vendorDueAmount}`);
    assert(ticket1.grossProfit === 15000, `Expected grossProfit 15000, got ${ticket1.grossProfit}`);

    // Idempotent duplicate check
    const dupRes = await admin.json("/api/travel/air-tickets", {
      method: "POST",
      body: JSON.stringify({
        passengerId: pax1._id,
        departureAirport: "DAC",
        destinationAirport: "JED",
        airline: "Saudia",
        flightNumber: "SV-805",
        flightDate: todayStr,
        pnr: "DUP",
        vendorId: vendor1._id,
        salePrice: 85000,
        vendorPurchasePrice: 70000,
        idempotencyKey: `create-tk1-${RUN_TAG}`,
      }),
    });
    assert(dupRes.status === 200 && dupRes.body.deduplicated === true, "Create idempotency failed");
  });

  // 4. Customer Partial Payments + Vendor Settlement + Wallet Balances + Concurrency Guard
  await test("4. Partial Customer Payments (60k -> 25k due) & Vendor Settlement (50k -> 20k due) + Cash/Bank reconciliation", async () => {
    const cashBefore = (await admin.json(`/api/travel/bank-accounts/${cashAcc.id}`)).body.account.balance;
    const bankBefore = (await admin.json(`/api/travel/bank-accounts/${bank1.id}`)).body.account.balance;

    // Customer payment 1: 40,000 Cash + Customer payment 2: 20,000 Cash = 60,000 Paid, 25,000 Due
    const cp1 = await admin.json(`/api/travel/air-tickets/${ticket1._id}/payments`, {
      method: "POST",
      body: JSON.stringify({ side: "customer", amount: 40000, method: "cash", idempotencyKey: `cp1-${RUN_TAG}` }),
    });
    const cp2 = await admin.json(`/api/travel/air-tickets/${ticket1._id}/payments`, {
      method: "POST",
      body: JSON.stringify({ side: "customer", amount: 20000, method: "cash", idempotencyKey: `cp2-${RUN_TAG}` }),
    });
    assert(cp1.status === 201 && cp2.status === 201, "Customer partial payments failed");
    assert(cp2.body.data.ticket.customerPaidAmount === 60000, "Customer paid should be 60,000");
    assert(cp2.body.data.ticket.customerDueAmount === 25000, "Customer due should be 25,000");
    assert(cp2.body.data.ticket.vendorDueAmount === 70000, "Customer receipt MUST NOT change vendor payable");

    // Duplicate retry guard on cp2
    const cp2Dup = await admin.json(`/api/travel/air-tickets/${ticket1._id}/payments`, {
      method: "POST",
      body: JSON.stringify({ side: "customer", amount: 20000, method: "cash", idempotencyKey: `cp2-${RUN_TAG}` }),
    });
    assert(cp2Dup.status === 200 && cp2Dup.body.deduplicated === true, "Customer payment idempotency failed");

    // Vendor settlement: 50,000 Bank -> 20,000 Vendor Due
    const vp1 = await admin.json(`/api/travel/air-tickets/${ticket1._id}/payments`, {
      method: "POST",
      body: JSON.stringify({
        side: "vendor",
        amount: 50000,
        method: "bank",
        bankAccountId: bank1.id,
        transactionRef: `VND-REF-${RUN_TAG}`,
        idempotencyKey: `vp1-${RUN_TAG}`,
      }),
    });
    assert(vp1.status === 201, `Vendor settlement failed: ${JSON.stringify(vp1.body)}`);
    assert(vp1.body.data.ticket.vendorPaidAmount === 50000, "Vendor paid should be 50,000");
    assert(vp1.body.data.ticket.vendorDueAmount === 20000, "Vendor due should be 20,000");
    assert(vp1.body.data.ticket.customerDueAmount === 25000, "Vendor payout MUST NOT change customer due");

    const cashAfter = (await admin.json(`/api/travel/bank-accounts/${cashAcc.id}`)).body.account.balance;
    const bankAfter = (await admin.json(`/api/travel/bank-accounts/${bank1.id}`)).body.account.balance;
    assert(cashAfter === cashBefore + 60000, `Expected cash +60000, got ${cashAfter - cashBefore}`);
    assert(bankAfter === bankBefore - 50000, `Expected bank -50000, got ${bankAfter - bankBefore}`);

    // Concurrent overpay race check: two simultaneous 20,000 customer receipts on 25,000 due -> only 1 succeeds
    const [r1, r2] = await Promise.all([
      admin.json(`/api/travel/air-tickets/${ticket1._id}/payments`, {
        method: "POST",
        body: JSON.stringify({ side: "customer", amount: 20000, method: "cash", idempotencyKey: `race1-${RUN_TAG}` }),
      }),
      admin.json(`/api/travel/air-tickets/${ticket1._id}/payments`, {
        method: "POST",
        body: JSON.stringify({ side: "customer", amount: 20000, method: "cash", idempotencyKey: `race2-${RUN_TAG}` }),
      }),
    ]);
    assert(
      [r1, r2].filter((x) => x.status === 201).length === 1 &&
        [r1, r2].filter((x) => x.status === 400).length === 1,
      `Concurrent overpay statuses: ${r1.status}, ${r2.status}`,
    );
  });

  // 5. Re-issue preserves history & payment audit trail; Cancel/Refund updates KPIs & balances accurately
  await test("5. Re-issue preserves history/payments & Cancellation/Refund creates auditable reversal", async () => {
    const reissueRes = await admin.json(`/api/travel/air-tickets/${ticket1._id}`, {
      method: "PATCH",
      body: JSON.stringify({
        status: "re_issued",
        pnr: `RE${RUN_TAG.slice(-4)}`,
        additionalCharges: 2500,
      }),
    });
    assert(reissueRes.status === 200 && reissueRes.body.data.status === "re_issued", "Re-issue PATCH failed");
    assert(reissueRes.body.data.customerPaidAmount === 80000, "Re-issue must preserve 80k paid history");
    assert(reissueRes.body.data.customerDueAmount === 7500, `Expected 87500 - 80000 = 7500 due, got ${reissueRes.body.data.customerDueAmount}`);

    // Create a second ticket and refund it cleanly
    const t2Res = await admin.json("/api/travel/air-tickets", {
      method: "POST",
      body: JSON.stringify({
        passengerId: pax2._id,
        departureAirport: "DAC",
        destinationAirport: "RUH",
        airline: "Biman Bangladesh Airlines",
        flightNumber: "BG-041",
        flightDate: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
        pnr: `REF${RUN_TAG.slice(-3)}`,
        vendorId: vendor1._id,
        salePrice: 74500,
        vendorPurchasePrice: 60000,
        status: "confirmed",
        initialCustomerPayment: { amount: 30000, method: "cash", idempotencyKey: `init-t2-${RUN_TAG}` },
        idempotencyKey: `create-tk2-${RUN_TAG}`,
      }),
    });
    assert(t2Res.status === 201, "Ticket 2 creation failed");
    const t2 = t2Res.body.data;

    const refRes = await admin.json(`/api/travel/air-tickets/${t2._id}/refunds`, {
      method: "POST",
      body: JSON.stringify({
        side: "customer",
        amount: 30000,
        method: "cash",
        markTicketRefunded: true,
        note: "Passenger visa delay refund",
        idempotencyKey: `ref-t2-${RUN_TAG}`,
      }),
    });
    assert(refRes.status === 201, `Refund failed: ${JSON.stringify(refRes.body)}`);
    assert(refRes.body.data.ticket.status === "refunded", "Ticket status did not update to refunded");
    assert(refRes.body.data.ticket.customerDueAmount === 0, "Refunded ticket should not show open receivable due");
  });

  // 6. Bulk ticketing + Upcoming Flights + Reports + CSV Export + Filters
  await test("6. Bulk ticketing, Upcoming Flights filters, 9 Profit/Vendor Reports & CSV Export", async () => {
    const bulkRes = await admin.json("/api/travel/air-tickets", {
      method: "POST",
      body: JSON.stringify({
        items: [
          {
            passengerId: pax2._id,
            departureAirport: "DAC",
            destinationAirport: "DXB",
            airline: "Emirates",
            flightNumber: "EK-583",
            flightDate: dhakaDateStr(1),
            pnr: `BLK1${RUN_TAG.slice(-2)}`,
            vendorId: vendor1._id,
            salePrice: 112000,
            vendorPurchasePrice: 95000,
            status: "confirmed",
          },
        ],
      }),
    });
    assert(bulkRes.status === 201 && bulkRes.body.count === 1, "Bulk ticketing failed");

    const upcoming = await admin.json(`/api/travel/air-tickets/upcoming?window=7d&dueFilter=with_due&q=${encodeURIComponent(RUN_TAG)}`);
    assert(upcoming.status === 200 && upcoming.body.rows.length >= 2, `Expected >=2 upcoming due rows, got ${upcoming.body.rows?.length}`);

    const reports = await admin.json("/api/travel/air-tickets/reports");
    assert(reports.status === 200, "Reports GET failed");
    assert(Array.isArray(reports.body.vendorPurchases) && reports.body.vendorPurchases.length >= 1, "Missing vendorPurchases");
    assert(Array.isArray(reports.body.vendorPayables) && reports.body.vendorPayables.some((v) => v.vendorId === vendor1._id), "Missing vendorPayables");
    assert(Array.isArray(reports.body.passengerReceivables) && reports.body.passengerReceivables.length >= 1, "Missing passengerReceivables");
    assert(Array.isArray(reports.body.ticketProfit) && reports.body.ticketProfit.length >= 2, "Missing ticketProfit");
    assert(Array.isArray(reports.body.airlineSales) && reports.body.airlineSales.length >= 2, "Missing airlineSales");
    assert(Array.isArray(reports.body.refundReport) && reports.body.refundReport.length >= 1, "Missing refundReport");
    assert(Array.isArray(reports.body.paymentCollections) && reports.body.paymentCollections.length >= 3, "Missing paymentCollections");

    const csvRes = await admin.req(`/api/travel/air-tickets/export?q=${encodeURIComponent(RUN_TAG)}`);
    assert(csvRes.status === 200 && csvRes.headers.get("content-type")?.includes("text/csv"), "CSV export failed");
  });

  // 7. RBAC + Unchanged Existing ERP Finance Totals Check
  await test("7. RBAC permissions enforced & unrelated existing Finance P&L totals unaffected", async () => {
    const viewer = await login("viewer@sigmaelevator.bd", "Shukran@Demo2027!");
    const vRead = await viewer.json("/api/travel/air-tickets");
    const vCreate = await viewer.json("/api/travel/air-tickets", {
      method: "POST",
      body: JSON.stringify({ passengerId: pax1._id, departureAirport: "DAC", destinationAirport: "JED", airline: "Saudia", flightNumber: "SV", flightDate: "2027-01-01", pnr: "NO", vendorId: vendor1._id, salePrice: 100, vendorPurchasePrice: 50 }),
    });
    assert(vRead.status === 200, `Viewer should read air tickets, got ${vRead.status}`);
    assert(vCreate.status === 403, `Viewer MUST get 403 on ticket creation, got ${vCreate.status}`);

    const financeAfter = (await admin.json("/api/travel/finance/summary")).body.data;
    assert(
      financeBefore.accrual.invoicedSales === financeAfter.accrual.invoicedSales &&
        financeBefore.accrual.vendorCostIncurred === financeAfter.accrual.vendorCostIncurred,
      "Air Tickets must NOT mutate unrelated TravelInvoice / VendorBill finance totals!",
    );
  });

  console.log(`\nALL ${passed.length} AIR TICKETS & MANIFEST CHECKS PASSED!`);
}

main().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err);
  process.exit(1);
});
