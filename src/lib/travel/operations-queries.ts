import {
  countryFromAirport,
  countryFromRoute,
  normalizeCountryName,
  saudiArabiaDestination,
  canonicalDestination,
  unknownDestinationCountry,
  type NormalizedCountry,
} from "@/lib/travel/country-utils";
import {
  HajjRegistration,
  Passenger,
  PassengerTask,
  TravelAgent,
  TravelInvoice,
  UmrahGroupMember,
} from "@/models/travel";

export const VALID_TASK_TYPES = ["medical", "ttc", "finger", "clearance", "ticket"] as const;
export type TaskType = (typeof VALID_TASK_TYPES)[number];

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  medical: "Medical",
  ttc: "TTC",
  finger: "Finger / Biometrics",
  clearance: "BMET Clearance",
  ticket: "Air Ticket",
};

export const VALID_TASK_STATUSES = ["pending", "in_progress", "completed", "rejected"] as const;
export type TaskStatus = (typeof VALID_TASK_STATUSES)[number];

export type ExpiryState = "valid" | "expiring_soon" | "expired";

export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? "").replace(/\r?\n/g, " ");
  // Prevent CSV spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const headLine = headers.map(escapeCsvCell).join(",");
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  return [headLine, ...bodyLines].join("\r\n");
}

export function computeExpiryState(
  expiryDate: Date | string | null | undefined,
  now = new Date(),
): { state: ExpiryState; daysRemaining: number | null } {
  if (!expiryDate) return { state: "valid", daysRemaining: null };
  const dt = expiryDate instanceof Date ? expiryDate : new Date(expiryDate);
  if (Number.isNaN(dt.getTime())) return { state: "valid", daysRemaining: null };
  const diffDays = Math.ceil((dt.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
  const sixMonthsOut = new Date(now);
  sixMonthsOut.setMonth(sixMonthsOut.getMonth() + 6);
  if (dt.getTime() < now.getTime()) return { state: "expired", daysRemaining: diffDays };
  if (dt.getTime() <= sixMonthsOut.getTime()) return { state: "expiring_soon", daysRemaining: diffDays };
  return { state: "valid", daysRemaining: diffDays };
}

type LeanPassenger = {
  _id: unknown;
  paxCode: string;
  fullName: string;
  passportNumber: string;
  passportExpiryDate: Date;
  nationality?: string;
  mobile: string;
  originalPassportStatus: string;
  clientType: string;
  agentId?: { _id?: unknown; name?: string; agentCode?: string } | unknown;
  createdAt?: Date;
};

type LeanInvoice = {
  _id: unknown;
  passengerId: unknown;
  purposeCode?: string;
  serviceDetails?: Record<string, unknown>;
  invoiceDate?: Date;
};

type LeanTask = {
  _id: unknown;
  passengerId: unknown;
  taskType: TaskType;
  status: TaskStatus;
  assignedStaffId?: unknown;
  assignedStaffName?: string;
  processingDate?: Date;
  completionDate?: Date;
  dueDate?: Date;
  notes?: string;
  medicalCenterName?: string;
  medicalVendorName?: string;
  medicalExpiryDate?: Date | null;
  medicalFee?: number;
  medicalIncompleteReason?: string;
  updatedAt?: Date;
  createdAt?: Date;
};

export type PassengerDestinationContext = {
  destinationsByPaxId: Map<string, NormalizedCountry[]>;
  serviceTypesByPaxId: Map<string, Set<string>>;
  invoiceCountByPaxId: Map<string, number>;
  latestTravelDateByPaxId: Map<string, Date>;
};

export async function loadPassengerDestinationContext(
  activePassengerIds?: string[],
): Promise<PassengerDestinationContext> {
  const invFilter: Record<string, unknown> = { isVoided: false };
  const regFilter: Record<string, unknown> = {};
  if (activePassengerIds && activePassengerIds.length > 0) {
    invFilter.passengerId = { $in: activePassengerIds };
    regFilter.passengerId = { $in: activePassengerIds };
  }

  const passengerFilter: Record<string, unknown> = {
    isDeleted: false,
    destinationCountry: { $nin: [null, ""] },
  };
  if (activePassengerIds && activePassengerIds.length > 0) {
    passengerFilter._id = { $in: activePassengerIds };
  }

  const [invoices, umrahMembers, hajjRegs, assignedPassengers] = await Promise.all([
    TravelInvoice.find(invFilter)
      .select("passengerId purposeCode serviceDetails invoiceDate")
      .sort({ invoiceDate: -1 })
      .lean() as Promise<LeanInvoice[]>,
    UmrahGroupMember.find(regFilter).select("passengerId").lean() as Promise<{ passengerId: unknown }[]>,
    HajjRegistration.find(regFilter).select("passengerId").lean() as Promise<{ passengerId: unknown }[]>,
    Passenger.find(passengerFilter).select("_id destinationCountry").lean() as Promise<
      { _id: unknown; destinationCountry?: string }[]
    >,
  ]);

  const mapByKey = new Map<string, Map<string, NormalizedCountry>>();
  const serviceTypesByPaxId = new Map<string, Set<string>>();
  const invoiceCountByPaxId = new Map<string, number>();
  const latestTravelDateByPaxId = new Map<string, Date>();

  const addDest = (paxId: string, country: NormalizedCountry) => {
    if (!country.isKnown) return;
    let map = mapByKey.get(paxId);
    if (!map) {
      map = new Map<string, NormalizedCountry>();
      mapByKey.set(paxId, map);
    }
    if (!map.has(country.countryKey)) {
      map.set(country.countryKey, country);
    }
  };

  const addServiceType = (paxId: string, kind: string) => {
    let set = serviceTypesByPaxId.get(paxId);
    if (!set) {
      set = new Set<string>();
      serviceTypesByPaxId.set(paxId, set);
    }
    set.add(kind);
  };

  for (const passenger of assignedPassengers) {
    const country = canonicalDestination(passenger.destinationCountry);
    if (country) addDest(String(passenger._id), country);
  }

  const saudi = saudiArabiaDestination();

  for (const m of umrahMembers) {
    const pid = String(m.passengerId || "");
    if (!pid) continue;
    addDest(pid, saudi);
    addServiceType(pid, "umrah");
  }

  for (const h of hajjRegs) {
    const pid = String(h.passengerId || "");
    if (!pid) continue;
    addDest(pid, saudi);
    addServiceType(pid, "hajj");
  }

  for (const inv of invoices) {
    const pid = String(inv.passengerId || "");
    if (!pid) continue;
    invoiceCountByPaxId.set(pid, (invoiceCountByPaxId.get(pid) || 0) + 1);

    const code = String(inv.purposeCode || "").toLowerCase();
    if (code) addServiceType(pid, code);

    const det = (inv.serviceDetails || {}) as Record<string, unknown>;
    const rawFlightDate = det.flightDate || det.travelDate;
    if (rawFlightDate) {
      const dt = new Date(String(rawFlightDate));
      if (!Number.isNaN(dt.getTime())) {
        const prev = latestTravelDateByPaxId.get(pid);
        if (!prev || dt.getTime() > prev.getTime()) {
          latestTravelDateByPaxId.set(pid, dt);
        }
      }
    }

    if (code === "umrah" || code === "hajj") {
      addDest(pid, saudi);
      continue;
    }

    const explicitCountry = normalizeCountryName(
      String(det.country || det.visaCountry || det.destinationCountry || ""),
    );
    if (explicitCountry.isKnown) {
      addDest(pid, explicitCountry);
      continue;
    }

    const fromAirport = countryFromAirport(String(det.destinationAirport || ""));
    if (fromAirport && fromAirport.isKnown) {
      addDest(pid, fromAirport);
      continue;
    }

    const fromRoute = countryFromRoute(String(det.route || ""));
    if (fromRoute && fromRoute.isKnown) {
      addDest(pid, fromRoute);
    }
  }

  const destinationsByPaxId = new Map<string, NormalizedCountry[]>();
  for (const [pid, countryMap] of mapByKey.entries()) {
    destinationsByPaxId.set(pid, Array.from(countryMap.values()));
  }

  return {
    destinationsByPaxId,
    serviceTypesByPaxId,
    invoiceCountByPaxId,
    latestTravelDateByPaxId,
  };
}

export async function getOperationsKpiOverview() {
  const now = new Date();
  const activePaxIdsRaw = (await Passenger.find({ isDeleted: false }).select("_id").lean()) as { _id: unknown }[];
  const activePaxIds = activePaxIdsRaw.map((p) => String(p._id));

  const [openTasks, destCtx] = await Promise.all([
    PassengerTask.find({
      passengerId: { $in: activePaxIds },
      status: { $in: ["pending", "in_progress"] },
    })
      .select("passengerId status dueDate taskType")
      .lean() as Promise<{ passengerId: unknown; status: string; dueDate?: Date; taskType: string }[]>,
    loadPassengerDestinationContext(activePaxIds),
  ]);

  const affectedSet = new Set<string>();
  let overdueCount = 0;
  for (const t of openTasks) {
    affectedSet.add(String(t.passengerId));
    if (t.dueDate && new Date(t.dueDate).getTime() < now.getTime()) {
      overdueCount += 1;
    }
  }

  const countryKeys = new Set<string>();
  let assignedPax = 0;
  for (const pid of activePaxIds) {
    const list = destCtx.destinationsByPaxId.get(pid);
    if (list && list.length > 0) {
      assignedPax += 1;
      for (const c of list) {
        if (c.isKnown) countryKeys.add(c.countryKey);
      }
    }
  }

  return {
    pendingWorkCount: openTasks.length,
    pendingWorkPassengers: affectedSet.size,
    pendingWorkOverdue: overdueCount,
    knownDestinationCountries: countryKeys.size,
    assignedDestinationPassengers: assignedPax,
  };
}

export type PendingWorkQuery = {
  q?: string;
  taskType?: string;
  status?: string;
  clientType?: string;
  agentId?: string;
  assignedStaff?: string;
  country?: string;
  expiryStatus?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  page?: number;
  limit?: number;
  all?: boolean;
};

export async function queryPendingWork(params: PendingWorkQuery) {
  const now = new Date();
  const passengers = (await Passenger.find({ isDeleted: false })
    .populate("agentId", "name agentCode")
    .select(
      "paxCode fullName passportNumber passportExpiryDate nationality mobile originalPassportStatus clientType agentId createdAt",
    )
    .lean()) as LeanPassenger[];

  const paxMap = new Map<string, LeanPassenger>();
  const activePaxIds: string[] = [];
  for (const p of passengers) {
    const id = String(p._id);
    paxMap.set(id, p);
    activePaxIds.push(id);
  }

  const [tasks, destCtx, agents] = await Promise.all([
    PassengerTask.find({ passengerId: { $in: activePaxIds } }).lean() as Promise<LeanTask[]>,
    loadPassengerDestinationContext(activePaxIds),
    TravelAgent.find({ status: "active" }).select("_id name agentCode").sort({ name: 1 }).lean() as Promise<
      { _id: unknown; name: string; agentCode: string }[]
    >,
  ]);

  const unknown = unknownDestinationCountry();

  // Compute global open metrics across ALL active passengers
  let globalPending = 0;
  let globalInProgress = 0;
  let globalCompleted = 0;
  let globalRejected = 0;
  let globalOverdue = 0;
  const globalAffectedPax = new Set<string>();
  const byTaskType: Record<TaskType, number> = {
    medical: 0,
    ttc: 0,
    finger: 0,
    clearance: 0,
    ticket: 0,
  };
  const staffSet = new Set<string>();
  const countryFilterMap = new Map<string, NormalizedCountry>();

  const enrichedAll = tasks
    .map((task) => {
      const pid = String(task.passengerId);
      const pax = paxMap.get(pid);
      if (!pax) return null;

      const dests = destCtx.destinationsByPaxId.get(pid) || [unknown];
      for (const d of dests) {
        countryFilterMap.set(d.countryKey, d);
      }
      const primaryDest = dests[0] || unknown;
      const agentObj =
        pax.agentId && typeof pax.agentId === "object"
          ? (pax.agentId as { _id?: unknown; name?: string; agentCode?: string })
          : null;
      const agentIdStr = agentObj?._id ? String(agentObj._id) : "";
      const agentName =
        agentObj?.name ||
        (pax.clientType === "walk_in" ? "Walk-In" : pax.clientType === "direct" ? "Direct Client" : "Direct");

      const { state: expiryState, daysRemaining } = computeExpiryState(pax.passportExpiryDate, now);
      const isOpen = task.status === "pending" || task.status === "in_progress";
      const dueMs = task.dueDate ? new Date(task.dueDate).getTime() : null;
      const isOverdue = Boolean(isOpen && dueMs !== null && !Number.isNaN(dueMs) && dueMs < now.getTime());

      if (task.status === "pending") globalPending += 1;
      else if (task.status === "in_progress") globalInProgress += 1;
      else if (task.status === "completed") globalCompleted += 1;
      else if (task.status === "rejected") globalRejected += 1;
      if (isOpen) {
        globalAffectedPax.add(pid);
        if (VALID_TASK_TYPES.includes(task.taskType)) {
          byTaskType[task.taskType] += 1;
        }
      }
      if (isOverdue) globalOverdue += 1;
      if (task.assignedStaffName?.trim()) staffSet.add(task.assignedStaffName.trim());

      return {
        taskId: String(task._id),
        passengerId: pid,
        paxCode: pax.paxCode,
        fullName: pax.fullName,
        passportNumber: pax.passportNumber,
        passportExpiryDate: pax.passportExpiryDate,
        expiryState,
        daysRemaining,
        originalPassportStatus: pax.originalPassportStatus,
        nationality: pax.nationality || "Bangladeshi",
        mobile: pax.mobile,
        clientType: pax.clientType,
        agentId: agentIdStr,
        agentName,
        destinationCountry: primaryDest.countryName,
        destinationCountryKey: primaryDest.countryKey,
        destinationIsoCode: primaryDest.isoCode,
        destinations: dests,
        taskType: task.taskType,
        taskLabel: TASK_TYPE_LABELS[task.taskType] || task.taskType.toUpperCase(),
        status: task.status,
        assignedStaffName: task.assignedStaffName || "",
        processingDate: task.processingDate || null,
        completionDate: task.completionDate || null,
        dueDate: task.dueDate || null,
        isOverdue,
        medicalCenterName: task.medicalCenterName || "",
        medicalVendorName: task.medicalVendorName || "",
        medicalExpiryDate: task.medicalExpiryDate || null,
        medicalFee: task.medicalFee || 0,
        medicalIncompleteReason: task.medicalIncompleteReason || "",
        notes: task.notes || "",
        updatedAt: task.updatedAt || task.createdAt || new Date(),
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  // Apply filters (default status = "all_open" -> pending + in_progress)
  const q = String(params.q || "").trim().toLowerCase();
  const statusFilter = String(params.status || "all_open").toLowerCase();
  const taskTypeFilter = String(params.taskType || "all").toLowerCase();
  const clientTypeFilter = String(params.clientType || "all").toLowerCase();
  const agentIdFilter = String(params.agentId || "all");
  const staffFilter = String(params.assignedStaff || "all");
  const countryFilter = String(params.country || "all").toLowerCase();
  const expiryFilter = String(params.expiryStatus || "all").toLowerCase();

  const filtered = enrichedAll.filter((row) => {
    if (statusFilter === "all_open") {
      if (row.status !== "pending" && row.status !== "in_progress") return false;
    } else if (statusFilter === "overdue") {
      if (!row.isOverdue) return false;
    } else if (statusFilter !== "all" && row.status !== statusFilter) {
      return false;
    }

    if (taskTypeFilter !== "all" && row.taskType !== taskTypeFilter) return false;
    if (clientTypeFilter !== "all" && row.clientType !== clientTypeFilter) return false;
    if (agentIdFilter !== "all" && row.agentId !== agentIdFilter) return false;
    if (staffFilter !== "all") {
      if (staffFilter === "__unassigned__") {
        if (row.assignedStaffName) return false;
      } else if (row.assignedStaffName !== staffFilter) {
        return false;
      }
    }
    if (countryFilter !== "all" && !row.destinations.some((d) => d.countryKey === countryFilter)) {
      return false;
    }
    if (expiryFilter !== "all" && row.expiryState !== expiryFilter) return false;

    if (q) {
      const haystack = [
        row.fullName,
        row.paxCode,
        row.passportNumber,
        row.mobile,
        row.agentName,
        row.assignedStaffName,
        row.destinationCountry,
        row.taskLabel,
        row.notes,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  // Sort
  const sortBy = params.sortBy || "updatedAt";
  const dir = params.sortDir === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    switch (sortBy) {
      case "passengerName":
        return a.fullName.localeCompare(b.fullName) * dir;
      case "taskType":
        return a.taskLabel.localeCompare(b.taskLabel) * dir;
      case "status":
        return a.status.localeCompare(b.status) * dir;
      case "dueDate": {
        const ta = a.dueDate ? new Date(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
        const tb = b.dueDate ? new Date(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
        return (ta - tb) * dir;
      }
      case "passportExpiryDate": {
        const ea = new Date(a.passportExpiryDate).getTime();
        const eb = new Date(b.passportExpiryDate).getTime();
        return (ea - eb) * dir;
      }
      case "updatedAt":
      default: {
        const ua = new Date(a.updatedAt).getTime();
        const ub = new Date(b.updatedAt).getTime();
        return (ua - ub) * dir;
      }
    }
  });

  const filteredPaxSet = new Set(filtered.map((r) => r.passengerId));
  const filteredOverdue = filtered.filter((r) => r.isOverdue).length;

  const page = Math.max(1, Number(params.page || 1));
  const limit = params.all ? Math.max(1, filtered.length) : Math.min(100, Math.max(1, Number(params.limit || 25)));
  const total = filtered.length;
  const rows = params.all ? filtered : filtered.slice((page - 1) * limit, page * limit);

  return {
    summary: {
      totalOpenTasks: globalPending + globalInProgress,
      pendingCount: globalPending,
      inProgressCount: globalInProgress,
      completedCount: globalCompleted,
      rejectedCount: globalRejected,
      overdueCount: globalOverdue,
      affectedPassengers: globalAffectedPax.size,
      byTaskType,
    },
    filteredSummary: {
      matchedTasks: filtered.length,
      matchedPassengers: filteredPaxSet.size,
      matchedOverdue: filteredOverdue,
    },
    filterOptions: {
      agents: agents.map((a) => ({ id: String(a._id), name: a.name, code: a.agentCode })),
      staff: Array.from(staffSet).sort(),
      countries: Array.from(countryFilterMap.values()).sort((a, b) => {
        if (!a.isKnown) return 1;
        if (!b.isKnown) return -1;
        return a.countryName.localeCompare(b.countryName);
      }),
    },
    rows,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export type CountryPassengerQuery = {
  country?: string;
  q?: string;
  nationality?: string;
  expiryStatus?: string;
  clientType?: string;
  agentId?: string;
  taskStatus?: string;
  serviceType?: string;
  taskStage?: string;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  page?: number;
  limit?: number;
  all?: boolean;
};

export async function queryPassengersByCountry(params: CountryPassengerQuery) {
  const now = new Date();
  const passengers = (await Passenger.find({ isDeleted: false })
    .populate("agentId", "name agentCode")
    .select(
      "paxCode fullName passportNumber passportExpiryDate nationality mobile originalPassportStatus clientType agentId createdAt",
    )
    .lean()) as LeanPassenger[];

  const activePaxIds = passengers.map((p) => String(p._id));
  const [tasks, destCtx, agents] = await Promise.all([
    PassengerTask.find({ passengerId: { $in: activePaxIds } })
      .select("passengerId taskType status dueDate")
      .lean() as Promise<{ passengerId: unknown; taskType: TaskType; status: TaskStatus; dueDate?: Date }[]>,
    loadPassengerDestinationContext(activePaxIds),
    TravelAgent.find({ status: "active" }).select("_id name agentCode").sort({ name: 1 }).lean() as Promise<
      { _id: unknown; name: string; agentCode: string }[]
    >,
  ]);

  const tasksByPax = new Map<string, { taskType: TaskType; status: TaskStatus; dueDate?: Date }[]>();
  for (const t of tasks) {
    const pid = String(t.passengerId);
    const list = tasksByPax.get(pid) || [];
    list.push(t);
    tasksByPax.set(pid, list);
  }

  const unknown = unknownDestinationCountry();
  const breakdownMap = new Map<
    string,
    {
      countryKey: string;
      countryName: string;
      isoCode: string;
      isKnown: boolean;
      passengerCount: number;
      openTaskCount: number;
      expiredCount: number;
      expiringSoonCount: number;
    }
  >();
  const nationalitySet = new Set<string>();
  let assignedPassengers = 0;
  let unassignedPassengers = 0;

  const enrichedAll = passengers.map((pax) => {
    const pid = String(pax._id);
    const knownDests = destCtx.destinationsByPaxId.get(pid) || [];
    const destinations = knownDests.length > 0 ? knownDests : [unknown];
    if (knownDests.length > 0) assignedPassengers += 1;
    else unassignedPassengers += 1;

    const primary = destinations[0];
    const paxTasks = tasksByPax.get(pid) || [];
    const openTasks = paxTasks.filter((t) => t.status === "pending" || t.status === "in_progress");
    const rejectedTasks = paxTasks.filter((t) => t.status === "rejected");
    const { state: expiryState, daysRemaining } = computeExpiryState(pax.passportExpiryDate, now);

    for (const d of destinations) {
      let bucket = breakdownMap.get(d.countryKey);
      if (!bucket) {
        bucket = {
          countryKey: d.countryKey,
          countryName: d.countryName,
          isoCode: d.isoCode,
          isKnown: d.isKnown,
          passengerCount: 0,
          openTaskCount: 0,
          expiredCount: 0,
          expiringSoonCount: 0,
        };
        breakdownMap.set(d.countryKey, bucket);
      }
      bucket.passengerCount += 1;
      bucket.openTaskCount += openTasks.length;
      if (expiryState === "expired") bucket.expiredCount += 1;
      if (expiryState === "expiring_soon") bucket.expiringSoonCount += 1;
    }

    const nat = String(pax.nationality || "Bangladeshi").trim() || "Bangladeshi";
    nationalitySet.add(nat);

    const agentObj =
      pax.agentId && typeof pax.agentId === "object"
        ? (pax.agentId as { _id?: unknown; name?: string; agentCode?: string })
        : null;
    const agentIdStr = agentObj?._id ? String(agentObj._id) : "";
    const agentName =
      agentObj?.name ||
      (pax.clientType === "walk_in" ? "Walk-In" : pax.clientType === "direct" ? "Direct Client" : "Direct");

    const services = Array.from(destCtx.serviceTypesByPaxId.get(pid) || []);

    return {
      passengerId: pid,
      paxCode: pax.paxCode,
      fullName: pax.fullName,
      passportNumber: pax.passportNumber,
      passportExpiryDate: pax.passportExpiryDate,
      expiryState,
      daysRemaining,
      originalPassportStatus: pax.originalPassportStatus,
      nationality: nat,
      mobile: pax.mobile,
      clientType: pax.clientType,
      agentId: agentIdStr,
      agentName,
      destinationCountry: primary.countryName,
      destinationCountryKey: primary.countryKey,
      destinationIsoCode: primary.isoCode,
      isDestinationKnown: primary.isKnown,
      destinations,
      services,
      invoiceCount: destCtx.invoiceCountByPaxId.get(pid) || 0,
      latestTravelDate: destCtx.latestTravelDateByPaxId.get(pid) || null,
      openTaskCount: openTasks.length,
      rejectedTaskCount: rejectedTasks.length,
      totalTaskCount: paxTasks.length,
      taskSummary: openTasks.map((t) => TASK_TYPE_LABELS[t.taskType] || t.taskType),
      createdAt: pax.createdAt || new Date(),
    };
  });

  const q = String(params.q || "").trim().toLowerCase();
  const countryFilter = String(params.country || "all").toLowerCase();
  const nationalityFilter = String(params.nationality || "all").toLowerCase();
  const expiryFilter = String(params.expiryStatus || "all").toLowerCase();
  const clientTypeFilter = String(params.clientType || "all").toLowerCase();
  const agentIdFilter = String(params.agentId || "all");
  const taskStatusFilter = String(params.taskStatus || "all").toLowerCase();
  const serviceFilter = String(params.serviceType || "all").toLowerCase();
  const stageFilter = String(params.taskStage || "all").toLowerCase();
  const stageIsKnown = (VALID_TASK_TYPES as readonly string[]).includes(stageFilter);

  const filtered = enrichedAll.filter((row) => {
    if (countryFilter !== "all" && !row.destinations.some((d) => d.countryKey === countryFilter)) {
      return false;
    }
    if (nationalityFilter !== "all" && row.nationality.toLowerCase() !== nationalityFilter) {
      return false;
    }
    if (expiryFilter !== "all" && row.expiryState !== expiryFilter) return false;
    if (clientTypeFilter !== "all" && row.clientType !== clientTypeFilter) return false;
    if (agentIdFilter !== "all" && row.agentId !== agentIdFilter) return false;
    if (taskStatusFilter === "has_open" && row.openTaskCount === 0) return false;
    if (taskStatusFilter === "all_done" && row.openTaskCount > 0) return false;
    if (taskStatusFilter === "has_rejected" && row.rejectedTaskCount === 0) return false;
    if (serviceFilter !== "all" && !row.services.includes(serviceFilter)) return false;
    if (stageFilter !== "all") {
      if (!stageIsKnown) return false;
      const hasOpenStage = (tasksByPax.get(row.passengerId) || []).some(
        (task) => task.taskType === stageFilter && (task.status === "pending" || task.status === "in_progress"),
      );
      if (!hasOpenStage) return false;
    }

    if (q) {
      const haystack = [
        row.fullName,
        row.paxCode,
        row.passportNumber,
        row.mobile,
        row.nationality,
        row.agentName,
        ...row.destinations.map((d) => d.countryName),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sortBy = params.sortBy || "passengerCount";
  const dir = params.sortDir === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    switch (sortBy) {
      case "countryName":
        return a.destinationCountry.localeCompare(b.destinationCountry) * dir;
      case "fullName":
        return a.fullName.localeCompare(b.fullName) * dir;
      case "passportExpiryDate":
        return (new Date(a.passportExpiryDate).getTime() - new Date(b.passportExpiryDate).getTime()) * dir;
      case "pendingCount":
        return (a.openTaskCount - b.openTaskCount) * dir;
      case "createdAt":
      default:
        return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
    }
  });

  const countryBreakdown = Array.from(breakdownMap.values()).sort((a, b) => {
    if (a.isKnown !== b.isKnown) return a.isKnown ? -1 : 1;
    if (b.passengerCount !== a.passengerCount) return b.passengerCount - a.passengerCount;
    return a.countryName.localeCompare(b.countryName);
  });

  const knownCountries = countryBreakdown.filter((c) => c.isKnown);
  const page = Math.max(1, Number(params.page || 1));
  const limit = params.all ? Math.max(1, filtered.length) : Math.min(100, Math.max(1, Number(params.limit || 25)));
  const total = filtered.length;
  const rows = params.all ? filtered : filtered.slice((page - 1) * limit, page * limit);

  return {
    summary: {
      totalPassengers: passengers.length,
      knownCountryCount: knownCountries.length,
      assignedPassengers,
      unassignedPassengers,
      filteredPassengers: filtered.length,
    },
    countryBreakdown,
    filterOptions: {
      nationalities: Array.from(nationalitySet).sort(),
      agents: agents.map((a) => ({ id: String(a._id), name: a.name, code: a.agentCode })),
    },
    rows,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}
