import dns from "node:dns";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { ensureDemoAdminUser } from "@/lib/demo-admin";
import {
  EMPTY_COMPONENTS,
  computePayrollTotals,
  periodBounds,
  periodLabelFromKey,
} from "@/lib/payroll";
import { clearDemoAirTicketsData, seedAirTicketsDemoData } from "@/lib/travel/air-ticket-demo";
import { ensureDefaultAccountingMapping } from "@/lib/travel/accounting-setup";
import { ensureTravelDefaults } from "@/lib/travel/defaults";
import {
  applyPaymentToHajjInstallments,
  sanitizeServiceDetails,
} from "@/lib/travel/invoice-service";
import { calcBillStatus, calcInvoiceAmounts, resolveAgeCategory, roundMoney } from "@/lib/travel/money";
import { ensureOfficialPackages, OFFICIAL_SHUKRAN_PACKAGES } from "@/lib/travel/packages";
import {
  Account,
  Attendance,
  Business,
  Category,
  Contact,
  CrmFollowUp,
  EmployeeLeave,
  Expense,
  ExpenseCategory,
  Lead,
  LedgerAccount,
  Location,
  Payslip,
  Product,
  Purchase,
  Role,
  Sale,
  Unit,
  User,
} from "@/models";
import {
  AgentLedgerEntry,
  HajjRegistration,
  HajjSeason,
  Passenger,
  PassengerTask,
  TravelAgent,
  TravelAuditLog,
  TravelCounter,
  TravelExpense,
  TravelInvoice,
  TravelPackage,
  TravelPayment,
  TravelVendor,
  UmrahGroup,
  UmrahGroupMember,
  VendorBill,
  VendorPayment,
  WorkPurpose,
} from "@/models/travel";

dns.setDefaultResultOrder("ipv4first");

export const DEMO_SEED_TAG = "shukran-demo-v2";
export const DEMO_EMAIL_DOMAIN = "@demo.shukran.local";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function assertIsolatedDemoEnvironment(explicitConfirm = false) {
  const uri = (process.env.MONGODB_URI || "memory").trim();
  const useMemory =
    !process.env.VERCEL &&
    (!uri || uri === "memory" || process.env.USE_MEMORY_MONGO === "1");
  if (useMemory) return { mode: "memory", safe: true };

  const demoModeEnv = process.env.SHUKRAN_DEMO_MODE === "1";
  const localHost = /localhost|127\.0\.0\.1/i.test(uri);
  const demoDbName = /demo|test|staging|shukran_demo|sigma_elevator_erp/i.test(uri);

  if ((demoModeEnv && demoDbName) || (localHost && (demoModeEnv || explicitConfirm))) {
    return { mode: "isolated_db", safe: true };
  }

  throw new Error(
    "unsafe_environment_blocked: Demo seeder refused to run outside an isolated demo/memory environment. Set MONGODB_URI=memory or SHUKRAN_DEMO_MODE=1 with a demo database name.",
  );
}

const MALE_FIRST = [
  "Md. Abdul", "Md. Rafiqul", "Tariqul", "Kamrul", "Mahmudul", "Shafiqul", "Mizanur", "Habibur",
  "Zakir", "Anwar", "Fazlul", "Nazrul", "Nurul", "Delwar", "Sohail", "Imran", "Farhan", "Ashraful",
  "Shahadat", "Jahangir", "Mostafizur", "Enamul", "Saiful", "Rashidul", "Masud", "Golam", "Abul",
];
const FEMALE_FIRST = [
  "Fatema", "Ayesha", "Khadija", "Amena", "Rokeya", "Salma", "Nasrin", "Taslima", "Farida",
  "Hasina", "Jannatul", "Sumaiya", "Nusrat", "Sadia", "Rahima", "Monira", "Halima", "Sabina",
];
const LAST_NAMES = [
  "Islam", "Rahman", "Hossain", "Ahmed", "Hasan", "Uddin", "Karim", "Mia", "Sarkar", "Chowdhury",
  "Bhuiyan", "Talukder", "Akter", "Begum", "Khatun", "Sultana", "Siddiqui", "Patwary", "Khan", "Molla",
];
const BD_DISTRICTS = [
  "Dhaka", "Chattogram", "Sylhet", "Cumilla", "Rajshahi", "Khulna", "Mymensingh", "Barishal", "Rangpur", "Bogura",
];

function syntheticSvgAvatar(initials: string, bg: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" rx="16" fill="${bg}"/><text x="48" y="56" font-family="Arial,sans-serif" font-size="30" font-weight="bold" fill="#fff" text-anchor="middle">${initials}</text></svg>`;
  return `data:image/png;base64,${Buffer.from(
    // minimal valid 1x1 PNG fallback for MIME compatibility in download routes
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ).toString("base64")}`;
  void svg;
}

function daysShift(base: Date, deltaDays: number) {
  const d = new Date(base);
  d.setDate(d.getDate() + deltaDays);
  return d;
}

function ymd(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export async function resetShukranDemoData() {
  assertIsolatedDemoEnvironment(true);
  await connectDB();

  const tagFilter = { demoSeedTag: DEMO_SEED_TAG };

  const [
    paxRes,
    agRes,
    vndRes,
    grpRes,
    hajjSeasonRes,
    invRes,
    payRes,
    billRes,
    vpRes,
    expRes,
    purRes,
    saleRes,
    crmRes,
    empRes,
  ] = await Promise.all([
    Passenger.deleteMany({ $or: [tagFilter, { paxCode: /^PAX-D-/ }] }),
    TravelAgent.deleteMany({ $or: [tagFilter, { agentCode: /^AGT-D-/ }] }),
    TravelVendor.deleteMany({ $and: [{ isSystem: false }, { $or: [tagFilter, { vendorCode: /^VND-D-/ }] }] }),
    UmrahGroup.deleteMany({ $or: [tagFilter, { groupCode: /^UMR-202[67]-/ }] }),
    HajjSeason.deleteMany({ $or: [tagFilter, { seasonCode: /^HAJ-D-/ }] }),
    TravelInvoice.deleteMany({ $or: [tagFilter, { invoiceNo: /^SHU-D-/ }] }),
    TravelPayment.deleteMany({ idempotencyKey: /^shukran-demo-v2:/ }),
    VendorBill.deleteMany({ billNo: /^SHU-VB-D/ }),
    VendorPayment.deleteMany({ idempotencyKey: /^shukran-demo-v2:/ }),
    TravelExpense.deleteMany({ idempotencyKey: /^shukran-demo-v2:/ }),
    Purchase.deleteMany({ referenceNo: /^SHU-PO-D/ }),
    Sale.deleteMany({ invoiceNo: /^SHU-KIT-D/ }),
    Lead.deleteMany({ email: new RegExp(`${DEMO_EMAIL_DOMAIN}$`) }),
    Contact.deleteMany({ email: new RegExp(`${DEMO_EMAIL_DOMAIN}$`) }),
  ]);

  // Clean orphaned demo-linked helper documents
  await Promise.all([
    PassengerTask.deleteMany({ notes: /\[DEMO\]/ }),
    UmrahGroupMember.deleteMany({ notes: /\[DEMO\]/ }),
    HajjRegistration.deleteMany({ notes: /\[DEMO\]/ }),
    AgentLedgerEntry.deleteMany({ idempotencyKey: /^shukran-demo-v2:/ }),
    Expense.deleteMany({ note: /\[SHUKRAN-DEMO\]/ }),
    CrmFollowUp.deleteMany({ notes: /\[SHUKRAN-DEMO\]/ }),
    Attendance.deleteMany({ note: /\[SHUKRAN-DEMO\]/ }),
    EmployeeLeave.deleteMany({ reason: /\[SHUKRAN-DEMO\]/ }),
    Payslip.deleteMany({ slipNo: /^SHU-PAYSLIP-D/ }),
    TravelPackage.deleteMany(tagFilter),
    clearDemoAirTicketsData(),
  ]);

  return {
    removed: {
      passengers: paxRes.deletedCount,
      agents: agRes.deletedCount,
      vendors: vndRes.deletedCount,
      umrahGroups: grpRes.deletedCount,
      hajjSeasons: hajjSeasonRes.deletedCount,
      invoices: invRes.deletedCount,
      payments: payRes.deletedCount,
      vendorBills: billRes.deletedCount,
      vendorPayments: vpRes.deletedCount,
      expenses: expRes.deletedCount,
      purchases: purRes.deletedCount,
      sales: saleRes.deletedCount,
      leads: crmRes.deletedCount,
      contacts: empRes.deletedCount,
    },
  };
}

export type DemoSeedOptions = {
  dryRun?: boolean;
  reset?: boolean;
  autoIfEmpty?: boolean;
  confirmIsolatedDemo?: boolean;
};

export async function runShukranDemoSeed(opts: DemoSeedOptions = {}) {
  let env: { mode: string; safe: boolean };
  try {
    env = assertIsolatedDemoEnvironment(Boolean(opts.confirmIsolatedDemo));
    await connectDB();
  } catch (err) {
    if (process.env.SHUKRAN_DEMO_MODE === "1" && opts.confirmIsolatedDemo) {
      await connectDB();
      const [nonDemoUsers, pCount, invCount] = await Promise.all([
        User.countDocuments({ email: { $ne: "sukranhajj@gmail.com" } }),
        Passenger.countDocuments(),
        TravelInvoice.countDocuments(),
      ]);
      if (nonDemoUsers === 0 && pCount === 0 && invCount === 0) {
        env = { mode: "empty_db_bootstrap", safe: true };
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  const existingDemoPax = await Passenger.countDocuments({ demoSeedTag: DEMO_SEED_TAG, isDeleted: false });
  if (opts.autoIfEmpty && existingDemoPax >= 200) {
    return { skipped: true, reason: "already_seeded", existingPassengers: existingDemoPax, env };
  }

  if (opts.dryRun) {
    return {
      dryRun: true,
      env,
      plannedCounts: {
        packages: OFFICIAL_SHUKRAN_PACKAGES.length,
        workPurposes: 12,
        agents: 20,
        vendors: 25,
        passengers: 250,
        umrahGroups: 12,
        hajjSeasons: 2,
        hajjRegistrations: 60,
        invoices: 350,
        customerPayments: 500,
        vendorBills: 300,
        vendorPayments: 200,
        airTickets: 14,
        purchases: 100,
        expenses: 100,
        crmLeads: 150,
        employees: 20,
        payrollPeriods: 3,
      },
    };
  }

  if ((opts.reset && env.mode !== "empty_db_bootstrap") || existingDemoPax > 0) {
    await resetShukranDemoData();
  }

  // Ensure baseline Business / Location / Accounts / Roles / Users exist cleanly
  let business = await Business.findOne();
  if (!business) {
    business = await Business.create({
      name: "Shukran Air International",
      nameBn: "শুকরান হজ্জ ওমরাহ",
      phone: "01798880111",
      email: "info@shukranhajjumrah.com",
      address: "Dhaka HQ, Bangladesh",
      addressBn: "ঢাকা প্রধান কার্যালয়, বাংলাদেশ",
      currency: "BDT",
      timezone: "Asia/Dhaka",
      invoicePrefix: "SHU",
      invoiceCounter: 100,
    });
  }

  let hq = await Location.findOne({ isActive: true });
  if (!hq) {
    hq = await Location.create({
      name: "Dhaka Head Office",
      nameBn: "ঢাকা প্রধান কার্যালয়",
      code: "DHK-HQ",
      address: "Purana Paltan, Dhaka",
      mobile: "01798880111",
      isActive: true,
    });
  }

  // Ensure Accounts & Roles
  if ((await Account.countDocuments()) === 0) {
    const seededAccs = await Account.insertMany([
      {
        name: "Cash in Hand",
        nickname: "System Cash",
        type: "cash",
        accountNo: "CASH-IN-HAND",
        openingBalance: 650000,
        openingBalanceDate: new Date(),
        balance: 650000,
        isActive: true,
        isSystem: true,
        businessKey: "shukran",
      },
      {
        name: "Islami Bank Bangladesh PLC",
        nickname: "Main IBBL",
        type: "bank",
        accountNo: "IBBL-2050-001",
        openingBalance: 2450000,
        openingBalanceDate: new Date(),
        balance: 2450000,
        isActive: true,
        isSystem: false,
        businessKey: "shukran",
      },
      {
        name: "Dutch-Bangla Bank PLC",
        nickname: "DBBL Operations",
        type: "bank",
        accountNo: "DBBL-1104-002",
        openingBalance: 1120000,
        openingBalanceDate: new Date(),
        balance: 1120000,
        isActive: true,
        isSystem: false,
        businessKey: "shukran",
      },
    ]);
    const { AccountLedgerEntry } = await import("@/models");
    await AccountLedgerEntry.insertMany(
      seededAccs.map((a) => ({
        accountId: a._id,
        accountName: a.name,
        direction: "in",
        amount: a.openingBalance,
        balanceAfter: a.openingBalance,
        sourceType: "opening_balance",
        sourceId: a._id,
        sourceNo: "OPENING",
        transactionRef: "OPENING",
        referenceType: "opening",
        referenceId: a._id,
        referenceNo: "OPENING",
        note: "Opening balance",
        entryDate: a.openingBalanceDate || new Date(),
        idempotencyKey: `opening:${String(a._id)}`,
        actorName: "System Seeder",
      })),
    );
  }
  if ((await LedgerAccount.countDocuments()) === 0) {
    await LedgerAccount.insertMany([
      { code: "1001", name: "Cash in Hand", type: "asset", openingBalance: 500000, balance: 650000, isActive: true },
      { code: "1002", name: "Bank Accounts", type: "asset", openingBalance: 1800000, balance: 3570000, isActive: true },
      { code: "4001", name: "Hajj & Umrah Revenue", type: "income", openingBalance: 0, balance: 0, isActive: true },
      { code: "5001", name: "Direct Airline & Makkah Costs", type: "expense", openingBalance: 0, balance: 0, isActive: true },
    ]);
  }
  if ((await Role.countDocuments()) === 0) {
    await Role.insertMany([
      { name: "admin", permissions: ["read", "write", "delete", "manage_users", "manage_settings", "seed", "reports"] },
      { name: "manager", permissions: ["read", "write", "delete", "reports", "manage_settings"] },
      { name: "accountant", permissions: ["read", "write", "reports"] },
      { name: "cashier", permissions: ["read", "write", "reports"] },
      { name: "viewer", permissions: ["read", "reports"] },
    ]);
  }

  const adminUser = await ensureDemoAdminUser(hq._id, { resetPassword: true });
  const roleSeeds = [
    { name: "Manager Tariq", email: "manager@sigmaelevator.bd", role: "manager", phone: "01730000001", locale: "bn" },
    { name: "Cashier Nafisa", email: "cashier@sigmaelevator.bd", role: "cashier", phone: "01730000002", locale: "bn" },
    { name: "Accountant Rafiq", email: "accounts@sigmaelevator.bd", role: "accountant", phone: "01730000003", locale: "en" },
    { name: "Auditor Samira", email: "viewer@sigmaelevator.bd", role: "viewer", phone: "01730000004", locale: "bn" },
  ];
  for (const r of roleSeeds) {
    await User.findOneAndUpdate(
      { email: r.email },
      {
        $set: {
          passwordHash: adminUser.passwordHash,
          isActive: true,
          locationIds: [hq._id],
        },
        $setOnInsert: {
          ...r,
        },
      },
      { upsert: true },
    );
  }

  await ensureTravelDefaults();
  await ensureOfficialPackages();
  await ensureDefaultAccountingMapping({
    actorId: String(adminUser._id),
    actorName: adminUser.name,
    forceEnable: true,
  });

  const rng = mulberry32(20261205);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rng() * arr.length)]!;
  const randInt = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;
  const now = new Date("2026-12-05T10:00:00.000Z");

  const purposes = await WorkPurpose.find({ isActive: true }).sort({ sortOrder: 1 }).lean();
  const purposeByCode = new Map(purposes.map((p) => [String(p.code), p]));

  // ── 1. 20 AGENTS (Domestic + Foreign) ────────────────────────────────────
  const agentSpecs = [
    ["Dhaka Gulshan Hajj Associates", "local", "Bangladesh", "Dhaka"],
    ["Paltan Baitullah Travels", "local", "Bangladesh", "Dhaka"],
    ["Uttara Safa Marwa Overseas", "local", "Bangladesh", "Dhaka"],
    ["Mirpur Al-Harmain Agency", "local", "Bangladesh", "Dhaka"],
    ["Chattogram Agrabad Umrah Desk", "local", "Bangladesh", "Chattogram"],
    ["Coxs Bazar Medina Pilgrims", "local", "Bangladesh", "Chattogram"],
    ["Sylhet Shahjalal Hajj Syndicate", "local", "Bangladesh", "Sylhet"],
    ["Zindabazar Makkah Wing", "local", "Bangladesh", "Sylhet"],
    ["Cumilla Kandirpar Travel House", "local", "Bangladesh", "Cumilla"],
    ["Feni Zamzam Associates", "local", "Bangladesh", "Cumilla"],
    ["Rajshahi Padma Pilgrimage Hub", "local", "Bangladesh", "Rajshahi"],
    ["Bogura Barakah Air & Hajj", "local", "Bangladesh", "Bogura"],
    ["Khulna Sundarban Travels", "local", "Bangladesh", "Khulna"],
    ["Mymensingh Brahmaputra Tours", "local", "Bangladesh", "Mymensingh"],
    ["Barishal Kirtankhola Hajj Link", "local", "Bangladesh", "Barishal"],
    ["Rangpur Karatoa Travels", "local", "Bangladesh", "Rangpur"],
    ["Al-Riyadh Nusuk Ground Partner", "foreign", "Saudi Arabia", "Riyadh"],
    ["Jeddah Haramain Reception Co", "foreign", "Saudi Arabia", "Jeddah"],
    ["Makkah Zamzam Coordinator", "foreign", "Saudi Arabia", "Makkah"],
    ["Dubai Crescent Travel Group", "foreign", "UAE", "Dubai"],
  ] as const;

  const agentDocs = await TravelAgent.insertMany(
    agentSpecs.map(([name, agentType, country, city], i) => ({
      agentCode: `AGT-D-${String(i + 1).padStart(3, "0")}`,
      name,
      agentType,
      country,
      address: `${city}, ${country}`,
      phone: agentType === "local" ? `+8801900${String(100001 + i)}` : `+9665900${String(10001 + i)}`,
      whatsapp: agentType === "local" ? `+8801900${String(100001 + i)}` : `+9665900${String(10001 + i)}`,
      email: `agent${i + 1}${DEMO_EMAIL_DOMAIN}`,
      contactPerson: `${pick(MALE_FIRST)} ${pick(LAST_NAMES)}`,
      status: i === 15 ? "inactive" : "active",
      openingBalance: i < 5 ? (i + 1) * 25000 : 0,
      notes: `[DEMO] Regional partner agency (${city})`,
      isDemoData: true,
      demoSeedTag: DEMO_SEED_TAG,
      createdBy: adminUser._id,
    })),
  );

  // ── 2. 25 VENDORS (Preserve singletons Office Self & Manpower Self -> add 23) ─
  const vendorSpecs = [
    ["Saudi Airlines (Saudia) — Ref", "airlines", "Saudi Arabia"],
    ["Biman Bangladesh Airlines — Ref", "airlines", "Bangladesh"],
    ["US-Bangla Airlines — Ref", "airlines", "Bangladesh"],
    ["Air Arabia Charter Desk (Demo)", "airlines", "UAE"],
    ["Al-Haramain Makkah Towers (Demo)", "hotel", "Saudi Arabia"],
    ["Swiss-Partner Makkah Suites (Demo)", "hotel", "Saudi Arabia"],
    ["Anwar Al-Madinah Courtyard (Demo)", "hotel", "Saudi Arabia"],
    ["Markazia Madinah Residence (Demo)", "hotel", "Saudi Arabia"],
    ["SAPTCO Saudi Ground Coaches (Demo)", "transport", "Saudi Arabia"],
    ["Haramain High-Speed Shuttle Co (Demo)", "transport", "Saudi Arabia"],
    ["Jeddah Airport VIP Transfers (Demo)", "transport", "Saudi Arabia"],
    ["KSA Nusuk Visa Consular Desk (Demo)", "visa_processing", "Bangladesh"],
    ["Tasheer Embassy Visa Service (Demo)", "stamping", "Bangladesh"],
    ["Dhaka GAMCA Medical Center (Demo)", "medical", "Bangladesh"],
    ["Banani Diagnostic & Fit Desk (Demo)", "medical", "Bangladesh"],
    ["Mirpur Technical Training (TTC) (Demo)", "other", "Bangladesh"],
    ["Paltan Biometric Finger Hub (Demo)", "visa_processing", "Bangladesh"],
    ["BMET Emigration Clearance Desk (Demo)", "stamping", "Bangladesh"],
    ["Al-Badr Makkah Catering & Meals (Demo)", "other", "Saudi Arabia"],
    ["Madinah Ziyara Guided Tours (Demo)", "transport", "Saudi Arabia"],
    ["Mina & Arafat Tent Logistics (Demo)", "hotel", "Saudi Arabia"],
    ["Dhaka Pilgrim Travel Support (Demo)", "other", "Bangladesh"],
    ["Embassy Document Attestation Co (Demo)", "stamping", "Bangladesh"],
  ] as const;

  const customVendors = await TravelVendor.insertMany(
    vendorSpecs.map(([name, category, country], i) => ({
      vendorCode: `VND-D-${String(i + 1).padStart(3, "0")}`,
      name,
      category,
      isSystem: false,
      contactPerson: `${pick(MALE_FIRST)} ${pick(LAST_NAMES)}`,
      phone: `+8801800${String(200001 + i)}`,
      address: country === "Bangladesh" ? `${pick(BD_DISTRICTS)}, Bangladesh` : `${country}`,
      country,
      paymentTerms: i % 3 === 0 ? "Net 15 Days" : "Advance / Upon Ticket Issue",
      status: "active",
      notes: `[DEMO] Travel agency vendor (${category})`,
      isDemoData: true,
      demoSeedTag: DEMO_SEED_TAG,
      createdBy: adminUser._id,
    })),
  );
  const allVendors = await TravelVendor.find({ isDeleted: false }).lean();

  // ── 3. 250 PASSENGERS + 1,250 INDEPENDENT TASKS ──────────────────────────
  const samplePhotoUrl = syntheticSvgAvatar("SH", "#30251B");
  const samplePassUrl = syntheticSvgAvatar("PP", "#C99536");
  const passengersPayload = [];
  for (let i = 0; i < 250; i++) {
    const isFemale = i % 3 === 1;
    const gender = isFemale ? "female" : "male";
    const first = isFemale ? pick(FEMALE_FIRST) : pick(MALE_FIRST);
    const fullName = `${first} ${pick(LAST_NAMES)}`;

    // Diverse ages: ~14 infants (<2), ~28 children (2-11), ~160 standard adults, ~48 elderly (60+)
    let ageYears: number;
    if (i < 14) ageYears = 1;
    else if (i < 42) ageYears = randInt(3, 11);
    else if (i >= 202) ageYears = randInt(61, 78);
    else ageYears = randInt(22, 58);

    const dob = new Date(now);
    dob.setFullYear(dob.getFullYear() - ageYears);
    dob.setMonth(randInt(0, 11));
    dob.setDate(randInt(1, 28));
    const ageCategory = resolveAgeCategory(dob, { adultMinAge: 12, childMinAge: 2 });

    // Expiry variety: 22 expired, 36 expiring <6 months, rest valid
    let expiryDate: Date;
    if (i % 11 === 0) {
      expiryDate = daysShift(now, -randInt(15, 360));
    } else if (i % 7 === 0) {
      expiryDate = daysShift(now, randInt(20, 165));
    } else {
      expiryDate = daysShift(now, randInt(240, 2200));
    }
    const issueDate = new Date(expiryDate);
    issueDate.setFullYear(issueDate.getFullYear() - 5);

    const originalPassportStatus = i % 5 === 0 ? "pending" : i % 8 === 0 ? "returned" : "received";
    const clientType = i % 5 === 0 ? "walk_in" : i % 3 === 0 ? "direct" : "agent";
    const agent = clientType === "agent" ? agentDocs[i % agentDocs.length] : undefined;

    const attachSampleDoc = i < 40;
    passengersPayload.push({
      paxCode: `PAX-D-${String(i + 1).padStart(4, "0")}`,
      fullName,
      passportNumber: `DM${String(1000001 + i)}`,
      dateOfBirth: dob,
      ageCategory,
      gender,
      nationality: "Bangladeshi",
      mobile: `01900-${String(300000 + i).slice(0, 6)}`,
      address: `House ${randInt(10, 99)}, ${pick(BD_DISTRICTS)}`,
      passportIssueDate: issueDate,
      passportExpiryDate: expiryDate,
      originalPassportStatus,
      photoDataUrl: attachSampleDoc ? samplePhotoUrl : "",
      photoMime: attachSampleDoc ? "image/png" : "",
      photoName: attachSampleDoc ? `sample-photo-${i + 1}.png` : "",
      passportCopyDataUrl: attachSampleDoc ? samplePassUrl : "",
      passportCopyMime: attachSampleDoc ? "image/png" : "",
      passportCopyName: attachSampleDoc ? `SAMPLE-DEMO-PASSPORT-${i + 1}.png` : "",
      clientType,
      agentId: agent?._id,
      notes: "[DEMO] Synthetic travel agency passenger record",
      isDemoData: true,
      demoSeedTag: DEMO_SEED_TAG,
      createdBy: adminUser._id,
    });
  }
  const paxDocs = await Passenger.insertMany(passengersPayload);

  // Create 5 independent task statuses per passenger
  const taskPayloads = [];
  const taskTypes = ["medical", "ttc", "finger", "clearance", "ticket"] as const;
  const staffPool = ["Karim Ahmed", "Nadia Islam", "Faisal Kabir", "Tariq Mahmud", "Rashedul Haque"];
  for (let i = 0; i < paxDocs.length; i++) {
    const p = paxDocs[i]!;
    for (let tIdx = 0; tIdx < taskTypes.length; tIdx++) {
      const taskType = taskTypes[tIdx]!;
      const roll = (i * 7 + tIdx * 3) % 10;
      const status =
        roll < 4 ? "completed" : roll < 7 ? "in_progress" : roll === 9 ? "rejected" : "pending";
      taskPayloads.push({
        passengerId: p._id,
        taskType,
        status,
        assignedStaffName: status === "pending" ? "" : staffPool[(i + tIdx) % staffPool.length],
        processingDate: status === "pending" ? undefined : daysShift(now, -randInt(2, 45)),
        completionDate: status === "completed" ? daysShift(now, -randInt(1, 20)) : undefined,
        notes: `[DEMO] Independent ${taskType} workflow step`,
      });
    }
  }
  await PassengerTask.insertMany(taskPayloads);

  // ── 4. 12 UMRAH GROUPS & PASSENGER ASSIGNMENTS (110 AUTO-INVOICES) ──────
  const umrahSpecs = [
    { code: "UMR-2027-RAHMAT-01", name: "Rahmat Ramadan Umrah Batch 01", month: "2027-02", dep: "2027-02-06", ret: "2027-02-20", pkg: "Rahmat Ramadan Umrah Package", tier: "premium", price: 185000, limit: 18, status: "open", airline: "Saudia Airlines (Direct)", food: "Iftar, Dinner & Sehari included", distMakkah: "500–700m", distMadinah: "500–700m" },
    { code: "UMR-2027-RAHMAT-02", name: "Rahmat Ramadan Umrah Standard", month: "2027-02", dep: "2027-02-06", ret: "2027-02-20", pkg: "Rahmat Ramadan Umrah Package", tier: "standard", price: 165000, limit: 15, status: "open", airline: "US-Bangla Airlines", food: "Not included", distMakkah: "24h Shuttle Service", distMadinah: "600–800m" },
    { code: "UMR-2027-MAGFIRAT-01", name: "Magfirat Ramadan Umrah Batch 01", month: "2027-02", dep: "2027-02-16", ret: "2027-03-02", pkg: "Magfirat Ramadan Umrah Package", tier: "premium", price: 190000, limit: 16, status: "open", airline: "Saudia Airlines (Direct)", food: "Iftar, Dinner & Sehari included", distMakkah: "500–700m", distMadinah: "500–700m" },
    { code: "UMR-2027-MAGFIRAT-02", name: "Magfirat Ramadan Umrah Standard", month: "2027-02", dep: "2027-02-16", ret: "2027-03-02", pkg: "Magfirat Ramadan Umrah Package", tier: "standard", price: 175000, limit: 14, status: "open", airline: "US-Bangla Airlines", food: "Not included", distMakkah: "24h Shuttle Service", distMadinah: "600–800m" },
    { code: "UMR-2027-NAJAT-01", name: "Najat Ramadan Last-10 Batch 01", month: "2027-02", dep: "2027-02-26", ret: "2027-03-12", pkg: "Najat Ramadan Umrah Package", tier: "premium", price: 210000, limit: 12, status: "open", airline: "Saudia Airlines (Direct)", food: "Iftar, Dinner & Sehari included", distMakkah: "500–700m", distMadinah: "500–700m" },
    { code: "UMR-2027-NAJAT-02", name: "Najat Ramadan Standard Group", month: "2027-02", dep: "2027-02-26", ret: "2027-03-12", pkg: "Najat Ramadan Umrah Package", tier: "standard", price: 190000, limit: 12, status: "open", airline: "US-Bangla Airlines", food: "Not included", distMakkah: "24h Shuttle Service", distMadinah: "600–800m" },
    { code: "UMR-2027-FAMILY-01", name: "Customized Family 5-Star Group", month: "2027-02", dep: "2027-02-16", ret: "2027-03-02", pkg: "Customized Family / Group Umrah Package", tier: "premium", price: 260000, limit: 10, status: "open", airline: "Saudia Airlines (Direct)", food: "Full board / Ramadan meals", distMakkah: "500–700m", distMadinah: "500–700m" },
    { code: "UMR-2027-FAMILY-02", name: "Customized Family Standard Group", month: "2027-02", dep: "2027-02-16", ret: "2027-03-02", pkg: "Customized Family / Group Umrah Package", tier: "standard", price: 175000, limit: 12, status: "open", airline: "US-Bangla Airlines", food: "Customizable", distMakkah: "24h Shuttle Service", distMadinah: "600–800m" },
    { code: "UMR-2026-DEC-ACTIVE", name: "December Winter Umrah Caravan", month: "2026-12", dep: "2026-12-03", ret: "2026-12-17", pkg: "Customized Family / Group Umrah Package", tier: "standard", price: 175000, limit: 10, status: "departed", airline: "Biman Bangladesh", food: "Breakfast & Dinner", distMakkah: "24h Shuttle", distMadinah: "650m" },
    { code: "UMR-2026-NOV-PAST", name: "November Rabiul Awal Group", month: "2026-11", dep: "2026-11-05", ret: "2026-11-19", pkg: "Rahmat Ramadan Umrah Package", tier: "standard", price: 165000, limit: 10, status: "completed", airline: "US-Bangla Airlines", food: "Not included", distMakkah: "Shuttle", distMadinah: "700m" },
    { code: "UMR-2026-OCT-PAST", name: "October Executive Umrah Group", month: "2026-10", dep: "2026-10-08", ret: "2026-10-22", pkg: "Rahmat Ramadan Umrah Package", tier: "premium", price: 185000, limit: 8, status: "completed", airline: "Saudia Airlines", food: "Full Board", distMakkah: "550m", distMadinah: "550m" },
    { code: "UMR-2027-JAN-FULL", name: "Shaban Rajab Umrah Early Group", month: "2027-01", dep: "2027-01-12", ret: "2027-01-26", pkg: "Magfirat Ramadan Umrah Package", tier: "standard", price: 175000, limit: 8, status: "full", airline: "US-Bangla Airlines", food: "Not included", distMakkah: "Shuttle", distMadinah: "700m" },
  ];

  const umrahGroups = await UmrahGroup.insertMany(
    umrahSpecs.map((g) => ({
      groupCode: g.code,
      groupName: g.name,
      travelMonth: g.month,
      departureDate: new Date(g.dep),
      returnDate: new Date(g.ret),
      packageName: g.pkg,
      packagePrice: g.price,
      paxLimit: g.limit,
      status: g.status,
      tier: g.tier,
      makkahDistance: g.distMakkah,
      madinahDistance: g.distMadinah,
      airline: g.airline,
      foodIncluded: g.food,
      transport: "AC Pilgrim Coaches",
      ziyara: true,
      guideServices: true,
      trainingWorkshop: true,
      sourceUrl: "https://shukranhajjumrah.com/",
      retrievedDate: "2026-12-05",
      notes: "[DEMO] Linked to official Shukran Air International reference catalog",
      isDemoData: true,
      demoSeedTag: DEMO_SEED_TAG,
      createdBy: adminUser._id,
    })),
  );

  // Track all created invoices, bills, payments for balanced reconciliation
  const umrahPurpose = purposeByCode.get("umrah")!;
  const hajjPurpose = purposeByCode.get("hajj")!;

  let invoiceSeq = 1;
  const createdInvoices: Array<{
    _id: mongoose.Types.ObjectId;
    invoiceNo: string;
    passengerId: mongoose.Types.ObjectId;
    clientType: "agent" | "direct" | "walk_in";
    agentId?: mongoose.Types.ObjectId;
    totalAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    paymentStatus: "paid" | "partial" | "unpaid";
    purposeCode: string;
    invoiceDate: Date;
    hajjRegId?: mongoose.Types.ObjectId;
  }> = [];
  const ledgerDocs: Record<string, unknown>[] = [];
  const memberDocs: Record<string, unknown>[] = [];

  // Assign 110 passengers across the 12 Umrah groups (respecting paxLimit!)
  let paxCursor = 0;
  for (let gIdx = 0; gIdx < umrahGroups.length && paxCursor < 110; gIdx++) {
    const grp = umrahGroups[gIdx]!;
    const spec = umrahSpecs[gIdx]!;
    const fillCount = Math.min(grp.paxLimit, spec.status === "full" ? grp.paxLimit : Math.max(6, grp.paxLimit - 3), 110 - paxCursor);

    for (let m = 0; m < fillCount; m++) {
      const pax = paxDocs[paxCursor++]!;
      const invDate =
        spec.status === "completed"
          ? daysShift(new Date(spec.dep), -15)
          : daysShift(now, -randInt(1, 35));
      const dueDate = daysShift(invDate, 20);
      const agreedPrice = spec.price;
      const calc = calcInvoiceAmounts({ subtotal: agreedPrice, discount: 0, tax: 0, paidAmount: 0 });
      const invoiceNo = `SHU-D-${String(invoiceSeq++).padStart(5, "0")}`;
      const invId = new mongoose.Types.ObjectId();

      createdInvoices.push({
        _id: invId,
        invoiceNo,
        passengerId: pax._id,
        clientType: pax.clientType,
        agentId: pax.agentId,
        totalAmount: calc.totalAmount,
        paidAmount: 0,
        outstandingAmount: calc.outstandingAmount,
        paymentStatus: "unpaid",
        purposeCode: "umrah",
        invoiceDate: invDate,
      });

      await TravelInvoice.create({
        _id: invId,
        invoiceNo,
        purposeId: umrahPurpose._id,
        purposeCode: umrahPurpose.code,
        purposeName: umrahPurpose.name,
        passengerId: pax._id,
        clientType: pax.clientType,
        agentId: pax.agentId,
        umrahGroupId: grp._id,
        serviceDetails: sanitizeServiceDetails("umrah", {
          umrahPackage: spec.pkg,
          packageSubOption: `${spec.tier.toUpperCase()} (${spec.airline})`,
          travelDate: spec.dep,
          expectedReturnDate: spec.ret,
        }),
        ...calc,
        invoiceDate: invDate,
        dueDate,
        notes: "[DEMO] Auto-generated on Umrah group assignment",
        idempotencyKey: `${DEMO_SEED_TAG}:umr:${grp._id}:${pax._id}`,
        isDemoData: true,
        demoSeedTag: DEMO_SEED_TAG,
        createdBy: adminUser._id,
      });

      ledgerDocs.push({
        agentId: pax.agentId,
        clientType: pax.clientType,
        passengerId: pax._id,
        invoiceId: invId,
        entryType: "bill",
        debit: calc.totalAmount,
        credit: 0,
        referenceNo: invoiceNo,
        note: `Umrah Group: ${grp.groupName}`,
        entryDate: invDate,
        idempotencyKey: `${DEMO_SEED_TAG}:ldg:inv:${invoiceNo}`,
        createdBy: adminUser._id,
      });

      memberDocs.push({
        groupId: grp._id,
        passengerId: pax._id,
        packageSubOption: spec.tier === "premium" ? "Premium Tier" : "Standard Tier",
        agreedPrice,
        invoiceId: invId,
        notes: `[DEMO] ${grp.groupCode}`,
        assignedBy: adminUser._id,
        assignedAt: invDate,
      });
    }
  }
  await UmrahGroupMember.insertMany(memberDocs);

  // ── 5. 2 HAJJ SEASONS + 60 HAJJ REGISTRATIONS (INSTALLMENT PLANS) ───────
  const hajjSeasons = await HajjSeason.insertMany([
    {
      seasonCode: "HAJ-D-2027",
      seasonYear: 2027,
      title: "Hajj Season 2027 (Shukran Delegation)",
      packageName: "Non-Shifting Economy / Standard / Baitullah View",
      defaultPrice: 675000,
      defaultInstallments: 3,
      status: "active",
      notes: "[DEMO] Starting prices from shukranhajjumrah.com (BDT 575k / 675k / 1,550k)",
      isDemoData: true,
      demoSeedTag: DEMO_SEED_TAG,
      createdBy: adminUser._id,
    },
    {
      seasonCode: "HAJ-D-2026",
      seasonYear: 2026,
      title: "Hajj Season 2026 (Completed Batch)",
      packageName: "Standard Non-Shifting Package",
      defaultPrice: 675000,
      defaultInstallments: 3,
      status: "closed",
      notes: "[DEMO] Previous season benchmark batch",
      isDemoData: true,
      demoSeedTag: DEMO_SEED_TAG,
      createdBy: adminUser._id,
    },
  ]);

  const hajjTierOptions = [
    { name: "Economy Hajj Package (Non-Shifting)", price: 575000 },
    { name: "Standard Hajj Package (Non-Shifting)", price: 675000 },
    { name: "Premium Hajj Package (Baitullah View)", price: 1550000 },
  ];

  const hajjRegsToSave = [];
  for (let h = 0; h < 60; h++) {
    const pax = paxDocs[110 + h]!;
    const season = h < 48 ? hajjSeasons[0]! : hajjSeasons[1]!;
    const tier = h % 10 === 0 ? hajjTierOptions[2]! : h % 2 === 0 ? hajjTierOptions[1]! : hajjTierOptions[0]!;
    const price = tier.price;
    const part1 = Math.round(price * 0.35);
    const part2 = Math.round(price * 0.35);
    const part3 = price - part1 - part2;
    const isPastSeason = season.seasonYear === 2026;
    const baseRegDate = isPastSeason ? new Date("2026-01-15") : daysShift(now, -randInt(10, 65));

    // Include overdue + upcoming installments for active 2027 season
    const d1 = daysShift(baseRegDate, 5);
    const d2 = h % 4 === 0 && !isPastSeason ? daysShift(now, -10) : daysShift(baseRegDate, 60);
    const d3 = daysShift(baseRegDate, 120);

    const regId = new mongoose.Types.ObjectId();
    const invId = new mongoose.Types.ObjectId();
    const invoiceNo = `SHU-D-${String(invoiceSeq++).padStart(5, "0")}`;
    const calc = calcInvoiceAmounts({ subtotal: price, discount: 0, tax: 0, paidAmount: 0 });

    await TravelInvoice.create({
      _id: invId,
      invoiceNo,
      purposeId: hajjPurpose._id,
      purposeCode: hajjPurpose.code,
      purposeName: hajjPurpose.name,
      passengerId: pax._id,
      clientType: pax.clientType,
      agentId: pax.agentId,
      hajjRegistrationId: regId,
      serviceDetails: {
        hajjSeason: season.title,
        hajjGroup: isPastSeason ? "Batch 2026-A" : `Group ${Math.floor(h / 12) + 1}`,
        packageName: tier.name,
        installmentDetails: "3 scheduled installments (Booking / Mid / Final)",
      },
      ...calc,
      invoiceDate: baseRegDate,
      dueDate: d2,
      notes: "[DEMO] Auto-generated for Hajj registration",
      idempotencyKey: `${DEMO_SEED_TAG}:haj:${regId}`,
      isDemoData: true,
      demoSeedTag: DEMO_SEED_TAG,
      createdBy: adminUser._id,
    });

    ledgerDocs.push({
      agentId: pax.agentId,
      clientType: pax.clientType,
      passengerId: pax._id,
      invoiceId: invId,
      entryType: "bill",
      debit: price,
      credit: 0,
      referenceNo: invoiceNo,
      note: `${season.title} - ${tier.name}`,
      entryDate: baseRegDate,
      idempotencyKey: `${DEMO_SEED_TAG}:ldg:inv:${invoiceNo}`,
      createdBy: adminUser._id,
    });

    const regDoc = {
      _id: regId,
      seasonId: season._id,
      passengerId: pax._id,
      groupName: isPastSeason ? "Makkah Kafila 2026" : `Shukran Kafila ${Math.floor(h / 12) + 1}`,
      packageName: tier.name,
      totalPackagePrice: price,
      paidAmount: 0,
      remainingAmount: price,
      status: "unpaid" as "paid" | "partial" | "unpaid",
      invoiceId: invId,
      installments: [
        { installmentNo: 1, title: "Booking Deposit", dueDate: d1, amountDue: part1, amountPaid: 0, status: "unpaid" as const },
        { installmentNo: 2, title: "Second Installment", dueDate: d2, amountDue: part2, amountPaid: 0, status: "unpaid" as const },
        { installmentNo: 3, title: "Final Balance", dueDate: d3, amountDue: part3, amountPaid: 0, status: "unpaid" as const },
      ],
      notes: "[DEMO] Hajj pre-registration & installment schedule",
      createdBy: adminUser._id,
    };
    hajjRegsToSave.push(regDoc);

    createdInvoices.push({
      _id: invId,
      invoiceNo,
      passengerId: pax._id,
      clientType: pax.clientType,
      agentId: pax.agentId,
      totalAmount: price,
      paidAmount: 0,
      outstandingAmount: price,
      paymentStatus: "unpaid",
      purposeCode: "hajj",
      invoiceDate: baseRegDate,
      hajjRegId: regId,
    });
  }
  await HajjRegistration.insertMany(hajjRegsToSave);

  // ── 6. 180 ADDITIONAL INVOICES (AIR TICKET, VISA, HOTEL, BMET, MED, ETC.) → TOTAL = 350 ─
  const routes = [
    ["DAC", "JED", "Dhaka to Jeddah"],
    ["DAC", "MED", "Dhaka to Madinah"],
    ["JED", "DAC", "Jeddah to Dhaka"],
    ["MED", "DAC", "Madinah to Dhaka"],
  ] as const;
  const airlines = ["Saudia Airlines", "Biman Bangladesh Airlines", "US-Bangla Airlines"];
  const servicePool = [
    { code: "air_ticket", weight: 65, minPrice: 48000, maxPrice: 125000 },
    { code: "visa", weight: 32, minPrice: 16500, maxPrice: 38000 },
    { code: "hotel", weight: 22, minPrice: 28000, maxPrice: 95000 },
    { code: "bmet", weight: 16, minPrice: 8500, maxPrice: 18000 },
    { code: "medical", weight: 14, minPrice: 6500, maxPrice: 12000 },
    { code: "ttc", weight: 8, minPrice: 3500, maxPrice: 6500 },
    { code: "finger", weight: 8, minPrice: 4000, maxPrice: 7500 },
    { code: "clearance", weight: 6, minPrice: 5500, maxPrice: 11000 },
    { code: "transport", weight: 5, minPrice: 9000, maxPrice: 24000 },
    { code: "travel_assistance", weight: 4, minPrice: 5000, maxPrice: 15000 },
  ];
  const expandedCodes: Array<{ code: string; minPrice: number; maxPrice: number }> = [];
  for (const s of servicePool) {
    for (let k = 0; k < s.weight; k++) expandedCodes.push(s);
  }

  const otherInvoicesBulk = [];
  for (let i = 0; i < 180; i++) {
    const spec = expandedCodes[i % expandedCodes.length]!;
    const p = purposeByCode.get(spec.code) || purposes[0]!;
    const pax = paxDocs[(170 + i) % paxDocs.length]!;
    const invDate = daysShift(now, -randInt(0, 80));
    const isOverdueSample = i % 9 === 0;
    const dueDate = isOverdueSample ? daysShift(now, -randInt(5, 30)) : daysShift(invDate, 14);

    const subtotal = Math.round(randInt(spec.minPrice / 500, spec.maxPrice / 500)) * 500;
    const discount = i % 6 === 0 ? 1500 : 0;
    const calc = calcInvoiceAmounts({ subtotal, discount, tax: 0, paidAmount: 0 });
    const invoiceNo = `SHU-D-${String(invoiceSeq++).padStart(5, "0")}`;
    const invId = new mongoose.Types.ObjectId();

    const rt = routes[i % routes.length]!;
    const fDate = ymd(daysShift(now, randInt(-20, 55)));
    let details: Record<string, unknown> = {};
    if (p.code === "air_ticket") {
      details = {
        pnr: `DM${String(4100 + i)}K`,
        airline: airlines[i % airlines.length],
        departureAirport: rt[0],
        destinationAirport: rt[1],
        route: rt[2],
        flightDate: fDate,
        flightNumber: `SV-${800 + (i % 20)}`,
        returnDate: ymd(daysShift(new Date(fDate), 14)),
      };
    } else if (p.code === "visa") {
      details = {
        country: i % 3 === 0 ? "UAE" : "Saudi Arabia",
        visaType: i % 4 === 0 ? "Multiple Entry Business" : "Tourist / Umrah Transit e-Visa",
        visaCategory: "Electronic",
      };
    } else if (p.code === "hotel") {
      details = {
        hotelName: i % 2 === 0 ? "Swissotel Al-Maqam Makkah" : "Anwar Al-Madinah Movenpick",
        checkIn: fDate,
        checkOut: ymd(daysShift(new Date(fDate), 7)),
        roomType: i % 3 === 0 ? "Quad Sharing" : "Double Suite",
      };
    } else if (p.code === "bmet") {
      details = { clearanceNo: `BMET-D-${2000 + i}`, country: "Saudi Arabia", processingCenter: "Kakrail BMET" };
    } else if (p.code === "medical") {
      details = { medicalCenter: "Dhaka GAMCA Approved Desk", slipNumber: `MED-${7000 + i}`, examDate: fDate };
    } else {
      details = { serviceSummary: `${p.name} demonstration processing`, serviceDate: fDate };
    }

    otherInvoicesBulk.push({
      _id: invId,
      invoiceNo,
      purposeId: p._id,
      purposeCode: p.code,
      purposeName: p.name,
      passengerId: pax._id,
      clientType: pax.clientType,
      agentId: pax.agentId,
      serviceDetails: sanitizeServiceDetails(p.code, details),
      ...calc,
      invoiceDate: invDate,
      dueDate,
      notes: `[DEMO] ${p.name} sample billing`,
      idempotencyKey: `${DEMO_SEED_TAG}:srv:${invoiceNo}`,
      isDemoData: true,
      demoSeedTag: DEMO_SEED_TAG,
      createdBy: adminUser._id,
    });

    ledgerDocs.push({
      agentId: pax.agentId,
      clientType: pax.clientType,
      passengerId: pax._id,
      invoiceId: invId,
      entryType: "bill",
      debit: calc.totalAmount,
      credit: 0,
      referenceNo: invoiceNo,
      note: `${p.name} Invoice`,
      entryDate: invDate,
      idempotencyKey: `${DEMO_SEED_TAG}:ldg:inv:${invoiceNo}`,
      createdBy: adminUser._id,
    });

    createdInvoices.push({
      _id: invId,
      invoiceNo,
      passengerId: pax._id,
      clientType: pax.clientType,
      agentId: pax.agentId,
      totalAmount: calc.totalAmount,
      paidAmount: 0,
      outstandingAmount: calc.outstandingAmount,
      paymentStatus: "unpaid",
      purposeCode: p.code,
      invoiceDate: invDate,
    });
  }
  await TravelInvoice.insertMany(otherInvoicesBulk);

  // ── 7. 500 CUSTOMER PAYMENT RECEIPTS (ACROSS INVOICES & HAJJ INSTALLMENTS) ─
  const paymentBulk: Record<string, unknown>[] = [];
  let paySeq = 1;
  const invUpdates = new Map<string, { paidAmount: number; outstandingAmount: number; paymentStatus: "paid" | "partial" | "unpaid" }>();

  // Create up to 2 payments on most invoices (leaving ~45 unpaid/overdue for realistic AR)
  for (let idx = 0; idx < createdInvoices.length && paymentBulk.length < 500; idx++) {
    const inv = createdInvoices[idx]!;
    if (idx % 8 === 7) continue; // Keep ~44 invoices purely unpaid / overdue

    const payAll = idx % 3 === 0 || inv.purposeCode !== "hajj" && idx % 2 === 0;
    const firstPay = payAll
      ? roundMoney(inv.totalAmount * 0.55)
      : roundMoney(inv.totalAmount * 0.35);
    const remainingCapacity = 500 - paymentBulk.length;

    const tranches =
      payAll && remainingCapacity >= 2 && idx % 2 === 0
        ? [firstPay, roundMoney(inv.totalAmount - firstPay)]
        : [firstPay];

    let paidSoFar = 0;
    for (let t = 0; t < tranches.length && paymentBulk.length < 500; t++) {
      const amt = roundMoney(tranches[t]!);
      if (amt <= 0) continue;
      const paymentNo = `SHU-PAY-D-${String(paySeq++).padStart(5, "0")}`;
      const payDate = daysShift(inv.invoiceDate, t === 0 ? 1 : randInt(3, 18));
      const method = (idx + t) % 2 === 0 ? "bank" : "cash";

      paymentBulk.push({
        receiptNo: paymentNo,
        invoiceId: inv._id,
        passengerId: inv.passengerId,
        agentId: inv.agentId,
        clientType: inv.clientType,
        amount: amt,
        method,
        bankName: method === "bank" ? (t % 2 === 0 ? "Islami Bank Bangladesh PLC" : "Dutch-Bangla Bank PLC") : "",
        bankAccount: method === "bank" ? "2050-001" : "",
        transactionRef: `DEMO-TXN-${paySeq}`,
        paymentDate: payDate > now ? now : payDate,
        note: `[DEMO] ${method.toUpperCase()} installment/invoice receipt`,
        idempotencyKey: `${DEMO_SEED_TAG}:pay:${paymentNo}`,
        createdBy: adminUser._id,
      });

      ledgerDocs.push({
        agentId: inv.agentId,
        clientType: inv.clientType,
        passengerId: inv.passengerId,
        invoiceId: inv._id,
        entryType: "payment",
        debit: 0,
        credit: amt,
        referenceNo: paymentNo,
        note: `Receipt (${method}) against ${inv.invoiceNo}`,
        entryDate: payDate > now ? now : payDate,
        idempotencyKey: `${DEMO_SEED_TAG}:ldg:pay:${paymentNo}`,
        createdBy: adminUser._id,
      });

      paidSoFar = roundMoney(paidSoFar + amt);
    }

    const nextInvState = calcBillStatus(inv.totalAmount, paidSoFar);
    inv.paidAmount = nextInvState.paidAmount;
    inv.outstandingAmount = nextInvState.outstandingAmount;
    inv.paymentStatus = nextInvState.status;
    invUpdates.set(String(inv._id), {
      paidAmount: nextInvState.paidAmount,
      outstandingAmount: nextInvState.outstandingAmount,
      paymentStatus: nextInvState.status,
    });
  }

  // Top up remaining receipts to hit exactly 500 payments across partially paid invoices
  for (let idx = 0; idx < createdInvoices.length && paymentBulk.length < 500; idx++) {
    const inv = createdInvoices[idx]!;
    if (inv.outstandingAmount <= 2000 || idx % 8 === 7) continue;
    const extraAmt = roundMoney(Math.min(inv.outstandingAmount, Math.max(2000, Math.round(inv.outstandingAmount * 0.45))));
    const paymentNo = `SHU-PAY-D-${String(paySeq++).padStart(5, "0")}`;
    const payDate = daysShift(now, -randInt(0, 5));
    const method = idx % 2 === 0 ? "cash" : "bank";

    paymentBulk.push({
      receiptNo: paymentNo,
      invoiceId: inv._id,
      passengerId: inv.passengerId,
      agentId: inv.agentId,
      clientType: inv.clientType,
      amount: extraAmt,
      method,
      bankName: method === "bank" ? "Islami Bank Bangladesh PLC" : "",
      transactionRef: `DEMO-TXN-${paySeq}`,
      paymentDate: payDate,
      note: "[DEMO] Follow-up collection receipt",
      idempotencyKey: `${DEMO_SEED_TAG}:pay:${paymentNo}`,
      createdBy: adminUser._id,
    });

    ledgerDocs.push({
      agentId: inv.agentId,
      clientType: inv.clientType,
      passengerId: inv.passengerId,
      invoiceId: inv._id,
      entryType: "payment",
      debit: 0,
      credit: extraAmt,
      referenceNo: paymentNo,
      note: `Receipt (${method}) against ${inv.invoiceNo}`,
      entryDate: payDate,
      idempotencyKey: `${DEMO_SEED_TAG}:ldg:pay:${paymentNo}`,
      createdBy: adminUser._id,
    });

    const nextState = calcBillStatus(inv.totalAmount, roundMoney(inv.paidAmount + extraAmt));
    inv.paidAmount = nextState.paidAmount;
    inv.outstandingAmount = nextState.outstandingAmount;
    inv.paymentStatus = nextState.status;
    invUpdates.set(String(inv._id), {
      paidAmount: nextState.paidAmount,
      outstandingAmount: nextState.outstandingAmount,
      paymentStatus: nextState.status,
    });
  }

  await TravelPayment.insertMany(paymentBulk);
  await AgentLedgerEntry.insertMany(ledgerDocs);

  // Sync updated totals back onto TravelInvoice + HajjRegistration installments cleanly
  await TravelInvoice.bulkWrite(
    Array.from(invUpdates.entries()).map(([id, st]) => ({
      updateOne: { filter: { _id: id }, update: { $set: st } },
    })),
  );
  for (const inv of createdInvoices) {
    if (inv.hajjRegId && inv.paidAmount > 0) {
      const regDoc = await HajjRegistration.findById(inv.hajjRegId);
      if (regDoc) {
        await applyPaymentToHajjInstallments(regDoc, inv.paidAmount, inv.invoiceNo, now);
      }
    }
  }

  // ── 8. 300 VENDOR BILLS + 200 VENDOR PAYMENTS ────────────────────────────
  const airlineVendors = customVendors.filter((v) => v.category === "airlines");
  const hotelVendors = customVendors.filter((v) => v.category === "hotel");
  const visaVendors = customVendors.filter((v) => v.category === "visa_processing" || v.category === "stamping");
  const transportVendors = customVendors.filter((v) => v.category === "transport");
  const medicalVendors = customVendors.filter((v) => v.category === "medical");

  const vendorBillsBulk = [];
  for (let b = 0; b < 300; b++) {
    const linkedInv = createdInvoices[b % createdInvoices.length]!;
    let vendor = allVendors[b % allVendors.length]!;
    let serviceType = "other";
    let totalCost = 0;

    if (b < 110) {
      // Airline component (e.g., 65k baseline or calibrated to passenger invoice margin, plus ~12 loss examples)
      vendor = airlineVendors[b % airlineVendors.length] || vendor;
      serviceType = "airline";
      const isLossExample = b % 25 === 24;
      totalCost = isLossExample
        ? roundMoney(linkedInv.totalAmount * 1.08)
        : Math.max(25000, roundMoney(linkedInv.totalAmount * 0.42));
    } else if (b < 190) {
      vendor = hotelVendors[b % hotelVendors.length] || vendor;
      serviceType = "hotel";
      totalCost = Math.max(18000, roundMoney(linkedInv.totalAmount * 0.25));
    } else if (b < 245) {
      vendor = visaVendors[b % visaVendors.length] || vendor;
      serviceType = "visa";
      totalCost = 14500;
    } else if (b < 275) {
      vendor = transportVendors[b % transportVendors.length] || vendor;
      serviceType = "transport";
      totalCost = 8000;
    } else {
      vendor = medicalVendors[b % medicalVendors.length] || vendor;
      serviceType = "medical";
      totalCost = 6500;
    }

    const billDate = daysShift(linkedInv.invoiceDate, 1);
    vendorBillsBulk.push({
      _id: new mongoose.Types.ObjectId(),
      billNo: `SHU-VB-D-${String(b + 1).padStart(4, "0")}`,
      vendorId: vendor._id,
      passengerId: linkedInv.passengerId,
      invoiceId: linkedInv._id,
      serviceType,
      description: `[DEMO] ${serviceType.toUpperCase()} direct supplier bill for ${linkedInv.invoiceNo}`,
      totalCost,
      paidAmount: 0,
      outstandingAmount: totalCost,
      status: "unpaid" as "paid" | "partial" | "unpaid",
      billDate: billDate > now ? now : billDate,
      dueDate: daysShift(billDate, 15),
      createdBy: adminUser._id,
    });
  }

  const vendorPayBulk = [];
  for (let vp = 0; vp < 200; vp++) {
    const bill = vendorBillsBulk[vp]!;
    const full = vp % 2 === 0;
    const amt = full ? bill.totalCost : roundMoney(bill.totalCost * 0.6);
    const paymentNo = `SHU-VP-D-${String(vp + 1).padStart(4, "0")}`;
    const method = vp % 3 === 0 ? "cash" : "bank";
    const payDate = daysShift(bill.billDate, randInt(1, 10));

    vendorPayBulk.push({
      paymentNo,
      vendorId: bill.vendorId,
      vendorBillId: bill._id,
      passengerId: bill.passengerId,
      amount: amt,
      method,
      bankName: method === "bank" ? "Islami Bank Bangladesh PLC" : "",
      transactionRef: `DEMO-VP-${vp + 1}`,
      paymentDate: payDate > now ? now : payDate,
      note: "[DEMO] Supplier settlement",
      idempotencyKey: `${DEMO_SEED_TAG}:vpay:${paymentNo}`,
      createdBy: adminUser._id,
    });

    const nextSt = calcBillStatus(bill.totalCost, amt);
    bill.paidAmount = nextSt.paidAmount;
    bill.outstandingAmount = nextSt.outstandingAmount;
    bill.status = nextSt.status;
  }

  await VendorBill.insertMany(vendorBillsBulk);
  await VendorPayment.insertMany(vendorPayBulk);

  // ── 9. 100 OPERATING EXPENSES (TRAVEL + SYNCED CORE EXPENSE LEDGER) ──────
  const expCategories = [
    ["Office Rent", "Paltan HQ Monthly Office Rent", 85000],
    ["Electricity Bill", "DESCO Commercial Electricity Bill", 14500],
    ["Internet & Telecom", "Corporate Fiber Internet & Hotline", 6500],
    ["Marketing & Facebook Ads", "Ramadan Umrah Digital Campaign Ads", 18000],
    ["Pilgrim Training Workshop", "Hajj & Umrah Orientation Hall & Refreshments", 22000],
    ["Printing Expenses", "Pilgrim Itinerary & Guidebook Printing", 12000],
    ["Employee Transportation", "Embassy & Airport Coordination Conveyance", 4800],
    ["Office Utilities", "Tea, Water & Hospitality Supplies", 5200],
    ["Travel Coordination", "Airport Meet & Assist Protocol", 9500],
    ["Administrative Expenses", "Stationery & Courier Dispatch", 4200],
  ] as const;

  for (const [name] of expCategories) {
    await ExpenseCategory.updateOne({ name }, { $setOnInsert: { name, isActive: true } }, { upsert: true });
  }

  const travelExpBulk = [];
  const coreExpBulk = [];
  for (let e = 0; e < 100; e++) {
    const [category, baseTitle, baseAmt] = expCategories[e % expCategories.length]!;
    const expDate = daysShift(now, -randInt(0, 88));
    const amount = e % 10 === 0 ? baseAmt : Math.round((baseAmt * (0.65 + rng() * 0.5)) / 100) * 100;
    const method = e % 2 === 0 ? "bank" : "cash";
    const expenseNo = `SHU-EXP-D-${String(e + 1).padStart(4, "0")}`;
    const title = `${baseTitle} #${Math.floor(e / 10) + 1}`;

    travelExpBulk.push({
      expenseNo,
      category,
      title,
      amount,
      method,
      referenceNo: `EXP-REF-${e + 1}`,
      expenseDate: expDate,
      note: "[DEMO] Agency operating overhead",
      idempotencyKey: `${DEMO_SEED_TAG}:exp:${expenseNo}`,
      createdBy: adminUser._id,
    });
    coreExpBulk.push({
      category,
      title,
      amount,
      locationId: hq._id,
      paymentMethod: method,
      note: "[SHUKRAN-DEMO]",
      expenseDate: expDate,
      createdBy: adminUser._id,
    });
  }
  await TravelExpense.insertMany(travelExpBulk);
  await Expense.insertMany(coreExpBulk);

  // ── 10. 100 TRAVEL-SUPPLY PURCHASES & BALANCED TRAVEL KIT SALES ──────────
  let kitCat = await Category.findOne({ name: "Pilgrim Gear & Stationery" });
  if (!kitCat) {
    kitCat = await Category.create({ name: "Pilgrim Gear & Stationery", nameBn: "হাজি সামগ্রী ও স্টেশনারি", code: "PIL-GEAR" });
  }
  let pcsUnit = await Unit.findOne({ shortName: "Pcs" });
  if (!pcsUnit) {
    pcsUnit = await Unit.create({ name: "Piece", shortName: "Pcs", allowDecimal: false });
  }

  const kitProductsData = [
    ["SHU-KIT-BAG", "Pilgrim Trolley & Shoulder Bag Set", "হাজি ট্রলি ও ব্যাগ সেট", 1450, 2200],
    ["SHU-KIT-IHRAM", "Premium Cotton Ihram Belt & Cloth", "প্রিমিয়াম এহরাম কাপড় ও বেল্ট", 950, 1500],
    ["SHU-KIT-ID", "Lanyard Pilgrim ID Card & Passport Pouch", "পিলগ্রিম আইডি কার্ড ও পাউচ", 180, 350],
    ["SHU-KIT-FOLDER", "Travel Document Waterproof Folder", "ডকুমেন্ট ফোল্ডার ও কভার", 220, 420],
    ["SHU-KIT-BOOK", "Bengali Umrah & Dua Handbook Print", "বাংলা হজ্জ ও ওমরাহ গাইডবুক", 140, 300],
    ["SHU-KIT-OFFICE", "A4 Letterhead & Official Envelope Pack", "অফিস স্টেশনারি ও লেটারহেড", 380, 600],
  ] as const;

  const kitProducts = [];
  for (const [sku, name, nameBn, buy, sell] of kitProductsData) {
    let prod = await Product.findOne({ sku });
    if (!prod) {
      prod = await Product.create({
        sku,
        name,
        nameBn,
        categoryId: kitCat._id,
        unitId: pcsUnit._id,
        purchasePrice: buy,
        sellPrice: sell,
        alertQty: 25,
        stocks: [{ locationId: hq._id, qty: 180 }],
        isActive: true,
      });
    }
    kitProducts.push(prod);
  }

  let supplier = await Contact.findOne({ email: `supply.dhaka${DEMO_EMAIL_DOMAIN}` });
  if (!supplier) {
    supplier = await Contact.create({
      type: "supplier",
      name: "Paltan Pilgrim Kit & Print House (Demo)",
      mobile: "01911000801",
      email: `supply.dhaka${DEMO_EMAIL_DOMAIN}`,
      address: "Purana Paltan, Dhaka",
      isActive: true,
    });
  }
  let kitCust = await Contact.findOne({ email: `kitbuyer.dhaka${DEMO_EMAIL_DOMAIN}` });
  if (!kitCust) {
    kitCust = await Contact.create({
      type: "customer",
      name: "Shukran Pilgrim Kit Distribution (Demo)",
      mobile: "01911000802",
      email: `kitbuyer.dhaka${DEMO_EMAIL_DOMAIN}`,
      address: "Dhaka HQ",
      isActive: true,
    });
  }

  const purchaseBulk = [];
  for (let p = 0; p < 100; p++) {
    const prod = kitProducts[p % kitProducts.length]!;
    const qty = randInt(12, 35);
    const unitCost = Number(prod.purchasePrice || 500);
    const total = roundMoney(qty * unitCost);
    const paid = p % 4 === 0 ? roundMoney(total * 0.6) : total;
    const due = roundMoney(total - paid);
    const pDate = daysShift(now, -randInt(1, 85));

    purchaseBulk.push({
      referenceNo: `SHU-PO-D-${String(p + 1).padStart(4, "0")}`,
      status: "received",
      locationId: hq._id,
      purchaseType: "local",
      supplierId: supplier._id,
      supplierName: supplier.name,
      productName: prod.name,
      quantity: qty,
      buyingPrice: unitCost,
      costPrice: unitCost,
      subtotal: total,
      grandTotal: total,
      paidAmount: paid,
      dueAmount: due,
      paymentMethod: "cash",
      paymentStatus: due === 0 ? "paid" : "partial",
      items: [{ productId: prod._id, name: prod.name, sku: prod.sku, qty, unitCost, lineTotal: total }],
      note: "[SHUKRAN-DEMO] Travel agency pilgrim kits & office supplies",
      purchaseDate: pDate,
      createdBy: adminUser._id,
    });
  }
  await Purchase.insertMany(purchaseBulk);

  // Clean kit Sales so General ERP P&L reconciles positively and reflects kit/voucher turnover
  const kitSalesBulk = [];
  for (let s = 0; s < 80; s++) {
    const prod = kitProducts[s % kitProducts.length]!;
    const qty = randInt(18, 45);
    const unitPrice = Number(prod.sellPrice || 1000) * 3;
    const total = roundMoney(qty * unitPrice);
    const paid = s % 5 === 0 ? roundMoney(total * 0.7) : total;
    const sDate = daysShift(now, -randInt(0, 45));
    kitSalesBulk.push({
      invoiceNo: `SHU-KIT-D-${String(s + 1).padStart(4, "0")}`,
      locationId: hq._id,
      customerId: kitCust._id,
      customerName: kitCust.name,
      customerMobile: kitCust.mobile,
      status: "final",
      items: [{ productId: prod._id, name: prod.name, sku: prod.sku, qty, unitPrice, lineTotal: total }],
      subtotal: total,
      grandTotal: total,
      paidAmount: paid,
      dueAmount: roundMoney(total - paid),
      payments: [{ method: "cash", amount: paid, paidAt: sDate }],
      saleDate: sDate,
      note: "[SHUKRAN-DEMO] Pilgrim travel kit & service voucher bundle",
      createdBy: adminUser._id,
    });
  }
  await Sale.insertMany(kitSalesBulk);

  // ── 11. 150 PROTECTED CRM LEADS & FOLLOW-UPS (VIA EXISTING SCHEMA ONLY) ──
  const leadTopics = [
    "Rahmat Ramadan Umrah Inquiry",
    "Magfirat Ramadan Umrah Inquiry",
    "Customized Family Umrah Package",
    "Hajj 2027 Pre-Registration Inquiry",
    "Dhaka–Jeddah Air Ticket Quote",
    "Saudi Umrah & Business Visa Processing",
    "Makkah 5-Star Hotel Booking Inquiry",
  ];
  const leadSources = ["Facebook Lead", "Website Inquiry", "Phone Call", "Walk-in Desk", "Agent Referral"];
  const crmLeadsBulk = [];
  for (let l = 0; l < 150; l++) {
    const status = l % 5 === 0 ? "won" : l % 7 === 0 ? "lost" : "open";
    const stage = status === "won" ? "converted" : l % 3 === 0 ? "qualified" : l % 2 === 0 ? "contacted" : "new";
    crmLeadsBulk.push({
      _id: new mongoose.Types.ObjectId(),
      name: `${pick(MALE_FIRST)} ${pick(LAST_NAMES)}`,
      mobile: `01920-${String(400000 + l)}`,
      email: `lead.${l + 1}${DEMO_EMAIL_DOMAIN}`,
      source: leadSources[l % leadSources.length],
      lifeStage: stage,
      status,
      product: leadTopics[l % leadTopics.length],
      ownerName: l % 2 === 0 ? "Tariq Consultant" : "Sadia Travel Advisor",
      rating: l % 3 === 0 ? "hot" : "warm",
      nextFollowUp: daysShift(now, randInt(-5, 14)),
      notes: "[SHUKRAN-DEMO] Prospective pilgrim inquiry",
      assignedTo: adminUser._id,
    });
  }
  await Lead.insertMany(crmLeadsBulk);
  await CrmFollowUp.insertMany(
    crmLeadsBulk.slice(0, 60).map((ld, idx) => ({
      leadId: ld._id,
      leadName: ld.name,
      kind: "lead",
      scheduledAt: ld.nextFollowUp,
      status: idx % 4 === 0 ? "completed" : idx % 5 === 0 ? "missed" : "scheduled",
      notes: `[SHUKRAN-DEMO] Follow-up call regarding ${ld.product}`,
    })),
  );

  // ── 12. 20 EMPLOYEES, 3-MONTH ATTENDANCE, LEAVES & 3 MONTHLY PAYROLL RUNS ─
  const roles20 = [
    ["Branch Manager", "Management", 65000],
    ["Senior Hajj Coordinator", "Hajj & Umrah", 48000],
    ["Umrah Operations Coordinator", "Hajj & Umrah", 42000],
    ["Senior Travel Consultant", "Travel Advisory", 38000],
    ["Travel Consultant", "Travel Advisory", 32000],
    ["Visa Processing Officer", "Visa & Stamping", 36000],
    ["BMET & Embassy Coordinator", "Visa & Stamping", 34000],
    ["Senior Ticketing Officer", "Air Ticketing", 40000],
    ["Reservation & PNR Officer", "Air Ticketing", 32000],
    ["Chief Accountant", "Accounts & Finance", 52000],
    ["Accounts Executive", "Accounts & Finance", 30000],
    ["Customer Support Executive", "Client Desk", 26000],
    ["Client Relations Officer", "Client Desk", 27000],
    ["Sales Executive — Dhaka", "Business Development", 28000],
    ["Sales Executive — Agents", "Business Development", 28000],
    ["Makkah Operations Executive", "Operations", 35000],
    ["Senior Group Guide (Moulana)", "Pilgrim Guidance", 40000],
    ["Group Guide & Workshop Trainer", "Pilgrim Guidance", 34000],
    ["Administrative Assistant", "Administration", 24000],
    ["Office Dispatch & Messenger", "Administration", 19000],
  ] as const;

  const employeesBulk = roles20.map(([designation, department, basic], i) => {
    const basicSalary = basic;
    const houseRent = Math.round(basic * 0.35);
    const medical = 2500;
    const conveyance = 2000;
    return {
      _id: new mongoose.Types.ObjectId(),
      type: "employee" as const,
      name: `${i % 4 === 1 ? pick(FEMALE_FIRST) : pick(MALE_FIRST)} ${pick(LAST_NAMES)}`,
      mobile: `01950-${String(500000 + i)}`,
      email: `emp.${i + 1}${DEMO_EMAIL_DOMAIN}`,
      nid: `990000${String(100001 + i)}`,
      designation,
      department,
      workType: "office" as const,
      joinDate: daysShift(now, -randInt(120, 900)),
      basicSalary,
      houseRent,
      medical,
      conveyance,
      balance: 0,
      isActive: true,
      notes: "[SHUKRAN-DEMO] Travel agency staff",
    };
  });
  await Contact.insertMany(employeesBulk);

  // 3 months of attendance (~60 workdays x 20 staff = 1,200 rows)
  const attBulk = [];
  for (let d = 0; d < 90; d++) {
    const day = daysShift(now, -d);
    if (day.getDay() === 5) continue; // Friday holiday
    const dk = ymd(day);
    for (let eIdx = 0; eIdx < employeesBulk.length; eIdx++) {
      const emp = employeesBulk[eIdx]!;
      const st = (d + eIdx) % 23 === 0 ? "leave" : (d + eIdx) % 31 === 0 ? "absent" : "present";
      const punchIn = st === "present" ? new Date(`${dk}T09:${String((eIdx * 3) % 20).padStart(2, "0")}:00+06:00`) : undefined;
      const punchOut = st === "present" ? new Date(`${dk}T18:${String((eIdx * 2) % 25).padStart(2, "0")}:00+06:00`) : undefined;
      attBulk.push({
        employeeId: emp._id,
        employeeName: emp.name,
        dateKey: dk,
        punchIn,
        punchOut,
        minutes: st === "present" ? 540 : 0,
        status: st,
        source: "office",
        note: "[SHUKRAN-DEMO]",
      });
    }
  }
  await Attendance.insertMany(attBulk);

  await EmployeeLeave.insertMany(
    employeesBulk.slice(0, 8).map((emp, idx) => ({
      employeeId: emp._id,
      employeeName: emp.name,
      leaveType: idx % 2 === 0 ? "casual" : "sick",
      from: daysShift(now, -(idx + 3) * 4),
      to: daysShift(now, -(idx + 3) * 4 + 1),
      days: 2,
      reason: "[SHUKRAN-DEMO] Approved personal/medical leave",
      status: idx < 6 ? "approved" : "pending",
      createdBy: adminUser._id,
    })),
  );

  const payrollKeys = ["2026-09", "2026-10", "2026-11"];
  const payslipBulk = [];
  for (const pk of payrollKeys) {
    const bounds = periodBounds(pk);
    const label = periodLabelFromKey(pk);
    for (let eIdx = 0; eIdx < employeesBulk.length; eIdx++) {
      const emp = employeesBulk[eIdx]!;
      const totals = computePayrollTotals({
        ...EMPTY_COMPONENTS,
        basicSalary: emp.basicSalary,
        houseRent: emp.houseRent,
        medical: emp.medical,
        conveyance: emp.conveyance,
        overtime: eIdx % 4 === 0 ? 2000 : 0,
        bonus: pk === "2026-11" && eIdx % 3 === 0 ? 3000 : 0,
      });
      payslipBulk.push({
        slipNo: `SHU-PAYSLIP-D-${pk}-${String(eIdx + 1).padStart(2, "0")}`,
        employeeId: emp._id,
        employeeName: emp.name,
        periodKey: pk,
        periodLabel: label,
        periodFrom: bounds.from,
        periodTo: bounds.to,
        basicSalary: emp.basicSalary,
        houseRent: emp.houseRent,
        medical: emp.medical,
        conveyance: emp.conveyance,
        overtime: eIdx % 4 === 0 ? 2000 : 0,
        bonus: pk === "2026-11" && eIdx % 3 === 0 ? 3000 : 0,
        allowances: totals.allowances,
        deductions: totals.deductions,
        netPay: totals.netPay,
        status: pk === "2026-11" && eIdx > 14 ? "draft" : "paid",
        paymentMethod: "bank",
        paidAt: pk === "2026-11" && eIdx > 14 ? undefined : bounds.to,
        note: `[SHUKRAN-DEMO] Salary period ${label}`,
        createdBy: adminUser._id,
      });
    }
  }
  await Payslip.insertMany(payslipBulk);

  // Seed 14 realistic Air Tickets & Manifest records + customer/vendor ledger movements
  const airTicketsSeedRes = await seedAirTicketsDemoData({
    actorId: String(adminUser._id),
    actorName: adminUser.name,
  });

  // Sync TravelCounter sequence values past all demo codes
  await Promise.all([
    TravelCounter.updateOne({ _id: "travel_pax_code" }, { $set: { seq: 500 } }, { upsert: true }),
    TravelCounter.updateOne({ _id: "travel_agent_code" }, { $set: { seq: 100 } }, { upsert: true }),
    TravelCounter.updateOne({ _id: "travel_vendor_code" }, { $set: { seq: 100 } }, { upsert: true }),
    TravelCounter.updateOne({ _id: "travel_invoice_no" }, { $set: { seq: 1000 } }, { upsert: true }),
    TravelCounter.updateOne({ _id: "travel_payment_no" }, { $set: { seq: 1000 } }, { upsert: true }),
    TravelCounter.updateOne({ _id: "travel_vendor_bill_no" }, { $set: { seq: 1000 } }, { upsert: true }),
    TravelCounter.updateOne({ _id: "travel_vendor_pay_no" }, { $set: { seq: 1000 } }, { upsert: true }),
    TravelCounter.updateOne({ _id: "travel_expense_no" }, { $set: { seq: 500 } }, { upsert: true }),
  ]);

  await TravelAuditLog.create({
    module: "demo_seed",
    entityType: "System",
    entityId: DEMO_SEED_TAG,
    action: "seed_complete",
    summary: "Seeded complete isolated Shukran Air International ERP demo dataset",
    actorId: adminUser._id,
    actorName: adminUser.name,
  });

  // Final financial reconciliation readout from DB
  const [invAgg, payAgg, vbAgg, vpAgg, expAgg] = await Promise.all([
    TravelInvoice.aggregate([{ $match: { isVoided: false } }, { $group: { _id: null, total: { $sum: "$totalAmount" }, paid: { $sum: "$paidAmount" }, due: { $sum: "$outstandingAmount" } } }]),
    TravelPayment.aggregate([{ $match: { isReversed: false } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
    VendorBill.aggregate([{ $match: { isVoided: false } }, { $group: { _id: null, total: { $sum: "$totalCost" }, paid: { $sum: "$paidAmount" }, due: { $sum: "$outstandingAmount" } } }]),
    VendorPayment.aggregate([{ $match: { isReversed: false } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
    TravelExpense.aggregate([{ $match: { isVoided: false } }, { $group: { _id: null, total: { $sum: "$amount" } } }]),
  ]);

  const totalInvoiced = roundMoney(invAgg[0]?.total || 0);
  const totalCollected = roundMoney(payAgg[0]?.total || 0);
  const customerDue = roundMoney(invAgg[0]?.due || 0);
  const vendorCost = roundMoney(vbAgg[0]?.total || 0);
  const vendorPaid = roundMoney(vpAgg[0]?.total || 0);
  const vendorDue = roundMoney(vbAgg[0]?.due || 0);
  const opExpenses = roundMoney(expAgg[0]?.total || 0);
  const grossProfit = roundMoney(totalInvoiced - vendorCost);
  const netProfit = roundMoney(grossProfit - opExpenses);

  return {
    ok: true,
    env,
    seedTag: DEMO_SEED_TAG,
    counts: {
      packages: await TravelPackage.countDocuments(),
      workPurposes: await WorkPurpose.countDocuments({ isActive: true }),
      agents: await TravelAgent.countDocuments({ isDeleted: false }),
      vendors: await TravelVendor.countDocuments({ isDeleted: false }),
      passengers: await Passenger.countDocuments({ isDeleted: false }),
      passengerTasks: await PassengerTask.countDocuments(),
      umrahGroups: await UmrahGroup.countDocuments({ isDeleted: false }),
      umrahMembers: await UmrahGroupMember.countDocuments(),
      hajjSeasons: await HajjSeason.countDocuments(),
      hajjRegistrations: await HajjRegistration.countDocuments(),
      invoices: await TravelInvoice.countDocuments({ isVoided: false }),
      customerPayments: await TravelPayment.countDocuments({ isReversed: false }),
      vendorBills: await VendorBill.countDocuments({ isVoided: false }),
      vendorPayments: await VendorPayment.countDocuments({ isReversed: false }),
      airTickets: airTicketsSeedRes.totalDemoTickets ?? 0,
      travelExpenses: await TravelExpense.countDocuments({ isVoided: false }),
      purchases: await Purchase.countDocuments(),
      crmLeads: await Lead.countDocuments(),
      employees: await Contact.countDocuments({ type: "employee", isActive: true }),
      attendance: await Attendance.countDocuments(),
      payslips: await Payslip.countDocuments(),
    },
    reconciliation: {
      totalInvoiced,
      totalCollected,
      customerDue,
      vendorCost,
      vendorPaid,
      vendorDue,
      opExpenses,
      grossProfit,
      netProfit,
      invoicePaidMatchesReceipts: Math.abs((invAgg[0]?.paid || 0) - totalCollected) < 0.05,
      billPaidMatchesPayments: Math.abs((vbAgg[0]?.paid || 0) - vendorPaid) < 0.05,
    },
  };
}
