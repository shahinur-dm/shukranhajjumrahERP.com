"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Eye, Loader2, Save, Smartphone, Monitor } from "lucide-react";
import { Field, Modal } from "@/components/ui";
import { DynamicPurposeFields } from "@/components/travel/DynamicPurposeFields";
import { PurposeFieldsBuilder } from "@/components/travel/purposes/PurposeFieldsBuilder";
import { PurposeIcon } from "@/components/travel/purposes/purpose-icons";
import {
  PURPOSE_COLOR_PALETTE,
  PURPOSE_DEFAULT_CATEGORIES,
  PURPOSE_ICON_LABELS,
  PURPOSE_ICON_KEYS,
  applyPurposeFieldDefaults,
  defaultPurposeColor,
  defaultPurposeIcon,
  normalizePurposeCode,
  validatePurposeDetails,
  type PurposeFieldDef,
  type PurposeIconKey,
} from "@/lib/travel/purpose-schema";
import type { PurposeRow } from "@/components/travel/purposes/purpose-types";

type FormState = {
  name: string;
  nameBn: string;
  code: string;
  category: string;
  description: string;
  icon: string;
  color: string;
  isActive: boolean;
  formFields: PurposeFieldDef[];
};

const STEPS = [
  { id: 1, label: "Service Information" },
  { id: 2, label: "Configure Fields" },
  { id: 3, label: "Preview & Save" },
] as const;

export default function PurposeFormModal({
  mode,
  initial,
  initialStep = 1,
  categories,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  initial?: PurposeRow | null;
  initialStep?: 1 | 2 | 3;
  categories: string[];
  onClose: () => void;
  onSaved: (message: string, saved?: PurposeRow) => void | Promise<void>;
}) {
  const initialForm: FormState = useMemo(() => {
    if (mode === "edit" && initial) {
      return {
        name: initial.name,
        nameBn: initial.nameBn || "",
        code: initial.code,
        category: initial.category || "other",
        description: initial.description || "",
        icon: initial.icon || "",
        color: initial.color || "",
        isActive: initial.isActive,
        formFields: (initial.formFields || []).map((f) => ({ ...f, options: [...(f.options || [])] })),
      };
    }
    return {
      name: "",
      nameBn: "",
      code: "",
      category: "other",
      description: "",
      icon: "",
      color: "",
      isActive: true,
      formFields: [{ key: "serviceNote", label: "Service Note", type: "text", required: false, options: [], placeholder: "", helpText: "", defaultValue: "", archived: false, condition: null }],
    };
  }, [mode, initial]);
  const [form, setForm] = useState<FormState>(initialForm);
  const [step, setStep] = useState<number>(initialStep);
  const [codeTouched, setCodeTouched] = useState(mode === "edit");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [previewValues, setPreviewValues] = useState<Record<string, string>>(() => applyPurposeFieldDefaults(initialForm.formFields));
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [previewErrors, setPreviewErrors] = useState<{ key: string; message: string }[]>([]);
  const persistedKeys = useMemo(
    () => (initial?.formFields || []).map((f) => f.key),
    [initial],
  );
  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  const activeFieldCount = form.formFields.filter((f) => !f.archived).length;
  const categoryOptions = useMemo(
    () => [...new Set([...PURPOSE_DEFAULT_CATEGORIES, ...categories, form.category].map((c) => String(c || "").trim().toLowerCase()).filter(Boolean))].sort(),
    [categories, form.category],
  );

  function requestClose() {
    if (dirty && !window.confirm("Discard unsaved service changes?")) return;
    onClose();
  }

  function next() {
    setError("");
    if (step === 1) {
      if (!form.name.trim()) {
        setError("Service name is required.");
        return;
      }
      const code = normalizePurposeCode(form.code || form.name);
      if (!code) {
        setError("A valid service code is required.");
        return;
      }
      setForm((prev) => ({ ...prev, code }));
    }
    setStep((s) => Math.min(3, s + 1));
  }

  function runPreviewValidation() {
    const errors = validatePurposeDetails(form.formFields, previewValues, normalizePurposeCode(form.code));
    setPreviewErrors(errors);
    if (!errors.length) setError("");
  }

  async function save() {
    setError("");
    if (!form.name.trim()) {
      setError("Service name is required.");
      setStep(1);
      return;
    }
    setSaving(true);
    try {
      const isEdit = mode === "edit" && initial;
      const payload = {
        name: form.name,
        nameBn: form.nameBn,
        ...(isEdit ? {} : { code: normalizePurposeCode(form.code || form.name) }),
        category: form.category,
        description: form.description,
        icon: form.icon,
        color: form.color,
        isActive: form.isActive,
        formFields: form.formFields,
      };
      const res = await fetch(isEdit ? `/api/travel/purposes/${initial!._id}` : "/api/travel/purposes", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      await onSaved(isEdit ? "Service configuration saved." : "Service created and available for Smart Invoices.", json.data as PurposeRow);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const iconKey = (form.icon || defaultPurposeIcon(form.code, form.category)) as PurposeIconKey;
  const color = form.color || defaultPurposeColor(form.code, form.category);

  return (
    <Modal open title={mode === "edit" ? `Edit Service — ${initial?.name || ""}` : "New Service / Purpose"} onClose={requestClose} wide scrollBody>
      <div className="space-y-4">
        {/* Stepper */}
        <ol className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-2">
          {STEPS.map((s, idx) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <li key={s.id} className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={s.id > step}
                  onClick={() => {
                    if (s.id < step) setStep(s.id);
                  }}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    active ? "bg-gradient-to-r from-[#0B1120] to-[#12325B] text-white shadow-sm" : done ? "bg-emerald-50 text-emerald-700" : "text-[#64748B] hover:bg-white"
                  }`}
                >
                  <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[0.62rem] ${active ? "bg-white/15 text-white" : done ? "bg-emerald-600 text-white" : "bg-[#E2E8F0] text-[#475569]"}`}>
                    {done ? <Check className="h-3 w-3" /> : s.id}
                  </span>
                  {s.label}
                </button>
                {idx < STEPS.length - 1 ? <ArrowRight className="h-3.5 w-3.5 text-[#94A3B8]" /> : null}
              </li>
            );
          })}
        </ol>

        {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div> : null}

        {step === 1 ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Service / Purpose Name *">
                <input
                  className="gp-input"
                  required
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    setForm((prev) => ({ ...prev, name, code: mode === "create" && !codeTouched ? normalizePurposeCode(name) : prev.code }));
                  }}
                  placeholder="e.g. Hotel Booking"
                />
              </Field>
              <Field label="Service Code (stable identifier) *">
                <input
                  className="gp-input font-mono"
                  required
                  readOnly={mode === "edit"}
                  disabled={mode === "edit"}
                  value={form.code}
                  onChange={(e) => {
                    setCodeTouched(true);
                    setForm((prev) => ({ ...prev, code: normalizePurposeCode(e.target.value) }));
                  }}
                  placeholder="hotel_booking"
                />
                <p className="mt-1 text-[0.68rem] text-[#64748B]">
                  {mode === "edit"
                    ? "Service codes are permanent and cannot be changed after creation."
                    : "Suggested from the name and normalized automatically. Must be unique."}
                </p>
              </Field>
              <Field label="Category">
                <input
                  className="gp-input"
                  list="purpose-category-options"
                  value={form.category}
                  onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                  placeholder="travel"
                />
                <datalist id="purpose-category-options">
                  {categoryOptions.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <p className="mt-1 text-[0.68rem] text-[#64748B]">Choose an existing category or type a new custom category. This is a display category — Master Due List classification is not changed.</p>
              </Field>
              <Field label="Bengali Name (optional)">
                <input className="gp-input" value={form.nameBn} onChange={(e) => setForm((prev) => ({ ...prev, nameBn: e.target.value }))} />
              </Field>
              <Field label="Description" className="sm:col-span-2">
                <input className="gp-input" value={form.description} onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))} placeholder="What does this service cover?" />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Service Icon</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    title="Auto (derive from category)"
                    onClick={() => setForm((prev) => ({ ...prev, icon: "" }))}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg border text-xs font-bold ${form.icon === "" ? "border-[#0EA5E9] bg-[#F0F9FF] text-[#0369A1]" : "border-[#E2E8F0] text-[#64748B]"}`}
                  >
                    AUTO
                  </button>
                  {PURPOSE_ICON_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      title={PURPOSE_ICON_LABELS[key]}
                      aria-label={PURPOSE_ICON_LABELS[key]}
                      onClick={() => setForm((prev) => ({ ...prev, icon: key }))}
                      className={`flex h-9 w-9 items-center justify-center rounded-lg border ${form.icon === key ? "border-[#0EA5E9] bg-[#F0F9FF] text-[#0369A1]" : "border-[#E2E8F0] text-[#475569]"}`}
                    >
                      <PurposeIcon icon={key} className="h-4 w-4" />
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[0.68rem] text-[#64748B]">Selected: {PURPOSE_ICON_LABELS[iconKey] || iconKey}</p>
              </div>
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Visual Colour</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, color: "" }))}
                    className={`rounded-lg border px-2.5 py-1.5 text-[0.68rem] font-bold ${form.color === "" ? "border-[#0EA5E9] bg-[#F0F9FF] text-[#0369A1]" : "border-[#E2E8F0] text-[#64748B]"}`}
                  >
                    Auto
                  </button>
                  {PURPOSE_COLOR_PALETTE.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.name}
                      aria-label={c.name}
                      onClick={() => setForm((prev) => ({ ...prev, color: c.hex }))}
                      className={`h-8 w-8 rounded-lg border-2 ${form.color === c.hex ? "border-[#0B1120] ring-2 ring-[#0EA5E9]/30" : "border-white shadow-sm"}`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-[0.68rem] text-[#64748B]">
                  Preview: <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: color }} /> {color}
                </p>
                <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm font-semibold text-[#334155]">
                  <input type="checkbox" className="h-4 w-4 accent-[#0EA5E9]" checked={form.isActive} onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))} />
                  Service is active (available for new invoices)
                </label>
              </div>
            </div>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-3">
            <PurposeFieldsBuilder
              fields={form.formFields}
              onChange={(nextFields) => setForm((prev) => ({ ...prev, formFields: nextFields }))}
              usageCount={initial?.usageCount || 0}
              persistedKeys={persistedKeys}
            />
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Quick Live Preview</p>
                <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                  <button type="button" onClick={() => setPreviewDevice("desktop")} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.65rem] font-bold ${previewDevice === "desktop" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"}`}>
                    <Monitor className="h-3 w-3" /> Desktop
                  </button>
                  <button type="button" onClick={() => setPreviewDevice("mobile")} className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[0.65rem] font-bold ${previewDevice === "mobile" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"}`}>
                    <Smartphone className="h-3 w-3" /> Mobile
                  </button>
                </div>
              </div>
              <p className="mt-1 text-[0.68rem] text-[#64748B]">Updates live as you configure fields. Preview only — no invoice is created.</p>
              <div className={`mt-2 ${previewDevice === "mobile" ? "mx-auto max-w-[380px]" : ""}`}>
                <DynamicPurposeFields
                  fields={form.formFields.filter((f) => !f.archived)}
                  values={previewValues}
                  onChange={(key, value) => setPreviewValues((prev) => ({ ...prev, [key]: value }))}
                  purposeCode={normalizePurposeCode(form.code)}
                  idPrefix="builder-quick-preview"
                  disabled
                />
                {activeFieldCount === 0 ? <p className="text-xs text-[#64748B]">No active fields to preview.</p> : null}
              </div>
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="space-y-3">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Service Summary</p>
                  <h3 className="mt-1 flex items-center gap-2 text-base font-bold text-[#0F172A]">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#BAE6FD]" style={{ backgroundColor: `${color}18`, color }}>
                      <PurposeIcon icon={iconKey} className="h-4 w-4" />
                    </span>
                    {form.name || "Untitled service"}
                    {mode === "edit" && initial?.isSystem ? <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[0.6rem] font-bold text-[#0369A1]">DEFAULT</span> : null}
                  </h3>
                  <p className="mt-1 text-xs text-[#64748B]">
                    <span className="font-mono">{normalizePurposeCode(form.code) || "code"}</span> · category {form.category} · {activeFieldCount} active field{activeFieldCount === 1 ? "" : "s"}
                    {form.formFields.some((f) => f.archived) ? ` · ${form.formFields.filter((f) => f.archived).length} archived` : ""} · {form.isActive ? "Active" : "Inactive"}
                  </p>
                  {form.description ? <p className="mt-1 text-xs text-[#475569]">{form.description}</p> : null}
                </div>
                <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1">
                  <button type="button" onClick={() => setPreviewDevice("desktop")} className={`rounded-md px-2 py-1 text-[0.65rem] font-bold ${previewDevice === "desktop" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"}`}>Desktop</button>
                  <button type="button" onClick={() => setPreviewDevice("mobile")} className={`rounded-md px-2 py-1 text-[0.65rem] font-bold ${previewDevice === "mobile" ? "bg-white text-[#0F172A] shadow-sm" : "text-[#64748B]"}`}>Mobile</button>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#64748B]"><Eye className="h-3.5 w-3.5 text-[#0284C7]" /> Live Invoice Form Preview</p>
                  <p className="text-[0.68rem] text-[#64748B]">Same renderer and conditional rules as the Smart Invoice form. Preview only; nothing is saved here.</p>
                </div>
                <button type="button" onClick={runPreviewValidation} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[0.68rem] font-semibold text-[#334155]">
                  Validate preview values
                </button>
              </div>
              <div className={`mt-2 ${previewDevice === "mobile" ? "mx-auto max-w-[400px]" : ""}`}>
                {form.formFields.filter((f) => !f.archived).length ? (
                  <DynamicPurposeFields
                    fields={form.formFields}
                    values={previewValues}
                    onChange={(key, value) => setPreviewValues((prev) => ({ ...prev, [key]: value }))}
                    purposeCode={normalizePurposeCode(form.code)}
                    idPrefix="builder-final-preview"
                  />
                ) : (
                  <p className="text-xs text-[#64748B]">This service has no active dynamic fields.</p>
                )}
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
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
          <button type="button" onClick={requestClose} className="rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155]">
            Cancel
          </button>
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <button type="button" onClick={() => setStep((s) => Math.max(1, s - 1))} className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155]">
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
            ) : null}
            {step < 3 ? (
              <button type="button" onClick={next} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-4 py-2 text-xs font-semibold text-white">
                Next <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button type="button" disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save Service
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
