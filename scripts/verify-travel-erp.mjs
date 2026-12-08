/**
 * End-to-End Integration, Accounting, Workflow, RBAC & Protected-Module
 * Verification Suite for Shukran Hajj Umrah Travel Agency ERP (7 Modules).
 *
 * Targets a running local server (default http://localhost:3001).
 */

const BASE = process.env.ERP_BASE_URL || "http://localhost:3001";
const RUN_TAG = `T${Date.now().toString(36).toUpperCase()}`;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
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

  async req(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (this.cookies.size > 0) {
      headers.set("Cookie", this.cookieHeader());
    }
    if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers,
      redirect: "manual",
    });
    this.captureSetCookies(res);
    return res;
  }

  async json(path, options = {}) {
    const res = await this.req(path, options);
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
  return client;
}

const passed = [];
async function test(name, fn) {
  await fn();
  passed.push(name);
  console.log(`PASS: ${name}`);
}

async function main() {
  console.log(`Running Shukran Travel ERP verification against ${BASE} (tag=${RUN_TAG})`);

  // 1. Unauthenticated access must be rejected
  await test("1. Auth gate rejects unauthenticated travel API requests with 401", async () => {
    const anon = new CookieClient(BASE);
    const r1 = await anon.json("/api/travel/passengers");
    const r2 = await anon.json("/api/travel/finance/summary");
    assert(r1.status === 401, `Expected 401 on /api/travel/passengers, got ${r1.status}`);
    assert(r2.status === 401, `Expected 401 on /api/travel/finance/summary, got ${r2.status}`);
  });

  const admin = await login("sukranhajj@gmail.com", "Shukran@Demo2027!");

  // 2. All 7 new frontend routes render HTTP 200
  await test("2. All 7 travel module frontend pages return HTTP 200", async () => {
    const pages = [
      "/travel/passengers",
      "/travel/agents",
      "/travel/vendors",
      "/travel/purposes",
      "/travel/umrah",
      "/travel/hajj",
      "/travel/invoices",
      "/travel/finance",
    ];
    for (const p of pages) {
      const res = await admin.req(p);
      assert(res.status === 200, `Expected 200 for ${p}, got ${res.status}`);
    }
  });

  // 3. Protected Sales & CRM + HR & Payroll pages and APIs remain intact
  await test("3. Protected Sales & CRM and HR & Payroll modules remain intact (HTTP 200)", async () => {
    const routes = [
      "/crm/leads",
      "/sales",
      "/pos",
      "/hr/payroll",
      "/hr/attendance",
      "/api/crm/summary",
      "/api/sales",
      "/api/hr/attendance",
      "/api/payroll",
    ];
    for (const r of routes) {
      const res = await admin.req(r);
      assert(res.status === 200, `Protected route ${r} failed with ${res.status}`);
    }
  });

  // 4. Vendors default system seeding ("Office Self" & "Manpower Self") without duplicates
  let officeVendor;
  let manpowerVendor;
  let customVendor;
  await test("4. Vendor defaults ('Office Self' & 'Manpower Self') exist without duplication", async () => {
    const r1 = await admin.json("/api/travel/vendors");
    const r2 = await admin.json("/api/travel/vendors");
    assert(r1.status === 200 && r2.status === 200, "Vendors GET failed");
    const officeList = r2.body.data.filter((v) => v.systemKey === "office_self");
    const manpowerList = r2.body.data.filter((v) => v.systemKey === "manpower_self");
    assert(officeList.length === 1, `Expected 1 Office Self vendor, got ${officeList.length}`);
    assert(manpowerList.length === 1, `Expected 1 Manpower Self vendor, got ${manpowerList.length}`);
    officeVendor = officeList[0];
    manpowerVendor = manpowerList[0];

    const vRes = await admin.json("/api/travel/vendors", {
      method: "POST",
      body: JSON.stringify({
        name: `Al-Falah Airlines Consolidator ${RUN_TAG}`,
        category: "airlines",
        contactPerson: "Tariq Mahmud",
        phone: "01711009988",
      }),
    });
    assert(vRes.status === 201, `Create custom vendor failed: ${vRes.status}`);
    customVendor = vRes.body.data;
  });

  // 5. Agent & Client Type management (local + foreign agents + mandatory ID document validation)
  let localAgent;
  let foreignAgent;
  await test("5. Agent creation supports Local & Foreign agents with mandatory identification docs & opening balance", async () => {
    // Valid 48x48 PNG generated locally for synthetic agent doc test
    const { default: sharp } = await import("sharp");
    const pngBuf = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 14, g: 165, b: 233 } },
    })
      .png()
      .toBuffer();
    const synthPhoto = `data:image/png;base64,${pngBuf.toString("base64")}`;

    const rejectMissing = await admin.json("/api/travel/agents", {
      method: "POST",
      body: JSON.stringify({
        name: `Blocked NoDoc Agent ${RUN_TAG}`,
        agentType: "local",
        phone: "01811223300",
      }),
    });
    assert(rejectMissing.status === 400, `Expected 400 when missing agent doc, got ${rejectMissing.status}`);

    const lRes = await admin.json("/api/travel/agents", {
      method: "POST",
      body: JSON.stringify({
        name: `Dhaka Travels Partner ${RUN_TAG}`,
        agentType: "local",
        country: "Bangladesh",
        phone: "01811223344",
        openingBalance: 10000,
        documents: [
          {
            documentType: "PHOTO",
            documentSide: "COMBINED",
            originalFileName: "agent-photo.png",
            mimeType: "image/png",
            dataUrl: synthPhoto,
          },
        ],
      }),
    });
    assert(lRes.status === 201, `Local agent create failed: ${lRes.status}`);
    localAgent = lRes.body.data;

    const fRes = await admin.json("/api/travel/agents", {
      method: "POST",
      body: JSON.stringify({
        name: `Riyadh Agency Co ${RUN_TAG}`,
        agentType: "foreign",
        country: "Saudi Arabia",
        phone: "+966500112233",
        openingBalance: 0,
        documents: [
          {
            documentType: "PASSPORT",
            documentSide: "COMBINED",
            originalFileName: "foreign-passport.png",
            mimeType: "image/png",
            dataUrl: synthPhoto,
          },
        ],
      }),
    });
    assert(fRes.status === 201, `Foreign agent create failed: ${fRes.status}`);
    foreignAgent = fRes.body.data;
  });

  // 6. Passport / Pax tests: create adult/child/infant, expired & expiring soon, duplicate 409, independent task updates, document upload/download
  let adultPax;
  let directPax;
  let walkInPax;
  await test("6. Passport/Pax creation, age auto-calc, duplicate 409 rejection, expiry checks, documents & 5-task independence", async () => {
    const ppAdult = `BG${RUN_TAG}01`;
    const sixMonthsOut = new Date();
    sixMonthsOut.setMonth(sixMonthsOut.getMonth() + 3); // expiring soon (< 6m)
    const twoYearsOut = new Date();
    twoYearsOut.setFullYear(twoYearsOut.getFullYear() + 2);
    const expiredDate = new Date("2022-01-01");

    // 6a. Adult pax via agent with expiring soon passport
    const p1 = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: `Md. Rahim Uddin ${RUN_TAG}`,
        passportNumber: ppAdult,
        dateOfBirth: "1985-05-12",
        mobile: "01711223301",
        passportExpiryDate: sixMonthsOut.toISOString(),
        clientType: "agent",
        agentId: localAgent._id,
        originalPassportStatus: "received",
      }),
    });
    assert(p1.status === 201, `Adult pax creation failed: ${JSON.stringify(p1.body)}`);
    adultPax = p1.body.data;
    assert(adultPax.ageCategory === "adult", `Expected adult ageCategory, got ${adultPax.ageCategory}`);

    // 6b. Duplicate passport rejected with 409
    const dup = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: "Duplicate Tester",
        passportNumber: ppAdult.toLowerCase(), // case-insensitive check
        dateOfBirth: "1990-01-01",
        mobile: "01700000000",
        passportExpiryDate: twoYearsOut.toISOString(),
        clientType: "direct",
      }),
    });
    assert(dup.status === 409 && dup.body.error === "duplicate_passport", `Expected 409 duplicate_passport, got ${dup.status}`);

    // 6c. Child pax (direct) + Infant pax (walk_in, expired passport)
    const childDob = new Date();
    childDob.setFullYear(childDob.getFullYear() - 6);
    const p2 = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: `Amina Khatun ${RUN_TAG}`,
        passportNumber: `BG${RUN_TAG}02`,
        dateOfBirth: childDob.toISOString().slice(0, 10),
        mobile: "01711223302",
        passportExpiryDate: twoYearsOut.toISOString(),
        clientType: "direct",
      }),
    });
    assert(p2.status === 201 && p2.body.data.ageCategory === "child", `Expected child ageCategory`);
    directPax = p2.body.data;

    const infantDob = new Date();
    infantDob.setMonth(infantDob.getMonth() - 10);
    const p3 = await admin.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: `Baby Yusuf ${RUN_TAG}`,
        passportNumber: `BG${RUN_TAG}03`,
        dateOfBirth: infantDob.toISOString().slice(0, 10),
        mobile: "01711223303",
        passportExpiryDate: expiredDate.toISOString(),
        clientType: "walk_in",
      }),
    });
    assert(p3.status === 201 && p3.body.data.ageCategory === "infant", `Expected infant ageCategory`);
    walkInPax = p3.body.data;

    // 6d. Verify expiry warning fields in GET /api/travel/passengers
    const listRes = await admin.json(`/api/travel/passengers?q=${RUN_TAG}`);
    assert(listRes.status === 200, "Passengers list failed");
    const row1 = listRes.body.data.find((x) => x._id === adultPax._id);
    const row3 = listRes.body.data.find((x) => x._id === walkInPax._id);
    assert(row1.expiryStatus === "expiring_soon", `Expected expiring_soon, got ${row1.expiryStatus}`);
    assert(row3.expiryStatus === "expired", `Expected expired, got ${row3.expiryStatus}`);

    // 6e. Independent 5-task update: updating medical must leave ttc/finger/clearance/ticket pending
    const taskRes = await admin.json(`/api/travel/passengers/${adultPax._id}/tasks`, {
      method: "PUT",
      body: JSON.stringify({
        taskType: "medical",
        status: "completed",
        assignedStaffName: "Karim",
        notes: "Fit certificate issued",
      }),
    });
    assert(taskRes.status === 200, `Task update failed: ${taskRes.status}`);

    const detailRes = await admin.json(`/api/travel/passengers/${adultPax._id}`);
    assert(detailRes.status === 200, "Passenger detail failed");
    const tasks = detailRes.body.data.tasks;
    const med = tasks.find((t) => t.taskType === "medical");
    const others = tasks.filter((t) => t.taskType !== "medical");
    assert(med.status === "completed", "Expected medical completed");
    assert(
      others.length === 4 && others.every((t) => t.status === "pending"),
      "Updating medical must NOT change ttc/finger/clearance/ticket statuses",
    );

    // 6f. Document upload & download
    const tinyPngBase64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const upRes = await admin.json(`/api/travel/passengers/${adultPax._id}/document`, {
      method: "POST",
      body: JSON.stringify({ kind: "passport", dataUrl: tinyPngBase64, fileName: "passport-scan.png" }),
    });
    assert(upRes.status === 200, `Doc upload failed: ${upRes.status}`);
    const dlRes = await admin.req(`/api/travel/passengers/${adultPax._id}/document?kind=passport&download=1`);
    assert(dlRes.status === 200 && dlRes.headers.get("content-type")?.includes("image/png"), "Doc download failed");
  });

  // 7. Work List / Purpose Master tests
  let purposes;
  let customPurpose;
  let unusedPurpose;
  await test("7. Work Purpose create, edit, deactivate & historical delete-protection", async () => {
    const pGet = await admin.json("/api/travel/purposes");
    assert(pGet.status === 200, "Purposes GET failed");
    purposes = pGet.body.data;
    assert(
      purposes.some((p) => p.code === "air_ticket") &&
        purposes.some((p) => p.code === "umrah") &&
        purposes.some((p) => p.code === "hajj"),
      "Default purposes missing",
    );

    const cp = await admin.json("/api/travel/purposes", {
      method: "POST",
      body: JSON.stringify({
        name: `Okala Attestation ${RUN_TAG}`,
        nameBn: "ওকালা সত্যায়ন",
        category: "processing",
        description: "Embassy attestation service",
      }),
    });
    assert(cp.status === 201, `Create custom purpose failed: ${cp.status}`);
    customPurpose = cp.body.data;

    // Create invoice using customPurpose so it becomes historically referenced
    const invTmp = await admin.json("/api/travel/invoices", {
      method: "POST",
      body: JSON.stringify({
        purposeId: customPurpose._id,
        passengerId: directPax._id,
        subtotal: 5000,
        idempotencyKey: `purp-hist-${RUN_TAG}`,
      }),
    });
    assert(invTmp.status === 201, "Invoice for custom purpose failed");

    // Edit & deactivate customPurpose
    const upd = await admin.json(`/api/travel/purposes/${customPurpose._id}`, {
      method: "PUT",
      body: JSON.stringify({ name: `Okala VIP ${RUN_TAG}`, isActive: false }),
    });
    assert(upd.status === 200 && upd.body.data.isActive === false, "Purpose deactivate failed");

    // Attempt delete must fail with 409 in_use
    const delFail = await admin.json(`/api/travel/purposes/${customPurpose._id}`, { method: "DELETE" });
    assert(delFail.status === 409 && delFail.body.error === "in_use", `Expected 409 in_use, got ${delFail.status}`);

    // Unused purpose can be deleted cleanly
    const un = await admin.json("/api/travel/purposes", {
      method: "POST",
      body: JSON.stringify({ name: `Temp Unused ${RUN_TAG}`, category: "other" }),
    });
    assert(un.status === 201, "Temp unused create failed");
    unusedPurpose = un.body.data;
    const delOk = await admin.json(`/api/travel/purposes/${unusedPurpose._id}`, { method: "DELETE" });
    assert(delOk.status === 200, "Unused purpose delete failed");
  });

  // 8. Umrah Group & Capacity & Idempotent Auto-Invoice
  let umrahGroup;
  let umrahMember;
  await test("8. Umrah group creation, pax limit validation, duplicate block & auto-invoice", async () => {
    const gRes = await admin.json("/api/travel/umrah/groups", {
      method: "POST",
      body: JSON.stringify({
        groupName: `Ramadan Premium ${RUN_TAG}`,
        travelMonth: "2026-12",
        packageName: "14-Day Makkah Madinah VIP",
        packagePrice: 145000,
        paxLimit: 1,
        leaderName: "Moulana Hasan",
      }),
    });
    assert(gRes.status === 201, `Umrah group create failed: ${gRes.status}`);
    umrahGroup = gRes.body.data;

    // Assign 1st passenger -> succeeds & creates auto-invoice
    const m1 = await admin.json(`/api/travel/umrah/groups/${umrahGroup._id}/members`, {
      method: "POST",
      body: JSON.stringify({
        passengerId: adultPax._id,
        packageSubOption: "Double Bed VIP",
        agreedPrice: 150000,
      }),
    });
    assert(m1.status === 201 && m1.body.data.invoice?.invoiceNo, `Assign pax 1 failed: ${JSON.stringify(m1.body)}`);
    umrahMember = m1.body.data;

    // Duplicate assignment rejected 409
    const dup = await admin.json(`/api/travel/umrah/groups/${umrahGroup._id}/members`, {
      method: "POST",
      body: JSON.stringify({ passengerId: adultPax._id }),
    });
    assert(dup.status === 409 && dup.body.error === "duplicate_group_member", `Expected 409 duplicate_group_member`);

    // 2nd passenger blocked by paxLimit=1 with 400 group_capacity_exceeded
    const full = await admin.json(`/api/travel/umrah/groups/${umrahGroup._id}/members`, {
      method: "POST",
      body: JSON.stringify({ passengerId: directPax._id }),
    });
    assert(full.status === 400 && full.body.error === "group_capacity_exceeded", `Expected 400 group_capacity_exceeded`);

    const gDetail = await admin.json(`/api/travel/umrah/groups/${umrahGroup._id}`);
    assert(gDetail.status === 200 && gDetail.body.data.members.length === 1, "Umrah detail mismatch");
    assert(gDetail.body.data.summary.totalBilling === 150000, "Umrah summary billing mismatch");
  });

  // 9. Hajj Season, Registration, Installment Schedule & Partial Payment
  let hajjSeason;
  let hajjReg;
  let bankAccountId;
  await test("9. Hajj season, installment schedule creation & partial installment payment reconciliation", async () => {
    const accRes = await admin.json("/api/travel/payment-accounts");
    if (accRes.status === 200 && accRes.body.banks?.length > 0) {
      bankAccountId = accRes.body.banks[0].id;
    } else {
      const createdBank = await admin.json("/api/travel/bank-accounts", {
        method: "POST",
        body: JSON.stringify({
          name: "Islami Bank Bangladesh",
          nickname: `Main ${RUN_TAG}`,
          accountNo: "205011223344",
          openingBalance: 100000,
          openingBalanceDate: "2026-01-01",
        }),
      });
      assert(createdBank.status === 201 && createdBank.body.data?.id, `Bank account create failed: ${JSON.stringify(createdBank.body)}`);
      bankAccountId = createdBank.body.data.id;
    }

    const sRes = await admin.json("/api/travel/hajj/seasons", {
      method: "POST",
      body: JSON.stringify({
        seasonYear: 2027,
        title: `Hajj Season 2027 ${RUN_TAG}`,
        packageName: "Economy Aziziyah",
        defaultPrice: 540000,
        defaultInstallments: 3,
      }),
    });
    assert(sRes.status === 201, `Hajj season create failed: ${sRes.status}`);
    hajjSeason = sRes.body.data;

    const regRes = await admin.json("/api/travel/hajj/registrations", {
      method: "POST",
      body: JSON.stringify({
        seasonId: hajjSeason._id,
        passengerId: walkInPax._id,
        totalPackagePrice: 540000,
        installments: [
          { title: "Booking Deposit", dueDate: "2026-12-15", amountDue: 180000 },
          { title: "Second Installment", dueDate: "2027-02-01", amountDue: 180000 },
          { title: "Final Balance", dueDate: "2027-04-01", amountDue: 180000 },
        ],
      }),
    });
    assert(regRes.status === 201 && regRes.body.data?.invoiceId, `Hajj reg failed: ${JSON.stringify(regRes.body)}`);
    hajjReg = regRes.body.data;

    // Pay partial amount 100,000 BDT on Installment 1
    const payRes = await admin.json(`/api/travel/hajj/registrations/${hajjReg._id}/pay`, {
      method: "POST",
      body: JSON.stringify({
        amount: 100000,
        method: "bank",
        bankAccountId,
        bankName: "Islami Bank",
        transactionRef: `IBBL-${RUN_TAG}`,
        idempotencyKey: `hajj-pay-${RUN_TAG}`,
      }),
    });
    assert(payRes.status === 201, `Hajj partial pay failed: ${payRes.status}`);
    const updated = payRes.body.data.registration;
    assert(updated.paidAmount === 100000, `Expected paidAmount 100000, got ${updated.paidAmount}`);
    assert(updated.remainingAmount === 440000, `Expected remaining 440000, got ${updated.remainingAmount}`);
    assert(updated.installments[0].status === "partial" && updated.installments[0].amountPaid === 100000, "Installment 1 partial mismatch");
  });

  // 10. Dynamic Invoices: Air Ticket (PNR + overdue), Umrah (`country` stripped), Visa, Hotel + Payment + PDF A4 + Idempotency
  let ticketInvoice;
  let umrahDirectInvoice;
  await test("10. Smart Dynamic Invoices (Air Ticket overdue, Umrah strips country, Visa, Hotel), payment & A4 PDF", async () => {
    const pTicket = purposes.find((p) => p.code === "air_ticket");
    const pUmrah = purposes.find((p) => p.code === "umrah");
    const pVisa = purposes.find((p) => p.code === "visa");
    const pHotel = purposes.find((p) => p.code === "hotel");

    // 10a. Air Ticket invoice with past dueDate -> isOverdue: true, with initial payment & linked vendor cost
    const pastDate = new Date("2025-01-10").toISOString().slice(0, 10);
    const inv1 = await admin.json("/api/travel/invoices", {
      method: "POST",
      body: JSON.stringify({
        purposeId: pTicket._id,
        passengerId: adultPax._id,
        subtotal: 65000,
        discount: 2000,
        tax: 0,
        dueDate: pastDate,
        serviceDetails: {
          airline: "Biman Bangladesh",
          pnr: `PNR${RUN_TAG}`,
          ticketNo: `997-${RUN_TAG}`,
          sector: "DAC-JED-DAC",
          country: "Saudi Arabia",
        },
        initialPayment: { amount: 23000, method: "cash", note: "Initial ticket advance" },
        vendorCostEntry: {
          vendorId: customVendor._id,
          totalCost: 52000,
          description: `Airline fare PNR${RUN_TAG}`,
        },
        idempotencyKey: `inv-ticket-${RUN_TAG}`,
      }),
    });
    assert(inv1.status === 201, `Ticket invoice create failed: ${JSON.stringify(inv1.body)}`);
    ticketInvoice = inv1.body.data;
    assert(ticketInvoice.totalAmount === 63000, `Expected total 63000, got ${ticketInvoice.totalAmount}`);
    assert(ticketInvoice.outstandingAmount === 40000, `Expected due 40000, got ${ticketInvoice.outstandingAmount}`);
    assert(ticketInvoice.paymentStatus === "partial", `Expected partial status`);

    // 10b. Verify isOverdue via GET /api/travel/invoices
    const invList = await admin.json(`/api/travel/invoices?q=PNR${RUN_TAG}`);
    assert(invList.status === 200 && invList.body.data[0]?.isOverdue === true, "Expected overdue flag true");

    // 10c. Umrah invoice MUST strip country / visaCountry even if submitted in API payload
    const invUmr = await admin.json("/api/travel/invoices", {
      method: "POST",
      body: JSON.stringify({
        purposeId: pUmrah._id,
        passengerId: directPax._id,
        subtotal: 120000,
        serviceDetails: {
          packageName: "Standard Umrah",
          country: "Saudi Arabia",
          visaCountry: "KSA",
        },
        idempotencyKey: `inv-umr-${RUN_TAG}`,
      }),
    });
    assert(invUmr.status === 201, "Umrah invoice failed");
    umrahDirectInvoice = invUmr.body.data;
    assert(
      !("country" in (umrahDirectInvoice.serviceDetails || {})) &&
        !("visaCountry" in (umrahDirectInvoice.serviceDetails || {})),
      "Umrah invoice MUST strip country and visaCountry from serviceDetails",
    );

    // 10d. Visa & Hotel dynamic invoices
    const invVisa = await admin.json("/api/travel/invoices", {
      method: "POST",
      body: JSON.stringify({
        purposeId: pVisa._id,
        passengerId: directPax._id,
        subtotal: 25000,
        serviceDetails: { country: "UAE", visaType: "Tourist 30 Days", durationDays: 30 },
        idempotencyKey: `inv-visa-${RUN_TAG}`,
      }),
    });
    const invHotel = await admin.json("/api/travel/invoices", {
      method: "POST",
      body: JSON.stringify({
        purposeId: pHotel._id,
        passengerId: directPax._id,
        subtotal: 32000,
        serviceDetails: { hotelName: "Swissotel Makkah", city: "Makkah", nights: 5 },
        idempotencyKey: `inv-hotel-${RUN_TAG}`,
      }),
    });
    assert(invVisa.status === 201 && invHotel.status === 201, "Visa/Hotel invoice creation failed");

    // 10e. Payment recording with idempotency protection
    const pKey = `pay-dup-${RUN_TAG}`;
    const pFirst = await admin.json(`/api/travel/invoices/${ticketInvoice._id}`, {
      method: "POST",
      body: JSON.stringify({ amount: 15000, method: "bank", bankAccountId, bankName: "DBBL", idempotencyKey: pKey }),
    });
    const pSecond = await admin.json(`/api/travel/invoices/${ticketInvoice._id}`, {
      method: "POST",
      body: JSON.stringify({ amount: 15000, method: "bank", bankAccountId, bankName: "DBBL", idempotencyKey: pKey }),
    });
    assert(pFirst.status === 201 && pSecond.status === 200 && pSecond.body.data.deduplicated === true, "Invoice payment idempotency failed");

    // 10f. A4 PDF Export returns valid %PDF binary
    const pdfRes = await admin.req(`/api/travel/invoices/${ticketInvoice._id}/pdf`);
    assert(pdfRes.status === 200, `PDF export failed: ${pdfRes.status}`);
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert(pdfBuf.slice(0, 4).toString() === "%PDF", "Response is not a valid PDF header");
  });

  // 11. Agent Ledger Math Check (`Opening + Total Bill - Collected = Outstanding`)
  await test("11. Agent ledger statement reconciles Opening + Debits - Credits = Outstanding", async () => {
    const stRes = await admin.json(`/api/travel/agents/${localAgent._id}`);
    assert(stRes.status === 200, "Agent statement GET failed");
    const s = stRes.body.data.summary;
    // Opening 10,000 + Umrah 150,000 + Ticket 63,000 = 223,000 Billing; Collected = 23,000 + 15,000 = 38,000; Outstanding = 185,000
    assert(s.totalBilling === 223000, `Expected agent totalBilling 223000, got ${s.totalBilling}`);
    assert(s.totalCollected === 38000, `Expected agent totalCollected 38000, got ${s.totalCollected}`);
    assert(s.outstandingBalance === 185000, `Expected agent outstandingBalance 185000, got ${s.outstandingBalance}`);
  });

  // 12. Vendor Bills, Partial Payment, Duplicate Payment Idempotency, Expenses, Refunds & Accrual/Cash P&L
  await test("12. Vendor payment idempotency, expense, refund & Accrual/Cash P&L reconciliation", async () => {
    // 12a. Check auto-created vendor bill on customVendor from ticketInvoice (52,000) + create Office Self bill (12,000)
    const vbSelf = await admin.json("/api/travel/vendor-bills", {
      method: "POST",
      body: JSON.stringify({
        vendorId: officeVendor._id,
        passengerId: directPax._id,
        serviceType: "processing",
        description: `Office internal processing ${RUN_TAG}`,
        totalCost: 12000,
      }),
    });
    assert(vbSelf.status === 201, "Vendor bill create failed");

    const billsRes = await admin.json(`/api/travel/vendor-bills?vendorId=${customVendor._id}`);
    assert(billsRes.status === 200 && billsRes.body.data.length >= 1, "Vendor bills fetch failed");
    const airlineBill = billsRes.body.data[0];

    // Pay 20,000 partially with idempotency key
    const vpKey = `vp-dup-${RUN_TAG}`;
    const vp1 = await admin.json("/api/travel/vendor-payments", {
      method: "POST",
      body: JSON.stringify({
        vendorBillId: airlineBill._id,
        amount: 20000,
        method: "bank",
        bankAccountId,
        bankName: "City Bank",
        idempotencyKey: vpKey,
      }),
    });
    const vp2 = await admin.json("/api/travel/vendor-payments", {
      method: "POST",
      body: JSON.stringify({
        vendorBillId: airlineBill._id,
        amount: 20000,
        method: "bank",
        bankAccountId,
        bankName: "City Bank",
        idempotencyKey: vpKey,
      }),
    });
    assert(vp1.status === 201 && vp2.status === 200 && vp2.body.deduplicated === true, "Vendor payment idempotency failed");

    const vDetail = await admin.json(`/api/travel/vendors/${customVendor._id}`);
    assert(
      vDetail.status === 200 &&
        vDetail.body.data.summary.totalPaid === 20000 &&
        vDetail.body.data.summary.outstandingBalance === 32000,
      `Expected vendor paid=20000 due=32000, got ${JSON.stringify(vDetail.body.data?.summary)}`,
    );

    // 12b. Record Expense & Customer Refund
    const expRes = await admin.json("/api/travel/expenses", {
      method: "POST",
      body: JSON.stringify({
        category: "Office & Admin",
        title: `Dhaka Office Utility ${RUN_TAG}`,
        amount: 4500,
        method: "cash",
        idempotencyKey: `exp-${RUN_TAG}`,
      }),
    });
    assert(expRes.status === 201, "Expense create failed");

    const rfdRes = await admin.json("/api/travel/refunds", {
      method: "POST",
      body: JSON.stringify({
        refundType: "customer_refund",
        invoiceId: umrahDirectInvoice._id,
        amount: 5000,
        method: "cash",
        reason: "Room downgrade refund",
        idempotencyKey: `rfd-${RUN_TAG}`,
      }),
    });
    assert(rfdRes.status === 201, "Refund create failed");

    // 12c. Finance P&L Summary (Daily + Monthly) checks accrual vs cash formulas
    for (const m of ["daily", "monthly"]) {
      const fRes = await admin.json(`/api/travel/finance/summary?mode=${m}`);
      assert(fRes.status === 200, `Finance summary (${m}) failed`);
      const { accrual, cashFlow } = fRes.body.data;
      assert(
        Math.abs(accrual.recognizedRevenue - (accrual.invoicedSales - accrual.customerRefunds)) < 0.01,
        "Accrual recognizedRevenue formula mismatch",
      );
      assert(
        Math.abs(accrual.netVendorCost - (accrual.vendorCostIncurred - accrual.vendorRefunds)) < 0.01,
        "Accrual netVendorCost formula mismatch",
      );
      assert(
        Math.abs(accrual.grossProfit - (accrual.recognizedRevenue - accrual.netVendorCost)) < 0.01,
        "Accrual grossProfit formula mismatch",
      );
      assert(
        Math.abs(accrual.netProfitLoss - (accrual.grossProfit - accrual.operatingExpenses)) < 0.01,
        "Accrual netProfitLoss formula mismatch",
      );
      assert(
        Math.abs(
          cashFlow.netCashFlow -
            (cashFlow.cashCollections +
              cashFlow.vendorRefunds -
              cashFlow.vendorPayments -
              cashFlow.operatingExpenses -
              cashFlow.customerRefunds),
        ) < 0.01,
        "Cash flow formula mismatch",
      );
    }
  });

  // 13. ZKTeco isolated adapter check
  await test("13. ZKTeco adapter responds cleanly and marks hardware sync pending verification", async () => {
    const zGet = await admin.json("/api/travel/zkteco");
    assert(
      zGet.status === 200 && zGet.body.data.hardwareSyncState === "pending_hardware_verification",
      `Unexpected ZKTeco status: ${JSON.stringify(zGet.body)}`,
    );
  });

  // 14. RBAC role boundary checks using seeded viewer & cashier accounts
  await test("14. RBAC enforces role permissions (viewer & cashier blocked from restricted Travel mutations)", async () => {
    const viewer = await login("viewer@sigmaelevator.bd", "Shukran@Demo2027!");
    const vRead = await viewer.json("/api/travel/passengers");
    const vWritePax = await viewer.json("/api/travel/passengers", {
      method: "POST",
      body: JSON.stringify({
        fullName: "Blocked Viewer Write",
        passportNumber: "BLK1",
        dateOfBirth: "1990-01-01",
        mobile: "01700",
        passportExpiryDate: "2030-01-01",
      }),
    });
    const vWriteExp = await viewer.json("/api/travel/expenses", {
      method: "POST",
      body: JSON.stringify({ title: "Blocked", amount: 100 }),
    });
    assert(vRead.status === 200, `Viewer should read passengers, got ${vRead.status}`);
    assert(vWritePax.status === 403, `Viewer MUST get 403 on create passenger, got ${vWritePax.status}`);
    assert(vWriteExp.status === 403, `Viewer MUST get 403 on create expense, got ${vWriteExp.status}`);

    const cashier = await login("cashier@sigmaelevator.bd", "Shukran@Demo2027!");
    const cReadInv = await cashier.json("/api/travel/invoices");
    const cWritePurpose = await cashier.json("/api/travel/purposes", {
      method: "POST",
      body: JSON.stringify({ name: "Blocked Cashier Purpose" }),
    });
    const cFinance = await cashier.json("/api/travel/finance/summary");
    assert(cReadInv.status === 200, `Cashier should read invoices, got ${cReadInv.status}`);
    assert(cWritePurpose.status === 403, `Cashier MUST get 403 on create purpose, got ${cWritePurpose.status}`);
    assert(cFinance.status === 403, `Cashier MUST get 403 on finance P&L summary, got ${cFinance.status}`);
  });

  console.log(`\nALL ${passed.length} TRAVEL ERP E2E CHECKS PASSED!`);
}

main().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err);
  process.exit(1);
});
