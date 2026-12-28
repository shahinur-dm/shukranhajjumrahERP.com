"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Award,
  BarChart3,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Cpu,
  CreditCard,
  Crown,
  Fingerprint,
  Lock,
  LogIn,
  LogOut,
  MessageCircle,
  Play,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  Wifi,
  Zap,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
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
  cardNumber?: string;
  punchMethod?: string;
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
  cardNumber?: string;
  userId?: string;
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

type LeaderboardEntry = {
  rank: number;
  employeeId: string;
  name: string;
  designation: string;
  department: string;
  avatarUrl: string;
  cardNumber: string;
  totalMinutes: number;
  totalHours: number;
  overtimeMinutes: number;
  overtimeHours: number;
  presentDays: number;
  halfDays: number;
  absentDays: number;
  leaveDaysCount: number;
  lateCount: number;
  attendanceRate: number;
  tasksTotal: number;
  tasksCompleted: number;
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

const METHOD_BADGE: Record<string, string> = {
  card: "bg-indigo-50 text-indigo-700 border-indigo-200",
  web_click: "bg-cyan-50 text-cyan-700 border-cyan-200",
  zkteco: "bg-violet-50 text-violet-700 border-violet-200",
  manual: "bg-slate-50 text-slate-600 border-slate-200",
};

export default function HrAttendancePage() {
  const [tab, setTab] = useState<"daily" | "monthly">("daily");
  const [dateKey, setDateKey] = useState(todayKey());
  const [monthKey, setMonthKey] = useState(currentPeriodKey());
  const [rows, setRows] = useState<AttendanceRow[]>([]);
  const [monthlyRows, setMonthlyRows] = useState<MonthlyRow[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [meEmployee, setMeEmployee] = useState<Employee | null>(null);
  const [myTodayRow, setMyTodayRow] = useState<AttendanceRow | null>(null);
  const [unlinkedEmployees, setUnlinkedEmployees] = useState<Employee[]>([]);
  const [linkEmpId, setLinkEmpId] = useState("");
  const [canManageHr, setCanManageHr] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [machineOpen, setMachineOpen] = useState(false);
  const [machineBusy, setMachineBusy] = useState(false);
  const [machineForm, setMachineForm] = useState({
    host: "",
    port: "4370",
    deviceId: "",
    commKey: "",
    enabled: true,
  });
  const [machineStatus, setMachineStatus] = useState<{
    configured?: boolean;
    enabled?: boolean;
    lastStatus?: string;
    probeMessage?: string;
    probeOk?: boolean;
  }>({});
  const [leaderboard, setLeaderboard] = useState<{
    periodKey: string;
    winner: LeaderboardEntry | null;
    podium: LeaderboardEntry[];
  }>({ periodKey: currentPeriodKey(), winner: null, podium: [] });
  const [rulesInfo, setRulesInfo] = useState({ officeStartTime: "09:00", officeEndTime: "18:00", graceMinutes: 15 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [cardInput, setCardInput] = useState("");
  const [cardEditingId, setCardEditingId] = useState("");
  const [cardDraft, setCardDraft] = useState("");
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
      const [attRes, monthRes, punchRes] = await Promise.all([
        fetch(`/api/hr/attendance?date=${dateKey}`).then((r) => r.json()),
        fetch(`/api/hr/attendance?month=${monthKey}`).then((r) => r.json()),
        fetch(`/api/hr/attendance/punch?date=${todayKey()}`).then((r) => r.json()),
      ]);
      setRows(attRes.data || []);
      if (attRes.rules) setRulesInfo(attRes.rules);
      if (attRes.employees) setEmployees(attRes.employees);
      setCanManageHr(attRes.canManageHr !== undefined ? Boolean(attRes.canManageHr) : true);
      setIsAdmin(Boolean(attRes.isAdmin));
      setMeEmployee(punchRes.meEmployee || attRes.meEmployee || null);
      setMyTodayRow(punchRes.todayRow || null);
      setUnlinkedEmployees(punchRes.unlinkedEmployees || []);
      setMonthlyRows(monthRes.monthly || []);
      const activeBoard = tab === "monthly" ? monthRes.leaderboard : attRes.leaderboard || monthRes.leaderboard;
      if (activeBoard) setLeaderboard(activeBoard);
      if (attRes.isAdmin) {
        fetch("/api/travel/zkteco")
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => {
            if (!j?.data) return;
            setMachineStatus({
              configured: j.data.configured,
              enabled: j.data.enabled,
              lastStatus: j.data.lastStatus,
            });
            setMachineForm({
              host: j.data.host || "",
              port: String(j.data.port || 4370),
              deviceId: j.data.deviceId || "",
              commKey: "",
              enabled: Boolean(j.data.enabled),
            });
          })
          .catch(() => undefined);
      }
    } catch {
      setErr("Could not load attendance data.");
    } finally {
      setLoading(false);
    }
  }, [dateKey, monthKey, tab]);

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
    setErr("");
    try {
      const res = await fetch("/api/hr/attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "fail");
      setMsg("Attendance recorded with auto late/overtime calculation.");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save attendance.");
    } finally {
      setBusy("");
    }
  }

  async function runPunch(payload: { mode: "card" | "self"; cardNumber?: string; employeeId?: string; direction?: "in" | "out" }) {
    setBusy("punch");
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/hr/attendance/punch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, dateKey }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Punch failed");
      const label = json.action === "punch_out" ? "Punched OUT" : "Punched IN";
      const tm = timeValue(json.action === "punch_out" ? json.data?.punchOut : json.data?.punchIn);
      setMsg(`${json.employee?.name || "Staff"} ${label} at ${tm || "now"} — today's attendance updated immediately.`);
      if (payload.mode === "card") setCardInput("");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not process punch.");
    } finally {
      setBusy("");
    }
  }

  async function linkMyProfile() {
    if (!linkEmpId) return;
    setBusy("link_self");
    setErr("");
    try {
      const res = await fetch("/api/hr/attendance/punch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "link_self", employeeId: linkEmpId }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Link failed");
      setMsg("Your ERP account is now linked for 1-Click Check-In / Check-Out.");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not link profile.");
    } finally {
      setBusy("");
    }
  }

  async function saveCardNumber(employeeId: string) {
    setBusy("card_" + employeeId);
    setErr("");
    try {
      const res = await fetch("/api/hr/attendance/punch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "assign_card", employeeId, cardNumber: cardDraft }),
      });
      if (!res.ok) throw new Error("Failed to save Card ID");
      setCardEditingId("");
      setMsg(`Updated Card ID ${cardDraft ? `(${cardDraft.toUpperCase()})` : ""} successfully.`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save Card ID.");
    } finally {
      setBusy("");
    }
  }

  async function runSmartAction(action: "bulk_mark_present" | "sync_approved_leaves" | "quick_attendance", extra: Record<string, unknown> = {}) {
    setBusy(action + String(extra.employeeId || ""));
    setMsg("");
    setErr("");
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
      setErr("Could not complete smart attendance action.");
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

  async function saveMachineConfig(testAfter = false) {
    setMachineBusy(true);
    setErr("");
    try {
      const saveRes = await fetch("/api/travel/zkteco", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          host: machineForm.host,
          port: Number(machineForm.port || 4370),
          deviceId: machineForm.deviceId,
          commKey: machineForm.commKey,
          enabled: machineForm.enabled,
        }),
      });
      const saveJson = await saveRes.json();
      if (!saveRes.ok) throw new Error(saveJson.error || "Could not save machine settings");
      if (testAfter) {
        const probeRes = await fetch("/api/travel/zkteco", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "probe",
            host: machineForm.host,
            port: Number(machineForm.port || 4370),
          }),
        });
        const probeJson = await probeRes.json();
        setMachineStatus({
          configured: probeJson?.data?.configured,
          enabled: probeJson?.data?.enabled,
          lastStatus: probeJson?.data?.lastStatus,
          probeMessage: probeJson?.data?.probe?.message || "",
          probeOk: Boolean(probeJson?.data?.probe?.reachable),
        });
      } else {
        setMachineStatus({
          configured: saveJson?.data?.configured,
          enabled: saveJson?.data?.enabled,
          lastStatus: saveJson?.data?.lastStatus,
        });
        setMsg("Card Punch / ZKTeco machine settings saved.");
        setMachineOpen(false);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not update punch machine settings.");
    } finally {
      setMachineBusy(false);
    }
  }

  const dailyRoster = useMemo(() => {
    const byEmp = new Map(rows.map((r) => [String(r.employeeId), r]));
    const list = employees.map((emp) => ({
      emp,
      att: byEmp.get(String(emp._id)) || null,
    }));
    // Include any historical attendance rows whose employee was deactivated
    for (const r of rows) {
      if (!employees.some((e) => e._id === String(r.employeeId))) {
        list.push({
          emp: {
            _id: String(r.employeeId),
            name: r.employeeName || "Staff",
            designation: r.designation,
            department: r.department,
            mobile: r.mobile,
            whatsapp: r.whatsapp,
            avatarUrl: r.avatarUrl,
            cardNumber: r.cardNumber,
          },
          att: r,
        });
      }
    }
    return list;
  }, [employees, rows]);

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
      punchMethod: "manual",
    });
  }

  const winner = leaderboard.winner;

  return (
    <div className="gp-desk space-y-3.5">
      {/* Command Center Hero */}
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-4 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F293A 50%, #111D38 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #10B981 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN SMART HR · CARD PUNCH, SELF CHECK-IN & WORK-HOURS LEADERBOARD
            </p>
            <h1 className="mt-1 text-xl font-extrabold tracking-tight !text-white sm:text-2xl">
              Attendance Command Center
            </h1>
            <p className="mt-0.5 text-xs text-slate-300">
              Shift: {rulesInfo.officeStartTime} – {rulesInfo.officeEndTime} ({rulesInfo.graceMinutes}m grace) · Instant Card Punch &amp; 1-Click ERP Attendance.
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
                className="h-9 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white"
                value={dateKey}
                onChange={(e) => setDateKey(e.target.value)}
              />
            ) : (
              <input
                type="month"
                className="h-9 rounded-xl border border-white/20 bg-white/10 px-3 text-xs font-bold text-white"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
              />
            )}
            {isAdmin ? (
              <button
                type="button"
                onClick={() => setMachineOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-3 text-xs font-extrabold text-cyan-100 hover:bg-cyan-500/30 cursor-pointer"
              >
                <Settings2 className="h-3.5 w-3.5" /> Punch Machine Setup
                {machineStatus.configured ? (
                  <span className="h-2 w-2 rounded-full bg-emerald-400" title="Configured" />
                ) : null}
              </button>
            ) : null}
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
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {msg}
        </p>
      ) : null}
      {err ? (
        <p className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" /> {err}
        </p>
      ) : null}

      {/* Dual Automation Strip: Left = 1-Click ERP Self Check-In / Card Terminal, Right = Employee of the Month (Work Hours) */}
      <div className="grid gap-3 lg:grid-cols-12">
        {/* Instant Card Punch & 1-Click ERP Attendance */}
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/70 via-white to-emerald-50/60 p-4 shadow-sm lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-emerald-500 text-white shadow-sm">
                <Fingerprint className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  Instant Card Punch &amp; 1-Click ERP Attendance
                </h2>
                <p className="text-[11px] text-slate-500">
                  Punch RFID card ID or click once below — attendance records instantly for {dateKey}.
                </p>
              </div>
            </div>
            {meEmployee ? (
              <div className="flex flex-wrap items-center gap-2">
                {!myTodayRow?.punchIn ? (
                  <button
                    type="button"
                    disabled={busy === "punch"}
                    onClick={() => void runPunch({ mode: "self", direction: "in" })}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 text-xs font-extrabold text-white shadow-md shadow-emerald-500/20 hover:brightness-110 cursor-pointer"
                  >
                    <LogIn className="h-3.5 w-3.5" /> 1-Click Check In ({meEmployee.name.split(" ")[0]})
                  </button>
                ) : !myTodayRow.punchOut ? (
                  <button
                    type="button"
                    disabled={busy === "punch"}
                    onClick={() => void runPunch({ mode: "self", direction: "out" })}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 text-xs font-extrabold text-white shadow-md hover:brightness-110 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" /> 1-Click Punch Out (In: {timeValue(myTodayRow.punchIn)})
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Today Done: {timeValue(myTodayRow.punchIn)} – {timeValue(myTodayRow.punchOut)} ({formatHm(Number(myTodayRow.minutes || 0))})
                  </span>
                )}
              </div>
            ) : unlinkedEmployees.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  className="gp-input h-8 w-auto min-w-[175px] text-xs"
                  value={linkEmpId}
                  onChange={(e) => setLinkEmpId(e.target.value)}
                >
                  <option value="">Link My Staff Profile...</option>
                  {unlinkedEmployees.map((emp) => (
                    <option key={emp._id} value={emp._id}>
                      {emp.name} {emp.cardNumber ? `(${emp.cardNumber})` : ""}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!linkEmpId || busy === "link_self"}
                  onClick={() => void linkMyProfile()}
                  className="gp-btn gp-btn-primary h-8 px-2.5 text-xs"
                >
                  Link &amp; Enable
                </button>
              </div>
            ) : null}
          </div>

          {/* Card Reader / Badge Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (cardInput.trim()) void runPunch({ mode: "card", cardNumber: cardInput.trim() });
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative min-w-[220px] flex-1">
              <CreditCard className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-indigo-500" />
              <input
                className="gp-input gp-input-icon-left h-9 text-xs font-semibold"
                value={cardInput}
                onChange={(e) => setCardInput(e.target.value)}
                placeholder={
                  canManageHr
                    ? "Scan / enter Employee Card ID (e.g. EMP-101) or Mobile & press Enter..."
                    : `Enter your Card ID ${meEmployee?.cardNumber ? `(${meEmployee.cardNumber})` : ""} to punch...`
                }
              />
            </div>
            <button
              type="submit"
              disabled={!cardInput.trim() || busy === "punch"}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-extrabold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5 text-amber-400" /> {busy === "punch" ? "Punching..." : "Card Punch Now"}
            </button>
          </form>

          {canManageHr && employees.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Quick Card Tap:</span>
              {employees.slice(0, 8).map((emp) => (
                <button
                  key={emp._id}
                  type="button"
                  disabled={busy === "punch"}
                  onClick={() => void runPunch({ mode: "card", employeeId: emp._id })}
                  className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700 transition hover:border-indigo-400 hover:bg-indigo-50 cursor-pointer"
                  title={`Tap to Punch In/Out ${emp.name}`}
                >
                  <CreditCard className="h-3 w-3 text-indigo-500" />
                  <span className="font-mono text-indigo-700">{emp.cardNumber || "NO-CARD"}</span>
                  <span>· {emp.name.split(" ")[0]}</span>
                </button>
              ))}
              {isAdmin ? (
                <button
                  type="button"
                  onClick={() => setMachineOpen(true)}
                  className="inline-flex items-center gap-1 rounded-full border border-cyan-300 bg-cyan-50 px-2.5 py-0.5 text-[11px] font-extrabold text-cyan-800 hover:bg-cyan-100 cursor-pointer"
                >
                  <Cpu className="h-3 w-3" /> Machine Setup
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Employee of the Month Spotlight (Auto by Work Hours) */}
        <div
          className="relative overflow-hidden rounded-2xl border border-amber-300/80 p-4 text-white shadow-md lg:col-span-5"
          style={{ background: "linear-gradient(135deg, #1E1B4B 0%, #312E81 48%, #0F766E 100%)" }}
        >
          <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-amber-400/25 blur-2xl" />
          <div className="relative flex items-start justify-between gap-2">
            <div>
              <p className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-300">
                <Crown className="h-3.5 w-3.5" /> EMPLOYEE OF THE MONTH ({leaderboard.periodKey})
              </p>
              <p className="text-[11px] text-slate-300">Auto-ranked by highest verified monthly work hours</p>
            </div>
            <Award className="h-6 w-6 shrink-0 text-amber-300" />
          </div>

          {winner ? (
            <div className="relative mt-3 space-y-2.5">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/15 bg-white/10 p-2.5 backdrop-blur-sm">
                <div className="flex min-w-0 items-center gap-2.5">
                  <ClientAvatar name={winner.name} avatarUrl={winner.avatarUrl} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-white">{winner.name}</p>
                    <p className="truncate text-[11px] text-amber-200">
                      {winner.designation || winner.department || "Top Performer"}
                      {winner.cardNumber ? ` · ${winner.cardNumber}` : ""}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-lg font-extrabold text-amber-300">{formatHm(winner.totalMinutes)}</p>
                  <p className="text-[10px] font-bold text-emerald-300">
                    {winner.presentDays}d · {winner.attendanceRate}% rate
                  </p>
                </div>
              </div>

              {leaderboard.podium.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  {leaderboard.podium.slice(1).map((p) => (
                    <span
                      key={p.employeeId}
                      className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 font-bold text-slate-100"
                    >
                      <span className="text-amber-300">#{p.rank}</span> {p.name.split(" ")[0]} · {p.totalHours}h
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="relative mt-3 rounded-xl border border-white/15 bg-white/10 p-3 text-xs text-slate-200">
              No completed work hours logged yet for {leaderboard.periodKey}. Punch In/Out to compute rankings live!
            </div>
          )}
        </div>
      </div>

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
              <p className="mt-1 text-2xl font-extrabold text-rose-700">{dailyStats.absent} / {canManageHr ? missing.length : 0}</p>
              <p className="text-[11px] text-slate-500">{employees.length} active staff</p>
            </div>
            <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-3.5 shadow-sm">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">Today Overtime</p>
              <p className="mt-1 text-2xl font-extrabold text-violet-700">{formatHm(dailyStats.otMins)}</p>
              <p className="text-[11px] text-slate-500">Auto-computed past {rulesInfo.officeEndTime}</p>
            </div>
          </div>

          {canManageHr ? (
            <>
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
                              {emp.cardNumber ? `${emp.cardNumber} · ` : ""}{emp.designation || emp.department || "Staff"}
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
                        {emp.name} {emp.cardNumber ? `[${emp.cardNumber}]` : ""} {emp.department ? `(${emp.department})` : ""}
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
            </>
          ) : null}

          {/* Daily Roster & Start/End Timing Table */}
          {loading ? (
            <EmptyState message="Loading attendance log..." />
          ) : dailyRoster.length === 0 ? (
            <EmptyState
              title="No active employees found"
              message={canManageHr ? "Add employees or load HR demo data above." : "No active staff roster available."}
            />
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Daily Work Timing Roster ({dateKey})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {canManageHr
                      ? "Click Start / End beside any employee to record shift timing live."
                      : "Click Start when you begin work and End when finishing — other employees' buttons remain locked."}
                  </p>
                </div>
                {meEmployee ? (
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                    Signed in as: {meEmployee.name}
                  </span>
                ) : null}
              </div>
              <div className="overflow-x-auto">
                <table className="gp-table gp-table-compact w-full">
                  <thead>
                    <tr>
                      <th>Employee &amp; Card</th>
                      <th>Work Timer (Start / End)</th>
                      <th>Punch In</th>
                      <th>Punch Out</th>
                      <th>Worked</th>
                      <th>Late / OT</th>
                      <th>Method</th>
                      <th>Status</th>
                      {canManageHr ? <th className="text-right">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {dailyRoster.map(({ emp, att }) => {
                      const isMine = Boolean(meEmployee && emp._id === meEmployee._id);
                      const canOperateRow = canManageHr || isMine;
                      const started = Boolean(att?.punchIn && att.status !== "absent" && att.status !== "leave");
                      const ended = Boolean(att?.punchOut && att.status !== "absent" && att.status !== "leave");
                      const waHref = canManageHr
                        ? buildWhatsAppUrl(
                            att?.whatsapp || emp.whatsapp || att?.mobile || emp.mobile,
                            `Assalamu Alaikum ${emp.name || ""}, checking in regarding attendance on ${dateKey}.`,
                          )
                        : "";
                      const methodKey = att?.punchMethod || "manual";
                      const statusKey = att?.status || "unmarked";

                      return (
                        <tr key={emp._id} className={isMine ? "bg-sky-50/45" : ""}>
                          <td>
                            <div className="flex items-center gap-2.5">
                              <ClientAvatar name={emp.name || "Staff"} avatarUrl={emp.avatarUrl} size="sm" />
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Link href={`/contacts/employees/${emp._id}`} className="font-bold text-slate-900 hover:text-sky-600">
                                    {emp.name || "—"}
                                  </Link>
                                  {isMine ? (
                                    <span className="rounded-full bg-sky-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                                      YOU
                                    </span>
                                  ) : null}
                                  {cardEditingId === emp._id && canManageHr ? (
                                    <span className="inline-flex items-center gap-1">
                                      <input
                                        className="h-6 w-24 rounded border border-slate-300 px-1.5 text-[10px] font-mono uppercase"
                                        value={cardDraft}
                                        onChange={(e) => setCardDraft(e.target.value)}
                                        placeholder="EMP-101"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => void saveCardNumber(emp._id)}
                                        className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setCardEditingId("")}
                                        className="text-[10px] text-slate-500 cursor-pointer"
                                      >
                                        ✕
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!canManageHr) return;
                                        setCardEditingId(emp._id);
                                        setCardDraft(att?.cardNumber || emp.cardNumber || "");
                                      }}
                                      className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
                                      title={canManageHr ? "Click to assign / edit Card ID" : "Employee Card ID"}
                                    >
                                      {att?.cardNumber || emp.cardNumber || (canManageHr ? "+Card ID" : "Staff")}
                                    </button>
                                  )}
                                </div>
                                <p className="text-[11px] text-slate-500">
                                  {emp.designation || emp.department || "office"}
                                  {att?.isLeaveSynced ? " · Auto-Leave Sync" : ""}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* Start & End Work Timing Buttons beside every Employee Name */}
                          <td>
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                disabled={!canOperateRow || busy === "punch"}
                                onClick={() =>
                                  void runPunch({
                                    mode: isMine ? "self" : "card",
                                    employeeId: emp._id,
                                    direction: "in",
                                  })
                                }
                                title={
                                  !canOperateRow
                                    ? "Locked: Only this employee or HR can start timing"
                                    : started
                                      ? `Started at ${timeValue(att?.punchIn)}`
                                      : "Click to Start Work Timer"
                                }
                                className={cn(
                                  "inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-extrabold transition",
                                  !canOperateRow
                                    ? "border border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-60"
                                    : started
                                      ? "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                                      : "bg-emerald-600 text-white shadow-xs hover:bg-emerald-700 cursor-pointer",
                                )}
                              >
                                {!canOperateRow ? <Lock className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                                {started ? `Start (${timeValue(att?.punchIn)})` : "Start"}
                              </button>

                              <button
                                type="button"
                                disabled={!canOperateRow || busy === "punch"}
                                onClick={() =>
                                  void runPunch({
                                    mode: isMine ? "self" : "card",
                                    employeeId: emp._id,
                                    direction: "out",
                                  })
                                }
                                title={
                                  !canOperateRow
                                    ? "Locked: Only this employee or HR can end timing"
                                    : ended
                                      ? `Ended at ${timeValue(att?.punchOut)} (click to update)`
                                      : "Click to End Work Timer"
                                }
                                className={cn(
                                  "inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-extrabold transition",
                                  !canOperateRow
                                    ? "border border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-60"
                                    : ended
                                      ? "border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 cursor-pointer"
                                      : started
                                        ? "bg-rose-600 text-white shadow-xs hover:bg-rose-700 cursor-pointer"
                                        : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer",
                                )}
                              >
                                {!canOperateRow ? <Lock className="h-3 w-3" /> : <Square className="h-3 w-3" />}
                                {ended ? `End (${timeValue(att?.punchOut)})` : "End"}
                              </button>
                            </div>
                          </td>

                          <td className="font-mono text-xs font-bold">{timeValue(att?.punchIn) || "—"}</td>
                          <td className="font-mono text-xs font-bold">{timeValue(att?.punchOut) || "—"}</td>
                          <td className="text-xs font-semibold text-slate-700">{formatHm(Number(att?.minutes || 0))}</td>
                          <td>
                            <div className="flex flex-wrap gap-1">
                              {Number(att?.lateMinutes || 0) > 0 ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                                  <AlertTriangle className="h-2.5 w-2.5" /> +{att?.lateMinutes}m late
                                </span>
                              ) : null}
                              {Number(att?.overtimeMinutes || 0) > 0 ? (
                                <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                                  +{formatHm(Number(att?.overtimeMinutes || 0))} OT
                                </span>
                              ) : null}
                              {!att?.lateMinutes && !att?.overtimeMinutes ? (
                                <span className="text-xs text-slate-400">{att ? "On time" : "Pending"}</span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            {att ? (
                              <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase", METHOD_BADGE[methodKey] || METHOD_BADGE.manual)}>
                                {methodKey === "web_click" ? "1-Click" : methodKey}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                          <td>
                            <span
                              className={cn(
                                "inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold capitalize",
                                STATUS_STYLE[statusKey] || "bg-slate-100 text-slate-600 border-slate-200",
                              )}
                            >
                              {statusKey.replace("_", " ")}
                            </span>
                          </td>
                          {canManageHr ? (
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
                                {att ? (
                                  <button
                                    type="button"
                                    disabled={busy === att._id}
                                    onClick={() => void removeEntry(att._id)}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    title="Delete Attendance Entry"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          ) : null}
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
              <h2 className="text-sm font-extrabold text-slate-900">Monthly Work Hours &amp; Overtime Summary ({monthKey})</h2>
              <p className="text-xs text-slate-500">Directly ranks Employee of the Month &amp; syncs into Smart Payroll.</p>
            </div>
            {canManageHr ? (
              <Link href="/hr/reports" className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white">
                Full HR Performance Report →
              </Link>
            ) : null}
          </div>
          {monthlyRows.length === 0 ? (
            <EmptyState message="No staff records found for this month." />
          ) : (
            <div className="overflow-x-auto">
              <table className="gp-table gp-table-compact w-full">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th className="text-center">Work Hours</th>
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
                    const isWinner = winner?.employeeId === employee._id;
                    return (
                      <tr key={employee._id} className={isWinner ? "bg-amber-50/40" : ""}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <ClientAvatar name={employee.name} avatarUrl={employee.avatarUrl} size="sm" />
                            <div>
                              <div className="flex items-center gap-1.5">
                                <Link href={`/contacts/employees/${employee._id}`} className="font-bold text-slate-900 hover:text-sky-600">
                                  {employee.name}
                                </Link>
                                {isWinner ? (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                                    <Crown className="h-3 w-3" /> Top
                                  </span>
                                ) : null}
                              </div>
                              <p className="text-[11px] text-slate-500">{employee.designation || employee.department || "—"}</p>
                            </div>
                          </div>
                        </td>
                        <td className="text-center font-extrabold text-indigo-700">{formatHm(stats?.totalMinutes || 0)}</td>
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
      <Modal open={machineOpen} title="Card Punch & ZKTeco Machine Setup" onClose={() => setMachineOpen(false)}>
        <div className="space-y-3 text-xs">
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-slate-700">
            <p className="font-extrabold text-sky-900">1. USB RFID Card Reader (Plug &amp; Play)</p>
            <p className="mt-0.5 text-[11px]">
              Plug any USB 125kHz/Mifare RFID card scanner into this PC, assign Card IDs (e.g. <code>EMP-101</code>) in the table, click inside the Card Punch box, and tap the badge — attendance logs instantaneously.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
            <p className="font-extrabold text-slate-900">2. ZKTeco Biometric / Network Terminal (TCP/IP)</p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <Field label="Device IP / Host">
                <input
                  className="gp-input"
                  value={machineForm.host}
                  onChange={(e) => setMachineForm({ ...machineForm, host: e.target.value })}
                  placeholder="192.168.1.201"
                />
              </Field>
              <Field label="TCP Port">
                <input
                  type="number"
                  className="gp-input"
                  value={machineForm.port}
                  onChange={(e) => setMachineForm({ ...machineForm, port: e.target.value })}
                  placeholder="4370"
                />
              </Field>
              <Field label="Device ID / Serial">
                <input
                  className="gp-input"
                  value={machineForm.deviceId}
                  onChange={(e) => setMachineForm({ ...machineForm, deviceId: e.target.value })}
                  placeholder="ZK-MAIN-01"
                />
              </Field>
              <Field label="Comm Key (optional)">
                <input
                  type="password"
                  className="gp-input"
                  value={machineForm.commKey}
                  onChange={(e) => setMachineForm({ ...machineForm, commKey: e.target.value })}
                  placeholder="0"
                />
              </Field>
            </div>
            <label className="flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={machineForm.enabled}
                onChange={(e) => setMachineForm({ ...machineForm, enabled: e.target.checked })}
              />
              Enable Card / ZKTeco Device Sync
            </label>
            {machineStatus.probeMessage ? (
              <p
                className={cn(
                  "rounded-lg border px-2.5 py-2 text-[11px] font-bold",
                  machineStatus.probeOk
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-amber-200 bg-amber-50 text-amber-800",
                )}
              >
                <Wifi className="mr-1 inline h-3.5 w-3.5" /> {machineStatus.probeMessage}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setMachineOpen(false)}>
              Close
            </button>
            <button
              type="button"
              disabled={machineBusy || !machineForm.host}
              onClick={() => void saveMachineConfig(true)}
              className="gp-btn gp-btn-ghost"
            >
              <Wifi className="h-3.5 w-3.5" /> Test Connection
            </button>
            <button
              type="button"
              disabled={machineBusy}
              onClick={() => void saveMachineConfig(false)}
              className="gp-btn gp-btn-primary"
            >
              {machineBusy ? "Saving..." : "Save Device Settings"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
