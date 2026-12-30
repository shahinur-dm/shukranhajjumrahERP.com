import mongoose from "mongoose";
import { roundMoney } from "@/lib/travel/money";
import { dueCategoryLabel, DUE_CATEGORIES, classifyDueCategory, type DueCategoryKey } from "@/lib/travel/due-categories";
import { businessDateString } from "@/lib/travel/flights";
import { AirTicket } from "@/models/air-tickets";
import {
  FlightPassenger,
  FlightSegment,
  HajjRegistration,
  HajjSeason,
  Passenger,
  PassengerTask,
  TravelAgent,
  TravelInvoice,
  UmrahGroup,
} from "@/models/travel";

export type AgingKey =
  | "not_due"
  | "d1_7"
  | "d8_30"
  | "d31_60"
  | "d61_90"
  | "d90_plus"
  | "unknown";

const AGING_LABELS: Record<AgingKey, string> = {
  not_due: "Not Yet Due",
  d1_7: "1–7 Days",
  d8_30: "8–30 Days",
  d31_60: "31–60 Days",
  d61_90: "61–90 Days",
  d90_plus: "90+ Days",
  unknown: "Due Date N/A",
};

export type DueRow = {
  entrySource?: "invoice" | "air_ticket";
  airTicketId?: string;
  invoiceId: string;
  invoiceNo: string;
  invoiceDate: string;
  dueDate: string | null;
  purposeCode: string;
  purposeName: string;
  category: DueCategoryKey;
  categoryLabel: string;
  debtorType: "agent" | "direct";
  debtorKey: string;
  debtorName: string;
  debtorCode: string;
  agentId: string | null;
  agentName: string;
  agentCode: string;
  passengerId: string;
  passengerName: string;
  paxCode: string;
  passportNumber: string;
  mobile: string;
  pnrNumber: string;
  ticketNumber: string;
  groupName: string;
  groupCode: string;
  hajjSeasonId: string | null;
  umrahGroupId: string | null;
  hajjRegistrationId: string | null;
  totalAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentStatus: string;
  daysOverdue: number | null;
  aging: AgingKey;
  agingLabel: string;
  overdue: boolean;
  nextDepartureAt: string | null;
  daysToDeparture: number | null;
};

export type DueQuery = {
  q?: string;
  category?: string;
  debtorType?: string;
  agentId?: string;
  seasonId?: string;
  groupId?: string;
  paymentStatus?: string;
  aging?: string;
  upcoming?: string; // today | 3 | 7 | 30 | any
  overdueOnly?: boolean;
  minDue?: number;
  maxDue?: number;
  sort?: string; // due | oldest | departure | name
  page?: number;
  limit?: number;
  groupBy?: string; // individual | agent | service
  debtorKey?: string;
  all?: boolean;
};

function startOfDhakaDay(date: Date): Date {
  const key = businessDateString(date);
  return new Date(`${key}T00:00:00+06:00`);
}

function dhakaDateOf(value: unknown): string | null {
  if (!value) return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return null;
  return businessDateString(d);
}

function agingFor(dueDate: Date | null, todayKey: string): { daysOverdue: number | null; aging: AgingKey; overdue: boolean } {
  if (!dueDate) return { daysOverdue: null, aging: "unknown", overdue: false };
  const dueKey = businessDateString(dueDate);
  const days = Math.round(
    (Date.parse(`${todayKey}T00:00:00Z`) - Date.parse(`${dueKey}T00:00:00Z`)) / 86_400_000,
  );
  if (days <= 0) return { daysOverdue: days, aging: "not_due", overdue: false };
  let aging: AgingKey = "d90_plus";
  if (days <= 7) aging = "d1_7";
  else if (days <= 30) aging = "d8_30";
  else if (days <= 60) aging = "d31_60";
  else if (days <= 90) aging = "d61_90";
  return { daysOverdue: days, aging, overdue: true };
}

/** Earliest upcoming outbound, non-cancelled departure for each passenger. */
async function upcomingDepartures(passengerIds: string[]): Promise<Map<string, Date>> {
  const map = new Map<string, Date>();
  if (!passengerIds.length) return map;
  const now = new Date();
  const horizon = new Date(now.getTime() + 45 * 86_400_000);

  const assignments = (await FlightPassenger.find({ passengerId: { $in: passengerIds } })
    .select("passengerId flightId")
    .lean()) as Array<{ passengerId: unknown; flightId: unknown }>;
  const flightIds = assignments.map((a) => a.flightId);
  const flights = flightIds.length
    ? ((await FlightSegment.find({
        _id: { $in: flightIds },
        segmentType: "outbound",
        status: { $ne: "cancelled" },
        departureAt: { $gt: now, $lte: horizon },
      })
        .select("_id departureAt")
        .lean()) as Array<{ _id: unknown; departureAt?: Date }>)
    : [];
  const flightTime = new Map(flights.map((f) => [String(f._id), f.departureAt ? new Date(f.departureAt) : null]));
  for (const a of assignments) {
    const t = flightTime.get(String(a.flightId));
    if (!t) continue;
    const pid = String(a.passengerId);
    const cur = map.get(pid);
    if (!cur || t.getTime() < cur.getTime()) map.set(pid, t);
  }

  // Fallback: existing Ticket Processing flight date (date only).
  const tasks = (await PassengerTask.find({
    passengerId: { $in: passengerIds },
    taskType: "ticket",
    flightDate: { $gte: now, $lte: horizon },
  })
    .select("passengerId flightDate")
    .lean()) as Array<{ passengerId: unknown; flightDate?: Date }>;
  for (const t of tasks) {
    const pid = String(t.passengerId);
    if (map.has(pid) || !t.flightDate) continue;
    map.set(pid, new Date(t.flightDate));
  }
  return map;
}

export function parseDueQuery(sp: URLSearchParams): DueQuery {
  const num = (key: string) => {
    const raw = sp.get(key);
    return raw !== null && raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : undefined;
  };
  return {
    q: sp.get("q") || "",
    category: sp.get("category") || "",
    debtorType: sp.get("debtorType") || "",
    agentId: sp.get("agentId") || "",
    seasonId: sp.get("seasonId") || "",
    groupId: sp.get("groupId") || "",
    paymentStatus: sp.get("paymentStatus") || "",
    aging: sp.get("aging") || "",
    upcoming: sp.get("upcoming") || "",
    overdueOnly: sp.get("overdueOnly") === "1",
    minDue: num("minDue"),
    maxDue: num("maxDue"),
    sort: sp.get("sort") || "due",
    page: num("page") ?? 1,
    limit: num("limit") ?? 20,
    groupBy: sp.get("groupBy") || "individual",
    debtorKey: sp.get("debtorKey") || "",
    all: sp.get("all") === "1",
  };
}

export type DueKpis = {
  byCategory: Array<{ key: DueCategoryKey; label: string; outstanding: number; debtorCount: number; percent: number }>;
  totalOutstanding: number;
  totalDebtors: number;
  totalInvoices: number;
  agentOutstanding: number;
  agentCount: number;
  directOutstanding: number;
  directCount: number;
  overdueAmount: number;
  overdueCount: number;
  upcoming7Amount: number;
  upcoming7Count: number;
};

export type DueGroups = {
  agent?: Array<{ key: string; label: string; code: string; invoiceCount: number; debtorCount: number; totalBilled: number; totalPaid: number; outstanding: number; rows: DueRow[] }>;
  service?: Array<{ key: string; label: string; invoiceCount: number; debtorCount: number; totalBilled: number; totalPaid: number; outstanding: number; rows: DueRow[] }>;
};

export async function buildDueList(query: DueQuery) {
  const now = new Date();
  const todayKey = businessDateString(now);
  const todayStart = startOfDhakaDay(now);

  const invoices = (await TravelInvoice.find({
    isVoided: false,
    $or: [{ approvalStatus: "approved" }, { approvalStatus: { $exists: false } }, { approvalStatus: null }],
    outstandingAmount: { $gt: 0.004 },
  })
    .select(
      "invoiceNo purposeCode purposeName passengerId clientType agentId umrahGroupId hajjRegistrationId totalAmount paidAmount outstandingAmount paymentStatus invoiceDate dueDate",
    )
    .lean()) as Array<Record<string, unknown>>;

  const paxIds = [...new Set(invoices.map((i) => String(i.passengerId)))];
  const agentIds = [...new Set(invoices.map((i) => (i.agentId ? String(i.agentId) : "")).filter(Boolean))];
  const groupIds = [...new Set(invoices.map((i) => (i.umrahGroupId ? String(i.umrahGroupId) : "")).filter(Boolean))];
  const regIds = [...new Set(invoices.map((i) => (i.hajjRegistrationId ? String(i.hajjRegistrationId) : "")).filter(Boolean))];

  const [passengers, agents, umrahGroups, regs] = (await Promise.all([
    paxIds.length
      ? Passenger.find({ _id: { $in: paxIds } })
          .select("fullName paxCode passportNumber mobile clientType agentId")
          .lean()
      : [],
    agentIds.length
      ? TravelAgent.find({ _id: { $in: agentIds } })
          .select("name agentCode")
          .lean()
      : [],
    groupIds.length
      ? UmrahGroup.find({ _id: { $in: groupIds } }).select("groupCode groupName departureDate").lean()
      : [],
    regIds.length
      ? HajjRegistration.find({ _id: { $in: regIds } }).select("seasonId groupName").lean()
      : [],
  ])) as [Array<Record<string, unknown>>, Array<Record<string, unknown>>, Array<Record<string, unknown>>, Array<Record<string, unknown>>];

  const seasonIds = [...new Set(regs.map((r) => String(r.seasonId)))];
  const [seasons, ticketTasks, departures] = await Promise.all([
    seasonIds.length
      ? HajjSeason.find({ _id: { $in: seasonIds } }).select("seasonCode title seasonYear").lean()
      : [],
    paxIds.length
      ? PassengerTask.find({ passengerId: { $in: paxIds }, taskType: "ticket" })
          .select("passengerId pnrNumber ticketNumber")
          .lean()
      : [],
    upcomingDepartures(paxIds),
  ]);

  const paxMap = new Map(passengers.map((p) => [String(p._id), p as Record<string, unknown>]));
  const agentMap = new Map(agents.map((a) => [String(a._id), a as Record<string, unknown>]));
  const groupMap = new Map(umrahGroups.map((g) => [String(g._id), g as Record<string, unknown>]));
  const regMap = new Map(regs.map((r) => [String(r._id), r as Record<string, unknown>]));
  const seasonMap = new Map(seasons.map((s) => [String(s._id), s as Record<string, unknown>]));
  const ticketMap = new Map(ticketTasks.map((t) => [String(t.passengerId), t as Record<string, unknown>]));

  const allRows: DueRow[] = invoices.map((inv) => {
    const paxId = String(inv.passengerId);
    const pax = paxMap.get(paxId);
    const agentId = inv.agentId ? String(inv.agentId) : "";
    const agent = agentId ? agentMap.get(agentId) : undefined;
    const isAgentDebtor = String(inv.clientType) === "agent" && Boolean(agentId);
    const refAgentId = agentId || (pax?.agentId ? String(pax.agentId) : "");
    const refAgent = refAgentId ? agentMap.get(refAgentId) : undefined;
    const category = classifyDueCategory({ code: inv.purposeCode, name: inv.purposeName });
    const dueDate = inv.dueDate ? new Date(String(inv.dueDate)) : null;
    const aging = agingFor(dueDate, todayKey);
    const departure = departures.get(paxId) || null;
    const ticket = ticketMap.get(paxId);
    const reg = inv.hajjRegistrationId ? regMap.get(String(inv.hajjRegistrationId)) : undefined;
    const season = reg?.seasonId ? seasonMap.get(String(reg.seasonId)) : undefined;
    const group = inv.umrahGroupId ? groupMap.get(String(inv.umrahGroupId)) : undefined;
    const groupName = season
      ? `${String(season.title || season.seasonCode || "")}${reg?.groupName ? ` · ${String(reg.groupName)}` : ""}`
      : group
        ? `${String(group.groupName || group.groupCode || "")}`
        : "";

    return {
      entrySource: "invoice",
      invoiceId: String(inv._id),
      invoiceNo: String(inv.invoiceNo || ""),
      invoiceDate: inv.invoiceDate ? new Date(String(inv.invoiceDate)).toISOString() : "",
      dueDate: dueDate ? dueDate.toISOString() : null,
      purposeCode: String(inv.purposeCode || ""),
      purposeName: String(inv.purposeName || ""),
      category,
      categoryLabel: dueCategoryLabel(category),
      debtorType: isAgentDebtor ? "agent" : "direct",
      debtorKey: isAgentDebtor ? `agent:${agentId}` : `passenger:${paxId}`,
      debtorName: isAgentDebtor ? String(agent?.name || "Agent") : String(pax?.fullName || "Passenger"),
      debtorCode: isAgentDebtor ? String(agent?.agentCode || "") : String(pax?.paxCode || ""),
      agentId: isAgentDebtor ? agentId : null,
      agentName: isAgentDebtor ? String(agent?.name || "") : String(refAgent?.name || ""),
      agentCode: isAgentDebtor ? String(agent?.agentCode || "") : String(refAgent?.agentCode || ""),
      passengerId: paxId,
      passengerName: String(pax?.fullName || ""),
      paxCode: String(pax?.paxCode || ""),
      passportNumber: String(pax?.passportNumber || ""),
      mobile: String(pax?.mobile || ""),
      pnrNumber: String(ticket?.pnrNumber || ""),
      ticketNumber: String(ticket?.ticketNumber || ""),
      groupName,
      groupCode: group ? String(group.groupCode || "") : season ? String(season.seasonCode || "") : "",
      hajjSeasonId: reg?.seasonId ? String(reg.seasonId) : null,
      umrahGroupId: inv.umrahGroupId ? String(inv.umrahGroupId) : null,
      hajjRegistrationId: inv.hajjRegistrationId ? String(inv.hajjRegistrationId) : null,
      totalAmount: roundMoney(Number(inv.totalAmount || 0)),
      paidAmount: roundMoney(Number(inv.paidAmount || 0)),
      outstandingAmount: roundMoney(Number(inv.outstandingAmount || 0)),
      paymentStatus: String(inv.paymentStatus || "unpaid"),
      daysOverdue: aging.daysOverdue,
      aging: aging.aging,
      agingLabel: AGING_LABELS[aging.aging],
      overdue: aging.overdue,
      nextDepartureAt: departure ? departure.toISOString() : null,
      daysToDeparture: departure
        ? Math.round((Date.parse(dhakaDateOf(departure) || todayKey) - Date.parse(`${todayKey}T00:00:00Z`)) / 86_400_000)
        : null,
    } satisfies DueRow;
  });

  // ---------- standalone Air Tickets with open customer receivables ----------
  const standaloneTickets = (await AirTicket.find({
    isDeleted: false,
    billingMode: { $ne: "package_included" },
    status: { $nin: ["cancelled", "refunded"] },
    customerDueAmount: { $gt: 0.004 },
  })
    .select(
      "ticketCode passengerId passengerName passportNumber contactNumber paxCode clientType agentId agentName route airline flightNumber flightDate pnr ticketNumber customerTotalAmount customerPaidAmount customerDueAmount customerPaymentStatus issueDate dueDate createdAt",
    )
    .lean()) as Array<Record<string, unknown>>;

  const ticketAgentIds = [
    ...new Set(
      standaloneTickets
        .map((t) => (t.agentId ? String(t.agentId) : ""))
        .filter((id) => id && !agentMap.has(id)),
    ),
  ];
  if (ticketAgentIds.length) {
    const extraAgents = (await TravelAgent.find({ _id: { $in: ticketAgentIds } })
      .select("name agentCode")
      .lean()) as Array<Record<string, unknown>>;
    for (const a of extraAgents) agentMap.set(String(a._id), a);
  }

  for (const t of standaloneTickets) {
    const tId = String(t._id);
    const paxId = t.passengerId ? String(t.passengerId) : "";
    const agentId = t.agentId ? String(t.agentId) : "";
    const agent = agentId ? agentMap.get(agentId) : undefined;
    const isAgentDebtor = String(t.clientType) === "agent" && Boolean(agentId);
    const dueDate = t.dueDate ? new Date(String(t.dueDate)) : t.flightDate ? new Date(String(t.flightDate)) : null;
    const aging = agingFor(dueDate, todayKey);
    const depDate = t.flightDate ? new Date(String(t.flightDate)) : null;
    const depKey = depDate ? dhakaDateOf(depDate) : null;
    const daysToDeparture = depKey
      ? Math.round((Date.parse(`${depKey}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`)) / 86_400_000)
      : null;

    allRows.push({
      entrySource: "air_ticket",
      airTicketId: tId,
      invoiceId: `airticket:${tId}`,
      invoiceNo: String(t.ticketCode || t.pnr || "AIR-TKT"),
      invoiceDate: t.issueDate
        ? new Date(String(t.issueDate)).toISOString()
        : t.createdAt
          ? new Date(String(t.createdAt)).toISOString()
          : "",
      dueDate: dueDate ? dueDate.toISOString() : null,
      purposeCode: "AIR-TICKET",
      purposeName: `Air Ticket (${String(t.airline || "Airline")})`,
      category: "ticket",
      categoryLabel: "Ticket",
      debtorType: isAgentDebtor ? "agent" : "direct",
      debtorKey: isAgentDebtor ? `agent:${agentId}` : `passenger:${paxId || tId}`,
      debtorName: isAgentDebtor ? String(agent?.name || t.agentName || "Agent") : String(t.passengerName || "Passenger"),
      debtorCode: isAgentDebtor ? String(agent?.agentCode || "") : String(t.paxCode || t.passportNumber || ""),
      agentId: isAgentDebtor ? agentId : null,
      agentName: isAgentDebtor ? String(agent?.name || t.agentName || "") : String(t.agentName || ""),
      agentCode: agent ? String(agent.agentCode || "") : "",
      passengerId: paxId,
      passengerName: String(t.passengerName || ""),
      paxCode: String(t.paxCode || ""),
      passportNumber: String(t.passportNumber || ""),
      mobile: String(t.contactNumber || ""),
      pnrNumber: String(t.pnr || ""),
      ticketNumber: String(t.ticketNumber || ""),
      groupName: `${String(t.route || "")}${t.flightNumber ? ` · ${String(t.flightNumber)}` : ""}${t.pnr ? ` · PNR ${String(t.pnr)}` : ""}`.trim(),
      groupCode: String(t.pnr || ""),
      hajjSeasonId: null,
      umrahGroupId: null,
      hajjRegistrationId: null,
      totalAmount: roundMoney(Number(t.customerTotalAmount || 0)),
      paidAmount: roundMoney(Number(t.customerPaidAmount || 0)),
      outstandingAmount: roundMoney(Number(t.customerDueAmount || 0)),
      paymentStatus: String(t.customerPaymentStatus || "unpaid"),
      daysOverdue: aging.daysOverdue,
      aging: aging.aging,
      agingLabel: AGING_LABELS[aging.aging],
      overdue: aging.overdue,
      nextDepartureAt: depDate ? depDate.toISOString() : null,
      daysToDeparture,
    });
  }

  // ---------- global KPIs (unfiltered, authorized set) ----------
  const totalOutstanding = roundMoney(allRows.reduce((s, r) => s + r.outstandingAmount, 0));
  const byCategory = DUE_CATEGORIES.map((c) => {
    const rows = allRows.filter((r) => r.category === c.key);
    return {
      key: c.key,
      label: c.label,
      outstanding: roundMoney(rows.reduce((s, r) => s + r.outstandingAmount, 0)),
      debtorCount: new Set(rows.map((r) => r.debtorKey)).size,
      percent: totalOutstanding > 0 ? Math.round((rows.reduce((s, r) => s + r.outstandingAmount, 0) / totalOutstanding) * 1000) / 10 : 0,
    };
  });
  const agentRows = allRows.filter((r) => r.debtorType === "agent");
  const directRows = allRows.filter((r) => r.debtorType === "direct");
  const overdueRows = allRows.filter((r) => r.overdue);
  const upcoming7 = allRows.filter(
    (r) => r.nextDepartureAt && r.daysToDeparture !== null && r.daysToDeparture >= 0 && r.daysToDeparture <= 7,
  );

  const kpis: DueKpis = {
    byCategory,
    totalOutstanding,
    totalDebtors: new Set(allRows.map((r) => r.debtorKey)).size,
    totalInvoices: allRows.length,
    agentOutstanding: roundMoney(agentRows.reduce((s, r) => s + r.outstandingAmount, 0)),
    agentCount: new Set(agentRows.map((r) => r.debtorKey)).size,
    directOutstanding: roundMoney(directRows.reduce((s, r) => s + r.outstandingAmount, 0)),
    directCount: new Set(directRows.map((r) => r.debtorKey)).size,
    overdueAmount: roundMoney(overdueRows.reduce((s, r) => s + r.outstandingAmount, 0)),
    overdueCount: new Set(overdueRows.map((r) => r.debtorKey)).size,
    upcoming7Amount: roundMoney(upcoming7.reduce((s, r) => s + r.outstandingAmount, 0)),
    upcoming7Count: new Set(upcoming7.map((r) => r.passengerId)).size,
  };

  // ---------- reconciliation: Hajj registrations with no open invoice & standalone Air Tickets ----------
  const invoiceOnlyRows = allRows.filter((r) => r.entrySource !== "air_ticket");
  const openInvoiceIds = new Set(invoiceOnlyRows.map((r) => r.invoiceId));
  const hajjRegs = (await HajjRegistration.find({ remainingAmount: { $gt: 0.004 } })
    .select("remainingAmount invoiceId")
    .lean()) as Array<{ remainingAmount?: number; invoiceId?: unknown }>;
  const unbilledHajj = hajjRegs.filter((r) => !r.invoiceId || !openInvoiceIds.has(String(r.invoiceId)));
  const standaloneTicketDueCount = standaloneTickets.length;
  const standaloneTicketDueAmount = roundMoney(
    standaloneTickets.reduce((s, r) => s + Number(r.customerDueAmount || 0), 0),
  );
  const openInvoiceOutstanding = roundMoney(
    invoiceOnlyRows.reduce((s, r) => s + r.outstandingAmount, 0),
  );

  // ---------- filters (used for rows, groups and filtered totals) ----------
  const q = String(query.q || "").trim().toLowerCase();
  let rows = allRows.filter((r) => {
    if (query.debtorKey && r.debtorKey !== query.debtorKey) return false;
    if (query.category && r.category !== query.category) return false;
    if (query.debtorType && r.debtorType !== query.debtorType) return false;
    if (query.agentId && r.agentId !== query.agentId) return false;
    if (query.seasonId && r.hajjSeasonId !== query.seasonId) return false;
    if (query.groupId && r.umrahGroupId !== query.groupId) return false;
    if (query.paymentStatus && r.paymentStatus !== query.paymentStatus) return false;
    if (query.aging && r.aging !== query.aging) return false;
    if (query.overdueOnly && !r.overdue) return false;
    if (query.minDue && r.outstandingAmount < Number(query.minDue)) return false;
    if (query.maxDue && r.outstandingAmount > Number(query.maxDue)) return false;
    if (query.upcoming) {
      const days = r.daysToDeparture;
      if (days === null || days < 0) return false;
      if (query.upcoming === "today" && days !== 0) return false;
      if (query.upcoming === "3" && days > 3) return false;
      if (query.upcoming === "7" && days > 7) return false;
      if (query.upcoming === "30" && days > 30) return false;
    }
    if (q) {
      const hay = [
        r.debtorName,
        r.passengerName,
        r.paxCode,
        r.passportNumber,
        r.invoiceNo,
        r.agentName,
        r.agentCode,
        r.pnrNumber,
        r.groupName,
        r.groupCode,
        r.hajjRegistrationId || "",
        r.umrahGroupId || "",
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const filteredOutstanding = roundMoney(rows.reduce((s, r) => s + r.outstandingAmount, 0));
  const filteredDebtors = new Set(rows.map((r) => r.debtorKey)).size;

  // ---------- grouping (over filtered set, before pagination) ----------
  const groupBy = query.groupBy || "individual";
  const groups: DueGroups = {};
  if (groupBy === "agent") {
    const map = new Map<string, NonNullable<DueGroups["agent"]>[number]>();
    for (const r of rows) {
      const key = r.debtorType === "agent" ? r.debtorKey : "direct";
      const g = map.get(key) || {
        key,
        label: r.debtorType === "agent" ? r.agentName : "Direct Passengers",
        code: r.debtorType === "agent" ? r.agentCode : "",
        invoiceCount: 0,
        debtorCount: 0,
        totalBilled: 0,
        totalPaid: 0,
        outstanding: 0,
        rows: [] as DueRow[],
      };
      g.invoiceCount += 1;
      g.totalBilled = roundMoney(g.totalBilled + r.totalAmount);
      g.totalPaid = roundMoney(g.totalPaid + r.paidAmount);
      g.outstanding = roundMoney(g.outstanding + r.outstandingAmount);
      g.rows.push(r);
      map.set(key, g);
    }
    groups.agent = [...map.values()].map((g) => ({
      ...g,
      debtorCount: new Set(g.rows.map((r) => r.debtorKey)).size,
    }));
  } else if (groupBy === "service") {
    const map = new Map<string, NonNullable<DueGroups["service"]>[number]>();
    for (const r of rows) {
      const g = map.get(r.category) || {
        key: r.category,
        label: r.categoryLabel,
        invoiceCount: 0,
        debtorCount: 0,
        totalBilled: 0,
        totalPaid: 0,
        outstanding: 0,
        rows: [] as DueRow[],
      };
      g.invoiceCount += 1;
      g.totalBilled = roundMoney(g.totalBilled + r.totalAmount);
      g.totalPaid = roundMoney(g.totalPaid + r.paidAmount);
      g.outstanding = roundMoney(g.outstanding + r.outstandingAmount);
      g.rows.push(r);
      map.set(r.category, g);
    }
    groups.service = [...map.values()].map((g) => ({
      ...g,
      debtorCount: new Set(g.rows.map((r) => r.debtorKey)).size,
    }));
  }

  // ---------- sort + paginate ----------
  const sortKey = query.sort || "due";
  rows = [...rows].sort((a, b) => {
    if (sortKey === "oldest") {
      const da = a.daysOverdue ?? -99999;
      const db = b.daysOverdue ?? -99999;
      return db - da;
    }
    if (sortKey === "departure") {
      const ta = a.nextDepartureAt ? Date.parse(a.nextDepartureAt) : Number.MAX_SAFE_INTEGER;
      const tb = b.nextDepartureAt ? Date.parse(b.nextDepartureAt) : Number.MAX_SAFE_INTEGER;
      return ta - tb;
    }
    if (sortKey === "name") return a.debtorName.localeCompare(b.debtorName);
    return b.outstandingAmount - a.outstandingAmount;
  });

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(200, Math.max(1, Number(query.limit || 20)));
  const total = rows.length;
  const paged = query.all ? rows : rows.slice((page - 1) * limit, page * limit);

  return {
    data: paged,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    kpis,
    filteredSummary: { rowCount: total, debtorCount: filteredDebtors, outstanding: filteredOutstanding },
    groups,
    reconciliation: {
      openInvoiceCount: invoiceOnlyRows.length,
      openInvoiceOutstanding,
      hajjUnbilledCount: unbilledHajj.length,
      hajjUnbilledAmount: roundMoney(unbilledHajj.reduce((s, r) => s + Number(r.remainingAmount || 0), 0)),
      standaloneTicketDueCount,
      standaloneTicketDueAmount,
      asOf: new Date().toISOString(),
      businessDate: todayKey,
      source: "travel_invoices + air_tickets (active receivables > 0)",
    },
    options: {
      agents: [...new Map(agentRows.map((r) => [r.agentId || "", { id: r.agentId || "", name: r.agentName, code: r.agentCode }])).values()].filter((a) => a.id),
      seasons: [...new Map(allRows.filter((r) => r.hajjSeasonId).map((r) => [r.hajjSeasonId!, { id: r.hajjSeasonId!, label: r.groupName }])).values()],
      groups: [...new Map(allRows.filter((r) => r.umrahGroupId).map((r) => [r.umrahGroupId!, { id: r.umrahGroupId!, label: r.groupName }])).values()],
      categories: DUE_CATEGORIES.map((c) => ({ key: c.key, label: c.label })),
      aging: Object.entries(AGING_LABELS).map(([key, label]) => ({ key, label })),
    },
  };
}
