"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Clock,
  MessageCircle,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { EmptyState, Field, Modal } from "@/components/ui";
import { ClientAvatar } from "@/components/crm/ClientAvatar";
import { HrNavRibbon } from "@/components/hr/HrNavRibbon";
import { buildWhatsAppUrl } from "@/lib/crm-contact-links";
import { cn, formatDateBD } from "@/lib/utils";

type TaskRow = {
  _id: string;
  employeeId: string;
  employeeName?: string;
  designation?: string;
  department?: string;
  mobile?: string;
  whatsapp?: string;
  avatarUrl?: string;
  cardNumber?: string;
  title: string;
  description?: string;
  category?: string;
  priority: "urgent" | "high" | "normal" | "low";
  status: "pending" | "in_progress" | "completed" | "cancelled";
  dueDate?: string;
  completedAt?: string;
  whatsappSentAt?: string;
  whatsappSentCount?: number;
  assignedByName?: string;
  createdAt?: string;
  isHrDemo?: boolean;
};

type Employee = {
  _id: string;
  name: string;
  designation?: string;
  department?: string;
  mobile?: string;
  whatsapp?: string;
  cardNumber?: string;
};

const CATEGORIES = [
  "Umrah Operations",
  "Hajj Operations",
  "Visa & Passport",
  "Ticketing",
  "Accounts & BMET",
  "Airport Protocol",
  "Client Follow-up",
  "General",
] as const;

const PRIORITY_BADGE: Record<string, string> = {
  urgent: "border-rose-200 bg-rose-50 text-rose-700",
  high: "border-amber-200 bg-amber-50 text-amber-800",
  normal: "border-sky-200 bg-sky-50 text-sky-700",
  low: "border-slate-200 bg-slate-50 text-slate-600",
};

const STATUS_BADGE: Record<string, string> = {
  pending: "border-amber-200 bg-amber-50 text-amber-800",
  in_progress: "border-indigo-200 bg-indigo-50 text-indigo-700",
  completed: "border-emerald-200 bg-emerald-50 text-emerald-700",
  cancelled: "border-slate-200 bg-slate-100 text-slate-500",
};

export default function HrTasksPage() {
  const [rows, setRows] = useState<TaskRow[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [canManageTasks, setCanManageTasks] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [empFilter, setEmpFilter] = useState("");
  const [open, setOpen] = useState(false);

  const [form, setForm] = useState({
    employeeId: "",
    title: "",
    category: "Umrah Operations",
    priority: "high" as "urgent" | "high" | "normal" | "low",
    dueDate: new Date().toISOString().slice(0, 10),
    description: "",
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (empFilter) qs.set("employeeId", empFilter);
      if (q.trim()) qs.set("q", q.trim());
      const res = await fetch(`/api/hr/tasks?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed");
      setRows(json.data || []);
      setEmployees(json.employees || []);
      setCanManageTasks(Boolean(json.canManageTasks));
      setErr("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load HR tasks.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, empFilter, q]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const stats = useMemo(() => {
    const total = rows.length;
    const pending = rows.filter((r) => r.status === "pending" || r.status === "in_progress").length;
    const completed = rows.filter((r) => r.status === "completed").length;
    const urgent = rows.filter((r) => r.priority === "urgent" && r.status !== "completed" && r.status !== "cancelled").length;
    return { total, pending, completed, urgent };
  }, [rows]);

  const hasDemoData = rows.some((r) => r.isHrDemo);

  function composeWhatsAppTaskUrl(task: {
    employeeName?: string;
    whatsapp?: string;
    mobile?: string;
    title: string;
    category?: string;
    priority: string;
    dueDate?: string;
    description?: string;
  }) {
    const dueStr = task.dueDate ? formatDateBD(task.dueDate, "en") : "As soon as possible";
    const text = [
      `Assalamu Alaikum *${task.employeeName || "Team"}*,`,
      `You have a new task assigned in *Shukran Air International ERP*:`,
      ``,
      `*Task:* ${task.title}`,
      `*Category:* ${task.category || "General"}`,
      `*Priority:* ${task.priority.toUpperCase()}`,
      `*Deadline:* ${dueStr}`,
      task.description ? `*Instructions:* ${task.description}` : "",
      ``,
      `Please update the task status once completed. JazakAllahu Khairan.`,
    ]
      .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
      .join("\n");

    return buildWhatsAppUrl(task.whatsapp || task.mobile, text);
  }

  async function sendTaskToWhatsApp(task: TaskRow) {
    const url = composeWhatsAppTaskUrl(task);
    if (!url) {
      setErr(`No mobile/WhatsApp number saved for ${task.employeeName || "this employee"}.`);
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
    await fetch("/api/hr/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: task._id, action: "mark_whatsapp_sent" }),
    });
    setMsg(`Task brief opened on WhatsApp for ${task.employeeName || "employee"}.`);
    void load();
  }

  async function createTask(sendWhatsAppNow: boolean) {
    if (!form.employeeId || !form.title.trim()) {
      setErr("Select an employee and enter a task title.");
      return;
    }
    setBusy("create");
    setErr("");
    try {
      const res = await fetch("/api/hr/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, whatsappSent: sendWhatsAppNow }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Failed to assign task");

      if (sendWhatsAppNow && json.data) {
        const waUrl = composeWhatsAppTaskUrl(json.data);
        if (waUrl) window.open(waUrl, "_blank", "noopener,noreferrer");
      }

      setOpen(false);
      setForm({
        employeeId: "",
        title: "",
        category: "Umrah Operations",
        priority: "high",
        dueDate: new Date().toISOString().slice(0, 10),
        description: "",
      });
      setMsg(sendWhatsAppNow ? "Task assigned & opened in WhatsApp!" : "Task assigned to employee successfully.");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not assign task.");
    } finally {
      setBusy("");
    }
  }

  async function updateStatus(id: string, nextStatus: string) {
    setBusy(id);
    try {
      const res = await fetch("/api/hr/tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: nextStatus }),
      });
      if (res.ok) {
        setMsg(`Task marked as ${nextStatus.replace("_", " ")}.`);
        await load();
      }
    } finally {
      setBusy("");
    }
  }

  async function deleteTask(id: string) {
    if (!window.confirm("Remove this task?")) return;
    setBusy(id);
    try {
      const res = await fetch(`/api/hr/tasks?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setMsg("Task deleted.");
        await load();
      }
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="gp-desk space-y-3.5">
      {/* Hero */}
      <section
        className="relative shrink-0 overflow-hidden rounded-2xl border border-[#1E293B] px-5 py-4 text-white shadow-[0_18px_40px_rgba(11,17,32,0.28)]"
        style={{ background: "linear-gradient(125deg, #0B1120 0%, #0C2B48 52%, #132245 100%)" }}
      >
        <div
          className="pointer-events-none absolute -right-20 -top-20 h-60 w-60 rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, #06B6D4 0%, transparent 70%)" }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.2em] text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" /> SHUKRAN SMART HR · EMPLOYEE TASK & WHATSAPP DISPATCH
            </p>
            <h1 className="mt-1 flex items-center gap-2 text-xl font-extrabold tracking-tight !text-white sm:text-2xl">
              <CheckSquare className="h-5 w-5 text-cyan-300" /> Employee Tasks &amp; Assignments
            </h1>
            <p className="mt-0.5 text-xs text-slate-300">
              Assign daily operational tasks to staff &amp; dispatch full instructions to their WhatsApp in 1 click.
            </p>
          </div>
          {canManageTasks ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-4 text-xs font-extrabold text-white shadow-lg shadow-sky-500/25 hover:brightness-110 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> Assign New Task
            </button>
          ) : null}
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

      {/* 4 Colorful KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50 to-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 cursor-pointer"
        >
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700">Total Tasks</p>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{stats.total}</p>
          <p className="text-[11px] text-slate-500">All assigned staff work</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("pending")}
          className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 to-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 cursor-pointer"
        >
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Active / Open</p>
          <p className="mt-1 text-2xl font-extrabold text-amber-700">{stats.pending}</p>
          <p className="text-[11px] text-slate-500">Pending + In progress</p>
        </button>
        <button
          type="button"
          onClick={() => setStatusFilter("completed")}
          className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50 to-white p-3.5 text-left shadow-sm transition hover:-translate-y-0.5 cursor-pointer"
        >
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Completed</p>
          <p className="mt-1 text-2xl font-extrabold text-emerald-700">{stats.completed}</p>
          <p className="text-[11px] text-slate-500">Feeds into HR Performance</p>
        </button>
        <div className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-3.5 shadow-sm">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">Urgent Open</p>
          <p className="mt-1 text-2xl font-extrabold text-rose-700">{stats.urgent}</p>
          <p className="text-[11px] text-slate-500">Immediate attention needed</p>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "pending", "in_progress", "completed"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-bold capitalize transition cursor-pointer",
                statusFilter === s ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
              )}
            >
              {s.replace("_", " ")}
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
              placeholder="Search tasks..."
            />
          </div>
          {canManageTasks ? (
            <select
              className="gp-input h-8 w-auto min-w-[165px] text-xs"
              value={empFilter}
              onChange={(e) => setEmpFilter(e.target.value)}
            >
              <option value="">All Employees</option>
              {employees.map((e) => (
                <option key={e._id} value={e._id}>{e.name}</option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      {/* Task Cards */}
      {loading ? (
        <EmptyState message="Loading tasks..." />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No tasks assigned"
          message={canManageTasks ? "Click 'Assign New Task' to delegate work and notify staff via WhatsApp." : "No tasks currently assigned to you."}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((t) => (
            <article
              key={t._id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-sky-300"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ClientAvatar name={t.employeeName || "Staff"} avatarUrl={t.avatarUrl} size="md" />
                    <div className="min-w-0">
                      <Link href={`/contacts/employees/${t.employeeId}`} className="block truncate text-xs font-extrabold text-slate-900 hover:text-sky-600">
                        {t.employeeName || "Employee"}
                      </Link>
                      <p className="truncate text-[11px] text-slate-500">
                        {t.designation || t.department || "Staff"}
                        {t.cardNumber ? ` · ${t.cardNumber}` : ""}
                      </p>
                    </div>
                  </div>
                  <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-extrabold uppercase", PRIORITY_BADGE[t.priority] || PRIORITY_BADGE.normal)}>
                    {t.priority}
                  </span>
                </div>

                <h3 className="mt-3 text-sm font-extrabold text-slate-900 leading-snug">{t.title}</h3>
                {t.description ? <p className="mt-1 text-xs text-slate-600 line-clamp-2">{t.description}</p> : null}

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">{t.category || "General"}</span>
                  {t.dueDate ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-800">
                      <CalendarClock className="h-3 w-3" /> Due {formatDateBD(t.dueDate, "en")}
                    </span>
                  ) : null}
                  {t.whatsappSentAt ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" /> WA Sent ({t.whatsappSentCount || 1})
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <select
                  className={cn(
                    "h-8 rounded-lg border px-2 text-[11px] font-extrabold uppercase cursor-pointer",
                    STATUS_BADGE[t.status] || STATUS_BADGE.pending,
                  )}
                  value={t.status}
                  disabled={busy === t._id}
                  onChange={(e) => void updateStatus(t._id, e.target.value)}
                >
                  <option value="pending">Pending</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                  {canManageTasks ? <option value="cancelled">Cancelled</option> : null}
                </select>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void sendTaskToWhatsApp(t)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-gradient-to-r from-emerald-500 to-green-600 px-2.5 text-[11px] font-extrabold text-white shadow-sm hover:brightness-110 cursor-pointer"
                    title="Send this task directly to employee's WhatsApp"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                  </button>
                  {canManageTasks ? (
                    <button
                      type="button"
                      disabled={busy === t._id}
                      onClick={() => void deleteTask(t._id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      title="Delete Task"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Assign Task Modal */}
      <Modal open={open} title="Assign Employee Task" onClose={() => setOpen(false)}>
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void createTask(false);
          }}
          className="grid gap-3 sm:grid-cols-2"
        >
          <Field label="Assign To Employee *" className="sm:col-span-2">
            <select
              required
              className="gp-input"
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

          <Field label="Task Title *" className="sm:col-span-2">
            <input
              required
              className="gp-input"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Confirm Jeddah hotel rooming list & ticket PNR..."
            />
          </Field>

          <Field label="Category">
            <select className="gp-input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>

          <Field label="Priority">
            <select
              className="gp-input"
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value as typeof form.priority })}
            >
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
          </Field>

          <Field label="Deadline Date" className="sm:col-span-2">
            <input type="date" className="gp-input" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </Field>

          <Field label="Instructions / Details" className="sm:col-span-2">
            <textarea
              className="gp-input min-h-20"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Include PNR, passenger names, or checklist steps..."
            />
          </Field>

          <div className="sm:col-span-2 flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy === "create"} className="gp-btn gp-btn-ghost">
              <Clock className="h-3.5 w-3.5" /> Assign Only
            </button>
            <button
              type="button"
              disabled={busy === "create"}
              onClick={() => void createTask(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-green-600 px-4 text-xs font-extrabold text-white shadow-md hover:brightness-110 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" /> Assign &amp; Send WhatsApp
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
