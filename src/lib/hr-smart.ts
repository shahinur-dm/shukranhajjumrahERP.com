import { Attendance, Business, EmployeeLeave } from "@/models";
import { periodBounds } from "@/lib/payroll";

export type HrRules = {
  officeStartTime: string;
  officeEndTime: string;
  graceMinutes: number;
  latePenaltyRatio: number;
  deductAbsent: boolean;
  deductUnpaidLeave: boolean;
  payOvertime: boolean;
  overtimeMultiplier: number;
  workingDaysPerMonth: number;
};

export const DEFAULT_HR_RULES: HrRules = {
  officeStartTime: "09:00",
  officeEndTime: "18:00",
  graceMinutes: 15,
  latePenaltyRatio: 3,
  deductAbsent: true,
  deductUnpaidLeave: true,
  payOvertime: true,
  overtimeMultiplier: 1.5,
  workingDaysPerMonth: 26,
};

export const LEAVE_ANNUAL_QUOTAS: Record<string, number> = {
  casual: 10,
  sick: 14,
  annual: 15,
  unpaid: 30,
  maternity: 112,
  paternity: 10,
};

export function normalizeHrRules(raw?: Partial<HrRules> | null): HrRules {
  return {
    officeStartTime: /^\d{2}:\d{2}$/.test(String(raw?.officeStartTime || ""))
      ? String(raw?.officeStartTime)
      : DEFAULT_HR_RULES.officeStartTime,
    officeEndTime: /^\d{2}:\d{2}$/.test(String(raw?.officeEndTime || ""))
      ? String(raw?.officeEndTime)
      : DEFAULT_HR_RULES.officeEndTime,
    graceMinutes: Math.max(0, Math.min(120, Number(raw?.graceMinutes ?? DEFAULT_HR_RULES.graceMinutes))),
    latePenaltyRatio: Math.max(0, Math.min(10, Number(raw?.latePenaltyRatio ?? DEFAULT_HR_RULES.latePenaltyRatio))),
    deductAbsent: raw?.deductAbsent !== undefined ? Boolean(raw.deductAbsent) : DEFAULT_HR_RULES.deductAbsent,
    deductUnpaidLeave:
      raw?.deductUnpaidLeave !== undefined ? Boolean(raw.deductUnpaidLeave) : DEFAULT_HR_RULES.deductUnpaidLeave,
    payOvertime: raw?.payOvertime !== undefined ? Boolean(raw.payOvertime) : DEFAULT_HR_RULES.payOvertime,
    overtimeMultiplier: Math.max(
      1,
      Math.min(3, Number(raw?.overtimeMultiplier ?? DEFAULT_HR_RULES.overtimeMultiplier)),
    ),
    workingDaysPerMonth: Math.max(
      15,
      Math.min(31, Number(raw?.workingDaysPerMonth ?? DEFAULT_HR_RULES.workingDaysPerMonth)),
    ),
  };
}

export async function getHrRules(): Promise<HrRules> {
  const business = await Business.findOne().select("hrRules").lean();
  return normalizeHrRules((business as { hrRules?: Partial<HrRules> } | null)?.hrRules);
}

function timeOnDate(dateKey: string, hhmm: string): Date {
  const [hh, mm] = hhmm.split(":").map(Number);
  const d = new Date(`${dateKey}T00:00:00`);
  if (Number.isNaN(d.getTime())) return new Date();
  d.setHours(hh || 0, mm || 0, 0, 0);
  return d;
}

export function computeAttendanceTiming(
  dateKey: string,
  punchIn?: Date | null,
  punchOut?: Date | null,
  status = "present",
  rules: HrRules = DEFAULT_HR_RULES,
) {
  if (!punchIn || (status !== "present" && status !== "half_day")) {
    return { minutes: 0, lateMinutes: 0, overtimeMinutes: 0 };
  }
  const minutes = punchOut ? Math.max(0, Math.round((punchOut.getTime() - punchIn.getTime()) / 60000)) : 0;
  const scheduledStart = timeOnDate(dateKey, rules.officeStartTime);
  const scheduledEnd = timeOnDate(dateKey, rules.officeEndTime);
  const diffIn = Math.round((punchIn.getTime() - scheduledStart.getTime()) / 60000);
  const lateMinutes = diffIn > rules.graceMinutes ? diffIn : 0;
  const overtimeMinutes =
    status === "present" && punchOut
      ? Math.max(0, Math.round((punchOut.getTime() - scheduledEnd.getTime()) / 60000))
      : 0;
  return { minutes, lateMinutes, overtimeMinutes };
}

export function formatDateKeyLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Automatically sync approved leave dates into Attendance so Attendance & Payroll stay accurate.
 * When a leave is rejected, removes only previously synced leave markers (isLeaveSynced: true).
 */
export async function syncLeaveToAttendance(leave: {
  employeeId: unknown;
  employeeName?: string;
  leaveType?: string;
  from: Date;
  to: Date;
  status: string;
  isHrDemo?: boolean;
}) {
  const from = new Date(leave.from.getFullYear(), leave.from.getMonth(), leave.from.getDate());
  const to = new Date(leave.to.getFullYear(), leave.to.getMonth(), leave.to.getDate());
  const keys: string[] = [];
  const cur = new Date(from);
  while (cur <= to && keys.length < 120) {
    keys.push(formatDateKeyLocal(cur));
    cur.setDate(cur.getDate() + 1);
  }
  if (!keys.length) return 0;

  if (leave.status === "approved") {
    for (const dateKey of keys) {
      await Attendance.findOneAndUpdate(
        { employeeId: leave.employeeId, dateKey },
        {
          $set: {
            employeeName: leave.employeeName || "",
            status: "leave",
            source: "manual",
            isLeaveSynced: true,
            minutes: 0,
            lateMinutes: 0,
            overtimeMinutes: 0,
            note: `Approved ${leave.leaveType || "leave"} leave`,
            ...(leave.isHrDemo ? { isHrDemo: true } : {}),
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    }
    return keys.length;
  }

  if (leave.status === "rejected") {
    const res = await Attendance.deleteMany({
      employeeId: leave.employeeId,
      dateKey: { $in: keys },
      isLeaveSynced: true,
    });
    return res.deletedCount || 0;
  }
  return 0;
}

export type MonthlyAttendanceStats = {
  employeeId: string;
  markedDays: number;
  presentDays: number;
  halfDays: number;
  leaveDaysCount: number;
  unpaidLeaveDays: number;
  absentDays: number;
  lateCount: number;
  totalMinutes: number;
  overtimeMinutes: number;
  overtimeHours: number;
  attendanceRate: number;
};

export async function getMonthlyAttendanceMap(
  employeeIds: string[],
  periodKey: string,
): Promise<Map<string, MonthlyAttendanceStats>> {
  const { from, to } = periodBounds(periodKey);
  const startKey = formatDateKeyLocal(from);
  const endKey = formatDateKeyLocal(to);

  const [attendanceRows, unpaidLeaves] = await Promise.all([
    Attendance.find({
      employeeId: { $in: employeeIds },
      dateKey: { $gte: startKey, $lte: endKey },
    }).lean(),
    EmployeeLeave.find({
      employeeId: { $in: employeeIds },
      leaveType: "unpaid",
      status: "approved",
      from: { $lte: to },
      to: { $gte: from },
    }).lean(),
  ]);

  const map = new Map<string, MonthlyAttendanceStats>();
  const ensure = (id: string) => {
    let row = map.get(id);
    if (!row) {
      row = {
        employeeId: id,
        markedDays: 0,
        presentDays: 0,
        halfDays: 0,
        leaveDaysCount: 0,
        unpaidLeaveDays: 0,
        absentDays: 0,
        lateCount: 0,
        totalMinutes: 0,
        overtimeMinutes: 0,
        overtimeHours: 0,
        attendanceRate: 100,
      };
      map.set(id, row);
    }
    return row;
  };

  for (const id of employeeIds) ensure(id);

  for (const row of attendanceRows) {
    const id = String(row.employeeId);
    const stat = ensure(id);
    stat.markedDays += 1;
    if (row.status === "present") stat.presentDays += 1;
    else if (row.status === "half_day") stat.halfDays += 1;
    else if (row.status === "leave") stat.leaveDaysCount += 1;
    else if (row.status === "absent") stat.absentDays += 1;
    if (Number(row.lateMinutes || 0) > 0) stat.lateCount += 1;
    stat.totalMinutes += Number(row.minutes || 0);
    stat.overtimeMinutes += Number(row.overtimeMinutes || 0);
  }

  for (const lv of unpaidLeaves) {
    const id = String(lv.employeeId);
    const stat = ensure(id);
    const lvFrom = new Date(Math.max(from.getTime(), new Date(lv.from).getTime()));
    const lvTo = new Date(Math.min(to.getTime(), new Date(lv.to).getTime()));
    const days = Math.max(
      0,
      Math.round(
        (new Date(lvTo.getFullYear(), lvTo.getMonth(), lvTo.getDate()).getTime() -
          new Date(lvFrom.getFullYear(), lvFrom.getMonth(), lvFrom.getDate()).getTime()) /
          86400000,
      ) + 1,
    );
    stat.unpaidLeaveDays += days;
  }

  for (const stat of map.values()) {
    stat.overtimeHours = Math.round((stat.overtimeMinutes / 60) * 10) / 10;
    const effectivePresent = stat.presentDays + stat.halfDays * 0.5 + stat.leaveDaysCount;
    stat.attendanceRate =
      stat.markedDays > 0 ? Math.min(100, Math.round((effectivePresent / stat.markedDays) * 100)) : 100;
  }

  return map;
}

export function computeAttendancePayrollAdjustment(
  basicSalary: number,
  stat: MonthlyAttendanceStats | undefined,
  rules: HrRules,
) {
  if (!stat || basicSalary <= 0) {
    return { overtimePay: 0, attendanceDeduction: 0, penaltyDays: 0 };
  }
  const dailyBasic = basicSalary / Math.max(1, rules.workingDaysPerMonth);
  const hourlyBasic = dailyBasic / 8;

  const overtimePay = rules.payOvertime
    ? Math.round((stat.overtimeMinutes / 60) * hourlyBasic * rules.overtimeMultiplier)
    : 0;

  let penaltyDays = 0;
  if (rules.deductAbsent) {
    penaltyDays += stat.absentDays + stat.halfDays * 0.5;
  }
  if (rules.deductUnpaidLeave) {
    penaltyDays += stat.unpaidLeaveDays;
  }
  if (rules.latePenaltyRatio > 0 && stat.lateCount >= rules.latePenaltyRatio) {
    penaltyDays += Math.floor(stat.lateCount / rules.latePenaltyRatio) * 0.5;
  }

  const attendanceDeduction = Math.round(penaltyDays * dailyBasic);
  return { overtimePay, attendanceDeduction, penaltyDays };
}
