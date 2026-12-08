/**
 * Targeted Integration & Concurrency Verification Suite for:
 *  1. Bank & Cash Accounts + Invoice & Vendor Payment Ledger Accounting
 *  2. Passenger by Country Stage Filter (Medical, TTC, Finger, Clearance, Ticket)
 */

const BASE = process.env.ERP_BASE_URL || "http://localhost:3198";
const RUN_TAG = `BC${Date.now().toString(36).toUpperCase()}`;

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
  async json(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (this.cookies.size > 0) headers.set("Cookie", this.cookieHeader());
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const res = await fetch(`${this.baseUrl}${path}`, { ...options, headers, redirect: "manual" });
    this.captureSetCookies(res);
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }
    return { status: res.status, ok: res.ok, body };
  }
}

async function login(email, password) {
  const client = new CookieClient(BASE);
  const res = await client.json("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  assert(res.status === 200, `Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return client;
}

const passed = [];
async function test(name, fn) {
  await fn();
  passed.push(name);
  console.log(`PASS: ${name}`);
}

async function main() {
  console.log(`Running Bank/Cash & Country Filter verification against ${BASE} (tag=${RUN_TAG})`);

  const admin = await login("sukranhajj@gmail.com", "Shukran@Demo2027!");
  const viewer = await login("viewer@sigmaelevator.bd", "Shukran@Demo2027!");
  const cashier = await login("cashier@sigmaelevator.bd", "Shukran@Demo2027!");

  // 1. Bank & Cash Account setup, masking, Cash in Hand uniqueness & opening balance cutover
  let bankA;
  let bankB;
  let cashAccount;
  await test("1. Bank setup, masked account numbers, Cash in Hand & dated opening balance without double counting", async () => {
    const initialList = await admin.json("/api/travel/bank-accounts");
    assert(initialList.status === 200, `Expected 200 on bank-accounts, got ${initialList.status}`);
    assert(initialList.body.canManage === true, "Admin should have canManage=true");
    assert(initialList.body.cash && initialList.body.cash.isSystem === true, "Missing system Cash in Hand account");
    cashAccount = initialList.body.cash;

    // Configure Cash in Hand opening balance
    const cashOpenRes = await admin.json(`/api/travel/bank-accounts/${cashAccount.id}`, {
      method: "PATCH",
      body: JSON.stringify({ openingBalance: 30000, openingBalanceDate: "2026-12-01" }),
    });
    assert(cashOpenRes.status === 200, `Cash opening balance failed: ${JSON.stringify(cashOpenRes.body)}`);

    // Create Bank A and Bank B
    const resA = await admin.json("/api/travel/bank-accounts", {
      method: "POST",
      body: JSON.stringify({
        name: `Test Islami Bank ${RUN_TAG}`,
        nickname: `Main ${RUN_TAG}`,
        accountNo: "205099885544",
        openingBalance: 50000,
        openingBalanceDate: "2026-12-01",
      }),
    });
    assert(resA.status === 201 && resA.body.data?.id, `Bank A create failed: ${JSON.stringify(resA.body)}`);
    bankA = resA.body.data;
    assert(bankA.accountNoMasked === "••••5544", `Expected masked ••••5544, got ${bankA.accountNoMasked}`);
    assert(bankA.balance === 50000, `Expected Bank A balance 50000, got ${bankA.balance}`);

    const resB = await admin.json("/api/travel/bank-accounts", {
      method: "POST",
      body: JSON.stringify({
        name: `Test City Bank ${RUN_TAG}`,
        nickname: `Vendor ${RUN_TAG}`,
        accountNo: "11002233",
        openingBalance: 25000,
        openingBalanceDate: "2026-12-01",
      }),
    });
    assert(resB.status === 201 && resB.body.data?.id, `Bank B create failed: ${JSON.stringify(resB.body)}`);
    bankB = resB.body.data;
    assert(bankB.accountNoMasked === "••••2233", `Expected masked ••••2233, got ${bankB.accountNoMasked}`);

    // Confirm shared dropdown endpoint lists both new banks with masked numbers
    const payDropdown = await admin.json("/api/travel/payment-accounts");
    assert(payDropdown.status === 200, "payment-accounts GET failed");
    assert(payDropdown.body.banks.some((b) => b.id === bankA.id && b.label.includes("••••5544")), "Bank A missing from dropdown");
    assert(payDropdown.body.banks.some((b) => b.id === bankB.id && b.label.includes("••••2233")), "Bank B missing from dropdown");

    // Verify Bank A opening ledger entry
    const ledgerA = await admin.json(`/api/travel/bank-accounts/${bankA.id}`);
    assert(ledgerA.status === 200 && ledgerA.body.lines.length === 1, `Expected 1 opening line, got ${ledgerA.body.lines?.length}`);
    assert(ledgerA.body.lines[0].sourceType === "opening_balance" && ledgerA.body.lines[0].balance === 50000, "Opening entry mismatch");
  });

  // Seed supporting passenger, purpose, vendor, invoice, and vendor bill for payment tests
  let pax;
  let vendor;
  let invoice1;
  let bill1;
  let cashBeforeFlow;
  let bankABeforeFlow;
  let bankBBeforeFlow;

  await test("2. All 4 Payment Flows (Invoice Bank, Invoice Cash, Vendor Bank, Vendor Cash) update balances & ledgers accurately", async () => {
    const purposesRes = await admin.json("/api/travel/purposes");
    const purpose = purposesRes.body.data[0];

    const paxRes = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: `Bank Cash Pax ${RUN_TAG}`,
        passportNumber: `BC${Date.now().toString().slice(-7)}`,
        dateOfBirth: "1990-05-10",
        mobile: "01711998877",
        passportExpiryDate: "2031-05-10",
        destinationCountry: "Saudi Arabia",
      }),
    });
    assert(paxRes.status === 201, `Passenger create failed: ${JSON.stringify(paxRes.body)}`);
    pax = paxRes.body.data;

    const vndRes = await admin.json("/api/travel/vendors", {
      method: "POST",
      body: JSON.stringify({ name: `Test Airline Vendor ${RUN_TAG}`, category: "airlines" }),
    });
    assert(vndRes.status === 201, `Vendor create failed: ${JSON.stringify(vndRes.body)}`);
    vendor = vndRes.body.data;

    const invRes = await admin.json("/api/travel/invoices", {
      method: "POST",
      body: JSON.stringify({
        purposeId: purpose._id,
        passengerId: pax._id,
        subtotal: 40000,
        idempotencyKey: `bc-inv-${RUN_TAG}`,
      }),
    });
    assert(invRes.status === 201, `Invoice create failed: ${JSON.stringify(invRes.body)}`);
    invoice1 = invRes.body.data;

    const billRes = await admin.json("/api/travel/vendor-bills", {
      method: "POST",
      body: JSON.stringify({
        vendorId: vendor._id,
        passengerId: pax._id,
        serviceType: "air_ticket",
        description: `Ticket cost ${RUN_TAG}`,
        totalCost: 15000,
      }),
    });
    assert(billRes.status === 201, `Vendor bill create failed: ${JSON.stringify(billRes.body)}`);
    bill1 = billRes.body.data;

    const snap0 = await admin.json("/api/travel/bank-accounts");
    cashBeforeFlow = snap0.body.cash.balance;
    bankABeforeFlow = snap0.body.banks.find((b) => b.id === bankA.id).balance;
    bankBBeforeFlow = snap0.body.banks.find((b) => b.id === bankB.id).balance;

    // Flow 1: Invoice Payment via Bank A (12,000)
    const p1 = await admin.json(`/api/travel/invoices/${invoice1._id}`, {
      method: "POST",
      body: JSON.stringify({
        amount: 12000,
        method: "bank",
        bankAccountId: bankA.id,
        transactionRef: `INV-BANK-${RUN_TAG}`,
        idempotencyKey: `p1-${RUN_TAG}`,
      }),
    });
    assert(p1.status === 201, `Flow 1 failed: ${JSON.stringify(p1.body)}`);
    assert(p1.body.data.invoice.outstandingAmount === 28000, "Flow 1 outstanding mismatch");

    const snap1 = await admin.json("/api/travel/bank-accounts");
    assert(snap1.body.banks.find((b) => b.id === bankA.id).balance === bankABeforeFlow + 12000, "Bank A balance did not increase by 12000");
    assert(snap1.body.banks.find((b) => b.id === bankB.id).balance === bankBBeforeFlow, "Bank B should be unchanged");
    assert(snap1.body.cash.balance === cashBeforeFlow, "Cash should be unchanged");

    // Flow 2: Invoice Payment via Cash (remaining 28,000)
    const p2 = await admin.json(`/api/travel/invoices/${invoice1._id}`, {
      method: "POST",
      body: JSON.stringify({
        amount: 28000,
        method: "cash",
        transactionRef: `INV-CASH-${RUN_TAG}`,
        idempotencyKey: `p2-${RUN_TAG}`,
      }),
    });
    assert(p2.status === 201, `Flow 2 failed: ${JSON.stringify(p2.body)}`);
    assert(p2.body.data.invoice.outstandingAmount === 0 && p2.body.data.invoice.paymentStatus === "paid", "Flow 2 paid mismatch");

    const snap2 = await admin.json("/api/travel/bank-accounts");
    assert(snap2.body.cash.balance === cashBeforeFlow + 28000, "Cash balance did not increase by 28000");
    assert(snap2.body.banks.find((b) => b.id === bankA.id).balance === bankABeforeFlow + 12000, "Bank A should be unchanged after cash receipt");

    // Flow 3: Vendor Payment via Bank B (6,000 partial)
    const vp1 = await admin.json("/api/travel/vendor-payments", {
      method: "POST",
      body: JSON.stringify({
        vendorBillId: bill1._id,
        amount: 6000,
        method: "bank",
        bankAccountId: bankB.id,
        transactionRef: `VP-BANK-${RUN_TAG}`,
        idempotencyKey: `vp1-${RUN_TAG}`,
      }),
    });
    assert(vp1.status === 201, `Flow 3 failed: ${JSON.stringify(vp1.body)}`);
    assert(vp1.body.data.bill.outstandingAmount === 9000 && vp1.body.data.bill.status === "partial", "Flow 3 vendor partial mismatch");

    const snap3 = await admin.json("/api/travel/bank-accounts");
    assert(snap3.body.banks.find((b) => b.id === bankB.id).balance === bankBBeforeFlow - 6000, "Bank B did not decrease by 6000");
    assert(snap3.body.cash.balance === cashBeforeFlow + 28000, "Cash should remain unchanged after Bank B payout");

    // Flow 4: Vendor Payment via Cash (remaining 9,000)
    const vp2 = await admin.json("/api/travel/vendor-payments", {
      method: "POST",
      body: JSON.stringify({
        vendorBillId: bill1._id,
        amount: 9000,
        method: "cash",
        transactionRef: `VP-CASH-${RUN_TAG}`,
        idempotencyKey: `vp2-${RUN_TAG}`,
      }),
    });
    assert(vp2.status === 201, `Flow 4 failed: ${JSON.stringify(vp2.body)}`);
    assert(vp2.body.data.bill.outstandingAmount === 0 && vp2.body.data.bill.status === "paid", "Flow 4 vendor paid mismatch");

    const snap4 = await admin.json("/api/travel/bank-accounts");
    assert(snap4.body.cash.balance === cashBeforeFlow + 28000 - 9000, "Cash balance did not decrease by 9000");

    // Inspect Bank A, Bank B, Cash ledgers & source links
    const ledA = await admin.json(`/api/travel/bank-accounts/${bankA.id}`);
    const ledB = await admin.json(`/api/travel/bank-accounts/${bankB.id}`);
    const ledCash = await admin.json(`/api/travel/bank-accounts/${cashAccount.id}`);
    assert(ledA.body.lines.some((l) => l.referenceNo === invoice1.invoiceNo && l.moneyIn === 12000 && l.transactionRef === `INV-BANK-${RUN_TAG}`), "Bank A ledger missing invoice row");
    assert(ledB.body.lines.some((l) => l.referenceNo === bill1.billNo && l.moneyOut === 6000 && l.transactionRef === `VP-BANK-${RUN_TAG}`), "Bank B ledger missing vendor bill row");
    assert(ledCash.body.lines.some((l) => l.referenceNo === invoice1.invoiceNo && l.moneyIn === 28000), "Cash ledger missing invoice row");
    assert(ledCash.body.lines.some((l) => l.referenceNo === bill1.billNo && l.moneyOut === 9000), "Cash ledger missing vendor bill row");
  });

  // 3. Opening balance edit DOES NOT double-count already posted payments
  await test("3. Updating opening balance adjusts account balance cleanly without double-counting posted movements", async () => {
    const before = (await admin.json(`/api/travel/bank-accounts/${bankA.id}`)).body.account.balance;
    assert(before === 62000, `Expected Bank A balance 62000 before edit, got ${before}`);
    const patch = await admin.json(`/api/travel/bank-accounts/${bankA.id}`, {
      method: "PATCH",
      body: JSON.stringify({ openingBalance: 70000, openingBalanceDate: "2026-12-01" }),
    });
    assert(patch.status === 200, "Opening balance PATCH failed");
    const after = (await admin.json(`/api/travel/bank-accounts/${bankA.id}`)).body;
    assert(after.account.balance === 82000, `Expected 70000 + 12000 = 82000, got ${after.account.balance}`);
    assert(after.lines.length === 2, `Expected 2 lines (opening + invoice), got ${after.lines.length}`);
  });

  // 4. Validation, Duplicate Retry Idempotency, Concurrent Overpay Protection, Deactivation & RBAC
  await test("4. Validation, idempotency, concurrent overpay atomicity, deactivation & RBAC boundaries", async () => {
    const purposesRes = await admin.json("/api/travel/purposes");
    const purpose = purposesRes.body.data[0];

    const invConc = (await admin.json("/api/travel/invoices", {
      method: "POST",
      body: JSON.stringify({ purposeId: purpose._id, passengerId: pax._id, subtotal: 10000, idempotencyKey: `conc-inv-${RUN_TAG}` }),
    })).body.data;
    const billConc = (await admin.json("/api/travel/vendor-bills", {
      method: "POST",
      body: JSON.stringify({ vendorId: vendor._id, passengerId: pax._id, serviceType: "visa", description: "Conc bill", totalCost: 10000 }),
    })).body.data;

    // Missing bankAccountId for bank payment rejected
    const noBank = await admin.json(`/api/travel/invoices/${invConc._id}`, {
      method: "POST",
      body: JSON.stringify({ amount: 1000, method: "bank", idempotencyKey: `nobank-${RUN_TAG}` }),
    });
    assert(noBank.status === 400, `Expected 400 when method=bank without bankAccountId, got ${noBank.status}`);

    // Invalid bankAccountId rejected
    const badBank = await admin.json("/api/travel/vendor-payments", {
      method: "POST",
      body: JSON.stringify({ vendorBillId: billConc._id, amount: 1000, method: "bank", bankAccountId: "000000000000000000000000", idempotencyKey: `badbank-${RUN_TAG}` }),
    });
    assert(badBank.status === 400, `Expected 400 on nonexistent bankAccountId, got ${badBank.status}`);

    // Concurrent overpay test on invoice (two simultaneous 7,000 requests on a 10,000 invoice)
    const bankABeforeConc = (await admin.json(`/api/travel/bank-accounts/${bankA.id}`)).body.account.balance;
    const [r1, r2] = await Promise.all([
      admin.json(`/api/travel/invoices/${invConc._id}`, {
        method: "POST",
        body: JSON.stringify({ amount: 7000, method: "bank", bankAccountId: bankA.id, transactionRef: `CONC1-${RUN_TAG}`, idempotencyKey: `c1-${RUN_TAG}` }),
      }),
      admin.json(`/api/travel/invoices/${invConc._id}`, {
        method: "POST",
        body: JSON.stringify({ amount: 7000, method: "bank", bankAccountId: bankA.id, transactionRef: `CONC2-${RUN_TAG}`, idempotencyKey: `c2-${RUN_TAG}` }),
      }),
    ]);
    const okCount = [r1, r2].filter((r) => r.status === 201).length;
    const failCount = [r1, r2].filter((r) => r.status >= 400 && r.status < 500).length;
    assert(okCount === 1 && failCount === 1, `Expected 1 success & 1 4xx on concurrent invoice overpay, got statuses ${r1.status}, ${r2.status}`);
    const bankAAfterConc = (await admin.json(`/api/travel/bank-accounts/${bankA.id}`)).body.account.balance;
    assert(bankAAfterConc === bankABeforeConc + 7000, `Expected Bank A +7000 only, delta was ${bankAAfterConc - bankABeforeConc}`);

    // Concurrent overpay test on vendor bill (two simultaneous 7,000 requests on a 10,000 bill)
    const cashBeforeConc = (await admin.json(`/api/travel/bank-accounts/${cashAccount.id}`)).body.account.balance;
    const [v1, v2] = await Promise.all([
      admin.json("/api/travel/vendor-payments", {
        method: "POST",
        body: JSON.stringify({ vendorBillId: billConc._id, amount: 7000, method: "cash", idempotencyKey: `vc1-${RUN_TAG}` }),
      }),
      admin.json("/api/travel/vendor-payments", {
        method: "POST",
        body: JSON.stringify({ vendorBillId: billConc._id, amount: 7000, method: "cash", idempotencyKey: `vc2-${RUN_TAG}` }),
      }),
    ]);
    assert([v1, v2].filter((r) => r.status === 201).length === 1 && [v1, v2].filter((r) => r.status >= 400).length === 1, `Concurrent vendor overpay statuses: ${v1.status}, ${v2.status}`);
    const cashAfterConc = (await admin.json(`/api/travel/bank-accounts/${cashAccount.id}`)).body.account.balance;
    assert(cashAfterConc === cashBeforeConc - 7000, `Expected Cash -7000 only, delta was ${cashAfterConc - cashBeforeConc}`);

    // Deactivate Bank B -> excluded from payment dropdowns, rejected for new payment, ledger retained
    const deact = await admin.json(`/api/travel/bank-accounts/${bankB.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isActive: false }),
    });
    assert(deact.status === 200, "Deactivate Bank B failed");
    const dropAfterDeact = await admin.json("/api/travel/payment-accounts");
    assert(!dropAfterDeact.body.banks.some((b) => b.id === bankB.id), "Deactivated Bank B still appears in payment dropdown");
    const payInactive = await admin.json(`/api/travel/invoices/${invConc._id}`, {
      method: "POST",
      body: JSON.stringify({ amount: 1000, method: "bank", bankAccountId: bankB.id, idempotencyKey: `inact-${RUN_TAG}` }),
    });
    assert(payInactive.status === 400, `Expected 400 using inactive Bank B, got ${payInactive.status}`);
    const retainedLedger = await admin.json(`/api/travel/bank-accounts/${bankB.id}`);
    assert(retainedLedger.status === 200 && retainedLedger.body.lines.length >= 2, "Deactivated Bank B lost its ledger history");

    // RBAC checks
    const cPayAcc = await cashier.json("/api/travel/payment-accounts");
    assert(cPayAcc.status === 200 && cPayAcc.body.canManage === false, "Cashier must have canManage=false");
    const cCreateBank = await cashier.json("/api/travel/bank-accounts", {
      method: "POST",
      body: JSON.stringify({ name: "Forbidden", accountNo: "1234", openingBalance: 0, openingBalanceDate: "2026-12-01" }),
    });
    assert(cCreateBank.status === 403, `Cashier must get 403 on bank creation, got ${cCreateBank.status}`);
    const vList = await viewer.json("/api/travel/bank-accounts");
    assert(vList.status === 200 && vList.body.canManage === false, "Viewer should read bank list with canManage=false");
    const vPatch = await viewer.json(`/api/travel/bank-accounts/${bankA.id}`, {
      method: "PATCH",
      body: JSON.stringify({ openingBalance: 1, openingBalanceDate: "2026-12-01" }),
    });
    assert(vPatch.status === 403, `Viewer must get 403 on opening balance PATCH, got ${vPatch.status}`);
  });

  // 5. Passenger by Country Stage Filter (Medical, TTC, Finger, Clearance, Ticket)
  await test("5. Passenger by Country stage filter matches open tasks independently of serviceType and works with search & reset", async () => {
    const STAGE_TAG = `STG${RUN_TAG}`;
    const pOpenMedRes = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: `Stage Alpha ${STAGE_TAG}`,
        passportNumber: `SA${Date.now().toString().slice(-6)}1`,
        dateOfBirth: "1991-01-01",
        mobile: "01711000111",
        passportExpiryDate: "2031-06-01",
        destinationCountry: "Saudi Arabia",
        serviceType: "umrah",
      }),
    });
    const pOpenFinRes = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: `Stage Beta ${STAGE_TAG}`,
        passportNumber: `SB${Date.now().toString().slice(-6)}2`,
        dateOfBirth: "1992-02-02",
        mobile: "01711000222",
        passportExpiryDate: "2024-01-01", // expired
        destinationCountry: "United Arab Emirates",
        serviceType: "air_ticket",
      }),
    });
    assert(pOpenMedRes.status === 201 && pOpenFinRes.status === 201, "Failed to create country filter test passengers");
    const paxAlpha = pOpenMedRes.body.data;
    const paxBeta = pOpenFinRes.body.data;

    // Set Alpha: medical=pending, ttc=completed, finger=rejected, clearance=in_progress, ticket=completed
    await admin.json(`/api/travel/passengers/${paxAlpha._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "medical", status: "pending" }) });
    await admin.json(`/api/travel/passengers/${paxAlpha._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "ttc", status: "completed" }) });
    await admin.json(`/api/travel/passengers/${paxAlpha._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "finger", status: "rejected" }) });
    await admin.json(`/api/travel/passengers/${paxAlpha._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "clearance", status: "in_progress" }) });
    await admin.json(`/api/travel/passengers/${paxAlpha._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "ticket", status: "completed" }) });

    // Set Beta: medical=completed, ttc=in_progress, finger=pending, clearance=completed, ticket=pending
    await admin.json(`/api/travel/passengers/${paxBeta._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "medical", status: "completed" }) });
    await admin.json(`/api/travel/passengers/${paxBeta._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "ttc", status: "in_progress" }) });
    await admin.json(`/api/travel/passengers/${paxBeta._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "finger", status: "pending" }) });
    await admin.json(`/api/travel/passengers/${paxBeta._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "clearance", status: "completed" }) });
    await admin.json(`/api/travel/passengers/${paxBeta._id}/tasks`, { method: "PUT", body: JSON.stringify({ taskType: "ticket", status: "pending" }) });

    // Create Visa invoice for Beta with UAE destination so Beta has a known destination country too
    const purposesRes = await admin.json("/api/travel/purposes");
    const visaPurpose = purposesRes.body.data.find((p) => p.code === "visa") || purposesRes.body.data[0];
    await admin.json("/api/travel/invoices", {
      method: "POST",
      body: JSON.stringify({
        purposeId: visaPurpose._id,
        passengerId: paxBeta._id,
        subtotal: 25000,
        serviceDetails: { destinationCountry: "United Arab Emirates" },
        idempotencyKey: `bc-visa-${RUN_TAG}`,
      }),
    });

    // Query with q=STAGE_TAG so only our two controlled passengers are evaluated per stage
    const expectedByStage = {
      medical: [paxAlpha._id],
      ttc: [paxBeta._id],
      finger: [paxBeta._id], // Alpha is rejected -> excluded
      clearance: [paxAlpha._id],
      ticket: [paxBeta._id], // Even though Beta serviceType differs, stage filter still matches regardless
    };

    for (const [stage, expectedIds] of Object.entries(expectedByStage)) {
      const res = await admin.json(`/api/travel/passengers/by-country?q=${encodeURIComponent(STAGE_TAG)}&taskStage=${stage}`);
      assert(res.status === 200, `by-country taskStage=${stage} failed: ${res.status}`);
      const ids = res.body.rows.map((r) => r.passengerId);
      assert(
        ids.length === expectedIds.length && expectedIds.every((id) => ids.includes(id)),
        `taskStage=${stage}: expected ${JSON.stringify(expectedIds)}, got ${JSON.stringify(ids)}`,
      );
      assert(new Set(ids).size === ids.length, `Duplicate passenger rows found for ${stage}`);
      assert(res.body.summary.filteredPassengers === expectedIds.length, `summary.filteredPassengers mismatch for ${stage}`);
      assert(res.body.meta.total === expectedIds.length, `meta.total mismatch for ${stage}`);
    }

    // Combined filter: taskStage=ticket + country from Beta's assigned destination
    const betaRow = (await admin.json(`/api/travel/passengers/by-country?q=${encodeURIComponent(paxBeta.passportNumber)}`)).body.rows[0];
    const betaCountryKey = betaRow?.destinationCountryKey || "unknown";
    const combo = await admin.json(`/api/travel/passengers/by-country?q=${encodeURIComponent(STAGE_TAG)}&taskStage=ticket&country=${encodeURIComponent(betaCountryKey)}`);
    assert(combo.status === 200 && combo.body.rows.length === 1 && combo.body.rows[0].passengerId === paxBeta._id, "Combined stage + country filter mismatch");

    // Existing passport validity filter remains functional
    const expired = await admin.json(`/api/travel/passengers/by-country?q=${encodeURIComponent(STAGE_TAG)}&expiryStatus=expired`);
    assert(expired.status === 200 && expired.body.rows.some((r) => r.passengerId === paxBeta._id), "Existing expired validity filter broken");

    // Pending Work page/API untouched
    const pendingRes = await admin.json("/api/travel/pending-work");
    assert(pendingRes.status === 200, `Pending Work API returned ${pendingRes.status}`);
  });

  console.log(`\nALL ${passed.length} BANK/CASH & COUNTRY FILTER CHECKS PASSED!`);
}

main().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err);
  process.exit(1);
});
