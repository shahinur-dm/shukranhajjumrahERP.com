"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  BarChart3,
  CalendarCheck2,
  CalendarClock,
  CheckSquare,
  Crown,
  Download,
  MessageCircle,
  Printer,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { EmptyState } from "@/components/ui";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { HrNavRibbon } from "@/components/hr/HrNavRibbon";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { currentPeriodKey, formatTk } from "@/lib/payroll";
import { cn, formatDateBD } from "@/lib/utils";

type ReportRow = {
  employeeId: string;
  name: string;
  designation: string;
  department: string;
  workType: string;
  mobile: string;
  whatsapp: string;
  avatarUrl: string;
  cardNumber: string;
  isHrDemo: boolean;
  attendance: {
    markedDays: number;
    presentDays: number;
    halfDays: number;
    absentDays: number;
    lateCount: number;
    leaveDaysCount: number;
    unpaidLeaveDays: number;
    totalMinutes: number;
    totalHours: number;
    overtimeHours: number;
    attendanceRate: number;
  };
  leaves: {
    monthApprovedDays: number;
    monthPendingCount: number;
    yearUsedDays: number;
    annualRemaining: number;
    byType: Record<string, number>;
  };
  tasks: {
    total: number;
    completed: number;
    inProgress: number;
    pending: number;
    urgent: number;
    completionRate: number;
  };
  payroll: {
    slipNo: string;
    status: string;
    netPay: number;
  } | null;
  performanceScore: number;
  isEmployeeOfMonth: boolean;
};

type LeaveRecord = {
  _id: string;
  employeeId: string;
  employeeName: string;
  designation: string;
  department: string;
  leaveType: string;
  from: string;
  to: string;
  days: number;
  reason: string;
  status: string;
};

type ReportResponse = {
  monthKey: string;
  departments: string[];
  summary: {
    staffCount: number;
    totalWorkHours: number;
    totalOvertimeHours: number;
    avgAttendanceRate: number;
    totalLeaveDaysMonth: number;
    pendingLeavesCount: number;
    tasksTotal: number;
    tasksCompleted: number;
    taskCompletionRate: number;
  };
  leaderboard: {
    winner: {
      employeeId: string;
      name: string;
      designation: string;
      avatarUrl: string;
      totalMinutes: number;
      totalHours: number;
      presentDays: number;
      overtimeHours: number;
      attendanceRate: number;
      tasksCompleted: number;
    } | null;
    podium: Array<{
      rank: number;
      employeeId: string;
      name: string;
      totalHours: number;
      attendanceRate: number;
    }>;
  };
  rows: ReportRow[];
  leaveRecords: LeaveRecord[];
};

function formatHm(minutes: number) {
  if (!minutes) return "0h 0m";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

function csvCell(v: unknown) {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function HrReportsPage() {
  const [monthKey, setMonthKey] = useState(currentPeriodKey());
  const [department, setDepartment] = useState("");
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"performance" | "leaves" | "tasks">("performance");
  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ month: monthKey });
      if (department) qs.set("department", department);
      if (q.trim()) qs.set("q", q.trim());
      const res = await fetch(`/api/hr/reports?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed to load HR report");
      setData(json);
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load HR report.");
    } finally {
      setLoading(false);
    }
  }, [monthKey, department, q]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  function exportCsv() {
    if (!data?.rows.length) return;
    const headers = [
      "Employee",
      "Card ID",
      "Department",
      "Designation",
      "Worked Hours",
      "Overtime Hours",
      "Present Days",
      "Half Days",
      "Absent Days",
      "Late Count",
      "Attendance %",
      "Month Leaves (Days)",
      "YTD Leaves Used",
      "Annual Leave Remaining",
      "Tasks Completed",
      "Total Tasks",
      "Performance Score %",
    ];
    const body = data.rows.map((r) => [
      r.name,
      r.cardNumber,
      r.department,
      r.designation,
      r.attendance.totalHours,
      r.attendance.overtimeHours,
      r.attendance.presentDays,
      r.attendance.halfDays,
      r.attendance.absentDays,
      r.attendance.lateCount,
      r.attendance.attendanceRate,
      r.leaves.monthApprovedDays,
      r.leaves.yearUsedDays,
      r.leaves.annualRemaining,
      r.tasks.completed,
      r.tasks.total,
      r.performanceScore,
    ]);
    const csv = "\uFEFF" + [headers, ...body].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hr-performance-report-${monthKey}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  const rows = data?.rows || [];
  const summary = data?.summary;
  const winner = data?.leaderboard?.winner;
  const hasDemoData = rows.some((r) => r.isHrDemo);

  return (
    <div className="gp-desk space-y-3.5">
      {/* Hero */}
      <section
        className="no-print relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-4 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #24194A 52%, #0B2B45 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #A855F7 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-fuchsia-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN SMART HR · PERFORMANCE, ATTENDANCE &amp; LEAVE (CHUTI) ANALYTICS
            </p>
            <h1 className="mt-1 flex items-center gap-2 text-xl font-extrabold tracking-tight !text-white sm:text-2xl">
              <BarChart3 className="h-5 w-5 text-fuchsia-300" /> HR &amp; Employee Performance Reports
            </h1>
            <p className="mt-0.5 text-xs text-slate-300">
              Unified HR console for Work Hours, Attendance Rate, Leave (Chuti) balances, and Task completion per staff.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              className="h-9 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
            />
            <button type="button" className="gp-btn gp-btn-ghost h-9 px-3 text-xs" onClick={exportCsv} disabled={!rows.length}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button type="button" className="gp-btn gp-btn-ghost h-9 px-3 text-xs" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print Report
            </button>
          </div>
        </div>
      </section>

      <div className="no-print">
        <HrNavRibbon hasDemoData={hasDemoData} onDemoChanged={() => void load()} />
      </div>

      {err ? (
        <p className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {err}
        </p>
      ) : null}

      {/* Employee of the Month + 4 Colorful Summary KPI Cards */}
      {summary ? (
        <div className="grid gap-3 lg:grid-cols-12">
          <div
            className="relative overflow-hidden rounded-2xl border border-amber-300/70 p-4 text-white shadow-md lg:col-span-4"
            style={{ background: "linear-gradient(135deg, #1E1B4B 0%, #4C1D95 55%, #0F766E 100%)" }}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-300">
                <Crown className="h-3.5 w-3.5" /> Employee of the Month ({monthKey})
              </p>
              <Award className="h-5 w-5 text-amber-300" />
            </div>
            {winner ? (
              <div className="mt-2.5 flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ClientAvatar name={winner.name} avatarUrl={winner.avatarUrl} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-white">{winner.name}</p>
                    <p className="truncate text-[11px] text-amber-200">{winner.designation || "Top Performer"}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-lg font-extrabold text-amber-300">{formatHm(winner.totalMinutes)}</p>
                  <p className="text-[10px] font-bold text-emerald-300">{winner.attendanceRate}% · {winner.tasksCompleted} tasks</p>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-200">No work hours logged for {monthKey} yet.</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:col-span-8">
            <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-3.5 shadow-sm">
              <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-700">
                <Users className="h-3.5 w-3.5" /> Staff &amp; Hours
              </p>
              <p className="mt-1 text-xl font-extrabold text-slate-900">{summary.totalWorkHours}h</p>
              <p className="text-[11px] text-slate-500">{summary.staffCount} staff · +{summary.totalOvertimeHours}h OT</p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-3.5 shadow-sm">
              <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700">
                <CalendarCheck2 className="h-3.5 w-3.5" /> Avg Attendance
              </p>
              <p className="mt-1 text-xl font-extrabold text-emerald-700">{summary.avgAttendanceRate}%</p>
              <p className="text-[11px] text-slate-500">Present + synced leaves</p>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-3.5 shadow-sm">
              <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-700">
                <CalendarClock className="h-3.5 w-3.5" /> Leaves (Chuti)
              </p>
              <p className="mt-1 text-xl font-extrabold text-amber-700">{summary.totalLeaveDaysMonth}d</p>
              <p className="text-[11px] text-slate-500">{summary.pendingLeavesCount} pending request(s)</p>
            </div>

            <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-3.5 shadow-sm">
              <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-violet-700">
                <CheckSquare className="h-3.5 w-3.5" /> Task Completion
              </p>
              <p className="mt-1 text-xl font-extrabold text-violet-700">{summary.taskCompletionRate}%</p>
              <p className="text-[11px] text-slate-500">{summary.tasksCompleted} / {summary.tasksTotal} completed</p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Controls & Tabs */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1">
          {(["performance", "leaves", "tasks"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                "rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer",
                tab === t ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              {t === "performance" ? "Performance & Attendance" : t === "leaves" ? "Leaves (Chuti) Register" : "Tasks & Productivity"}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              className="gp-input gp-input-icon-left h-8 w-48 text-xs"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search employee..."
            />
          </div>
          <select
            className="gp-input h-8 w-auto min-w-[155px] text-xs"
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          >
            <option value="">All Departments</option>
            {(data?.departments || []).map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <EmptyState message="Generating HR performance report..." />
      ) : tab === "leaves" ? (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="gp-table gp-table-compact w-full text-xs">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Type</th>
                <th>Dates</th>
                <th className="text-center">Days</th>
                <th>Reason</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {(data?.leaveRecords || []).length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">No leaves recorded for {monthKey}.</td></tr>
              ) : (
                data?.leaveRecords.map((lv) => (
                  <tr key={lv._id}>
                    <td>
                      <Link href={`/contacts/employees/${lv.employeeId}`} className="font-bold text-slate-900 hover:text-sky-600">
                        {lv.employeeName}
                      </Link>
                      <p className="text-[10px] text-slate-500">{lv.designation || lv.department}</p>
                    </td>
                    <td className="font-bold capitalize">{lv.leaveType}</td>
                    <td>{formatDateBD(lv.from, "en")} → {formatDateBD(lv.to, "en")}</td>
                    <td className="text-center font-extrabold">{lv.days}d</td>
                    <td className="max-w-[260px] truncate text-slate-600">{lv.reason || "—"}</td>
                    <td>
                      <span className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase",
                        lv.status === "approved" ? "bg-emerald-50 text-emerald-700" : lv.status === "rejected" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800",
                      )}>
                        {lv.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="gp-table gp-table-compact w-full text-xs">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th className="text-center">Worked Hours</th>
                  <th className="text-center">Present / Abs / Late</th>
                  <th className="text-center">Leaves (Chuti)</th>
                  <th className="text-center">Tasks Done</th>
                  <th>Performance Score</th>
                  <th className="text-right">Net Pay</th>
                  <th className="no-print text-right">Contact</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-slate-500">No employees match the filters.</td></tr>
                ) : (
                  rows.map((r) => {
                    const waHref = buildWhatsAppUrl(
                      r.whatsapp || r.mobile,
                      `Assalamu Alaikum ${r.name}, sharing your ${monthKey} HR Performance Summary (${r.attendance.totalHours}h worked, ${r.attendance.attendanceRate}% attendance, ${r.tasks.completed}/${r.tasks.total} tasks).`,
                    );
                    return (
                      <tr key={r.employeeId} className={r.isEmployeeOfMonth ? "bg-amber-50/40" : ""}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <ClientAvatar name={r.name} avatarUrl={r.avatarUrl} size="sm" />
                            <div>
                              <div className="flex items-center gap-1.5">
                                <Link href={`/contacts/employees/${r.employeeId}`} className="font-bold text-slate-900 hover:text-sky-600">
                                  {r.name}
                                </Link>
                                {r.isEmployeeOfMonth ? (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                                    <Crown className="h-3 w-3" /> Best
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-[10px] text-slate-500">
                                {r.cardNumber ? `${r.cardNumber} · ` : ""}{r.designation || r.department}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="text-center">
                          <span className="font-extrabold text-indigo-700">{formatHm(r.attendance.totalMinutes)}</span>
                          {r.attendance.overtimeHours > 0 ? (
                            <div className="text-[10px] font-bold text-violet-600">+{r.attendance.overtimeHours}h OT</div>
                          ) : null}
                        </td>
                        <td className="text-center">
                          <span className="font-bold text-emerald-700">{r.attendance.presentDays}P</span>{" / "}
                          <span className="font-bold text-rose-600">{r.attendance.absentDays}A</span>{" / "}
                          <span className="font-bold text-amber-600">{r.attendance.lateCount}L</span>
                          <div className="text-[10px] text-slate-500">{r.attendance.attendanceRate}% rate</div>
                        </td>
                        <td className="text-center">
                          <span className="font-bold text-sky-700">{r.leaves.monthApprovedDays}d</span>
                          <div className="text-[10px] text-slate-500">YTD {r.leaves.yearUsedDays}d · Rem {r.leaves.annualRemaining}d</div>
                        </td>
                        <td className="text-center">
                          <span className="font-bold text-slate-900">{r.tasks.completed}/{r.tasks.total}</span>
                          <div className="text-[10px] text-slate-500">{r.tasks.completionRate}% done</div>
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className={cn(
                                  "h-full rounded-full",
                                  r.performanceScore >= 85 ? "bg-emerald-500" : r.performanceScore >= 65 ? "bg-sky-500" : "bg-amber-500",
                                )}
                                style={{ width: `${r.performanceScore}%` }}
                              />
                            </div>
                            <span className="font-extrabold text-slate-800">{r.performanceScore}%</span>
                          </div>
                        </td>
                        <td className="text-right font-bold text-slate-800">
                          {r.payroll ? (
                            <div>
                              <div>{formatTk(r.payroll.netPay)}</div>
                              <div className="text-[10px] uppercase text-slate-500">{r.payroll.status}</div>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="no-print text-right">
                          {waHref ? (
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                            >
                              <MessageCircle className="h-3 w-3" /> Send
                            </a>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
