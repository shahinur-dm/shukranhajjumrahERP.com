"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { History, Loader2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { PURPOSE_ACTION_LABELS, type PurposeActivityRow, type PurposeRow } from "@/components/travel/purposes/purpose-types";

function fmt(value: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function actionTone(action: string) {
  if (action === "create" || action === "activate") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (action === "deactivate" || action === "delete") return "border-rose-200 bg-rose-50 text-rose-700";
  if (action === "fields_updated" || action === "update") return "border-sky-200 bg-sky-50 text-sky-700";
  if (action === "age_policy_update") return "border-violet-200 bg-violet-50 text-violet-700";
  if (action.startsWith("device_")) return "border-amber-200 bg-amber-50 text-amber-800";
  if (action === "duplicate") return "border-teal-200 bg-teal-50 text-teal-700";
  return "border-slate-200 bg-slate-50 text-slate-700";
}

function summarizeMeta(meta: Record<string, unknown>) {
  const keys = Object.keys(meta || {});
  if (!keys.length) return "";
  const parts: string[] = [];
  for (const [key, value] of Object.entries(meta)) {
    if (/secret|password|commkey|apikey|token/i.test(key)) continue;
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length) parts.push(`${key}: ${value.slice(0, 8).join(", ")}${value.length > 8 ? "…" : ""}`);
    } else if (typeof value === "object") {
      const inner = Object.entries(value as Record<string, unknown>)
        .filter(([k, v]) => !/secret|password|commkey|apikey|token/i.test(k) && v !== undefined && v !== null && v !== "")
        .map(([k, v]) => `${k}=${String(v)}`);
      if (inner.length) parts.push(`${key}: ${inner.join(", ")}`);
    } else {
      parts.push(`${key}: ${String(value)}`);
    }
  }
  return parts.join(" · ");
}

export default function ActivityPanel({
  purposes,
  initialEntityId,
  initialAction,
}: {
  purposes: PurposeRow[];
  initialEntityId?: string | null;
  initialAction?: string | null;
}) {
  const [entityId, setEntityId] = useState(initialEntityId || "");
  const [action, setAction] = useState(initialAction || "");
  const [rows, setRows] = useState<PurposeActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "150" });
      if (entityId) params.set("entityId", entityId);
      const res = await fetch(`/api/travel/purposes/activity?${params.toString()}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setRows((json.data || []) as PurposeActivityRow[]);
    } catch {
      setError("Could not load the module activity history.");
    } finally {
      setLoading(false);
    }
  }, [entityId]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const purposeById = useMemo(() => new Map(purposes.map((p) => [p._id, p])), [purposes]);
  const filtered = useMemo(
    () => (action ? rows.filter((r) => r.action === action) : rows),
    [rows, action],
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0F172A]"><History className="h-5 w-5 text-[#0284C7]" /> Module Activity History</h2>
            <p className="mt-1 text-xs text-[#64748B]">Real recorded events for services, dynamic fields, age policy and device configuration. Credentials and passwords are never written to this history.</p>
          </div>
          <button type="button" onClick={() => void load()} className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#334155]">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-xs font-bold text-[#334155]">
            Filter by service / setting
            <select value={entityId} onChange={(e) => setEntityId(e.target.value)} className="mt-1 block min-w-[230px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-medium text-[#0F172A]">
              <option value="">All services & settings</option>
              <option value="default">Age policy &amp; device settings</option>
              {purposes.map((p) => (
                <option key={p._id} value={p._id}>{p.name} ({p.code})</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-bold text-[#334155]">
            Event type
            <select value={action} onChange={(e) => setAction(e.target.value)} className="mt-1 block min-w-[190px] rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-medium text-[#0F172A]">
              <option value="">All events</option>
              {Object.entries(PURPOSE_ACTION_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <span className="ml-auto rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[0.68rem] font-semibold text-[#475569]">{filtered.length} event{filtered.length === 1 ? "" : "s"}</span>
        </div>
        {error ? <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div> : null}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-8 text-sm text-[#475569]"><Loader2 className="h-4 w-4 animate-spin" /> Loading activity…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10 text-center text-sm text-[#64748B]">
          No recorded activity for this filter yet. Events appear here only after a real save, activation, field update, age-policy update or device test.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[0.62rem] uppercase tracking-[0.1em] text-[#64748B]">
                  <th className="px-3 py-2 font-bold">When</th>
                  <th className="px-3 py-2 font-bold">Event</th>
                  <th className="px-3 py-2 font-bold">Affected</th>
                  <th className="px-3 py-2 font-bold">Summary</th>
                  <th className="px-3 py-2 font-bold">By</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const purpose = purposeById.get(row.entityId);
                  const affected = row.entityType === "WorkPurpose" ? (purpose ? `${purpose.name} (${purpose.code})` : "Service") : row.entityType === "TravelSettings" ? "Age / Device settings" : row.entityType;
                  const metaText = summarizeMeta(row.meta);
                  return (
                    <tr key={row.id} className="border-b border-[#F1F5F9] align-top">
                      <td className="whitespace-nowrap px-3 py-2.5 text-[0.68rem] text-[#64748B]">{fmt(row.createdAt)}</td>
                      <td className="px-3 py-2.5"><span className={`inline-flex rounded-full border px-2 py-0.5 text-[0.62rem] font-bold ${actionTone(row.action)}`}>{PURPOSE_ACTION_LABELS[row.action] || row.action}</span></td>
                      <td className="px-3 py-2.5 text-xs font-semibold text-[#334155]">{affected}</td>
                      <td className="max-w-[360px] px-3 py-2.5 text-xs text-[#475569]">
                        {row.summary}
                        {metaText ? <p className="mt-0.5 break-words text-[0.64rem] text-[#94A3B8]">{metaText}</p> : null}
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#64748B]">{row.actorName || "system"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="divide-y divide-[#F1F5F9] md:hidden">
            {filtered.map((row) => {
              const purpose = purposeById.get(row.entityId);
              return (
                <div key={row.id} className="p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[0.62rem] font-bold ${actionTone(row.action)}`}>{PURPOSE_ACTION_LABELS[row.action] || row.action}</span>
                    <span className="text-[0.62rem] text-[#64748B]">{fmt(row.createdAt)}</span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-[#0F172A]">{row.entityType === "WorkPurpose" ? (purpose ? `${purpose.name} (${purpose.code})` : "Service") : "Age / Device settings"}</p>
                  <p className="mt-1 text-xs text-[#475569]">{row.summary}</p>
                  <p className="mt-1 text-[0.66rem] text-[#94A3B8]">by {row.actorName || "system"}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <p className="flex items-center gap-1.5 text-[0.68rem] text-[#64748B]"><SlidersHorizontal className="h-3 w-3" /> This view reuses the existing TravelAuditLog collection; it does not fabricate history.</p>
    </div>
  );
}
