"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CalendarCheck2,
  CalendarClock,
  Check,
  CheckCircle2,
  MessageCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { HrNavRibbon } from "@/components/hr/HrNavRibbon";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { calendarDateDhaka, cn, formatDateBD } from "@/lib/utils";

type LeaveRow = {
  _id: string;
  employeeId: string;
  employeeName?: string;
  designation?: string;
  department?: string;
  mobile?: string;
  whatsapp?: string;
  avatarUrl?: string;
  leaveType: string;
  from: string;
  to: string;
  days: number;
  reason?: string;
  status: string;
  isHrDemo?: boolean;
};

type Employee = {
  _id: string;
  name: string;
  nameBn?: string;
  nid?: string;
  designation?: string;
  isHrDemo?: boolean;
};
type StatusFilter = "all" | "pending" | "approved" | "rejected";

const TYPES = ["casual", "sick", "annual", "unpaid", "maternity", "paternity"] as const;

const TYPE_STYLE: Record<string, string> = {
  casual: "bg-sky-50 text-sky-700 border-sky-200",
  sick: "bg-rose-50 text-rose-700 border-rose-200",
  annual: "bg-emerald-50 text-emerald-700 border-emerald-200",
  unpaid: "bg-amber-50 text-amber-800 border-amber-200",
  maternity: "bg-pink-50 text-pink-700 border-pink-200",
  paternity: "bg-indigo-50 text-indigo-700 border-indigo-200",
};

const STATUS_BADGE: Record<string, string> = {
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
};

function typeLabel(type: string) {
  return type ? type[0].toUpperCase() + type.slice(1) : "Casual";
}

export default function HrLeavesPage() {
  const [rows, setRows] = useState<LeaveRow[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [quotas, setQuotas] = useState<Record<string, number>>({ casual: 10, sick: 14, annual: 15, unpaid: 30 });
  const [usedByEmp, setUsedByEmp] = useState<Record<string, Record<string, number>>>({});
  const [status, setStatus] = useState<StatusFilter>("all");
  const [leaveType, setLeaveType] = useState("");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [canManageHr, setCanManageHr] = useState(true);
  const [meEmployee, setMeEmployee] = useState<Employee | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deciding, setDeciding] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [form, setForm] = useState({
    employeeId: "",
    leaveType: "casual",
    from: "",
    to: "",
    reason: "",
    autoApprove: false,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const l = await fetch("/api/hr/leaves").then((r) => r.json());
      setRows(l.data || []);
      if (l.quotas) setQuotas(l.quotas);
      if (l.usedByEmp) setUsedByEmp(l.usedByEmp);
      setCanManageHr(l.canManageHr !== undefined ? Boolean(l.canManageHr) : true);
      setMeEmployee(l.meEmployee || null);
      setEmployees(l.employees || []);
      setError("");
    } catch {
      setRows([]);
      setError("Could not load leaves.");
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
    const today = calendarDateDhaka();
    setForm({
      employeeId: !canManageHr && meEmployee ? meEmployee._id : "",
      leaveType: "casual",
      from: today,
      to: today,
      reason: "",
      autoApprove: false,
    });
    setError("");
    setOpen(true);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const targetEmpId = !canManageHr && meEmployee ? meEmployee._id : form.employeeId;
    if (!targetEmpId || !form.from || !form.to) {
      setError("Employee and dates are required.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/hr/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employeeId: targetEmpId,
          leaveType: form.leaveType,
          from: form.from,
          to: form.to,
          reason: form.reason,
          status: canManageHr && form.autoApprove ? "approved" : "pending",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "fail");
      setOpen(false);
      setNotice(
        form.autoApprove
          ? "Leave approved & synced into Attendance automatically."
          : "Leave request submitted for approval.",
      );
      await load();
    } catch {
      setError("Could not save leave request.");
    } finally {
      setBusy(false);
    }
  }

  async function decide(id: string, next: "approved" | "rejected") {
    setDeciding(id);
    setNotice("");
    try {
      const res = await fetch("/api/hr/leaves", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: next }),
      });
      if (!res.ok) throw new Error("fail");
      setNotice(
        next === "approved"
          ? "Approved and synced to Attendance automatically."
          : "Leave rejected and Attendance sync cleared.",
      );
      await load();
    } catch {
      setError("Could not update leave status.");
    } finally {
      setDeciding("");
    }
  }

  async function approveAllPending() {
    setBusy(true);
    try {
      const res = await fetch("/api/hr/smart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve_all_pending_leaves" }),
      });
      const json = await res.json();
      if (res.ok) {
        setNotice(`Approved ${json.approved || 0} pending leave(s) and synced all dates into Attendance.`);
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  async function removeLeave(id: string) {
    if (!window.confirm("Delete this leave request?")) return;
    setDeciding(id);
    try {
      const res = await fetch(`/api/hr/leaves?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setNotice("Leave record deleted.");
        await load();
      }
    } finally {
      setDeciding("");
    }
  }

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (status !== "all" && row.status !== status) return false;
      if (leaveType && row.leaveType !== leaveType) return false;
      if (!needle) return true;
      return [row.employeeName, row.leaveType, row.reason, row.status]
        .some((v) => String(v || "").toLowerCase().includes(needle));
    });
  }, [leaveType, rows, search, status]);

  const pendingN = rows.filter((r) => r.status === "pending").length;
  const approvedN = rows.filter((r) => r.status === "approved").length;
  const rejectedN = rows.filter((r) => r.status === "rejected").length;
  const daysN = rows.reduce((n, r) => n + Number(r.days || 0), 0);
  const hasDemoData = rows.some((r) => r.isHrDemo) || employees.some((e) => e.isHrDemo);

  const selectedBalance = useMemo(() => {
    if (!form.employeeId) return null;
    const used = usedByEmp[form.employeeId]?.[form.leaveType] || 0;
    const quota = quotas[form.leaveType] || 10;
    return { used, quota, remaining: Math.max(0, quota - used) };
  }, [form.employeeId, form.leaveType, quotas, usedByEmp]);

  const pills: { id: StatusFilter; label: string; n: number }[] = [
    { id: "all", label: "All", n: rows.length },
    { id: "pending", label: "Pending", n: pendingN },
    { id: "approved", label: "Approved", n: approvedN },
    { id: "rejected", label: "Rejected", n: rejectedN },
  ];

  return (
    <div className="gp-desk space-y-4">
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-5 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #241938 50%, #111D38 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #F59E0B 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-amber-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN SMART HR · LEAVE & ATTENDANCE SYNC
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight !text-white">Leave Management</h1>
            <p className="mt-1 text-xs text-slate-300">
              Approving a leave automatically updates daily Attendance & unpaid leave payroll deductions.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                className="h-10 w-52 rounded-xl border border-white/15 bg-white/10 pl-9 pr-3 text-xs font-medium text-white placeholder:text-slate-300 focus:outline-none"
                value={q}
                onChange={(e) => {
                  const value = e.target.value;
                  setQ(value);
                  if (searchTimer.current) clearTimeout(searchTimer.current);
                  searchTimer.current = setTimeout(() => setSearch(value), 200);
                }}
                placeholder="Search employee / reason..."
              />
            </label>
            {canManageHr && pendingN > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void approveAllPending()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-white shadow-md hover:bg-emerald-400 cursor-pointer"
              >
                <Check className="h-4 w-4" /> Approve All ({pendingN})
              </button>
            ) : null}
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-4 text-xs font-bold text-white shadow-lg shadow-sky-500/25 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Request Leave
            </button>
          </div>
        </div>
      </section>

      <HrNavRibbon
        hasDemoData={hasDemoData}
        onDemoChanged={(m) => {
          setNotice(m);
          void load();
        }}
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Total Requests</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{rows.length}</p>
          <p className="text-xs text-slate-500">{daysN} total requested days</p>
        </div>
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Pending Approval</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700">{pendingN}</p>
          <p className="text-xs text-slate-500">Awaiting HR review</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Approved & Synced</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">{approvedN}</p>
          <p className="text-xs text-slate-500">Synced with Attendance</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">Rejected</p>
          <p className="mt-1 text-2xl font-extrabold text-rose-700">{rejectedN}</p>
          <p className="text-xs text-slate-500">Declined requests</p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {pills.map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setStatus(pill.id)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-bold transition cursor-pointer",
                status === pill.id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              )}
            >
              {pill.label} <span className="opacity-75">({pill.n})</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setLeaveType("")}
            className={cn(
              "rounded-full px-2.5 py-1 text-xs font-bold cursor-pointer",
              leaveType === "" ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-600",
            )}
          >
            All Types
          </button>
          {TYPES.map((t) => {
            const count = rows.filter((r) => r.leaveType === t).length;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setLeaveType(t)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-bold cursor-pointer",
                  leaveType === t ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                )}
              >
                {typeLabel(t)} {count ? `(${count})` : ""}
              </button>
            );
          })}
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
        <EmptyState message="Loading leave requests..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No leave requests"
          message={rows.length === 0 ? "Click 'Request Leave' or load HR demo data above." : "No leaves match this filter."}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((row) => {
            const empQuota = quotas[row.leaveType] || 10;
            const empUsed = usedByEmp[row.employeeId]?.[row.leaveType] || 0;
            const waHref = buildWhatsAppUrl(
              row.whatsapp || row.mobile,
              `Assalamu Alaikum ${row.employeeName || ""}, your ${typeLabel(row.leaveType)} leave request (${formatDateBD(row.from, "en")} – ${formatDateBD(row.to, "en")}) is currently *${row.status.toUpperCase()}*.`,
            );

            return (
              <article
                key={row._id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-sky-300"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ClientAvatar name={row.employeeName || "Staff"} avatarUrl={row.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <Link
                          href={`/contacts/employees/${row.employeeId}`}
                          className="block truncate text-sm font-extrabold text-slate-900 hover:text-sky-600"
                        >
                          {row.employeeName || "Employee"}
                        </Link>
                        <p className="truncate text-[11px] font-semibold text-slate-500">
                          {row.designation || row.department || "Staff"}
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold uppercase",
                        STATUS_BADGE[row.status] || STATUS_BADGE.pending,
                      )}
                    >
                      {row.status}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold",
                        TYPE_STYLE[row.leaveType] || TYPE_STYLE.casual,
                      )}
                    >
                      {typeLabel(row.leaveType)}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                      {row.days} {row.days === 1 ? "day" : "days"}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                      Used {empUsed}/{empQuota}d
                    </span>
                    {row.status === "approved" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        <CalendarCheck2 className="h-3 w-3" /> Attendance Synced
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-2.5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
                    <p className="font-bold text-slate-800">
                      <CalendarClock className="mr-1 inline h-3.5 w-3.5 text-sky-600" />
                      {formatDateBD(row.from, "en")} → {formatDateBD(row.to, "en")}
                    </p>
                    {row.reason ? <p className="mt-1 text-slate-600">{row.reason}</p> : null}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5">
                  {canManageHr ? (
                    <div className="flex items-center gap-1.5">
                      {row.status !== "approved" ? (
                        <button
                          type="button"
                          disabled={deciding === row._id}
                          onClick={() => void decide(row._id, "approved")}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" /> Approve
                        </button>
                      ) : null}
                      {row.status !== "rejected" ? (
                        <button
                          type="button"
                          disabled={deciding === row._id}
                          onClick={() => void decide(row._id, "rejected")}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <span className="text-[11px] font-semibold text-slate-500">
                      {row.status === "pending" ? "Awaiting HR approval" : "Synced with HR"}
                    </span>
                  )}
                  <div className="flex items-center gap-1">
                    {waHref && canManageHr ? (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3 w-3" /> Notify
                      </a>
                    ) : null}
                    {canManageHr ? (
                      <button
                        type="button"
                        disabled={deciding === row._id}
                        onClick={() => void removeLeave(row._id)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        title="Delete Leave Request"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal open={open} title="Request / Log Employee Leave" onClose={() => setOpen(false)}>
        <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
          {canManageHr ? (
            <Field label="Employee *" className="sm:col-span-2">
              <select
                className="gp-input"
                required
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
              >
                <option value="">Select employee...</option>
                {employees.map((emp) => (
                  <option key={emp._id} value={emp._id}>
                    {emp.name} {emp.designation ? `— ${emp.designation}` : ""}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800">
              Employee: {meEmployee?.name || "Your Profile"}
            </div>
          )}

          <Field label="Leave Type">
            <select className="gp-input" value={form.leaveType} onChange={(e) => setForm({ ...form, leaveType: e.target.value })}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {typeLabel(t)} ({quotas[t] || 10}d/yr)
                </option>
              ))}
            </select>
          </Field>

          <div className="flex items-end">
            {selectedBalance ? (
              <div className="w-full rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-900">
                Remaining Balance: <span className="text-sky-700">{selectedBalance.remaining}</span> / {selectedBalance.quota} days
              </div>
            ) : (
              <div className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                Pick an employee to check quota balance
              </div>
            )}
          </div>

          <Field label="From Date *">
            <input type="date" required className="gp-input" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
          </Field>
          <Field label="To Date *">
            <input type="date" required className="gp-input" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
          </Field>
          <Field label="Reason" className="sm:col-span-2">
            <textarea className="gp-input min-h-16" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Reason or notes..." />
          </Field>
          {canManageHr ? (
            <label className="sm:col-span-2 flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.autoApprove}
                onChange={(e) => setForm({ ...form, autoApprove: e.target.checked })}
              />
              Approve immediately & auto-sync leave dates to Attendance
            </label>
          ) : null}
          <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">
              {busy ? "Saving..." : "Submit Leave"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
