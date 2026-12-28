"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  MessageCircle,
  Sparkles,
  Trash2,
  UserCheck,
  Zap,
} from "lucide-react";
import { EmptyState, Field } from "@/components/ui";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { HrNavRibbon } from "@/components/hr/HrNavRibbon";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { currentPeriodKey } from "@/lib/payroll";
import { cn } from "@/lib/utils";

type AttendanceRow = {
  _id: string;
  employeeId: string;
  employeeName?: string;
  designation?: string;
  department?: string;
  mobile?: string;
  whatsapp?: string;
  avatarUrl?: string;
  dateKey: string;
  punchIn?: string;
  punchOut?: string;
  minutes?: number;
  lateMinutes?: number;
  overtimeMinutes?: number;
  isLeaveSynced?: boolean;
  status: string;
  source?: string;
  note?: string;
  isHrDemo?: boolean;
};

type Employee = {
  _id: string;
  name: string;
  nameBn?: string;
  designation?: string;
  department?: string;
  mobile?: string;
  whatsapp?: string;
  avatarUrl?: string;
  workType?: string;
  isHrDemo?: boolean;
};

type MonthlyRow = {
  employee: Employee;
  stats: {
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
  } | null;
};

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function timeValue(value?: string) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function formatHm(minutes: number) {
  if (!minutes) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

const STATUS_STYLE: Record<string, string> = {
  present: "bg-emerald-50 text-emerald-700 border-emerald-200",
  half_day: "bg-amber-50 text-amber-700 border-amber-200",
  leave: "bg-sky-50 text-sky-700 border-sky-200",
  absent: "bg-rose-50 text-rose-700 border-rose-200",
  holiday: "bg-violet-50 text-violet-700 border-violet-200",
};

export default function HrAttendancePage() {
  const [tab, setTab] = useState<"daily" | "monthly">("daily");
  const [dateKey, setDateKey] = useState(todayKey());
  const [monthKey, setMonthKey] = useState(currentPeriodKey());
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [monthlyRows, setMonthlyRows] = useState<MonthlyRow[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [rulesInfo, setRulesInfo] = useState({ officeStartTime: "09:00", officeEndTime: "18:00", graceMinutes: 15 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState({
    employeeId: "",
    punchIn: "09:00",
    punchOut: "18:00",
    status: "present",
    note: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [attRes, empRes, monthRes] = await Promise.all([
        fetch(`/api/hr/attendance?date=${dateKey}`).then((r) => r.json()),
        fetch("/api/contacts?type=employee&limit=200").then((r) => r.json()),
        fetch(`/api/hr/attendance?month=${monthKey}`).then((r) => r.json()),
      ]);
      setRows(attRes.data || []);
      if (attRes.rules) setRulesInfo(attRes.rules);
      setEmployees(empRes.data || []);
      setMonthlyRows(monthRes.monthly || []);
    } catch {
      setMsg("Could not load attendance data.");
    } finally {
      setLoading(false);
    }
  }, [dateKey, monthKey]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const marked = useMemo(() => new Set(rows.map((r) => String(r.employeeId))), [rows]);
  const missing = useMemo(() => employees.filter((e) => !marked.has(e._id)), [employees, marked]);
  const hasDemoData = employees.some((e) => e.isHrDemo) || rows.some((r) => r.isHrDemo);

  const dailyStats = useMemo(() => {
    const present = rows.filter((r) => r.status === "present").length;
    const half = rows.filter((r) => r.status === "half_day").length;
    const leave = rows.filter((r) => r.status === "leave").length;
    const absent = rows.filter((r) => r.status === "absent").length;
    const late = rows.filter((r) => Number(r.lateMinutes || 0) > 0).length;
    const otMins = rows.reduce((s, r) => s + Number(r.overtimeMinutes || 0), 0);
    return { present, half, leave, absent, late, otMins };
  }, [rows]);

  async function saveRow(payload: Record<string, unknown>) {
    setBusy(String(payload.employeeId || "new"));
    setMsg("");
    try {
      const res = await fetch("/api/hr/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      setMsg("Attendance recorded with auto late/overtime calculation.");
      await load();
    } catch {
      setMsg("Could not save attendance.");
    } finally {
      setBusy("");
    }
  }

  async function runSmartAction(action: "bulk_mark_present" | "sync_approved_leaves" | "quick_attendance", extra: Record<string, unknown> = {}) {
    setBusy(action + String(extra.employeeId || ""));
    setMsg("");
    try {
      const res = await fetch("/api/hr/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, dateKey, ...extra }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      if (action === "bulk_mark_present") {
        setMsg(`Marked ${json.marked || 0} unmarked employee(s) as Present (${rulesInfo.officeStartTime}–${rulesInfo.officeEndTime}).`);
      } else if (action === "sync_approved_leaves") {
        setMsg(`Synced ${json.leavesSynced || 0} approved leave(s) into Attendance.`);
      } else {
        setMsg("Quick roll-call saved.");
      }
      await load();
    } catch {
      setMsg("Could not complete smart attendance action.");
    } finally {
      setBusy("");
    }
  }

  async function removeEntry(id: string) {
    setBusy(id);
    try {
      const res = await fetch(`/api/hr/attendance?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setMsg("Attendance record cleared.");
        await load();
      }
    } finally {
      setBusy("");
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    await saveRow({
      employeeId: form.employeeId,
      dateKey,
      punchIn: form.punchIn ? `${dateKey}T${form.punchIn}:00` : undefined,
      punchOut: form.punchOut ? `${dateKey}T${form.punchOut}:00` : undefined,
      status: form.status,
      note: form.note,
      source: "office",
    });
  }

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F293A 50%, #111D38 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #10B981 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN SMART HR · AUTOMATED ATTENDANCE & OVERTIME
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight !text-white">Attendance Command Center</h1>
            <p className="mt-1 text-xs text-slate-300">
              Shift: {rulesInfo.officeStartTime} – {rulesInfo.officeEndTime} ({rulesInfo.graceMinutes}m grace) · Auto late & overtime synced to Payroll.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-white/15 bg-white/10 p-1">
              <button
                type="button"
                onClick={() => setTab("daily")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer",
                  tab === "daily" ? "bg-emerald-500 text-white shadow-sm" : "text-slate-200 hover:text-white",
                )}
              >
                <CalendarCheck2 className="h-3.5 w-3.5" /> Daily Roll-Call
              </button>
              <button
                type="button"
                onClick={() => setTab("monthly")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer",
                  tab === "monthly" ? "bg-sky-500 text-white shadow-sm" : "text-slate-200 hover:text-white",
                )}
              >
                <BarChart3 className="h-3.5 w-3.5" /> Monthly Matrix
              </button>
            </div>
            {tab === "daily" ? (
              <input
                type="date"
                className="h-10 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white"
                value={dateKey}
                onChange={(e) => setDateKey(e.target.value)}
              />
            ) : (
              <input
                type="month"
                className="h-10 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
              />
            )}
          </div>
        </div>
      </section>

      <HrNavRibbon
        hasDemoData={hasDemoData}
        onDemoChanged={(m) => {
          setMsg(m);
          void load();
        }}
      />

      {msg ? (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
        </p>
      ) : null}

      {tab === "daily" ? (
        <>
          {/* 5 Dynamic KPI Cards */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-3.5 shadow-sm">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Present</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-700">{dailyStats.present}</p>
              <p className="text-[11px] text-slate-500">Half-day: {dailyStats.half}</p>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-3.5 shadow-sm">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Late Arrivals</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-700">{dailyStats.late}</p>
              <p className="text-[11px] text-slate-500">After {rulesInfo.officeStartTime} +{rulesInfo.graceMinutes}m</p>
            </div>
            <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-3.5 shadow-sm">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">On Leave</p>
              <p className="mt-1 text-2xl font-extrabold text-sky-700">{dailyStats.leave}</p>
              <p className="text-[11px] text-slate-500">Synced with Leaves</p>
            </div>
            <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-3.5 shadow-sm">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">Absent / Unmarked</p>
              <p className="mt-1 text-2xl font-extrabold text-rose-700">{dailyStats.absent} / {missing.length}</p>
              <p className="text-[11px] text-slate-500">{employees.length} total staff</p>
            </div>
            <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-3.5 shadow-sm">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">Today Overtime</p>
              <p className="mt-1 text-2xl font-extrabold text-violet-700">{formatHm(dailyStats.otMins)}</p>
              <p className="text-[11px] text-slate-500">Auto-computed past {rulesInfo.officeEndTime}</p>
            </div>
          </div>

          {/* Automation Bar + Quick Unmarked Roll-Call */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                  <Zap className="h-4 w-4 text-amber-500" /> Smart Quick Roll-Call ({missing.length} unmarked)
                </h2>
                <p className="text-xs text-slate-500">One-click attendance marking or batch shift sync.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void runSmartAction("sync_approved_leaves")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 text-xs font-bold text-sky-700 hover:bg-sky-100 cursor-pointer"
                >
                  <CalendarCheck2 className="h-3.5 w-3.5" /> Sync Approved Leaves
                </button>
                {missing.length > 0 ? (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void runSmartAction("bulk_mark_present")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 text-xs font-bold text-white shadow-sm hover:brightness-110 cursor-pointer"
                  >
                    <UserCheck className="h-3.5 w-3.5" /> Mark All {missing.length} Present
                  </button>
                ) : null}
              </div>
            </div>

            {missing.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {missing.map((emp) => (
                  <div
                    key={emp._id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <ClientAvatar name={emp.name} avatarUrl={emp.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold text-slate-900">{emp.name}</p>
                        <p className="truncate text-[10px] font-semibold text-slate-500">
                          {emp.designation || emp.department || "Staff"}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void runSmartAction("quick_attendance", { employeeId: emp._id, status: "present" })}
                        className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                      >
                        Present
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void runSmartAction("quick_attendance", { employeeId: emp._id, status: "half_day" })}
                        className="rounded-lg bg-amber-500 px-2 py-1 text-[10px] font-bold text-white hover:bg-amber-600 cursor-pointer"
                      >
                        Half
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void runSmartAction("quick_attendance", { employeeId: emp._id, status: "absent" })}
                        className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700 cursor-pointer"
                      >
                        Absent
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs font-semibold text-emerald-700">
                All active employees are accounted for on {dateKey}.
              </p>
            )}
          </div>

          {/* Custom Punch Entry Form */}
          <form onSubmit={onSubmit} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-6">
            <Field label="Employee" className="sm:col-span-2">
              <select
                required
                className="gp-input"
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
              >
                <option value="">Select Employee...</option>
                {employees.map((emp) => (
                  <option key={emp._id} value={emp._id}>
                    {emp.name} {emp.department ? `(${emp.department})` : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Punch In">
              <input type="time" className="gp-input" value={form.punchIn} onChange={(e) => setForm({ ...form, punchIn: e.target.value })} />
            </Field>
            <Field label="Punch Out">
              <input type="time" className="gp-input" value={form.punchOut} onChange={(e) => setForm({ ...form, punchOut: e.target.value })} />
            </Field>
            <Field label="Status">
              <select className="gp-input" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="present">Present</option>
                <option value="half_day">Half Day</option>
                <option value="leave">On Leave</option>
                <option value="absent">Absent</option>
                <option value="holiday">Holiday</option>
              </select>
            </Field>
            <div className="flex items-end">
              <button type="submit" className="gp-btn gp-btn-primary w-full" disabled={Boolean(busy)}>
                <Clock className="h-4 w-4" /> Save Punch
              </button>
            </div>
          </form>

          {/* Daily Attendance Table */}
          {loading ? (
            <EmptyState message="Loading attendance log..." />
          ) : rows.length === 0 ? (
            <EmptyState title="No attendance logged" message="Use Quick Roll-Call above or Mark All Present for this date." />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="gp-table gp-table-compact min-w-[880px]">
                  <thead>
                    <tr>
                      <th>Employee</th>
                      <th>Punch In</th>
                      <th>Punch Out</th>
                      <th>Worked</th>
                      <th>Late / OT</th>
                      <th>Status</th>
                      <th className="text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const waHref = buildWhatsAppUrl(
                        row.whatsapp || row.mobile,
                        `Assalamu Alaikum ${row.employeeName || ""}, checking in regarding attendance on ${dateKey}.`,
                      );
                      return (
                        <tr key={row._id}>
                          <td>
                            <div className="flex items-center gap-2.5">
                              <ClientAvatar name={row.employeeName || "Staff"} avatarUrl={row.avatarUrl} size="sm" />
                              <div>
                                <Link href={`/contacts/employees/${row.employeeId}`} className="font-bold text-slate-900 hover:text-sky-600">
                                  {row.employeeName || "—"}
                                </Link>
                                <p className="text-[11px] text-slate-500">
                                  {row.designation || row.source || "office"}
                                  {row.isLeaveSynced ? " · Auto-Leave Sync" : ""}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="font-mono text-xs font-bold">{timeValue(row.punchIn) || "—"}</td>
                          <td className="font-mono text-xs font-bold">{timeValue(row.punchOut) || "—"}</td>
                          <td className="text-xs font-semibold text-slate-700">{formatHm(Number(row.minutes || 0))}</td>
                          <td>
                            <div className="flex flex-wrap gap-1">
                              {Number(row.lateMinutes || 0) > 0 ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                                  <AlertTriangle className="h-2.5 w-2.5" /> +{row.lateMinutes}m late
                                </span>
                              ) : null}
                              {Number(row.overtimeMinutes || 0) > 0 ? (
                                <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                                  +{formatHm(Number(row.overtimeMinutes || 0))} OT
                                </span>
                              ) : null}
                              {!row.lateMinutes && !row.overtimeMinutes ? (
                                <span className="text-xs text-slate-400">On time</span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            <span
                              className={cn(
                                "inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold capitalize",
                                STATUS_STYLE[row.status] || "bg-slate-100 text-slate-700 border-slate-200",
                              )}
                            >
                              {row.status.replace("_", " ")}
                            </span>
                          </td>
                          <td>
                            <div className="flex justify-end gap-1.5">
                              {waHref ? (
                                <a
                                  href={waHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                                >
                                  <MessageCircle className="h-3 w-3" /> WhatsApp
                                </a>
                              ) : null}
                              <button
                                type="button"
                                disabled={busy === row._id}
                                onClick={() => void removeEntry(row._id)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Delete Attendance Entry"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        /* Monthly Analytics Matrix */
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Monthly Attendance & Overtime Summary ({monthKey})</h2>
              <p className="text-xs text-slate-500">Directly feeds into Smart Payroll deductions & overtime payouts.</p>
            </div>
            <Link href="/hr/payroll" className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white">
              Open Payroll Run →
            </Link>
          </div>
          {monthlyRows.length === 0 ? (
            <EmptyState message="No staff records found for this month." />
          ) : (
            <div className="overflow-x-auto">
              <table className="gp-table gp-table-compact min-w-[920px]">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th className="text-center">Present</th>
                    <th className="text-center">Half Day</th>
                    <th className="text-center">Leaves (Unpaid)</th>
                    <th className="text-center">Absent</th>
                    <th className="text-center">Late</th>
                    <th className="text-center">Overtime</th>
                    <th>Attendance Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyRows.map(({ employee, stats }) => {
                    const rate = stats?.attendanceRate ?? 100;
                    return (
                      <tr key={employee._id}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <ClientAvatar name={employee.name} avatarUrl={employee.avatarUrl} size="sm" />
                            <div>
                              <Link href={`/contacts/employees/${employee._id}`} className="font-bold text-slate-900 hover:text-sky-600">
                                {employee.name}
                              </Link>
                              <p className="text-[11px] text-slate-500">{employee.designation || employee.department || "—"}</p>
                            </div>
                          </div>
                        </td>
                        <td className="text-center font-bold text-emerald-700">{stats?.presentDays || 0}</td>
                        <td className="text-center font-semibold text-amber-700">{stats?.halfDays || 0}</td>
                        <td className="text-center font-semibold text-sky-700">
                          {stats?.leaveDaysCount || 0} {stats?.unpaidLeaveDays ? `(${stats.unpaidLeaveDays})` : ""}
                        </td>
                        <td className="text-center font-bold text-rose-600">{stats?.absentDays || 0}</td>
                        <td className="text-center font-semibold text-amber-600">{stats?.lateCount || 0}</td>
                        <td className="text-center font-bold text-violet-700">{stats?.overtimeHours || 0}h</td>
                        <td>
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className={cn(
                                  "h-full rounded-full",
                                  rate >= 90 ? "bg-emerald-500" : rate >= 75 ? "bg-amber-500" : "bg-rose-500",
                                )}
                                style={{ width: `${rate}%` }}
                              />
                            </div>
                            <span className="text-xs font-extrabold text-slate-700">{rate}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
