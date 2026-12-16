"use client";

import { useEffect, useMemo, useState } from "react";
import { Eye, Loader2, Save, Smartphone, Monitor, RotateCcw, ListTree } from "lucide-react";
import { DynamicPurposeFields } from "@/components/travel/DynamicPurposeFields";
import { PurposeFieldsBuilder } from "@/components/travel/purposes/PurposeFieldsBuilder";
import { PurposeIcon } from "@/components/travel/purposes/purpose-icons";
import {
  applyPurposeFieldDefaults,
  fieldsSignature,
  validatePurposeDetails,
  type PurposeFieldDef,
} from "@/lib/travel/purpose-schema";
import type { PurposeRow } from "@/components/travel/purposes/purpose-types";

export default function PurposeBuilderTab({
  rows,
  initialServiceId,
  onChanged,
}: {
  rows: PurposeRow[];
  initialServiceId?: string | null;
  onChanged: (message: string) => void | Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState<string>(() => initialServiceId || "");
  const [draft, setDraft] = useState<PurposeFieldDef[]>([]);
  const [savedFields, setSavedFields] = useState<PurposeFieldDef[]>([]);
  const [previewValues, setPreviewValues] = useState<Record<string, string>>({});
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewErrors, setPreviewErrors] = useState<{ key: string; message: string }[]>([]);
  const [query, setQuery] = useState("");

  const selected = useMemo(() => rows.find((r) => r._id === selectedId) || null, [rows, selectedId]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => !q || [r.name, r.code, r.category].some((v) => String(v || "").toLowerCase().includes(q)));
  }, [rows, query]);
  const dirty = useMemo(() => Boolean(selected) && fieldsSignature(draft) !== fieldsSignature(savedFields), [selected, draft, savedFields]);

  function loadService(row: PurposeRow) {
    if (dirty && !window.confirm("You have unsaved field changes. Discard them and load another service?")) return;
    setSelectedId(row._id);
    const fields = (row.formFields || []).map((f) => ({ ...f, options: [...(f.options || [])] }));
    setDraft(fields);
    setSavedFields(fields.map((f) => ({ ...f, options: [...(f.options || [])] })));
    setPreviewValues(applyPurposeFieldDefaults(fields));
    setPreviewErrors([]);
    setError("");
    setMessage("");
  }

  // Select the requested/initial service once rows are available.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!rows.length) return;
      if (initialServiceId && !selectedId) {
        const row = rows.find((r) => r._id === initialServiceId);
        if (row) loadService(row);
        return;
      }
      if (initialServiceId && selectedId === initialServiceId && !draft.length && rows.find((r) => r._id === initialServiceId)) {
        const row = rows.find((r) => r._id === initialServiceId);
        if (row) loadService(row);
        return;
      }
      if (!selectedId) {
        loadService(rows[0]);
      }
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, initialServiceId]);

  function resetDraft() {
    setDraft(savedFields.map((f) => ({ ...f, options: [...(f.options || [])] })));
    setPreviewValues(applyPurposeFieldDefaults(savedFields));
    setPreviewErrors([]);
    setError("");
    setMessage("");
  }

  async function saveFields() {
    if (!selected || !dirty) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`/api/travel/purposes/${selected._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formFields: draft }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      const fields = (json.data?.formFields || []).map((f: PurposeFieldDef) => ({ ...f, options: [...(f.options || [])] }));
      setDraft(fields);
      setSavedFields(fields.map((f: PurposeFieldDef) => ({ ...f, options: [...(f.options || [])] })));
      setMessage("Dynamic field configuration saved. New invoices immediately use the updated schema.");
      await onChanged("Dynamic field configuration saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  function runValidation() {
    if (!selected) return;
    const errors = validatePurposeDetails(draft, previewValues, selected.code);
    setPreviewErrors(errors);
    if (!errors.length) setMessage("Preview values pass the current field rules. No invoice was created.");
  }

  if (!rows.length) {
    return (
      <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white px-4 py-10 text-center text-sm text-[#64748B]">
        No services yet. Create a service from the Service Directory to configure its dynamic fields.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[220px] flex-1 text-xs font-bold text-[#334155]">
            Search services
            <input className="gp-input mt-1 text-sm" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, code or category" aria-label="Search services for form builder" />
          </label>
          <label className="min-w-[260px] flex-1 text-xs font-bold text-[#334155]">
            Configure fields for service
            <select
              className="gp-input mt-1 text-sm"
              value={selected?._id || ""}
              onChange={(e) => {
                const row = rows.find((r) => r._id === e.target.value);
                if (row) loadService(row);
              }}
              aria-label="Select service to configure fields"
            >
              <option value="">Select a service…</option>
              {filtered.map((r) => (
                <option key={r._id} value={r._id}>{r.name} ({r.code})</option>
              ))}
            </select>
          </label>
          {selected ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg border" style={{ backgroundColor: `${selected.color || "#0B1120"}18`, color: selected.color || "#0B1120" }}>
                <PurposeIcon icon={selected.icon} code={selected.code} category={selected.category} className="h-4 w-4" />
              </span>
              <div>
                <p className="font-bold text-[#0F172A]">{selected.name}</p>
                <p className="font-mono text-[0.62rem] text-[#64748B]">{selected.code} · schema v{selected.schemaVersion || 1} · {selected.usageCount} invoice use{selected.usageCount === 1 ? "" : "s"}</p>
              </div>
            </div>
          ) : null}
        </div>
        {message ? <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{message}</div> : null}
        {error ? <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div> : null}
      </div>

      {selected ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[#64748B]">
              <ListTree className="h-4 w-4 text-[#0284C7]" />
              <span>Field labels can be renamed safely. Keys, conditions and options are stored with the service.</span>
              {dirty ? <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-bold text-amber-800">Unsaved changes</span> : null}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" disabled={!dirty || saving} onClick={resetDraft} className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#334155] disabled:opacity-45">
                <RotateCcw className="h-3.5 w-3.5" /> Discard
              </button>
              <button type="button" disabled={!dirty || saving} onClick={() => void saveFields()} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save Fields
              </button>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[1.25fr_1fr]">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
              <PurposeFieldsBuilder
                fields={draft}
                onChange={setDraft}
                usageCount={selected.usageCount}
                persistedKeys={savedFields.map((f) => f.key)}
              />
            </div>
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-sm font-bold text-[#0F172A]"><Eye className="h-4 w-4 text-[#0284C7]" /> Invoice Form Preview</p>
                  <p className="text-[0.68rem] text-[#64748B]">Live preview using the shared Smart Invoice renderer. No invoice is created.</p>
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                  <button type="button" onClick={() => setPreviewDevice("desktop")} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.65rem] font-bold ${previewDevice === "desktop" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"}`}>
                    <Monitor className="h-3 w-3" /> Desktop
                  </button>
                  <button type="button" onClick={() => setPreviewDevice("mobile")} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.65rem] font-bold ${previewDevice === "mobile" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"}`}>
                    <Smartphone className="h-3 w-3" /> Mobile
                  </button>
                </div>
              </div>
              <div className={`mt-3 ${previewDevice === "mobile" ? "mx-auto max-w-[380px]" : ""}`}>
                {draft.filter((f) => !f.archived).length ? (
                  <DynamicPurposeFields
                    fields={draft}
                    values={previewValues}
                    onChange={(key, value) => setPreviewValues((prev) => ({ ...prev, [key]: value }))}
                    purposeCode={selected.code}
                    idPrefix="builder-tab-preview"
                  />
                ) : (
                  <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-5 text-center text-xs text-[#64748B]">No active fields configured.</p>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={runValidation} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[0.68rem] font-semibold text-[#334155]">
                  Validate preview values
                </button>
                <span className="text-[0.66rem] text-[#64748B]">Required indicators, options and conditional visibility follow the saved rules.</span>
              </div>
              {previewErrors.length ? (
                <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <p className="font-bold">Preview validation ({previewErrors.length})</p>
                  <ul className="mt-1 list-inside list-disc space-y-0.5">
                    {previewErrors.slice(0, 8).map((e) => (
                      <li key={`${e.key}-${e.message}`}>{e.message}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
