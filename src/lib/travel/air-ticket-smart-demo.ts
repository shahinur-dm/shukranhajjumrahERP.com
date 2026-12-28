import { AirTicket, AirTicketTransaction } from "@/models/air-tickets";
import { Passenger, PassengerTask, TravelAgent, TravelVendor } from "@/models/travel";
import { ensureTravelDefaults, nextTravelCode } from "@/lib/travel/defaults";
import { recomputeAirTicketBalances } from "@/lib/travel/air-ticket-service";
import { buildRouteLabel, type AirTicketStatus, type AirTicketTripType } from "@/lib/travel/air-ticket-constants";

const DEMO_TAG = "air_tickets_demo";

async function nextSafeCode(
  collection: { findOne: (filter: Record<string, unknown>) => { select: (proj: string) => { lean: () => Promise<unknown> } } },
  field: string,
  counterKey: string,
  prefix: string,
) {
  for (let i = 0; i < 40; i++) {
    const code = await nextTravelCode(counterKey, prefix);
    const exists = await collection.findOne({ [field]: code }).select("_id").lean();
    if (!exists) return code;
  }
  return `${prefix}-${Date.now().toString().slice(-6)}`;
}

function addDays(base: Date, days: number, hour = 23, minute = 15) {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, hour, minute, 0, 0);
}

export async function seedAirTicketSmartDemoData(actorId: string, actorName: string) {
  await ensureTravelDefaults();

  const existingCount = await AirTicket.countDocuments({
    isDeleted: false,
    demoSeedTag: DEMO_TAG,
  });
  if (existingCount > 0) {
    return { alreadySeeded: true, tickets: existingCount };
  }

  // 1. Ensure 3 realistic Airline/Consolidator Vendors
  const vendorDefs = [
    { name: "Skyline GDS Consolidators", category: "airlines", phone: "01711889911", country: "Bangladesh" },
    { name: "Al-Madinah Air Travels IATA", category: "ticket", phone: "01819776655", country: "Bangladesh" },
    { name: "Gulf Aviation Services", category: "airlines", phone: "01911665544", country: "UAE" },
  ];
  const vendors: Array<{ _id: unknown; name: string }> = [];
  for (const v of vendorDefs) {
    let doc = await TravelVendor.findOne({ name: v.name, isDeleted: false }).lean();
    if (!doc) {
      const code = await nextSafeCode(TravelVendor, "vendorCode", "travel_vendor_code", "VND");
      doc = (
        await TravelVendor.create({
          vendorCode: code,
          name: v.name,
          category: v.category,
          phone: v.phone,
          country: v.country,
          paymentTerms: "7 Days Settlement",
          status: "active",
          isDemoData: true,
          demoSeedTag: DEMO_TAG,
          createdBy: actorId,
        })
      ).toObject();
    }
    vendors.push({ _id: doc._id, name: doc.name });
  }

  // 2. Ensure 2 Sub-Agents
  const agentDefs = [
    { name: "Barakah Overseas Agency", phone: "01722334411", agentType: "local" as const, country: "Bangladesh" },
    { name: "Safa Marwa Travels (Sylhet)", phone: "01833445522", agentType: "local" as const, country: "Bangladesh" },
  ];
  const agents: Array<{ _id: unknown; name: string }> = [];
  for (const a of agentDefs) {
    let doc = await TravelAgent.findOne({ name: a.name, isDeleted: false }).lean();
    if (!doc) {
      const code = await nextSafeCode(TravelAgent, "agentCode", "travel_agent_code", "AGT");
      doc = (
        await TravelAgent.create({
          agentCode: code,
          name: a.name,
          agentType: a.agentType,
          country: a.country,
          phone: a.phone,
          whatsapp: a.phone,
          status: "active",
          isDemoData: true,
          demoSeedTag: DEMO_TAG,
          createdBy: actorId,
        })
      ).toObject();
    }
    agents.push({ _id: doc._id, name: doc.name });
  }

  // 3. Ensure 8 Demo Passengers + BMET/Medical/Ticket tasks
  const now = new Date();
  const paxDefs = [
    {
      fullName: "Md. Abdur Rahim",
      passportNumber: "EK0482911",
      mobile: "01711220011",
      destinationCountry: "Saudi Arabia",
      dob: new Date("1982-05-12"),
      exp: addDays(now, 950),
      agentIdx: -1,
      bmetStatus: "completed" as const,
      medStatus: "completed" as const,
    },
    {
      fullName: "Mrs. Amena Khatun",
      passportNumber: "BM0918273",
      mobile: "01819330022",
      destinationCountry: "Saudi Arabia",
      dob: new Date("1978-11-20"),
      exp: addDays(now, 820),
      agentIdx: -1,
      bmetStatus: "pending" as const,
      medStatus: "completed" as const,
    },
    {
      fullName: "Md. Jahangir Alam",
      passportNumber: "A14892034",
      mobile: "01755440033",
      destinationCountry: "UAE",
      dob: new Date("1991-03-08"),
      exp: addDays(now, 1120),
      agentIdx: 0,
      bmetStatus: "in_progress" as const,
      medStatus: "completed" as const,
    },
    {
      fullName: "Hafez Nurul Amin",
      passportNumber: "EJ0774122",
      mobile: "01911550044",
      destinationCountry: "Qatar",
      dob: new Date("1987-07-15"),
      exp: addDays(now, 740),
      agentIdx: 1,
      bmetStatus: "pending" as const,
      medStatus: "pending" as const,
    },
    {
      fullName: "Md. Sohel Rana",
      passportNumber: "BH0561290",
      mobile: "01677660055",
      destinationCountry: "Saudi Arabia",
      dob: new Date("1994-09-24"),
      exp: addDays(now, 1080),
      agentIdx: 0,
      bmetStatus: "completed" as const,
      medStatus: "completed" as const,
    },
    {
      fullName: "Md. Mizanur Rahman",
      passportNumber: "EL0239845",
      mobile: "01533770066",
      destinationCountry: "Saudi Arabia",
      dob: new Date("1989-01-19"),
      exp: addDays(now, 690),
      agentIdx: 1,
      bmetStatus: "pending" as const,
      medStatus: "completed" as const,
    },
    {
      fullName: "Dr. Mahbubur Rashid",
      passportNumber: "A08843192",
      mobile: "01712880077",
      destinationCountry: "Saudi Arabia",
      dob: new Date("1975-06-30"),
      exp: addDays(now, 1250),
      agentIdx: -1,
      bmetStatus: "completed" as const,
      medStatus: "completed" as const,
    },
    {
      fullName: "Md. Rakibul Hasan",
      passportNumber: "BK0391847",
      mobile: "01845990088",
      destinationCountry: "UAE",
      dob: new Date("1996-12-03"),
      exp: addDays(now, 880),
      agentIdx: -1,
      bmetStatus: "completed" as const,
      medStatus: "completed" as const,
    },
  ];

  const passengers: Array<{ _id: unknown; paxCode: string; fullName: string; passportNumber: string; mobile: string; agentIdx: number }> = [];
  for (const p of paxDefs) {
    let doc = await Passenger.findOne({ passportNumber: p.passportNumber, isDeleted: false }).lean();
    if (!doc) {
      const paxCode = await nextSafeCode(Passenger, "paxCode", "travel_pax_code", "PAX");
      doc = (
        await Passenger.create({
          paxCode,
          fullName: p.fullName,
          passportNumber: p.passportNumber,
          dateOfBirth: p.dob,
          ageCategory: "adult",
          gender: p.fullName.startsWith("Mrs.") ? "female" : "male",
          nationality: "Bangladeshi",
          destinationCountry: p.destinationCountry,
          mobile: p.mobile,
          passportExpiryDate: p.exp,
          clientType: p.agentIdx >= 0 ? "agent" : "direct",
          agentId: p.agentIdx >= 0 ? agents[p.agentIdx]._id : undefined,
          isDemoData: true,
          demoSeedTag: DEMO_TAG,
          createdBy: actorId,
        })
      ).toObject();

      await PassengerTask.insertMany(
        [
          { passengerId: doc._id, taskType: "medical", status: p.medStatus },
          { passengerId: doc._id, taskType: "clearance", status: p.bmetStatus },
          { passengerId: doc._id, taskType: "ticket", status: "in_progress" },
        ],
        { ordered: false },
      ).catch(() => null);
    }
    passengers.push({
      _id: doc._id,
      paxCode: String(doc.paxCode || ""),
      fullName: p.fullName,
      passportNumber: p.passportNumber,
      mobile: p.mobile,
      agentIdx: p.agentIdx,
    });
  }

  // 4. Create 8 realistic AirTicket records + transactions
  const ticketSpecs: Array<{
    paxIdx: number;
    vendorIdx: number;
    dep: string;
    dst: string;
    tripType: AirTicketTripType;
    sectorNote: string;
    airline: string;
    flightNumber: string;
    dayOffset: number;
    depTime: string;
    arrTime: string;
    terminal: string;
    travelClass: string;
    pnr: string;
    ticketNumber: string;
    salePrice: number;
    serviceCharge: number;
    vendorCost: number;
    status: AirTicketStatus;
    custPaid: number;
    custRefund: number;
    vndPaid: number;
    vndRefund: number;
    notes: string;
  }> = [
    {
      paxIdx: 0,
      vendorIdx: 0,
      dep: "DAC",
      dst: "JED",
      tripType: "round_trip",
      sectorNote: "Direct Umrah",
      airline: "Saudia",
      flightNumber: "SV-805",
      dayOffset: 0,
      depTime: "22:45",
      arrTime: "03:20",
      terminal: "Terminal 1",
      travelClass: "Economy",
      pnr: "SV8K9L",
      ticketNumber: "065-2481904412",
      salePrice: 92000,
      serviceCharge: 2000,
      vendorCost: 79000,
      status: "issued",
      custPaid: 94000,
      custRefund: 0,
      vndPaid: 79000,
      vndRefund: 0,
      notes: "VIP Umrah Pilgrim — wheelchair confirmed at JED",
    },
    {
      paxIdx: 1,
      vendorIdx: 1,
      dep: "DAC",
      dst: "JED",
      tripType: "one_way",
      sectorNote: "Direct",
      airline: "Biman Bangladesh Airlines",
      flightNumber: "BG-335",
      dayOffset: 1,
      depTime: "19:30",
      arrTime: "00:10",
      terminal: "Terminal 2",
      travelClass: "Economy Flex",
      pnr: "BG4M7Q",
      ticketNumber: "997-5102938471",
      salePrice: 84000,
      serviceCharge: 1000,
      vendorCost: 72000,
      status: "issued",
      custPaid: 55000,
      custRefund: 0,
      vndPaid: 40000,
      vndRefund: 0,
      notes: "Tomorrow flight — collect remaining ৳30,000 before check-in",
    },
    {
      paxIdx: 2,
      vendorIdx: 2,
      dep: "DAC",
      dst: "DXB",
      tripType: "one_way",
      sectorNote: "Direct Worker",
      airline: "Emirates",
      flightNumber: "EK-583",
      dayOffset: 3,
      depTime: "01:40",
      arrTime: "05:05",
      terminal: "Terminal 1",
      travelClass: "Economy",
      pnr: "EK9P2X",
      ticketNumber: "176-3392018475",
      salePrice: 66000,
      serviceCharge: 2000,
      vendorCost: 56500,
      status: "confirmed",
      custPaid: 0,
      custRefund: 0,
      vndPaid: 56500,
      vndRefund: 0,
      notes: "Sub-agent worker manifest — BMET smart card verification ongoing",
    },
    {
      paxIdx: 3,
      vendorIdx: 0,
      dep: "DAC",
      dst: "DOH",
      tripType: "round_trip",
      sectorNote: "Direct",
      airline: "Qatar Airways",
      flightNumber: "QR-639",
      dayOffset: 5,
      depTime: "03:15",
      arrTime: "06:25",
      terminal: "Terminal 1",
      travelClass: "Business",
      pnr: "QR7T4W",
      ticketNumber: "",
      salePrice: 185000,
      serviceCharge: 5000,
      vendorCost: 162000,
      status: "booked",
      custPaid: 75000,
      custRefund: 0,
      vndPaid: 0,
      vndRefund: 0,
      notes: "Time-limit PNR hold — awaiting final ticket number issuance",
    },
    {
      paxIdx: 4,
      vendorIdx: 1,
      dep: "DAC",
      dst: "RUH",
      tripType: "one_way",
      sectorNote: "1 Stop JED",
      airline: "Flynas",
      flightNumber: "XY-412",
      dayOffset: 7,
      depTime: "14:20",
      arrTime: "19:45",
      terminal: "Terminal 1",
      travelClass: "Economy",
      pnr: "XY3N8B",
      ticketNumber: "593-8192034811",
      salePrice: 58000,
      serviceCharge: 1500,
      vendorCost: 49000,
      status: "issued",
      custPaid: 59500,
      custRefund: 0,
      vndPaid: 49000,
      vndRefund: 0,
      notes: "Employment visa ticket — BMET cleared",
    },
    {
      paxIdx: 5,
      vendorIdx: 0,
      dep: "DAC",
      dst: "RUH",
      tripType: "one_way",
      sectorNote: "Direct",
      airline: "US-Bangla Airlines",
      flightNumber: "BS-361",
      dayOffset: 11,
      depTime: "16:10",
      arrTime: "20:55",
      terminal: "Terminal 2",
      travelClass: "Economy Plus (W)",
      pnr: "BS6R1Z",
      ticketNumber: "310-7748291032",
      salePrice: 62000,
      serviceCharge: 1500,
      vendorCost: 53000,
      status: "re_issued",
      custPaid: 45000,
      custRefund: 0,
      vndPaid: 53000,
      vndRefund: 0,
      notes: "Re-issued after passport renewal update",
    },
    {
      paxIdx: 6,
      vendorIdx: 0,
      dep: "DAC",
      dst: "MED",
      tripType: "round_trip",
      sectorNote: "Direct Madinah",
      airline: "Saudia",
      flightNumber: "SV-803",
      dayOffset: -2,
      depTime: "21:15",
      arrTime: "01:50",
      terminal: "Terminal 1",
      travelClass: "Economy",
      pnr: "SV2D5V",
      ticketNumber: "065-8812039455",
      salePrice: 96000,
      serviceCharge: 2000,
      vendorCost: 83000,
      status: "issued",
      custPaid: 98000,
      custRefund: 0,
      vndPaid: 83000,
      vndRefund: 0,
      notes: "Departed smoothly — Madinah direct arrival",
    },
    {
      paxIdx: 7,
      vendorIdx: 2,
      dep: "DAC",
      dst: "SHJ",
      tripType: "one_way",
      sectorNote: "Direct",
      airline: "Air Arabia",
      flightNumber: "G9-515",
      dayOffset: 14,
      depTime: "09:40",
      arrTime: "13:15",
      terminal: "Terminal 1",
      travelClass: "Economy",
      pnr: "G95H2C",
      ticketNumber: "514-9012837461",
      salePrice: 44000,
      serviceCharge: 1000,
      vendorCost: 38000,
      status: "refunded",
      custPaid: 45000,
      custRefund: 40000,
      vndPaid: 38000,
      vndRefund: 36000,
      notes: "Passenger cancelled travel — airline refund processed (৳3,000 service fee retained)",
    },
  ];

  let createdTickets = 0;
  let createdTxs = 0;

  for (const spec of ticketSpecs) {
    const pax = passengers[spec.paxIdx];
    const vendor = vendors[spec.vendorIdx];
    const agent = pax.agentIdx >= 0 ? agents[pax.agentIdx] : null;
    const ticketCode = await nextSafeCode(AirTicket, "ticketCode", "travel_air_ticket_no", "TKT");
    const flightDate = addDays(now, spec.dayOffset, 22, 0);
    const isConfirmed = ["confirmed", "issued", "re_issued"].includes(spec.status);
    const isIssued = ["issued", "re_issued"].includes(spec.status);

    const doc = await AirTicket.create({
      ticketCode,
      passengerId: pax._id,
      passengerName: pax.fullName,
      passportNumber: pax.passportNumber,
      contactNumber: pax.mobile,
      nationality: "Bangladeshi",
      paxCode: pax.paxCode,
      clientType: agent ? "agent" : "direct",
      agentId: agent ? agent._id : null,
      agentName: agent ? agent.name : "Direct Client",
      departureAirport: spec.dep,
      destinationAirport: spec.dst,
      route: buildRouteLabel(spec.dep, spec.dst),
      tripType: spec.tripType,
      sectorNote: spec.sectorNote,
      airline: spec.airline,
      flightNumber: spec.flightNumber,
      flightDate,
      departureTime: spec.depTime,
      arrivalTime: spec.arrTime,
      terminal: spec.terminal,
      travelClass: spec.travelClass,
      pnr: spec.pnr,
      airlinesPnr: spec.pnr,
      issuedBy: vendor.name,
      ticketNumber: spec.ticketNumber,
      vendorId: vendor._id,
      vendorName: vendor.name,
      billingMode: "standalone",
      salePrice: spec.salePrice,
      serviceCharge: spec.serviceCharge,
      additionalCharges: 0,
      discount: 0,
      customerTotalAmount: spec.salePrice + spec.serviceCharge,
      vendorPurchasePrice: spec.vendorCost,
      vendorCharges: 0,
      vendorTotalPayable: spec.vendorCost,
      status: spec.status,
      confirmedAt: isConfirmed ? now : null,
      issuedAt: isIssued ? now : null,
      refundedAt: spec.status === "refunded" ? now : null,
      notes: spec.notes,
      history: [
        {
          action: "create",
          summary: `Issued/seeded ticket ${ticketCode} (${spec.dep} -> ${spec.dst}, PNR ${spec.pnr})`,
          changedBy: actorId,
          changedByName: actorName,
          changedAt: now,
        },
      ],
      isDemoData: true,
      demoSeedTag: DEMO_TAG,
      createdBy: actorId,
      updatedBy: actorId,
    });

    const addTx = async (side: "customer" | "vendor", txType: "payment" | "refund", amount: number, note: string) => {
      if (amount <= 0) return;
      const txNo = await nextSafeCode(AirTicketTransaction, "txNo", "travel_air_ticket_tx_no", "TTX");
      await AirTicketTransaction.create({
        txNo,
        ticketId: doc._id,
        passengerId: pax._id,
        vendorId: vendor._id,
        agentId: agent ? agent._id : null,
        side,
        txType,
        amount,
        method: side === "vendor" ? "bank" : "cash",
        bankAccountLabel: side === "vendor" ? "Demo Settlement Account" : "Cash in Hand (Demo)",
        receivedById: actorId,
        receivedByName: actorName,
        txDate: now,
        note,
        postToWallet: false,
        isDemoData: true,
        createdBy: actorId,
      });
      createdTxs += 1;
    };

    await addTx("customer", "payment", spec.custPaid, `Customer payment on ${ticketCode}`);
    await addTx("customer", "refund", spec.custRefund, `Customer refund on ${ticketCode}`);
    await addTx("vendor", "payment", spec.vndPaid, `Vendor settlement to ${vendor.name}`);
    await addTx("vendor", "refund", spec.vndRefund, `Vendor refund recovery from ${vendor.name}`);

    await recomputeAirTicketBalances(doc._id);
    createdTickets += 1;
  }

  return {
    alreadySeeded: false,
    tickets: createdTickets,
    transactions: createdTxs,
    passengers: passengers.length,
    vendors: vendors.length,
  };
}

export async function clearAirTicketSmartDemoData() {
  const demoTickets = await AirTicket.find({
    $or: [{ isDemoData: true }, { demoSeedTag: DEMO_TAG }],
  })
    .select("_id")
    .lean();
  const ticketIds = demoTickets.map((t) => t._id);

  const demoPax = await Passenger.find({
    $or: [{ isDemoData: true }, { demoSeedTag: DEMO_TAG }],
  })
    .select("_id")
    .lean();
  const paxIds = demoPax.map((p) => p._id);

  const [txRes, tktRes, taskRes, paxRes, agtRes, vndRes] = await Promise.all([
    AirTicketTransaction.deleteMany({
      $or: [{ isDemoData: true }, ...(ticketIds.length ? [{ ticketId: { $in: ticketIds } }] : [])],
    }),
    AirTicket.deleteMany({ $or: [{ isDemoData: true }, { demoSeedTag: DEMO_TAG }] }),
    paxIds.length ? PassengerTask.deleteMany({ passengerId: { $in: paxIds } }) : Promise.resolve({ deletedCount: 0 }),
    Passenger.deleteMany({ $or: [{ isDemoData: true }, { demoSeedTag: DEMO_TAG }] }),
    TravelAgent.deleteMany({ demoSeedTag: DEMO_TAG }),
    TravelVendor.deleteMany({ demoSeedTag: DEMO_TAG }),
  ]);

  return {
    ticketsDeleted: tktRes.deletedCount || 0,
    transactionsDeleted: txRes.deletedCount || 0,
    tasksDeleted: taskRes.deletedCount || 0,
    passengersDeleted: paxRes.deletedCount || 0,
    agentsDeleted: agtRes.deletedCount || 0,
    vendorsDeleted: vndRes.deletedCount || 0,
  };
}
