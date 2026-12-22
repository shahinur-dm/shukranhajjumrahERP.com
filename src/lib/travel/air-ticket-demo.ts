import { connectDB } from "@/lib/db";
import { businessDateString } from "@/lib/travel/flights";
import {
  createAirTicket,
  recordAirTicketPayment,
  recordAirTicketRefund,
  updateAirTicket,
} from "@/lib/travel/air-ticket-service";
import type { AirTicketStatus, AirTicketTripType } from "@/lib/travel/air-ticket-constants";
import { Account } from "@/models";
import { AirTicket, AirTicketTransaction } from "@/models/air-tickets";
import { Passenger, PassengerTask, TravelAgent, TravelVendor } from "@/models/travel";

const DEMO_IDEMPOTENCY_PREFIX = "shukran-demo-v2:air-ticket:";

function shiftIsoDate(baseYmd: string, deltaDays: number): string {
  const [y, m, d] = baseYmd.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

type DemoTicketSpec = {
  slot: string;
  dayOffset: number;
  dep: string;
  dst: string;
  tripType?: AirTicketTripType;
  sectorNote?: string;
  airline: string;
  vendorKeyword: string;
  flightNumber: string;
  departureTime: string;
  arrivalTime?: string;
  terminal?: string;
  travelClass: string;
  pnr: string;
  ticketNumber?: string;
  status: AirTicketStatus;
  salePrice: number;
  serviceCharge?: number;
  discount?: number;
  vendorPurchasePrice: number;
  customerPaid?: number;
  customerPayMethod?: "cash" | "bank";
  vendorPaid?: number;
  vendorPayMethod?: "cash" | "bank";
  reissueFee?: number;
  reissuePnr?: string;
  refundCustomerAmount?: number;
  cancelAfterCreate?: boolean;
  useDirectClient?: boolean;
  notes: string;
};

const DEMO_TICKET_SPECS: DemoTicketSpec[] = [
  {
    slot: "01",
    dayOffset: 0,
    dep: "DAC",
    dst: "JED",
    sectorNote: "Direct",
    airline: "Saudia",
    vendorKeyword: "saudi",
    flightNumber: "SV-805",
    departureTime: "21:45 LT",
    arrivalTime: "01:30 +1",
    terminal: "Terminal 1",
    travelClass: "Economy (V)",
    pnr: "W47K9L",
    ticketNumber: "065-2490182410",
    status: "issued",
    salePrice: 85000,
    vendorPurchasePrice: 70000,
    customerPaid: 60000,
    customerPayMethod: "bank",
    vendorPaid: 50000,
    vendorPayMethod: "bank",
    notes: "[DEMO] Today departure Umrah & worker Jeddah sector — partial due open",
  },
  {
    slot: "02",
    dayOffset: 0,
    dep: "DAC",
    dst: "RUH",
    sectorNote: "Direct",
    airline: "Flynas",
    vendorKeyword: "first_trip",
    flightNumber: "XY-987",
    departureTime: "18:30 LT",
    terminal: "Terminal 2",
    travelClass: "Economy Plus (W)",
    pnr: "M55L8Q",
    ticketNumber: "593-9481928410",
    status: "confirmed",
    salePrice: 79000,
    vendorPurchasePrice: 64500,
    customerPaid: 39000,
    customerPayMethod: "cash",
    vendorPaid: 64500,
    vendorPayMethod: "bank",
    notes: "[DEMO] Today Riyadh worker confirmation — 40k receivable balance",
  },
  {
    slot: "03",
    dayOffset: 1,
    dep: "DAC",
    dst: "DXB",
    tripType: "round_trip",
    sectorNote: "30D Return",
    airline: "Emirates",
    vendorKeyword: "flylokal",
    flightNumber: "EK-583",
    departureTime: "10:15 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (Flex)",
    pnr: "P87XLM",
    ticketNumber: "176-9018274192",
    status: "issued",
    salePrice: 112000,
    vendorPurchasePrice: 95000,
    customerPaid: 112000,
    customerPayMethod: "bank",
    vendorPaid: 95000,
    vendorPayMethod: "bank",
    notes: "[DEMO] Tomorrow Dubai round-trip sector — fully settled",
  },
  {
    slot: "04",
    dayOffset: 1,
    dep: "DAC",
    dst: "JED",
    sectorNote: "Direct",
    airline: "Biman Bangladesh Airlines",
    vendorKeyword: "biman",
    flightNumber: "BG-035",
    departureTime: "14:20 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (Y)",
    pnr: "K92PQ8",
    ticketNumber: "997-2401198801",
    status: "issued",
    salePrice: 82500,
    serviceCharge: 2500,
    vendorPurchasePrice: 68000,
    customerPaid: 50000,
    customerPayMethod: "cash",
    vendorPaid: 40000,
    vendorPayMethod: "bank",
    notes: "[DEMO] Tomorrow Biman Jeddah sector — customer & vendor partial settlement",
  },
  {
    slot: "05",
    dayOffset: 2,
    dep: "DAC",
    dst: "DOH",
    sectorNote: "Direct",
    airline: "Qatar Airways",
    vendorKeyword: "first_trip",
    flightNumber: "QR-641",
    departureTime: "19:10 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (O)",
    pnr: "Y62KOP",
    status: "booked",
    salePrice: 68000,
    vendorPurchasePrice: 55000,
    useDirectClient: true,
    notes: "[DEMO] Doha worker booking awaiting ticket issuance & full payment",
  },
  {
    slot: "06",
    dayOffset: 3,
    dep: "DAC",
    dst: "MED",
    sectorNote: "Direct",
    airline: "Saudia",
    vendorKeyword: "saudi",
    flightNumber: "SV-811",
    departureTime: "01:15 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (U)",
    pnr: "R33MN2",
    ticketNumber: "065-1109384729",
    status: "issued",
    salePrice: 78000,
    vendorPurchasePrice: 64000,
    customerPaid: 78000,
    customerPayMethod: "bank",
    vendorPaid: 64000,
    vendorPayMethod: "bank",
    notes: "[DEMO] Madinah Umrah pilgrim arrival flight — settled",
  },
  {
    slot: "07",
    dayOffset: 4,
    dep: "DAC",
    dst: "RUH",
    sectorNote: "Direct",
    airline: "Biman Bangladesh Airlines",
    vendorKeyword: "biman",
    flightNumber: "BG-041",
    departureTime: "03:30 LT",
    terminal: "Terminal 2",
    travelClass: "Economy (K)",
    pnr: "N84QR1",
    ticketNumber: "997-8491028301",
    status: "issued",
    salePrice: 71000,
    vendorPurchasePrice: 60000,
    customerPaid: 60000,
    customerPayMethod: "bank",
    vendorPaid: 60000,
    vendorPayMethod: "bank",
    reissueFee: 3500,
    reissuePnr: "RE84Q2",
    notes: "[DEMO] Re-issued schedule with ৳3,500 date-change fee; prior 60k payment preserved",
  },
  {
    slot: "08",
    dayOffset: 6,
    dep: "DAC",
    dst: "KWI",
    sectorNote: "1 Stop",
    airline: "US-Bangla Airlines",
    vendorKeyword: "us-bangla",
    flightNumber: "BS-321",
    departureTime: "05:40 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (T)",
    pnr: "V10XXP",
    ticketNumber: "771-4829104928",
    status: "issued",
    salePrice: 64000,
    vendorPurchasePrice: 53000,
    customerPaid: 59000,
    customerPayMethod: "cash",
    vendorPaid: 53000,
    vendorPayMethod: "cash",
    notes: "[DEMO] Kuwait sector worker flight — small remaining receivable",
  },
  {
    slot: "09",
    dayOffset: 9,
    dep: "DAC",
    dst: "JED",
    sectorNote: "Direct",
    airline: "US-Bangla Airlines",
    vendorKeyword: "us-bangla",
    flightNumber: "BS-361",
    departureTime: "16:45 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (M)",
    pnr: "H44BZT",
    ticketNumber: "771-8812034410",
    status: "issued",
    salePrice: 88500,
    vendorPurchasePrice: 73500,
    customerPaid: 88500,
    customerPayMethod: "bank",
    vendorPaid: 40000,
    vendorPayMethod: "bank",
    useDirectClient: true,
    notes: "[DEMO] Direct pilgrim Jeddah flight — customer paid in full, vendor balance open",
  },
  {
    slot: "10",
    dayOffset: 12,
    dep: "DAC",
    dst: "DMM",
    sectorNote: "Via SHJ",
    airline: "Air Arabia",
    vendorKeyword: "air arabia",
    flightNumber: "G9-515",
    departureTime: "04:10 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (Value)",
    pnr: "A71G9X",
    status: "confirmed",
    salePrice: 62000,
    vendorPurchasePrice: 51000,
    customerPaid: 25000,
    customerPayMethod: "cash",
    notes: "[DEMO] Dammam worker charter booking — deposit received",
  },
  {
    slot: "11",
    dayOffset: 18,
    dep: "DAC",
    dst: "JED",
    sectorNote: "Direct",
    airline: "Saudia",
    vendorKeyword: "saudi",
    flightNumber: "SV-809",
    departureTime: "22:50 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (H)",
    pnr: "S90JED",
    ticketNumber: "065-8839201122",
    status: "issued",
    salePrice: 91000,
    vendorPurchasePrice: 76000,
    customerPaid: 45000,
    customerPayMethod: "bank",
    vendorPaid: 50000,
    vendorPayMethod: "bank",
    notes: "[DEMO] Upcoming Ramadan Umrah advance flight manifest",
  },
  {
    slot: "12",
    dayOffset: 24,
    dep: "DAC",
    dst: "DXB",
    sectorNote: "Direct",
    airline: "Emirates",
    vendorKeyword: "flylokal",
    flightNumber: "EK-585",
    departureTime: "19:30 LT",
    terminal: "Terminal 1",
    travelClass: "Economy (Saver)",
    pnr: "E24DXB",
    status: "booked",
    salePrice: 104000,
    vendorPurchasePrice: 89000,
    useDirectClient: true,
    notes: "[DEMO] Next-month Dubai booking — pending deposit",
  },
  {
    slot: "13",
    dayOffset: -2,
    dep: "DAC",
    dst: "RUH",
    sectorNote: "Direct",
    airline: "Biman Bangladesh Airlines",
    vendorKeyword: "biman",
    flightNumber: "BG-339",
    departureTime: "07:00 LT",
    terminal: "Terminal 1",
    travelClass: "Economy",
    pnr: "RF339A",
    ticketNumber: "997-5501928371",
    status: "issued",
    salePrice: 76000,
    vendorPurchasePrice: 63000,
    customerPaid: 50000,
    customerPayMethod: "cash",
    vendorPaid: 45000,
    vendorPayMethod: "bank",
    refundCustomerAmount: 35000,
    notes: "[DEMO] Visa stamping delay — refunded ৳35,000 cleanly with audit reversal",
  },
  {
    slot: "14",
    dayOffset: -5,
    dep: "DAC",
    dst: "SHJ",
    sectorNote: "Direct",
    airline: "Air Arabia",
    vendorKeyword: "air arabia",
    flightNumber: "G9-511",
    departureTime: "03:45 LT",
    terminal: "Terminal 1",
    travelClass: "Economy",
    pnr: "CN511Z",
    status: "booked",
    salePrice: 58000,
    vendorPurchasePrice: 48000,
    cancelAfterCreate: true,
    notes: "[DEMO] Cancelled prior to PNR expiry",
  },
];

export async function clearDemoAirTicketsData() {
  const demoTickets = await AirTicket.find({
    $or: [{ idempotencyKey: new RegExp(`^${DEMO_IDEMPOTENCY_PREFIX}`) }, { notes: /\[DEMO\]/ }],
  })
    .select("_id")
    .lean();
  const ids = demoTickets.map((d) => d._id);
  if (!ids.length) return { ticketsRemoved: 0, transactionsRemoved: 0 };
  const [txRes, tkRes] = await Promise.all([
    AirTicketTransaction.deleteMany({ ticketId: { $in: ids } }),
    AirTicket.deleteMany({ _id: { $in: ids } }),
  ]);
  return {
    ticketsRemoved: tkRes.deletedCount || 0,
    transactionsRemoved: txRes.deletedCount || 0,
  };
}

export async function seedAirTicketsDemoData(opts: {
  actorId: string;
  actorName: string;
  resetDemo?: boolean;
}) {
  await connectDB();

  if (opts.resetDemo) {
    await clearDemoAirTicketsData();
  }

  const existingDemoCount = await AirTicket.countDocuments({
    idempotencyKey: new RegExp(`^${DEMO_IDEMPOTENCY_PREFIX}`),
    isDeleted: false,
  });
  if (existingDemoCount >= DEMO_TICKET_SPECS.length) {
    return {
      ok: true,
      skipped: true,
      existingCount: existingDemoCount,
      created: 0,
    };
  }

  const [passengers, vendors, agents, bankAccount, openBmetTasks] = await Promise.all([
    Passenger.find({ isDeleted: false })
      .sort({ paxCode: 1, createdAt: 1 })
      .limit(60)
      .select("_id fullName passportNumber")
      .lean(),
    TravelVendor.find({ isDeleted: false }).sort({ createdAt: 1 }).lean(),
    TravelAgent.find({ isDeleted: false }).sort({ agentCode: 1 }).limit(15).lean(),
    Account.findOne({ type: "bank", isActive: true }).sort({ isSystem: 1, createdAt: 1 }).lean(),
    PassengerTask.find({
      taskType: "clearance",
      status: { $in: ["pending", "in_progress"] },
    })
      .select("passengerId")
      .limit(30)
      .lean(),
  ]);

  if (!passengers.length || !vendors.length) {
    return { ok: false, reason: "missing_passengers_or_vendors", created: 0 };
  }

  const bmetPaxIdSet = new Set(openBmetTasks.map((t) => String(t.passengerId)));
  const prioritizedPassengers = [
    ...passengers.filter((p) => bmetPaxIdSet.has(String(p._id))),
    ...passengers.filter((p) => !bmetPaxIdSet.has(String(p._id))),
  ];

  const airlineVendors = vendors.filter((v) => v.category === "airlines");
  const pickVendorFor = (keyword: string, idx: number) => {
    const match =
      airlineVendors.find((v) => String(v.name || "").toLowerCase().includes(keyword)) ||
      vendors.find((v) => String(v.name || "").toLowerCase().includes(keyword)) ||
      airlineVendors[idx % Math.max(1, airlineVendors.length)] ||
      vendors[0]!;
    return match;
  };

  const todayYmd = businessDateString();
  const bankAccountId = bankAccount ? String(bankAccount._id) : undefined;
  let created = 0;
  let reused = 0;

  for (let i = 0; i < DEMO_TICKET_SPECS.length; i++) {
    const spec = DEMO_TICKET_SPECS[i]!;
    const pax = prioritizedPassengers[i % prioritizedPassengers.length]!;
    const vendor = pickVendorFor(spec.vendorKeyword, i);
    const agent = spec.useDirectClient || !agents.length ? undefined : agents[i % agents.length];
    const idempotencyKey = `${DEMO_IDEMPOTENCY_PREFIX}${spec.slot}`;

    const resolvePayMethod = (requested?: "cash" | "bank") => {
      if (requested === "bank" && bankAccountId) {
        return { method: "bank" as const, bankAccountId, transactionRef: `AT-${spec.slot}-REF` };
      }
      return { method: "cash" as const, bankAccountId: undefined, transactionRef: undefined };
    };

    const createRes = await createAirTicket({
      passengerId: String(pax._id),
      agentId: agent ? String(agent._id) : undefined,
      clientType: agent ? "agent" : "direct",
      departureAirport: spec.dep,
      destinationAirport: spec.dst,
      tripType: spec.tripType || "one_way",
      sectorNote: spec.sectorNote || "Direct",
      airline: spec.airline,
      flightNumber: spec.flightNumber,
      flightDate: shiftIsoDate(todayYmd, spec.dayOffset),
      departureTime: spec.departureTime,
      arrivalTime: spec.arrivalTime,
      terminal: spec.terminal,
      travelClass: spec.travelClass,
      pnr: spec.pnr,
      ticketNumber: spec.ticketNumber,
      vendorId: String(vendor._id),
      salePrice: spec.salePrice,
      serviceCharge: spec.serviceCharge || 0,
      discount: spec.discount || 0,
      vendorPurchasePrice: spec.vendorPurchasePrice,
      status: spec.status,
      notes: spec.notes,
      idempotencyKey,
      actorId: opts.actorId,
      actorName: opts.actorName,
    });

    if (createRes.deduplicated) {
      reused++;
      continue;
    }

    created++;
    const ticketId = String(createRes.data._id);

    if (spec.customerPaid && spec.customerPaid > 0) {
      const pm = resolvePayMethod(spec.customerPayMethod);
      await recordAirTicketPayment({
        ticketId,
        side: "customer",
        amount: spec.customerPaid,
        method: pm.method,
        bankAccountId: pm.bankAccountId,
        transactionRef: pm.transactionRef,
        txDate: todayYmd,
        note: `[DEMO] Customer ticket payment (${pm.method.toUpperCase()})`,
        idempotencyKey: `${idempotencyKey}:cust-pay`,
        actorId: opts.actorId,
        actorName: opts.actorName,
      });
    }

    if (spec.vendorPaid && spec.vendorPaid > 0) {
      const pm = resolvePayMethod(spec.vendorPayMethod);
      await recordAirTicketPayment({
        ticketId,
        side: "vendor",
        amount: spec.vendorPaid,
        method: pm.method,
        bankAccountId: pm.bankAccountId,
        transactionRef: pm.transactionRef,
        txDate: todayYmd,
        note: `[DEMO] Vendor airline settlement (${pm.method.toUpperCase()})`,
        idempotencyKey: `${idempotencyKey}:vnd-pay`,
        actorId: opts.actorId,
        actorName: opts.actorName,
      });
    }

    if (spec.reissueFee && spec.reissuePnr) {
      await updateAirTicket({
        ticketId,
        status: "re_issued",
        pnr: spec.reissuePnr,
        additionalCharges: spec.reissueFee,
        actorId: opts.actorId,
        actorName: opts.actorName,
      });
    }

    if (spec.refundCustomerAmount && spec.refundCustomerAmount > 0) {
      await recordAirTicketRefund({
        ticketId,
        side: "customer",
        amount: spec.refundCustomerAmount,
        method: "cash",
        txDate: todayYmd,
        markTicketRefunded: true,
        note: "[DEMO] Refund issued due to visa delay",
        idempotencyKey: `${idempotencyKey}:cust-refund`,
        actorId: opts.actorId,
        actorName: opts.actorName,
      });
    }

    if (spec.cancelAfterCreate) {
      await updateAirTicket({
        ticketId,
        status: "cancelled",
        notes: `${spec.notes} — Cancelled cleanly`,
        actorId: opts.actorId,
        actorName: opts.actorName,
      });
    }
  }

  return {
    ok: true,
    created,
    reused,
    totalDemoTickets: await AirTicket.countDocuments({
      idempotencyKey: new RegExp(`^${DEMO_IDEMPOTENCY_PREFIX}`),
      isDeleted: false,
    }),
  };
}
