import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { requireSession } from "@/lib/rbac";
import { Contact, EmployeeLeave, EmployeeTask, Payslip } from "@/models";
import {
  dhakaPeriodKeyNow,
  getEmployeeLeaderboard,
  getMonthlyAttendanceMap,
  LEAVE_ANNUAL_QUOTAS,
} from "@/lib/hr-smart";
import { isPeriodKey, periodBounds } from "@/lib/payroll";

export async function GET(req: NextRequest) {
  const { session, error } = await requireSession();
  if (error || !session) return error!;
  if (!["admin", "manager", "accountant"].includes(session.role)) {
    return NextResponse.json({ error: "forbidden", message: "HR Reports require HR / Manager / Accountant access." }, { status: 403 });
  }
  await connectDB();

  const { searchParams } = new URL(req.url);
  const rawMonth = searchParams.get("month") || "";
  const monthKey = isPeriodKey(rawMonth) ? rawMonth : dhakaPeriodKeyNow();
  const departmentFilter = String(searchParams.get("department") || "").trim();
  const q = String(searchParams.get("q") || "").trim().toLowerCase();

  const { from, to } = periodBounds(monthKey);
  const yearNum = Number(monthKey.slice(0, 4)) || new Date().getFullYear();
  const yearStart = new Date(yearNum, 0, 1);
  const yearEnd = new Date(yearNum, 11, 31, 23, 59, 59, 999);

  const employees = await Contact.find({ type: "employee", isActive: true })
    .select("_id name nameBn mobile whatsapp designation department avatarUrl cardNumber workType isHrDemo")
    .sort({ name: 1 })
    .lean();

  const empIds = employees.map((e) => e._id);
  const empIdStrs = empIds.map((id) => String(id));

  const [attMap, leaderboard, monthLeaves, yearApprovedLeaves, allTasks, slips] = await Promise.all([
    getMonthlyAttendanceMap(empIdStrs, monthKey),
    getEmployeeLeaderboard(monthKey),
    EmployeeLeave.find({
      employeeId: { $in: empIds },
      from: { $lte: to },
      to: { $gte: from },
    })
      .sort({ from: -1 })
      .lean(),
    EmployeeLeave.find({
      employeeId: { $in: empIds },
      status: "approved",
      from: { $lte: yearEnd },
      to: { $gte: yearStart },
    }).lean(),
    EmployeeTask.find({ employeeId: { $in: empIds } }).sort({ createdAt: -1 }).lean(),
    Payslip.find({ employeeId: { $in: empIds }, periodKey: monthKey }).lean(),
  ]);

  const slipMap = new Map(slips.map((s) => [String(s.employeeId), s]));

  const leaveByEmp = new Map<
    string,
    {
      monthApprovedDays: number;
      monthPendingCount: number;
      yearUsedDays: number;
      byType: Record<string, number>;
    }
  >();

  const ensureLeave = (id: string) => {
    let row = leaveByEmp.get(id);
    if (!row) {
      row = { monthApprovedDays: 0, monthPendingCount: 0, yearUsedDays: 0, byType: {} };
      leaveByEmp.set(id, row);
    }
    return row;
  };

  for (const lv of monthLeaves) {
    const entry = ensureLeave(String(lv.employeeId));
    if (lv.status === "pending") entry.monthPendingCount += 1;
    if (lv.status === "approved") {
      entry.monthApprovedDays += Number(lv.days || 0);
    }
  }

  for (const lv of yearApprovedLeaves) {
    const entry = ensureLeave(String(lv.employeeId));
    const days = Number(lv.days || 0);
    entry.yearUsedDays += days;
    const t = String(lv.leaveType || "casual");
    entry.byType[t] = (entry.byType[t] || 0) + days;
  }

  const tasksByEmp = new Map<string, { total: number; completed: number; inProgress: number; pending: number; urgent: number }>();
  for (const tk of allTasks) {
    const id = String(tk.employeeId);
    const cur = tasksByEmp.get(id) || { total: 0, completed: 0, inProgress: 0, pending: 0, urgent: 0 };
    cur.total += 1;
    if (tk.status === "completed") cur.completed += 1;
    else if (tk.status === "in_progress") cur.inProgress += 1;
    else if (tk.status === "pending") cur.pending += 1;
    if (tk.priority === "urgent" && tk.status !== "completed" && tk.status !== "cancelled") cur.urgent += 1;
    tasksByEmp.set(id, cur);
  }

  const maxMinutes = Math.max(1, ...Array.from(attMap.values()).map((s) => s.totalMinutes || 0));
  const annualTotalQuota = (LEAVE_ANNUAL_QUOTAS.casual || 10) + (LEAVE_ANNUAL_QUOTAS.sick || 14) + (LEAVE_ANNUAL_QUOTAS.annual || 15);

  const reportRows = employees
    .map((emp) => {
      const id = String(emp._id);
      const att = attMap.get(id);
      const lv = ensureLeave(id);
      const tk = tasksByEmp.get(id) || { total: 0, completed: 0, inProgress: 0, pending: 0, urgent: 0 };
      const slip = slipMap.get(id);

      const totalMinutes = Number(att?.totalMinutes || 0);
      const totalHours = Math.round((totalMinutes / 60) * 10) / 10;
      const overtimeHours = Number(att?.overtimeHours || 0);
      const attendanceRate = Number(att?.attendanceRate ?? 100);
      const taskRate = tk.total > 0 ? Math.round((tk.completed / tk.total) * 100) : 100;
      const workShare = Math.round((totalMinutes / maxMinutes) * 100);
      const performanceScore = Math.min(
        100,
        Math.round(attendanceRate * 0.45 + workShare * 0.35 + taskRate * 0.2),
      );

      return {
        employeeId: id,
        name: String(emp.name || emp.nameBn || "Staff"),
        designation: String(emp.designation || ""),
        department: String(emp.department || "General"),
        workType: String(emp.workType || "office"),
        mobile: String(emp.mobile || ""),
        whatsapp: String(emp.whatsapp || emp.mobile || ""),
        avatarUrl: String(emp.avatarUrl || ""),
        cardNumber: String((emp as { cardNumber?: string }).cardNumber || ""),
        isHrDemo: Boolean(emp.isHrDemo),
        attendance: {
          markedDays: Number(att?.markedDays || 0),
          presentDays: Number(att?.presentDays || 0),
          halfDays: Number(att?.halfDays || 0),
          absentDays: Number(att?.absentDays || 0),
          lateCount: Number(att?.lateCount || 0),
          leaveDaysCount: Number(att?.leaveDaysCount || 0),
          unpaidLeaveDays: Number(att?.unpaidLeaveDays || 0),
          totalMinutes,
          totalHours,
          overtimeHours,
          attendanceRate,
        },
        leaves: {
          monthApprovedDays: lv.monthApprovedDays,
          monthPendingCount: lv.monthPendingCount,
          yearUsedDays: lv.yearUsedDays,
          annualRemaining: Math.max(0, annualTotalQuota - lv.yearUsedDays),
          byType: lv.byType,
        },
        tasks: {
          ...tk,
          completionRate: taskRate,
        },
        payroll: slip
          ? {
              slipNo: slip.slipNo,
              status: slip.status,
              netPay: Number(slip.netPay || 0),
            }
          : null,
        performanceScore,
        isEmployeeOfMonth: leaderboard.winner?.employeeId === id,
      };
    })
    .filter((row) => {
      if (departmentFilter && row.department !== departmentFilter) return false;
      if (q) {
        return (
          row.name.toLowerCase().includes(q) ||
          row.designation.toLowerCase().includes(q) ||
          row.department.toLowerCase().includes(q) ||
          row.cardNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });

  const departments = [...new Set(employees.map((e) => String(e.department || "General")))].sort();

  const summary = {
    staffCount: reportRows.length,
    totalWorkHours: Math.round(reportRows.reduce((s, r) => s + r.attendance.totalHours, 0) * 10) / 10,
    totalOvertimeHours: Math.round(reportRows.reduce((s, r) => s + r.attendance.overtimeHours, 0) * 10) / 10,
    avgAttendanceRate: reportRows.length
      ? Math.round(reportRows.reduce((s, r) => s + r.attendance.attendanceRate, 0) / reportRows.length)
      : 100,
    totalLeaveDaysMonth: reportRows.reduce((s, r) => s + r.leaves.monthApprovedDays, 0),
    pendingLeavesCount: reportRows.reduce((s, r) => s + r.leaves.monthPendingCount, 0),
    tasksTotal: reportRows.reduce((s, r) => s + r.tasks.total, 0),
    tasksCompleted: reportRows.reduce((s, r) => s + r.tasks.completed, 0),
    taskCompletionRate: (() => {
      const tot = reportRows.reduce((s, r) => s + r.tasks.total, 0);
      const comp = reportRows.reduce((s, r) => s + r.tasks.completed, 0);
      return tot > 0 ? Math.round((comp / tot) * 100) : 100;
    })(),
  };

  return NextResponse.json({
    monthKey,
    departments,
    summary,
    leaderboard,
    rows: reportRows,
    leaveRecords: monthLeaves.map((lv) => {
      const emp = employees.find((e) => String(e._id) === String(lv.employeeId));
      return {
        _id: String(lv._id),
        employeeId: String(lv.employeeId),
        employeeName: lv.employeeName || emp?.name || "Staff",
        designation: emp?.designation || "",
        department: emp?.department || "",
        leaveType: lv.leaveType,
        from: lv.from,
        to: lv.to,
        days: lv.days,
        reason: lv.reason || "",
        status: lv.status,
      };
    }),
  });
}
