"use client";

import { FormEvent, Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  Pencil,
  Printer,
  RotateCcw,
  Search,
  Users,
} from "lucide-react";
import { AlertBanner, EmptyState, Field, Modal, PageHeader, TableSkeleton } from "@/components/ui";
import { fmtDate, TravelPrintLetterhead, TravelStatusBadge } from "@/components/travel/TravelUI";
import { medicalExpiryTone } from "@/components/travel/MedicalProcessingFields";

type DestinationInfo = {
  countryKey: string;
  countryName: string;
  isoCode: string;
  isKnown: boolean;
};

type PendingWorkRow = {
  taskId: string;
  passengerId: string;
  paxCode: string;
  fullName: string;
  passportNumber: string;
  passportExpiryDate: string;
  expiryState: "valid" | "expiring_soon" | "expired";
  daysRemaining: number | null;
  originalPassportStatus: string;
  nationality: string;
  mobile: string;
  clientType: string;
  agentId: string;
  agentName: string;
  destinationCountry: string;
  destinationCountryKey: string;
  destinationIsoCode: string;
  destinations: DestinationInfo[];
  taskType: "medical" | "ttc" | "finger" | "clearance" | "ticket";
  taskLabel: string;
  status: "pending" | "in_progress" | "completed" | "rejected";
  assignedStaffName: string;
  medicalCenterName?: string;
  medicalVendorName?: string;
  medicalExpiryDate?: string | null;
  medicalFee?: number;
  medicalIncompleteReason?: string;
  processingDate: string | null;
  completionDate: string | null;
  dueDate: string | null;
  isOverdue: boolean;
  notes: string;
  updatedAt: string;
};

type PendingWorkApiResponse = {
  summary: {
    totalOpenTasks: number;
    pendingCount: number;
    inProgressCount: number;
    completedCount: number;
    rejectedCount: number;
    overdueCount: number;
    affectedPassengers: number;
    byTaskType: Record<string, number>;
  };
  filteredSummary: {
    matchedTasks: number;
    matchedPassengers: number;
    matchedOverdue: number;
  };
  filterOptions: {
    agents: { id: string; name: string; code: string }[];
    staff: string[];
    countries: DestinationInfo[];
  };
  rows: PendingWorkRow[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  canEditTasks: boolean;
};

const TASK_CARDS = [
  { key: "medical", label: "Medical" },
  { key: "ttc", label: "TTC" },
  { key: "finger", label: "Finger / Biometrics" },
  { key: "clearance", label: "BMET Clearance" },
  { key: "ticket", label: "Air Ticket" },
];

/** Short labels in the validity dropdown. Values are prefixed so they cannot match valid/expiring_soon/expired. */
const STAGE_MENU_OPTIONS = [
  { value: "stage:medical", taskType: "medical", label: "Medical" },
  { value: "stage:ttc", taskType: "ttc", label: "TTC" },
  { value: "stage:finger", taskType: "finger", label: "Finger" },
  { value: "stage:clearance", taskType: "clearance", label: "Clearance" },
  { value: "stage:ticket", taskType: "ticket", label: "Ticket" },
] as const;

function PendingWorkInner() {
  const searchParams = useSearchParams();
  const [q, setQ] = useState(() => searchParams.get("q") || "");
  const [taskType, setTaskType] = useState(() => searchParams.get("taskType") || "all");
  const [status, setStatus] = useState(() => searchParams.get("status") || "all_open");
  const [country, setCountry] = useState(() => searchParams.get("country") || "all");
  const [clientType, setClientType] = useState("all");
  const [agentId, setAgentId] = useState("all");
  const [assignedStaff, setAssignedStaff] = useState("all");
  const [expiryStatus, setExpiryStatus] = useState("all");
  const [sortBy, setSortBy] = useState("updatedAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);

  const [data, setData] = useState<PendingWorkApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [updatingKey, setUpdatingKey] = useState("");

  // Modal state for full task editing
  const [editRow, setEditRow] = useState<PendingWorkRow | null>(null);
  const [editStatus, setEditStatus] = useState<"pending" | "in_progress" | "completed" | "rejected">("pending");
  const [editStaff, setEditStaff] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const buildQueryString = useCallback(
    (extra?: Record<string, string>) => {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (taskType !== "all") sp.set("taskType", taskType);
      if (status !== "all_open") sp.set("status", status);
      else sp.set("status", "all_open");
      if (country !== "all") sp.set("country", country);
      if (clientType !== "all") sp.set("clientType", clientType);
      if (agentId !== "all") sp.set("agentId", agentId);
      if (assignedStaff !== "all") sp.set("assignedStaff", assignedStaff);
      if (expiryStatus !== "all") sp.set("expiryStatus", expiryStatus);
      sp.set("sortBy", sortBy);
      sp.set("sortDir", sortDir);
      sp.set("page", String(page));
      sp.set("limit", "25");
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          sp.set(k, v);
        }
      }
      return sp.toString();
    },
    [q, taskType, status, country, clientType, agentId, assignedStaff, expiryStatus, sortBy, sortDir, page],
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/pending-work?${buildQueryString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load pending work tasks.");
      const json = (await res.json()) as PendingWorkApiResponse;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load pending work data.");
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadData]);

  const validityMenuValue =
    expiryStatus !== "all" ? expiryStatus : taskType !== "all" ? `stage:${taskType}` : "all";

  function onValidityMenuChange(value: string) {
    setPage(1);
    const stage = STAGE_MENU_OPTIONS.find((option) => option.value === value);
    if (stage) {
      setTaskType(stage.taskType);
      setExpiryStatus("all");
      return;
    }
    if (value === "all" && expiryStatus === "all") {
      setTaskType("all");
      return;
    }
    setExpiryStatus(value);
  }

  function resetFilters() {
    setQ("");
    setTaskType("all");
    setStatus("all_open");
    setCountry("all");
    setClientType("all");
    setAgentId("all");
    setAssignedStaff("all");
    setExpiryStatus("all");
    setSortBy("updatedAt");
    setSortDir("desc");
    setPage(1);
  }

  async function quickUpdateStatus(row: PendingWorkRow, nextStatus: "pending" | "in_progress" | "completed" | "rejected") {
    const key = `${row.passengerId}:${row.taskType}`;
    setUpdatingKey(key);
    setError("");
    try {
      const res = await fetch(`/api/travel/passengers/${row.passengerId}/tasks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskType: row.taskType,
          status: nextStatus,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error === "forbidden" ? "You do not have permission to update tasks." : "Could not update task status.");
      }
      setNotice(`Updated ${row.taskLabel} for ${row.fullName} (${row.paxCode}) to ${nextStatus.replace("_", " ")}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update task.");
    } finally {
      setUpdatingKey("");
    }
  }

  function openEditModal(row: PendingWorkRow) {
    setEditRow(row);
    setEditStatus(row.status);
    setEditStaff(row.assignedStaffName || "");
    setEditDueDate(row.dueDate ? new Date(row.dueDate).toISOString().slice(0, 10) : "");
    setEditNotes(row.notes || "");
  }

  async function submitEditModal(e: FormEvent) {
    e.preventDefault();
    if (!editRow) return;
    setSavingEdit(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/passengers/${editRow.passengerId}/tasks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskType: editRow.taskType,
          status: editStatus,
          assignedStaffName: editStaff,
          dueDate: editDueDate || null,
          notes: editNotes,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error === "forbidden" ? "You do not have permission to update tasks." : "Could not save task changes.");
      }
      setNotice(`Saved changes to ${editRow.taskLabel} for ${editRow.fullName} (${editRow.paxCode}).`);
      setEditRow(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save task update.");
    } finally {
      setSavingEdit(false);
    }
  }

  const summary = data?.summary;
  const rows = data?.rows || [];
  const meta = data?.meta;
  const canEdit = Boolean(data?.canEditTasks);

  return (
    <div className="gp-desk space-y-4">
      <TravelPrintLetterhead
        title="Pending Work Operational Report"
        subtitle={`Open Tasks: ${summary?.totalOpenTasks ?? 0} · Affected Passengers: ${summary?.affectedPassengers ?? 0}`}
      />

      <PageHeader
        kicker="SHUKRAN AIR INTERNATIONAL · OPERATIONS"
        title="Pending Work Tracker"
        subtitle="Track all open passenger processing stages across Medical, TTC, Finger, BMET Clearance, and Air Ticket with live status updates."
        stats={[
          { value: summary?.totalOpenTasks ?? 0, label: "open tasks" },
          { value: summary?.affectedPassengers ?? 0, label: "affected pax" },
          { value: summary?.overdueCount ?? 0, label: "overdue" },
        ]}
        actions={
          <>
            <a
              href={`/api/travel/pending-work?${buildQueryString({ export: "csv" })}`}
              className="gp-btn"
            >
              <Download className="h-4 w-4" />
              Export CSV
            </a>
            <button type="button" className="gp-btn" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              Print / PDF
            </button>
          </>
        }
      />

      {error ? <AlertBanner tone="error" message={error} onClose={() => setError("")} /> : null}
      {notice ? <AlertBanner tone="success" message={notice} onClose={() => setNotice("")} /> : null}

      {/* Top Operational Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setStatus("all_open");
            setPage(1);
          }}
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-left transition hover:border-amber-400 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Open Pending Work</span>
            <ClipboardList className="h-4 w-4 text-amber-700" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold text-[#0B0F19]">{summary?.totalOpenTasks ?? 0}</p>
          <p className="mt-0.5 text-xs text-amber-800/90">
            {summary?.pendingCount ?? 0} pending · {summary?.inProgressCount ?? 0} in progress
          </p>
        </button>

        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-800">Affected Passengers</span>
            <Users className="h-4 w-4 text-sky-700" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold text-[#0B0F19]">{summary?.affectedPassengers ?? 0}</p>
          <p className="mt-0.5 text-xs text-sky-800/90">Distinct passengers with active open work</p>
        </div>

        <button
          type="button"
          onClick={() => {
            setStatus("overdue");
            setPage(1);
          }}
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-left transition hover:border-rose-400 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">Overdue Tasks</span>
            <AlertTriangle className="h-4 w-4 text-rose-700" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold text-[#0B0F19]">{summary?.overdueCount ?? 0}</p>
          <p className="mt-0.5 text-xs text-rose-800/90">Tasks past configured due date</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatus("completed");
            setPage(1);
          }}
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-left transition hover:border-emerald-400 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Completed / Rejected</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold text-[#0B0F19]">{summary?.completedCount ?? 0}</p>
          <p className="mt-0.5 text-xs text-emerald-800/90">{summary?.rejectedCount ?? 0} rejected</p>
        </button>
      </div>

      {/* Stage Chips (Open Tasks Breakdown by Type) */}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <button
          type="button"
          onClick={() => {
            setTaskType("all");
            setPage(1);
          }}
          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
            taskType === "all"
              ? "border-[#0EA5E9] bg-[#0EA5E9] text-white"
              : "border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0EA5E9]"
          }`}
        >
          All Stages ({summary?.totalOpenTasks ?? 0})
        </button>
        {TASK_CARDS.map((card) => {
          const cnt = summary?.byTaskType?.[card.key] ?? 0;
          const active = taskType === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setTaskType(active ? "all" : card.key);
                setPage(1);
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                active
                  ? "border-[#0EA5E9] bg-[#0EA5E9] text-white"
                  : "border-[#E2E8F0] bg-white text-[#334155] hover:border-[#0EA5E9]"
              }`}
            >
              {card.label} ({cnt})
            </button>
          );
        })}
      </div>

      {/* Multi-Filter Toolbar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-xs space-y-3 print:hidden">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              className="gp-input pl-9"
              placeholder="Search name, passport, PAX code, staff..."
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </label>

          <select
            className="gp-input"
            value={status}
            aria-label="Filter by task status"
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="all_open">All Open (Pending + In Progress)</option>
            <option value="pending">Pending Only</option>
            <option value="in_progress">In Progress Only</option>
            <option value="overdue">Overdue Only</option>
            <option value="rejected">Rejected</option>
            <option value="completed">Completed</option>
            <option value="all">All Statuses</option>
          </select>

          <select
            className="gp-input"
            value={country}
            aria-label="Filter by destination country"
            onChange={(e) => {
              setCountry(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Destination Countries</option>
            {(data?.filterOptions.countries || []).map((c) => (
              <option key={c.countryKey} value={c.countryKey}>
                {c.countryName}
              </option>
            ))}
          </select>

          <select
            className="gp-input"
            value={validityMenuValue}
            aria-label="Filter by passport validity or processing stage"
            onChange={(e) => onValidityMenuChange(e.target.value)}
          >
            <option value="all">All Passport Validity</option>
            <option value="valid">Valid (&gt;6m)</option>
            <option value="expiring_soon">Expiring Soon (&lt;6m)</option>
            <option value="expired">Expired</option>
            {STAGE_MENU_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <select
            className="gp-input"
            value={clientType}
            aria-label="Filter by client source"
            onChange={(e) => {
              setClientType(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Client Types</option>
            <option value="direct">Direct Client</option>
            <option value="agent">B2B Agent</option>
            <option value="walk_in">Walk-In</option>
          </select>

          <select
            className="gp-input"
            value={agentId}
            aria-label="Filter by agent"
            onChange={(e) => {
              setAgentId(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Agents</option>
            {(data?.filterOptions.agents || []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.code})
              </option>
            ))}
          </select>

          <select
            className="gp-input"
            value={assignedStaff}
            aria-label="Filter by assigned staff"
            onChange={(e) => {
              setAssignedStaff(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Assigned Staff</option>
            <option value="__unassigned__">Unassigned Only</option>
            {(data?.filterOptions.staff || []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1.5">
            <select
              className="gp-input"
              value={sortBy}
              aria-label="Sort field"
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="updatedAt">Sort: Last Updated</option>
              <option value="dueDate">Sort: Due Date</option>
              <option value="passengerName">Sort: Passenger Name</option>
              <option value="taskType">Sort: Task Stage</option>
              <option value="passportExpiryDate">Sort: Passport Expiry</option>
            </select>
            <button
              type="button"
              className="gp-btn shrink-0 px-2.5"
              onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              title="Toggle sort direction"
            >
              {sortDir === "asc" ? "ASC" : "DESC"}
            </button>
          </div>

          <button type="button" className="gp-btn gp-btn-ghost" onClick={resetFilters}>
            <RotateCcw className="h-4 w-4" />
            Clear Filters
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2 text-xs text-slate-600">
          <span>
            Showing <b>{rows.length}</b> of <b>{data?.filteredSummary.matchedTasks ?? 0}</b> matching tasks (
            <b>{data?.filteredSummary.matchedPassengers ?? 0}</b> distinct passengers)
          </span>
          {(data?.filteredSummary.matchedOverdue ?? 0) > 0 ? (
            <span className="font-semibold text-rose-700">
              {data?.filteredSummary.matchedOverdue} overdue in current filter
            </span>
          ) : null}
        </div>
      </div>

      {/* Table / Empty State */}
      {loading && !data ? (
        <TableSkeleton rows={6} />
      ) : rows.length === 0 ? (
        <div className="space-y-3">
          <EmptyState
            title="No matching pending work tasks"
            message="Try broadening your status, task stage, country, or search filters."
          />
          <div className="flex justify-center">
            <button type="button" className="gp-btn gp-btn-primary" onClick={resetFilters}>
              Reset All Filters
            </button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-3.5 py-3">Passenger / PAX</th>
                  <th className="px-3.5 py-3">Passport &amp; Expiry</th>
                  <th className="px-3.5 py-3">Destination</th>
                  <th className="px-3.5 py-3">Stage</th>
                  <th className="px-3.5 py-3">Status</th>
                  <th className="px-3.5 py-3">Staff &amp; Due Date</th>
                  <th className="px-3.5 py-3">Client / Agent</th>
                  <th className="px-3.5 py-3 text-right print:hidden">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {rows.map((row) => {
                  const isBusy = updatingKey === `${row.passengerId}:${row.taskType}`;
                  return (
                    <tr key={row.taskId} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="px-3.5 py-3 align-top">
                        <Link
                          href={`/travel/passengers/${row.passengerId}`}
                          className="font-bold text-[#0F172A] hover:text-[#0284C7]"
                        >
                          {row.fullName}
                        </Link>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {row.paxCode} · {row.mobile}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div className="font-mono text-xs font-bold text-[#0F172A]">{row.passportNumber}</div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <span className="text-xs text-slate-500">{fmtDate(row.passportExpiryDate)}</span>
                          <TravelStatusBadge status={row.expiryState} />
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs font-semibold text-sky-900">
                          {row.destinationCountry}
                        </span>
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <span className="inline-flex items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-bold text-[#0F172A]">
                          {row.taskLabel}
                        </span>
                        {row.taskType === "medical" && row.medicalCenterName ? (
                          <p className="mt-1 max-w-[190px] truncate text-[11px] font-semibold text-[#0284C7]" title={row.medicalCenterName}>
                            {row.medicalCenterName}
                          </p>
                        ) : null}
                        {row.taskType === "medical" && row.medicalVendorName ? (
                          <p className="max-w-[190px] truncate text-[11px] text-slate-500" title={row.medicalVendorName}>
                            {row.medicalVendorName}
                          </p>
                        ) : null}
                        {row.taskType === "medical" && row.medicalExpiryDate ? (
                          <p
                            className={`mt-1 text-[11px] font-bold ${
                              medicalExpiryTone(row.medicalExpiryDate).tone === "expired"
                                ? "text-rose-700"
                                : medicalExpiryTone(row.medicalExpiryDate).tone === "soon"
                                  ? "text-amber-700"
                                  : "text-emerald-700"
                            }`}
                          >
                            Medical exp {fmtDate(row.medicalExpiryDate)} ·{" "}
                            {medicalExpiryTone(row.medicalExpiryDate).label}
                          </p>
                        ) : null}
                        {row.notes ? (
                          <p className="mt-1 max-w-[180px] truncate text-[11px] text-slate-500" title={row.notes}>
                            {row.notes}
                          </p>
                        ) : null}
                      </td>

                      <td className="px-3.5 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <TravelStatusBadge status={row.status} />
                          {row.isOverdue ? (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700">
                              Overdue
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top text-xs">
                        <div className="font-semibold text-[#0F172A]">
                          {row.assignedStaffName || <span className="text-slate-400">Unassigned</span>}
                        </div>
                        <div className="mt-0.5 text-slate-500">
                          {row.dueDate ? `Due ${fmtDate(row.dueDate)}` : `Updated ${fmtDate(row.updatedAt)}`}
                        </div>
                      </td>

                      <td className="px-3.5 py-3 align-top text-xs font-medium text-slate-700">
                        {row.agentName}
                      </td>

                      <td className="px-3.5 py-3 align-top text-right print:hidden">
                        <div className="flex items-center justify-end gap-1.5">
                          {canEdit ? (
                            <>
                              <select
                                className="rounded-lg border border-[#CBD5E1] bg-white px-2 py-1 text-xs font-semibold text-[#0F172A] cursor-pointer"
                                value={row.status}
                                disabled={isBusy}
                                aria-label={`Update ${row.taskLabel} status for ${row.fullName}`}
                                onChange={(e) =>
                                  void quickUpdateStatus(
                                    row,
                                    e.target.value as "pending" | "in_progress" | "completed" | "rejected",
                                  )
                                }
                              >
                                <option value="pending">Pending</option>
                                <option value="in_progress">In Progress</option>
                                <option value="completed">Completed</option>
                                <option value="rejected">Rejected</option>
                              </select>
                              <button
                                type="button"
                                className="gp-icon-btn"
                                title="Edit staff, due date, and notes"
                                onClick={() => openEditModal(row)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : null}
                          <Link
                            href={`/travel/passengers/${row.passengerId}`}
                            className="gp-icon-btn"
                            title="Open passenger profile"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {meta && meta.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs print:hidden">
              <span className="text-slate-600">
                Page <b>{meta.page}</b> of <b>{meta.totalPages}</b> ({meta.total} total)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="gp-btn px-3 py-1 text-xs"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="gp-btn px-3 py-1 text-xs"
                  disabled={meta.page >= meta.totalPages}
                  onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Edit Task Details Modal */}
      <Modal
        open={Boolean(editRow)}
        onClose={() => setEditRow(null)}
        title={editRow ? `Update ${editRow.taskLabel} · ${editRow.fullName}` : "Update Task"}
      >
        <form onSubmit={submitEditModal} className="space-y-3">
          <Field label="Processing Status">
            <select
              className="gp-input"
              value={editStatus}
              onChange={(e) =>
                setEditStatus(e.target.value as "pending" | "in_progress" | "completed" | "rejected")
              }
            >
              <option value="pending">Pending</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="rejected">Rejected</option>
            </select>
          </Field>

          <Field label="Assigned Staff">
            <input
              type="text"
              className="gp-input"
              placeholder="Staff name handling this task..."
              value={editStaff}
              onChange={(e) => setEditStaff(e.target.value)}
            />
          </Field>

          <Field label="Target Due Date (Optional)">
            <input
              type="date"
              className="gp-input"
              value={editDueDate}
              onChange={(e) => setEditDueDate(e.target.value)}
            />
          </Field>

          <Field label="Processing Notes">
            <textarea
              className="gp-input min-h-[84px]"
              placeholder="Enter status update remarks or requirements..."
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="gp-btn gp-btn-ghost" onClick={() => setEditRow(null)}>
              Cancel
            </button>
            <button type="submit" className="gp-btn gp-btn-primary" disabled={savingEdit}>
              {savingEdit ? "Saving..." : "Save Update"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function PendingWorkPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <PendingWorkInner />
    </Suspense>
  );
}
