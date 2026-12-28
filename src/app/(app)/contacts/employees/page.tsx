"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Banknote,
  Briefcase,
  Building2,
  CheckCircle2,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import { ClientAvatar, ClientPhotoPicker } from "@/components/crm/ClientAvatar";
import { HrNavRibbon } from "@/components/hr/HrNavRibbon";
import { buildTelUrl, buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { docsCount, EMPLOYEE_WORK_TYPES, workTypeLabel } from "@/lib/employee-profile";
import { computePayrollTotals, formatTk, hasSalarySetup, snapshotFromEmployee } from "@/lib/payroll";
import { cn, formatDateBD } from "@/lib/utils";

type Employee = {
  _id: string;
  name: string;
  nameBn?: string;
  mobile?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  designation?: string;
  department?: string;
  basicSalary?: number;
  houseRent?: number;
  medical?: number;
  conveyance?: number;
  incentive?: number;
  campaign?: number;
  yearlyCollection?: number;
  nid?: string;
  joinDate?: string;
  workType?: string;
  speciality?: string;
  bankName?: string;
  bankAccount?: string;
  avatarUrl?: string;
  nidFrontUrl?: string;
  nidBackUrl?: string;
  certificates?: { title?: string; url: string }[];
  isHrDemo?: boolean;
};

type Scope = "all" | "payroll" | "field" | "office" | "gap";
type FormState = {
  name: string;
  mobile: string;
  whatsapp: string;
  email: string;
  nid: string;
  designation: string;
  department: string;
  joinDate: string;
  workType: string;
  speciality: string;
  bankName: string;
  bankAccount: string;
  basicSalary: string;
  houseRent: string;
  medical: string;
  conveyance: string;
  incentive: string;
  avatarUrl: string;
};

const emptyForm: FormState = {
  name: "",
  mobile: "",
  whatsapp: "",
  email: "",
  nid: "",
  designation: "",
  department: "",
  joinDate: "",
  workType: "office",
  speciality: "",
  bankName: "",
  bankAccount: "",
  basicSalary: "25000",
  houseRent: "7500",
  medical: "2500",
  conveyance: "2000",
  incentive: "0",
  avatarUrl: "",
};

function monthlyGross(row: Employee) {
  return computePayrollTotals(snapshotFromEmployee(row)).grossPay;
}

function workOf(row: Employee) {
  return row.workType || (row.department === "Service" ? "field" : "office");
}

function completenessScore(row: Employee) {
  let pts = 0;
  if (String(row.nid || "").trim()) pts += 25;
  if (hasSalarySetup(row)) pts += 25;
  if (String(row.bankAccount || "").trim() || String(row.bankName || "").trim()) pts += 25;
  if (docsCount(row) > 0 || String(row.avatarUrl || "").trim()) pts += 25;
  return pts;
}

function isGap(row: Employee) {
  return !String(row.nid || "").trim() || !hasSalarySetup(row);
}

export default function EmployeesPage() {
  const [rows, setRows] = useState<Employee[]>([]);
  const [todayPresent, setTodayPresent] = useState(0);
  const [pendingLeaves, setPendingLeaves] = useState(0);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [dept, setDept] = useState("");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [grossInput, setGrossInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [empRes, smartRes] = await Promise.all([
        fetch("/api/contacts?type=employee&limit=200").then((r) => r.json()),
        fetch("/api/hr/smart").then((r) => r.json()).catch(() => ({})),
      ]);
      setRows(empRes.data || []);
      setTodayPresent(Number(smartRes.data?.todayPresent || 0));
      setPendingLeaves(Number(smartRes.data?.pendingLeaves || 0));
      setError("");
    } catch {
      setRows([]);
      setError("Could not load employees.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(t);
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setGrossInput("");
    setError("");
    setOpen(true);
  }

  function openEdit(row: Employee) {
    setEditing(row);
    setForm({
      name: row.name || "",
      mobile: row.mobile || "",
      whatsapp: row.whatsapp || row.mobile || "",
      email: row.email || "",
      nid: row.nid || "",
      designation: row.designation || "",
      department: row.department || "",
      joinDate: row.joinDate ? String(row.joinDate).slice(0, 10) : "",
      workType: workOf(row),
      speciality: row.speciality || "",
      bankName: row.bankName || "",
      bankAccount: row.bankAccount || "",
      basicSalary: String(row.basicSalary ?? 0),
      houseRent: String(row.houseRent ?? 0),
      medical: String(row.medical ?? 0),
      conveyance: String(row.conveyance ?? 0),
      incentive: String(row.incentive ?? 0),
      avatarUrl: row.avatarUrl || "",
    });
    setGrossInput(String(monthlyGross(row) || ""));
    setError("");
    setOpen(true);
  }

  function autoSplitSalary() {
    const gross = Number(grossInput || 0);
    if (!Number.isFinite(gross) || gross <= 0) return;
    const basic = Math.round(gross * 0.6);
    const house = Math.round(gross * 0.25);
    const medical = Math.round(gross * 0.1);
    const conveyance = Math.max(0, gross - basic - house - medical);
    setForm((f) => ({
      ...f,
      basicSalary: String(basic),
      houseRent: String(house),
      medical: String(medical),
      conveyance: String(conveyance),
    }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.mobile.trim() || !form.nid.trim()) {
      setError("Name, mobile and NID are required.");
      return;
    }
    setBusy(true);
    setError("");
    const payload: Record<string, unknown> = {
      ...(editing || {}),
      type: "employee",
      name: form.name.trim(),
      mobile: form.mobile.trim(),
      whatsapp: (form.whatsapp || form.mobile).trim(),
      email: form.email.trim(),
      nid: form.nid.trim(),
      designation: form.designation.trim(),
      department: form.department.trim(),
      joinDate: form.joinDate || undefined,
      workType: form.workType,
      speciality: form.speciality.trim(),
      bankName: form.bankName.trim(),
      bankAccount: form.bankAccount.trim(),
      basicSalary: Number(form.basicSalary || 0),
      houseRent: Number(form.houseRent || 0),
      medical: Number(form.medical || 0),
      conveyance: Number(form.conveyance || 0),
      incentive: Number(form.incentive || 0),
      avatarUrl: form.avatarUrl || undefined,
    };
    if (!editing) payload.balance = 0;
    try {
      const res = await fetch(editing ? `/api/contacts/${editing._id}` : "/api/contacts", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "fail");
      setOpen(false);
      setEditing(null);
      setForm(emptyForm);
      setNotice(editing ? "Employee record updated." : "Employee added successfully.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save employee.");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!window.confirm("Remove this employee from active staff?")) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/contacts/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("fail");
      setNotice("Employee removed.");
      await load();
    } catch {
      setError("Could not delete employee.");
    } finally {
      setBusy(false);
    }
  }

  const depts = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      const d = String(row.department || "").trim();
      if (d) set.add(d);
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      const work = workOf(row);
      if (dept && String(row.department || "") !== dept) return false;
      if (scope === "payroll" && !hasSalarySetup(row)) return false;
      if (scope === "field" && work === "office") return false;
      if (scope === "office" && work === "field") return false;
      if (scope === "gap" && !isGap(row)) return false;
      if (!needle) return true;
      return [row.name, row.nameBn, row.mobile, row.nid, row.designation, row.department, row.speciality]
        .some((v) => String(v || "").toLowerCase().includes(needle));
    });
  }, [dept, rows, scope, search]);

  const payrollN = rows.filter((r) => hasSalarySetup(r)).length;
  const fieldN = rows.filter((r) => workOf(r) !== "office").length;
  const officeN = rows.filter((r) => workOf(r) === "office").length;
  const gapN = rows.filter(isGap).length;
  const payrollTotal = rows.reduce((n, r) => n + monthlyGross(r), 0);
  const hasDemoData = rows.some((r) => r.isHrDemo);

  const pills: { id: Scope; label: string; n: number }[] = [
    { id: "all", label: "All Staff", n: rows.length },
    { id: "payroll", label: "On Payroll", n: payrollN },
    { id: "office", label: "Office", n: officeN },
    { id: "field", label: "Field / Guide", n: fieldN },
    { id: "gap", label: "Incomplete", n: gapN },
  ];

  const liveFormGross =
    Number(form.basicSalary || 0) +
    Number(form.houseRent || 0) +
    Number(form.medical || 0) +
    Number(form.conveyance || 0) +
    Number(form.incentive || 0);

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #111D38 52%, #163055 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #0EA5E9 0%, transparent 70%)" }}
        />
        <div
          className="pointer-events-none absolute -bottom-24 left-1/3 h-52 w-52 rounded-full opacity-25 blur-3xl"
          style={{ background: "radial-gradient(circle, #8B5CF6 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#38BDF8]">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN SMART HR · WORKFORCE & SALARY MASTER
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight !text-white">Employees Directory</h1>
            <p className="mt-1 text-xs text-slate-300">
              Staff profiles, NID & bank compliance, automated salary structure, and direct WhatsApp outreach.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                className="h-10 w-56 rounded-xl border border-white/15 bg-white/10 pl-9 pr-3 text-xs font-medium text-white placeholder:text-slate-300 focus:border-[#38BDF8] focus:outline-none"
                value={q}
                onChange={(e) => {
                  const value = e.target.value;
                  setQ(value);
                  if (searchTimer.current) clearTimeout(searchTimer.current);
                  searchTimer.current = setTimeout(() => setSearch(value), 200);
                }}
                placeholder="Search name / mobile / NID..."
              />
            </label>
            <button
              type="button"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-4 text-xs font-bold text-white shadow-lg shadow-sky-500/25 hover:brightness-110 cursor-pointer"
              onClick={openCreate}
            >
              <Plus className="h-4 w-4" /> Add Employee
            </button>
          </div>
        </div>
      </section>

      <HrNavRibbon
        hasDemoData={hasDemoData}
        onDemoChanged={(msg) => {
          setNotice(msg);
          void load();
        }}
      />

      {/* Dynamic Colorful KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex items-center justify-between rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Active Staff</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">{rows.length}</p>
            <p className="text-xs font-semibold text-slate-500">{officeN} Office · {fieldN} Field</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-cyan-500 text-white shadow-md">
            <Users className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Monthly Gross</p>
            <p className="mt-1 gp-money text-2xl font-extrabold text-emerald-700">{formatTk(payrollTotal)}</p>
            <p className="text-xs font-semibold text-slate-500">{payrollN} staff on payroll</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white shadow-md">
            <Wallet className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-violet-700">Present Today</p>
            <p className="mt-1 text-2xl font-extrabold text-violet-700">{todayPresent}</p>
            <Link href="/hr/attendance" className="text-xs font-bold text-violet-600 hover:underline">
              Open Roll-Call →
            </Link>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-500 text-white shadow-md">
            <UserCheck className="h-5 w-5" />
          </span>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Pending Actions</p>
            <p className="mt-1 text-2xl font-extrabold text-amber-700">{pendingLeaves + gapN}</p>
            <p className="text-xs font-semibold text-slate-500">{pendingLeaves} leaves · {gapN} incomplete</p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md">
            <Briefcase className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* Filters & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {pills.map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setScope(pill.id)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer",
                scope === pill.id
                  ? "bg-slate-900 text-white shadow-sm"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              )}
            >
              {pill.label} <span className="opacity-75">({pill.n})</span>
            </button>
          ))}
          {depts.length > 0 ? (
            <select
              className="ml-1 h-8 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700"
              value={dept}
              onChange={(e) => setDept(e.target.value)}
            >
              <option value="">All Departments</option>
              {depts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-0.5">
          <button
            type="button"
            onClick={() => setView("cards")}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer",
              view === "cards" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500",
            )}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Cards
          </button>
          <button
            type="button"
            onClick={() => setView("table")}
            className={cn(
              "inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer",
              view === "table" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500",
            )}
          >
            <List className="h-3.5 w-3.5" /> Table
          </button>
        </div>
      </div>

      {error ? (
        <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{error}</p>
      ) : null}
      {notice ? (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" /> {notice}
        </p>
      ) : null}

      {loading ? (
        <EmptyState message="Loading workforce directory..." />
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <EmptyState
            title="No employees found"
            message={
              rows.length === 0
                ? "Click 'Load Demo Data' above to explore with realistic sample staff, or add your first employee."
                : "Try adjusting your search or filter pills."
            }
          />
        </div>
      ) : view === "cards" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((row) => {
            const href = `/contacts/employees/${row._id}`;
            const gross = monthlyGross(row);
            const work = workOf(row);
            const score = completenessScore(row);
            const telHref = buildTelUrl(row.mobile);
            const waHref = buildWhatsAppUrl(
              row.whatsapp || row.mobile,
              `Assalamu Alaikum ${row.name}, message from Shukran Air International HR.`,
            );
            const files = docsCount(row);
            return (
              <article
                key={row._id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-sky-300 hover:shadow-md"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <ClientAvatar
                        name={row.name}
                        avatarUrl={row.avatarUrl}
                        size="md"
                      />
                      <div className="min-w-0">
                        <Link
                          href={href}
                          className="block truncate text-sm font-extrabold text-slate-900 hover:text-sky-600"
                        >
                          {row.name}
                        </Link>
                        <p className="truncate text-xs font-semibold text-slate-500">
                          {row.designation || "Role pending"}
                          {row.department ? ` · ${row.department}` : ""}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase",
                              work === "field"
                                ? "bg-emerald-50 text-emerald-700"
                                : work === "both"
                                  ? "bg-amber-50 text-amber-700"
                                  : "bg-sky-50 text-sky-700",
                            )}
                          >
                            {work === "field" ? <MapPin className="h-2.5 w-2.5" /> : <Building2 className="h-2.5 w-2.5" />}
                            {workTypeLabel(work, false) || "Office"}
                          </span>
                          {row.isHrDemo ? (
                            <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                              Demo
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <span
                        className={cn(
                          "gp-money inline-block rounded-xl px-2.5 py-1 text-xs font-extrabold",
                          hasSalarySetup(row) ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
                        )}
                      >
                        {hasSalarySetup(row) ? formatTk(gross) : "No salary"}
                      </span>
                      <p className="mt-0.5 text-[10px] font-semibold text-slate-400">
                        Basic {formatTk(Number(row.basicSalary || 0))}
                      </p>
                    </div>
                  </div>

                  {/* Metadata & Completeness */}
                  <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold">NID: {row.nid || "Missing"}</span>
                      <span>
                        {row.joinDate ? `Joined ${formatDateBD(row.joinDate, "en")}` : "Join date —"}
                        {files ? ` · ${files} docs` : ""}
                      </span>
                    </div>
                    {row.bankName || row.bankAccount ? (
                      <p className="mt-1 truncate text-[11px] font-medium text-slate-500">
                        Bank: {row.bankName || "Bank"} {row.bankAccount ? `· ****${row.bankAccount.slice(-4)}` : ""}
                      </p>
                    ) : null}
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={cn(
                            "h-full rounded-full transition-all",
                            score >= 75 ? "bg-emerald-500" : score >= 50 ? "bg-amber-500" : "bg-rose-500",
                          )}
                          style={{ width: `${score}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-extrabold text-slate-500">{score}% Ready</span>
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5">
                  <div className="flex items-center gap-1.5">
                    {telHref ? (
                      <a
                        href={telHref}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-[11px] font-bold text-sky-700 hover:bg-sky-100"
                      >
                        <Phone className="h-3 w-3" /> Call
                      </a>
                    ) : null}
                    {waHref ? (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3 w-3" /> WhatsApp
                      </a>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <Link
                      href={href}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-[11px] font-bold text-white hover:bg-slate-800"
                    >
                      <Banknote className="h-3 w-3" /> Salary
                    </Link>
                    <button
                      type="button"
                      onClick={() => openEdit(row)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                      title="Edit Employee"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onDelete(row._id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Remove Employee"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="gp-table gp-table-compact min-w-[980px]">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Dept / Type</th>
                  <th>Contact</th>
                  <th>NID & Bank</th>
                  <th className="text-right">Basic</th>
                  <th className="text-right">Monthly Gross</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const telHref = buildTelUrl(row.mobile);
                  const waHref = buildWhatsAppUrl(
                    row.whatsapp || row.mobile,
                    `Assalamu Alaikum ${row.name}, message from Shukran Air International HR.`,
                  );
                  return (
                    <tr key={row._id}>
                      <td>
                        <div className="flex items-center gap-2.5">
                          <ClientAvatar name={row.name} avatarUrl={row.avatarUrl} size="sm" />
                          <div>
                            <Link
                              href={`/contacts/employees/${row._id}`}
                              className="font-bold text-slate-900 hover:text-sky-600"
                            >
                              {row.name}
                            </Link>
                            <p className="text-xs text-slate-500">{row.designation || "—"}</p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="font-semibold text-slate-700">{row.department || "—"}</span>
                        <p className="text-[11px] text-slate-500">{workTypeLabel(workOf(row), false) || "Office"}</p>
                      </td>
                      <td>
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <span>{row.mobile || "—"}</span>
                          {telHref ? (
                            <a href={telHref} className="text-sky-600 hover:underline">
                              <Phone className="h-3.5 w-3.5" />
                            </a>
                          ) : null}
                          {waHref ? (
                            <a href={waHref} target="_blank" rel="noopener noreferrer" className="text-emerald-600 hover:underline">
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                          ) : null}
                        </div>
                      </td>
                      <td className="text-xs">
                        <p className="font-mono font-semibold text-slate-700">{row.nid || "Missing NID"}</p>
                        <p className="text-slate-500">{row.bankName || "No bank"}</p>
                      </td>
                      <td className="gp-money text-right">{formatTk(Number(row.basicSalary || 0))}</td>
                      <td className="gp-money text-right font-extrabold text-emerald-700">
                        {formatTk(monthlyGross(row))}
                      </td>
                      <td>
                        <div className="flex justify-end gap-1">
                          <Link
                            href={`/contacts/employees/${row._id}`}
                            className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-bold text-white"
                          >
                            Salary
                          </Link>
                          <button
                            type="button"
                            onClick={() => openEdit(row)}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            Edit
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

      <Modal open={open} title={editing ? `Edit Employee — ${editing.name}` : "Add New Employee"} onClose={() => setOpen(false)}>
        <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <ClientPhotoPicker
              value={form.avatarUrl}
              onChange={(url) => setForm((f) => ({ ...f, avatarUrl: url }))}
              nameForPreview={form.name || "Employee"}
            />
          </div>

          <Field label="Full Name *">
            <input required className="gp-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="NID Number *">
            <input required className="gp-input" value={form.nid} onChange={(e) => setForm({ ...form, nid: e.target.value })} />
          </Field>
          <Field label="Mobile *">
            <input required className="gp-input" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
          </Field>
          <Field label="WhatsApp">
            <input className="gp-input" value={form.whatsapp} placeholder="Same as mobile if blank" onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} />
          </Field>
          <Field label="Designation / Role">
            <input className="gp-input" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} />
          </Field>
          <Field label="Department">
            <input className="gp-input" value={form.department} placeholder="Operations / Ticketing / Accounts" onChange={(e) => setForm({ ...form, department: e.target.value })} />
          </Field>
          <Field label="Work Type">
            <select className="gp-input" value={form.workType} onChange={(e) => setForm({ ...form, workType: e.target.value })}>
              {EMPLOYEE_WORK_TYPES.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.en}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Joining Date">
            <input type="date" className="gp-input" value={form.joinDate} onChange={(e) => setForm({ ...form, joinDate: e.target.value })} />
          </Field>
          <Field label="Bank Name">
            <input className="gp-input" value={form.bankName} placeholder="IBBL / DBBL / City Bank" onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
          </Field>
          <Field label="Bank Account No">
            <input className="gp-input" value={form.bankAccount} onChange={(e) => setForm({ ...form, bankAccount: e.target.value })} />
          </Field>

          <div className="sm:col-span-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-sky-800">
                Smart Salary Auto-Split
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  className="gp-input !h-8 !w-36 bg-white text-xs"
                  placeholder="Target Gross ৳"
                  value={grossInput}
                  onChange={(e) => setGrossInput(e.target.value)}
                />
                <button
                  type="button"
                  onClick={autoSplitSalary}
                  className="h-8 rounded-lg bg-sky-600 px-2.5 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
                >
                  Auto-Split 60/25/10/5
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Field label="Basic">
                <input type="number" min={0} className="gp-input bg-white" value={form.basicSalary} onChange={(e) => setForm({ ...form, basicSalary: e.target.value })} />
              </Field>
              <Field label="House Rent">
                <input type="number" min={0} className="gp-input bg-white" value={form.houseRent} onChange={(e) => setForm({ ...form, houseRent: e.target.value })} />
              </Field>
              <Field label="Medical">
                <input type="number" min={0} className="gp-input bg-white" value={form.medical} onChange={(e) => setForm({ ...form, medical: e.target.value })} />
              </Field>
              <Field label="Conveyance">
                <input type="number" min={0} className="gp-input bg-white" value={form.conveyance} onChange={(e) => setForm({ ...form, conveyance: e.target.value })} />
              </Field>
              <Field label="Incentive">
                <input type="number" min={0} className="gp-input bg-white" value={form.incentive} onChange={(e) => setForm({ ...form, incentive: e.target.value })} />
              </Field>
            </div>
            <p className="mt-2 text-xs font-bold text-sky-900">
              Live Monthly Gross Preview: {formatTk(liveFormGross)}
            </p>
          </div>

          <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            {editing ? (
              <Link href={`/contacts/employees/${editing._id}`} className="gp-btn gp-btn-ghost">
                Full Profile
              </Link>
            ) : null}
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">
              {busy ? "Saving..." : "Save Employee"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
