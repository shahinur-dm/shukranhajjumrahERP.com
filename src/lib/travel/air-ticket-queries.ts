import mongoose from "mongoose";
import { roundMoney } from "@/lib/travel/money";
import { businessDateString, businessDayBounds } from "@/lib/travel/flights";
import {
  ACTIVE_TICKET_STATUSES,
  ISSUED_TICKET_STATUSES,
  type AirTicketBillingMode,
  type AirTicketStatus,
} from "@/lib/travel/air-ticket-constants";
import { AirTicket, AirTicketTransaction } from "@/models/air-tickets";
import { Passenger, PassengerTask, TravelAgent, TravelInvoice, TravelVendor } from "@/models/travel";

export type AirTicketLean = {
  _id: unknown;
  ticketCode: string;
  passengerId: unknown;
  passengerName: string;
  passportNumber: string;
  contactNumber?: string;
  nationality?: string;
  paxCode?: string;
  clientType: string;
  agentId?: unknown;
  agentName?: string;
  departureAirport: string;
  destinationAirport: string;
  route: string;
  tripType: string;
  sectorNote?: string;
  airline: string;
  flightNumber: string;
  flightDate: Date;
  departureTime?: string;
  arrivalTime?: string;
  terminal?: string;
  travelClass?: string;
  pnr: string;
  gdsPnr?: string;
  airlinesPnr?: string;
  issuedBy?: string;
  ticketNumber?: string;
  flightSegmentId?: unknown;
  vendorId: unknown;
  vendorName: string;
  billingMode?: AirTicketBillingMode;
  linkedInvoiceId?: unknown;
  linkedInvoiceNo?: string;
  salePrice: number;
  serviceCharge: number;
  additionalCharges: number;
  discount: number;
  customerTotalAmount: number;
  customerPaidAmount: number;
  customerRefundedAmount: number;
  customerDueAmount: number;
  customerPaymentStatus: string;
  vendorPurchasePrice: number;
  vendorCharges: number;
  vendorTotalPayable: number;
  vendorPaidAmount: number;
  vendorRefundedAmount: number;
  vendorDueAmount: number;
  vendorPaymentStatus: string;
  grossProfit: number;
  status: AirTicketStatus;
  confirmedAt?: Date | null;
  issuedAt?: Date | null;
  reissuedFromTicketId?: unknown;
  cancelledAt?: Date | null;
  refundedAt?: Date | null;
  cancellationReason?: string;
  notes?: string;
  isDemoData?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export type AirTicketQuery = {
  q?: string;
  from?: string;
  to?: string;
  airline?: string;
  vendorId?: string;
  agentId?: string;
  status?: string;
  unsettledDueOnly?: boolean;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  page?: number;
  limit?: number;
  all?: boolean;
};

function serializeTicket(t: AirTicketLean, clearanceStatus?: string) {
  return {
    id: String(t._id),
    ticketCode: t.ticketCode,
    passengerId: String(t.passengerId),
    passengerName: t.passengerName,
    passportNumber: t.passportNumber,
    contactNumber: t.contactNumber || "",
    nationality: t.nationality || "Bangladeshi",
    paxCode: t.paxCode || "",
    clientType: t.clientType,
    agentId: t.agentId ? String(t.agentId) : "",
    agentName: t.agentName || "Direct Client",
    departureAirport: t.departureAirport,
    destinationAirport: t.destinationAirport,
    route: t.route,
    tripType: t.tripType,
    sectorNote: t.sectorNote || "Direct",
    airline: t.airline,
    flightNumber: t.flightNumber,
    flightDate: t.flightDate ? new Date(t.flightDate).toISOString() : "",
    departureTime: t.departureTime || "",
    arrivalTime: t.arrivalTime || "",
    terminal: t.terminal || "",
    travelClass: t.travelClass || "Economy",
    pnr: t.pnr,
    gdsPnr: t.gdsPnr || "",
    airlinesPnr: t.airlinesPnr || t.pnr,
    issuedBy: t.issuedBy || t.vendorName || "",
    ticketNumber: t.ticketNumber || "",
    vendorId: String(t.vendorId),
    vendorName: t.vendorName,
    billingMode: (t.billingMode === "package_included" ? "package_included" : "standalone") as AirTicketBillingMode,
    linkedInvoiceId: t.linkedInvoiceId ? String(t.linkedInvoiceId) : "",
    linkedInvoiceNo: t.linkedInvoiceNo || "",
    salePrice: roundMoney(t.salePrice),
    serviceCharge: roundMoney(t.serviceCharge),
    additionalCharges: roundMoney(t.additionalCharges),
    discount: roundMoney(t.discount),
    customerTotalAmount: roundMoney(t.customerTotalAmount),
    customerPaidAmount: roundMoney(t.customerPaidAmount),
    customerRefundedAmount: roundMoney(t.customerRefundedAmount),
    customerDueAmount: roundMoney(t.customerDueAmount),
    customerPaymentStatus: t.customerPaymentStatus,
    vendorPurchasePrice: roundMoney(t.vendorPurchasePrice),
    vendorCharges: roundMoney(t.vendorCharges),
    vendorTotalPayable: roundMoney(t.vendorTotalPayable),
    vendorPaidAmount: roundMoney(t.vendorPaidAmount),
    vendorRefundedAmount: roundMoney(t.vendorRefundedAmount),
    vendorDueAmount: roundMoney(t.vendorDueAmount),
    vendorPaymentStatus: t.vendorPaymentStatus,
    grossProfit: roundMoney(t.grossProfit),
    status: t.status,
    confirmedAt: t.confirmedAt ? new Date(t.confirmedAt).toISOString() : null,
    issuedAt: t.issuedAt ? new Date(t.issuedAt).toISOString() : null,
    reissuedFromTicketId: t.reissuedFromTicketId ? String(t.reissuedFromTicketId) : null,
    cancellationReason: t.cancellationReason || "",
    notes: t.notes || "",
    clearanceStatus: clearanceStatus || "pending",
    isDemoData: Boolean(t.isDemoData),
    createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : "",
  };
}

function addDaysStr(base: string, days: number) {
  const [y, m, d] = base.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export async function queryAirTicketRegistry(params: AirTicketQuery) {
  const todayStr = businessDateString(new Date());
  const todayBounds = businessDayBounds(todayStr);

  const [allActiveAndHistory, vendors, agents, passengers, packageInvoices] = await Promise.all([
    AirTicket.find({ isDeleted: false }).sort({ flightDate: 1, createdAt: -1 }).lean() as Promise<AirTicketLean[]>,
    TravelVendor.find({ isDeleted: false }).select("_id name vendorCode category status").sort({ name: 1 }).lean() as Promise<
      Array<{ _id: unknown; name: string; vendorCode?: string; category?: string; status?: string }>
    >,
    TravelAgent.find({ isDeleted: false }).select("_id name agentCode status").sort({ name: 1 }).lean() as Promise<
      Array<{ _id: unknown; name: string; agentCode?: string; status?: string }>
    >,
    Passenger.find({ isDeleted: false })
      .select("_id paxCode fullName passportNumber mobile nationality clientType agentId")
      .sort({ createdAt: -1 })
      .limit(500)
      .lean() as Promise<
      Array<{
        _id: unknown;
        paxCode?: string;
        fullName: string;
        passportNumber: string;
        mobile?: string;
        nationality?: string;
        clientType?: string;
        agentId?: unknown;
      }>
    >,
    TravelInvoice.find({ isVoided: false })
      .populate("passengerId", "fullName")
      .select("_id invoiceNo passengerId purposeCode purposeName totalAmount outstandingAmount")
      .sort({ createdAt: -1 })
      .limit(300)
      .lean() as Promise<
      Array<{
        _id: unknown;
        invoiceNo: string;
        passengerId?: { _id?: unknown; fullName?: string } | unknown;
        purposeCode?: string;
        purposeName?: string;
        totalAmount?: number;
        outstandingAmount?: number;
      }>
    >,
  ]);

  const activeTicketPaxIds = Array.from(
    new Set(
      allActiveAndHistory
        .filter((t) => ACTIVE_TICKET_STATUSES.includes(t.status))
        .map((t) => String(t.passengerId)),
    ),
  );
  const clearanceTasks = activeTicketPaxIds.length
    ? ((await PassengerTask.find({
        passengerId: { $in: activeTicketPaxIds },
        taskType: "clearance",
      })
        .select("passengerId status")
        .lean()) as Array<{ passengerId: unknown; status: string }>)
    : [];
  const clearanceByPax = new Map<string, string>();
  for (const t of clearanceTasks) clearanceByPax.set(String(t.passengerId), t.status);

  // Real-time KPIs computed strictly from DB records
  const activeRows = allActiveAndHistory.filter((t) => ACTIVE_TICKET_STATUSES.includes(t.status));
  const standaloneActiveRows = activeRows.filter((t) => t.billingMode !== "package_included");
  const issuedRows = allActiveAndHistory.filter((t) => ISSUED_TICKET_STATUSES.includes(t.status));
  const activeNonCancelledSales = roundMoney(activeRows.reduce((s, r) => s + (r.customerTotalAmount || 0), 0));
  const avgTicketValue =
    standaloneActiveRows.length > 0 ? roundMoney(activeNonCancelledSales / standaloneActiveRows.length) : 0;
  const dueRows = activeRows.filter((r) => roundMoney(r.customerDueAmount || 0) > 0);
  const totalDueReceivables = roundMoney(dueRows.reduce((s, r) => s + (r.customerDueAmount || 0), 0));
  const unsettledPaxSet = new Set(dueRows.map((r) => String(r.passengerId)));
  const unsettledAgentSet = new Set(dueRows.filter((r) => r.agentId).map((r) => String(r.agentId)));
  const totalVendorPayable = roundMoney(activeRows.reduce((s, r) => s + (r.vendorDueAmount || 0), 0));
  const totalGrossProfit = roundMoney(allActiveAndHistory.reduce((s, r) => s + (r.grossProfit || 0), 0));

  const todaysConfirmations = activeRows.filter((r) => {
    const dt = r.confirmedAt ? new Date(r.confirmedAt) : null;
    if (!dt || !todayBounds) return false;
    return dt >= todayBounds.start && dt < todayBounds.end;
  }).length;

  let awaitingBmetCount = 0;
  const openClearancePax = new Set<string>();
  for (const r of activeRows) {
    const cl = clearanceByPax.get(String(r.passengerId));
    if (!cl || cl === "pending" || cl === "in_progress") {
      openClearancePax.add(String(r.passengerId));
    }
  }
  awaitingBmetCount = openClearancePax.size;

  const airlineSet = new Set<string>();
  for (const r of allActiveAndHistory) {
    if (r.airline) airlineSet.add(r.airline);
  }

  // Apply filters
  const q = String(params.q || "").trim().toLowerCase();
  const airlineFilter = String(params.airline || "").trim().toLowerCase();
  const vendorFilter = String(params.vendorId || "").trim();
  const agentFilter = String(params.agentId || "").trim();
  const statusFilter = String(params.status || "").trim().toLowerCase();
  const fromBounds = params.from ? businessDayBounds(params.from) : null;
  const toBounds = params.to ? businessDayBounds(params.to) : null;
  const unsettledOnly = Boolean(params.unsettledDueOnly);

  const filtered = allActiveAndHistory.filter((t) => {
    if (q) {
      const hay = `${t.passengerName} ${t.passportNumber} ${t.pnr} ${t.ticketNumber || ""} ${t.ticketCode} ${t.airline} ${t.route} ${t.flightNumber}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (airlineFilter && airlineFilter !== "all" && t.airline.toLowerCase() !== airlineFilter) return false;
    if (vendorFilter && vendorFilter !== "all" && String(t.vendorId) !== vendorFilter) return false;
    if (agentFilter && agentFilter !== "all") {
      if (agentFilter === "direct") {
        if (t.agentId) return false;
      } else if (String(t.agentId || "") !== agentFilter) {
        return false;
      }
    }
    if (statusFilter && statusFilter !== "all" && t.status !== statusFilter) return false;
    if (fromBounds && new Date(t.flightDate) < fromBounds.start) return false;
    if (toBounds && new Date(t.flightDate) >= toBounds.end) return false;
    if (unsettledOnly && !(ACTIVE_TICKET_STATUSES.includes(t.status) && roundMoney(t.customerDueAmount) > 0)) {
      return false;
    }
    return true;
  });

  const dir = params.sortDir === "asc" ? 1 : -1;
  const sortBy = params.sortBy || "flightDate";
  filtered.sort((a, b) => {
    switch (sortBy) {
      case "passengerName":
        return a.passengerName.localeCompare(b.passengerName) * dir;
      case "customerTotalAmount":
        return ((a.customerTotalAmount || 0) - (b.customerTotalAmount || 0)) * dir;
      case "customerDueAmount":
        return ((a.customerDueAmount || 0) - (b.customerDueAmount || 0)) * dir;
      case "grossProfit":
        return ((a.grossProfit || 0) - (b.grossProfit || 0)) * dir;
      case "createdAt":
        return (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()) * dir;
      case "flightDate":
      default:
        return (new Date(a.flightDate).getTime() - new Date(b.flightDate).getTime()) * dir;
    }
  });

  const page = Math.max(1, Number(params.page || 1));
  const limit = params.all ? Math.max(1, filtered.length) : Math.min(100, Math.max(1, Number(params.limit || 20)));
  const total = filtered.length;
  const paged = params.all ? filtered : filtered.slice((page - 1) * limit, page * limit);

  return {
    kpis: {
      totalIssued: issuedRows.length,
      totalActive: activeRows.length,
      totalSales: activeNonCancelledSales,
      avgTicketValue,
      totalDueReceivables,
      unsettledPassengersCount: unsettledPaxSet.size,
      unsettledAgentsCount: unsettledAgentSet.size,
      todaysConfirmations,
      awaitingBmetCount,
      totalVendorPayable,
      totalGrossProfit,
      hasDemoData: allActiveAndHistory.some((t) => Boolean(t.isDemoData)),
    },
    filterOptions: {
      airlines: Array.from(airlineSet).sort(),
      vendors: vendors.map((v) => ({ id: String(v._id), name: v.name, category: v.category || "" })),
      agents: agents.map((a) => ({ id: String(a._id), name: a.name, code: a.agentCode || "" })),
      passengers: passengers.map((p) => ({
        id: String(p._id),
        paxCode: p.paxCode || "",
        fullName: p.fullName,
        passportNumber: p.passportNumber,
        mobile: p.mobile || "",
        nationality: p.nationality || "Bangladeshi",
        clientType: p.clientType || "direct",
        agentId: p.agentId ? String(p.agentId) : "",
      })),
      umrahHajjInvoices: packageInvoices.map((inv) => {
        const paxObj =
          inv.passengerId && typeof inv.passengerId === "object" && "_id" in inv.passengerId
            ? (inv.passengerId as { _id?: unknown; fullName?: string })
            : null;
        return {
          id: String(inv._id),
          invoiceNo: inv.invoiceNo,
          passengerId: paxObj?._id ? String(paxObj._id) : inv.passengerId ? String(inv.passengerId) : "",
          passengerName: paxObj?.fullName || "",
          serviceType: inv.purposeName || inv.purposeCode || "",
          totalAmount: roundMoney(inv.totalAmount || 0),
          dueAmount: roundMoney(inv.outstandingAmount || 0),
        };
      }),
    },
    rows: paged.map((r) => serializeTicket(r, clearanceByPax.get(String(r.passengerId)))),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getAirTicketDetail(id: string) {
  if (!mongoose.isValidObjectId(id)) return null;
  const ticket = (await AirTicket.findOne({ _id: id, isDeleted: false }).lean()) as
    | (AirTicketLean & { history?: unknown[] })
    | null;
  if (!ticket) return null;

  const [transactions, tasks, reissuedFrom] = await Promise.all([
    AirTicketTransaction.find({ ticketId: ticket._id, isReversed: false })
      .sort({ txDate: -1, createdAt: -1 })
      .lean(),
    PassengerTask.find({ passengerId: ticket.passengerId })
      .select("taskType status dueDate notes")
      .lean(),
    ticket.reissuedFromTicketId
      ? AirTicket.findById(ticket.reissuedFromTicketId)
          .select("ticketCode pnr ticketNumber flightDate airline")
          .lean()
      : Promise.resolve(null),
  ]);

  return {
    ticket: {
      ...serializeTicket(ticket),
      history: ticket.history || [],
      reissuedFrom: reissuedFrom || null,
    },
    transactions: transactions.map((tx: Record<string, unknown>) => ({
      id: String(tx._id),
      txNo: String(tx.txNo || ""),
      side: String(tx.side || "customer"),
      txType: String(tx.txType || "payment"),
      amount: roundMoney(Number(tx.amount || 0)),
      method: String(tx.method || "cash"),
      bankAccountLabel: String(tx.bankAccountLabel || ""),
      transactionRef: String(tx.transactionRef || ""),
      receivedByName: String(tx.receivedByName || ""),
      txDate: tx.txDate ? new Date(tx.txDate as string).toISOString() : "",
      note: String(tx.note || ""),
    })),
    tasks,
  };
}

export async function queryUpcomingFlightsAndDues(params: {
  window?: string; // today | tomorrow | 7d | 30d | all_upcoming
  dueFilter?: string; // all | with_due | fully_paid
  q?: string;
  airline?: string;
}) {
  const todayStr = businessDateString(new Date());
  const todayStart = businessDayBounds(todayStr)!.start;
  const tomorrowBounds = businessDayBounds(addDaysStr(todayStr, 1))!;
  const d7End = businessDayBounds(addDaysStr(todayStr, 7))!.end;
  const d30End = businessDayBounds(addDaysStr(todayStr, 30))!.end;

  const active = (await AirTicket.find({
    isDeleted: false,
    status: { $in: ACTIVE_TICKET_STATUSES },
    flightDate: { $gte: todayStart },
  })
    .sort({ flightDate: 1 })
    .lean()) as AirTicketLean[];

  const windowFilter = params.window || "all_upcoming";
  const dueFilter = params.dueFilter || "all";
  const q = String(params.q || "").trim().toLowerCase();
  const airlineFilter = String(params.airline || "").trim().toLowerCase();

  const rows = active
    .filter((t) => {
      const fd = new Date(t.flightDate);
      if (windowFilter === "today" && !(fd >= todayStart && fd < tomorrowBounds.start)) return false;
      if (windowFilter === "tomorrow" && !(fd >= tomorrowBounds.start && fd < tomorrowBounds.end)) return false;
      if (windowFilter === "7d" && !(fd >= todayStart && fd < d7End)) return false;
      if (windowFilter === "30d" && !(fd >= todayStart && fd < d30End)) return false;

      if (dueFilter === "with_due" && !(roundMoney(t.customerDueAmount) > 0)) return false;
      if (dueFilter === "fully_paid" && !(roundMoney(t.customerDueAmount) <= 0)) return false;

      if (airlineFilter && airlineFilter !== "all" && t.airline.toLowerCase() !== airlineFilter) return false;
      if (q) {
        const hay = `${t.passengerName} ${t.passportNumber} ${t.pnr} ${t.route} ${t.airline} ${t.ticketCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .map((t) => {
      const fdStr = businessDateString(new Date(t.flightDate));
      const daysUntilFlight = Math.round(
        (new Date(`${fdStr}T00:00:00Z`).getTime() - new Date(`${todayStr}T00:00:00Z`).getTime()) / 86_400_000,
      );
      return {
        id: String(t._id),
        ticketCode: t.ticketCode,
        passengerId: String(t.passengerId),
        passengerName: t.passengerName,
        passportNumber: t.passportNumber,
        contactNumber: t.contactNumber || "",
        route: t.route,
        airline: t.airline,
        flightNumber: t.flightNumber,
        flightDate: new Date(t.flightDate).toISOString(),
        departureTime: t.departureTime || "",
        pnr: t.pnr,
        totalSalePrice: roundMoney(t.customerTotalAmount),
        totalPaid: roundMoney(t.customerPaidAmount),
        outstandingDue: roundMoney(t.customerDueAmount),
        paymentStatus: t.customerPaymentStatus,
        ticketStatus: t.status,
        daysUntilFlight,
      };
    });

  const summary = {
    upcomingCount: rows.length,
    duePassengerCount: new Set(rows.filter((r) => r.outstandingDue > 0).map((r) => r.passengerId)).size,
    totalUpcomingSale: roundMoney(rows.reduce((s, r) => s + r.totalSalePrice, 0)),
    totalUpcomingPaid: roundMoney(rows.reduce((s, r) => s + r.totalPaid, 0)),
    totalUpcomingDue: roundMoney(rows.reduce((s, r) => s + r.outstandingDue, 0)),
  };

  return { summary, rows };
}

export async function queryAirTicketReports(params: { from?: string; to?: string }) {
  const fromBounds = params.from ? businessDayBounds(params.from) : null;
  const toBounds = params.to ? businessDayBounds(params.to) : null;

  const ticketFilter: Record<string, unknown> = { isDeleted: false };
  const txFilter: Record<string, unknown> = { isReversed: false };
  if (fromBounds || toBounds) {
    const fd: Record<string, Date> = {};
    const txd: Record<string, Date> = {};
    if (fromBounds) {
      fd.$gte = fromBounds.start;
      txd.$gte = fromBounds.start;
    }
    if (toBounds) {
      fd.$lt = toBounds.end;
      txd.$lt = toBounds.end;
    }
    ticketFilter.flightDate = fd;
    txFilter.txDate = txd;
  }

  const [tickets, txs] = await Promise.all([
    AirTicket.find(ticketFilter).sort({ flightDate: -1 }).lean() as Promise<AirTicketLean[]>,
    AirTicketTransaction.find(txFilter).sort({ txDate: -1, createdAt: -1 }).lean() as Promise<
      Array<Record<string, unknown>>
    >,
  ]);

  const activeTickets = tickets.filter((t) => ACTIVE_TICKET_STATUSES.includes(t.status));

  // 1 & 2. Vendor-wise Purchase & Outstanding Payable
  const vendorMap = new Map<
    string,
    {
      vendorId: string;
      vendorName: string;
      ticketCount: number;
      purchaseTotal: number;
      paidTotal: number;
      payableDue: number;
      saleTotal: number;
      grossProfit: number;
    }
  >();
  for (const t of activeTickets) {
    const vid = String(t.vendorId);
    const cur = vendorMap.get(vid) || {
      vendorId: vid,
      vendorName: t.vendorName,
      ticketCount: 0,
      purchaseTotal: 0,
      paidTotal: 0,
      payableDue: 0,
      saleTotal: 0,
      grossProfit: 0,
    };
    cur.ticketCount += 1;
    cur.purchaseTotal = roundMoney(cur.purchaseTotal + (t.vendorTotalPayable || 0));
    cur.paidTotal = roundMoney(cur.paidTotal + (t.vendorPaidAmount || 0));
    cur.payableDue = roundMoney(cur.payableDue + (t.vendorDueAmount || 0));
    cur.saleTotal = roundMoney(cur.saleTotal + (t.customerTotalAmount || 0));
    cur.grossProfit = roundMoney(cur.grossProfit + (t.grossProfit || 0));
    vendorMap.set(vid, cur);
  }
  const vendorSummary = Array.from(vendorMap.values()).sort((a, b) => b.payableDue - a.payableDue);

  // 3. Passenger-wise Outstanding Receivable
  const paxMap = new Map<
    string,
    {
      passengerId: string;
      passengerName: string;
      passportNumber: string;
      contactNumber: string;
      ticketCount: number;
      saleTotal: number;
      paidTotal: number;
      dueTotal: number;
    }
  >();
  for (const t of activeTickets) {
    const pid = String(t.passengerId);
    const cur = paxMap.get(pid) || {
      passengerId: pid,
      passengerName: t.passengerName,
      passportNumber: t.passportNumber,
      contactNumber: t.contactNumber || "",
      ticketCount: 0,
      saleTotal: 0,
      paidTotal: 0,
      dueTotal: 0,
    };
    cur.ticketCount += 1;
    cur.saleTotal = roundMoney(cur.saleTotal + (t.customerTotalAmount || 0));
    cur.paidTotal = roundMoney(cur.paidTotal + (t.customerPaidAmount || 0));
    cur.dueTotal = roundMoney(cur.dueTotal + (t.customerDueAmount || 0));
    paxMap.set(pid, cur);
  }
  const passengerReceivables = Array.from(paxMap.values())
    .filter((p) => p.dueTotal > 0)
    .sort((a, b) => b.dueTotal - a.dueTotal);

  // 4. Ticket-wise Profit
  const ticketProfit = tickets.map((t) => ({
    id: String(t._id),
    ticketCode: t.ticketCode,
    passengerName: t.passengerName,
    passportNumber: t.passportNumber,
    route: t.route,
    airline: t.airline,
    pnr: t.pnr,
    vendorName: t.vendorName,
    status: t.status,
    salePrice: roundMoney(t.customerTotalAmount),
    vendorPurchase: roundMoney(t.vendorTotalPayable),
    grossProfit: roundMoney(t.grossProfit),
  }));

  // 5. Airline-wise Sales
  const airlineMap = new Map<
    string,
    { airline: string; ticketCount: number; totalSales: number; totalPurchase: number; totalDue: number; grossProfit: number }
  >();
  for (const t of activeTickets) {
    const k = t.airline || "Unknown";
    const cur = airlineMap.get(k) || {
      airline: k,
      ticketCount: 0,
      totalSales: 0,
      totalPurchase: 0,
      totalDue: 0,
      grossProfit: 0,
    };
    cur.ticketCount += 1;
    cur.totalSales = roundMoney(cur.totalSales + (t.customerTotalAmount || 0));
    cur.totalPurchase = roundMoney(cur.totalPurchase + (t.vendorTotalPayable || 0));
    cur.totalDue = roundMoney(cur.totalDue + (t.customerDueAmount || 0));
    cur.grossProfit = roundMoney(cur.grossProfit + (t.grossProfit || 0));
    airlineMap.set(k, cur);
  }
  const airlineSales = Array.from(airlineMap.values()).sort((a, b) => b.totalSales - a.totalSales);

  // 6 & 7. Date-wise & Monthly Sales
  const dateMap = new Map<string, { date: string; ticketCount: number; totalSales: number; grossProfit: number }>();
  const monthMap = new Map<string, { month: string; ticketCount: number; totalSales: number; grossProfit: number }>();
  for (const t of activeTickets) {
    const dayKey = businessDateString(new Date(t.flightDate));
    const monKey = dayKey.slice(0, 7);
    const dCur = dateMap.get(dayKey) || { date: dayKey, ticketCount: 0, totalSales: 0, grossProfit: 0 };
    dCur.ticketCount += 1;
    dCur.totalSales = roundMoney(dCur.totalSales + (t.customerTotalAmount || 0));
    dCur.grossProfit = roundMoney(dCur.grossProfit + (t.grossProfit || 0));
    dateMap.set(dayKey, dCur);

    const mCur = monthMap.get(monKey) || { month: monKey, ticketCount: 0, totalSales: 0, grossProfit: 0 };
    mCur.ticketCount += 1;
    mCur.totalSales = roundMoney(mCur.totalSales + (t.customerTotalAmount || 0));
    mCur.grossProfit = roundMoney(mCur.grossProfit + (t.grossProfit || 0));
    monthMap.set(monKey, mCur);
  }

  // 8 & 9. Refund Report & Payment Collection Report
  const ticketLookup = new Map<string, AirTicketLean>();
  for (const t of tickets) ticketLookup.set(String(t._id), t);

  const refundReport = txs
    .filter((tx) => tx.txType === "refund")
    .map((tx) => {
      const tk = ticketLookup.get(String(tx.ticketId));
      return {
        id: String(tx._id),
        txNo: String(tx.txNo || ""),
        side: String(tx.side || "customer"),
        amount: roundMoney(Number(tx.amount || 0)),
        method: String(tx.method || "cash"),
        bankAccountLabel: String(tx.bankAccountLabel || ""),
        txDate: tx.txDate ? new Date(tx.txDate as string).toISOString() : "",
        ticketCode: tk?.ticketCode || "",
        passengerName: tk?.passengerName || "",
        vendorName: tk?.vendorName || "",
        note: String(tx.note || ""),
      };
    });

  const paymentCollections = txs
    .filter((tx) => tx.txType === "payment")
    .map((tx) => {
      const tk = ticketLookup.get(String(tx.ticketId));
      return {
        id: String(tx._id),
        txNo: String(tx.txNo || ""),
        side: String(tx.side || "customer"),
        amount: roundMoney(Number(tx.amount || 0)),
        method: String(tx.method || "cash"),
        bankAccountLabel: String(tx.bankAccountLabel || ""),
        transactionRef: String(tx.transactionRef || ""),
        receivedByName: String(tx.receivedByName || ""),
        txDate: tx.txDate ? new Date(tx.txDate as string).toISOString() : "",
        ticketCode: tk?.ticketCode || "",
        passengerName: tk?.passengerName || "",
        vendorName: tk?.vendorName || "",
      };
    });

  // Agency Ledger Summary + BMET Emigration Queue (Section 10)
  const agencyMap = new Map<
    string,
    { agentKey: string; agentName: string; ticketCount: number; totalSale: number; paid: number; due: number }
  >();
  for (const t of activeTickets) {
    const key = t.agentId ? String(t.agentId) : "direct";
    const cur = agencyMap.get(key) || {
      agentKey: key,
      agentName: t.agentName || "Direct Client",
      ticketCount: 0,
      totalSale: 0,
      paid: 0,
      due: 0,
    };
    cur.ticketCount += 1;
    cur.totalSale = roundMoney(cur.totalSale + (t.customerTotalAmount || 0));
    cur.paid = roundMoney(cur.paid + (t.customerPaidAmount || 0));
    cur.due = roundMoney(cur.due + (t.customerDueAmount || 0));
    agencyMap.set(key, cur);
  }

  const activePaxIds = Array.from(new Set(activeTickets.map((t) => String(t.passengerId))));
  const bmetTasks = activePaxIds.length
    ? ((await PassengerTask.find({
        passengerId: { $in: activePaxIds },
        taskType: { $in: ["medical", "ttc", "finger", "clearance"] },
      })
        .select("passengerId taskType status dueDate")
        .lean()) as Array<{ passengerId: unknown; taskType: string; status: string; dueDate?: Date }>)
    : [];
  const tasksByPax = new Map<string, Record<string, string>>();
  for (const bt of bmetTasks) {
    const pid = String(bt.passengerId);
    const cur = tasksByPax.get(pid) || {};
    cur[bt.taskType] = bt.status;
    tasksByPax.set(pid, cur);
  }
  const bmetQueue = activeTickets.map((t) => {
    const st = tasksByPax.get(String(t.passengerId)) || {};
    return {
      ticketId: String(t._id),
      ticketCode: t.ticketCode,
      passengerId: String(t.passengerId),
      passengerName: t.passengerName,
      passportNumber: t.passportNumber,
      route: t.route,
      flightDate: new Date(t.flightDate).toISOString(),
      pnr: t.pnr,
      ticketStatus: t.status,
      medicalStatus: st.medical || "pending",
      ttcStatus: st.ttc || "pending",
      fingerStatus: st.finger || "pending",
      clearanceStatus: st.clearance || "pending",
      requiresBmetReview: !st.clearance || st.clearance === "pending" || st.clearance === "in_progress",
    };
  });

  return {
    vendorPurchases: vendorSummary,
    vendorPayables: vendorSummary.filter((v) => v.payableDue > 0),
    passengerReceivables,
    ticketProfit,
    airlineSales,
    dateSales: Array.from(dateMap.values()).sort((a, b) => b.date.localeCompare(a.date)),
    monthlySales: Array.from(monthMap.values()).sort((a, b) => b.month.localeCompare(a.month)),
    refundReport,
    paymentCollections,
    agencyLedgerSummary: Array.from(agencyMap.values()).sort((a, b) => b.due - a.due),
    bmetQueue,
  };
}
