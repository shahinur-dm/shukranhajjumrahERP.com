"use client";

import { ArrowDown, ArrowUp, Copy, GitBranch, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  PURPOSE_CONDITION_ACTIONS,
  PURPOSE_CONDITION_ACTION_LABELS,
  PURPOSE_CONDITION_OPERATORS,
  PURPOSE_CONDITION_OPERATOR_LABELS,
  PURPOSE_FIELD_TYPES,
  PURPOSE_FIELD_TYPE_LABELS,
  PURPOSE_OPTION_FIELD_TYPES,
  type PurposeConditionAction,
  type PurposeConditionOperator,
  type PurposeFieldDef,
  type PurposeFieldType,
} from "@/lib/travel/purpose-schema";

function newFieldKey(existing: string[]): string {
  const used = new Set(existing);
  let key = "";
  do {
    key = `field_${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  } while (used.has(key) || !/^[a-zA-Z][a-zA-Z0-9_]{0,49}$/.test(key));
  return key;
}

/**
 * Visual dynamic field editor used by the New/Edit Service wizard and the
 * Dynamic Form Builder tab. Field keys are stable and never editable; labels,
 * options, conditions and order can be changed safely.
 */
export function PurposeFieldsBuilder({
  fields,
  onChange,
  usageCount = 0,
  disabled = false,
  persistedKeys,
}: {
  fields: PurposeFieldDef[];
  onChange: (next: PurposeFieldDef[]) => void;
  usageCount?: number;
  disabled?: boolean;
  /** Keys that already exist on the saved service; unsaved new fields can be removed outright. */
  persistedKeys?: string[];
}) {
  const active = fields.filter((f) => !f.archived);
  const archived = fields.filter((f) => f.archived);

  const replace = (next: PurposeFieldDef[]) => onChange(next);

  function updateField(idx: number, patch: Partial<PurposeFieldDef>) {
    const key = active[idx]?.key;
    if (!key) return;
    replace(fields.map((f) => (f.key === key && !f.archived ? { ...f, ...patch } : f)));
  }

  function addField() {
    const key = newFieldKey(fields.map((f) => f.key));
    replace([
      ...fields,
      { key, label: "New Field", type: "text", required: false, options: [], placeholder: "", helpText: "", defaultValue: "", archived: false, condition: null },
    ]);
  }

  function duplicateField(f: PurposeFieldDef) {
    const key = newFieldKey(fields.map((x) => x.key));
    replace([...fields, { ...f, key, label: `${f.label} copy`, archived: false, condition: null }]);
  }

  function removeField(f: PurposeFieldDef) {
    const persisted = persistedKeys ? persistedKeys.includes(f.key) : true;
    const base = persisted
      ? // Preserve the definition as archived (server also archives missing keys).
        fields.map((x) => (x.key === f.key ? { ...x, archived: true } : x))
      : fields.filter((x) => x.key !== f.key);
    // A removed field can no longer be a condition source for active fields.
    replace(base.map((x) => (x.key !== f.key && x.condition?.field === f.key ? { ...x, condition: null } : x)));
  }

  function restoreArchived(f: PurposeFieldDef) {
    replace(fields.map((x) => (x.key === f.key ? { ...x, archived: false } : x)));
  }

  function move(idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= active.length) return;
    const order = [...active];
    const [item] = order.splice(idx, 1);
    order.splice(target, 0, item);
    // Keep archived fields after the active ordering.
    replace([...order, ...archived]);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-[#0F172A]">Configured Fields ({active.length})</p>
          <p className="text-xs text-[#64748B]">
            Field keys are stable identifiers. Removed fields are archived — historical invoice values are never deleted.
          </p>
        </div>
        <button
          type="button"
          disabled={disabled}
          onClick={addField}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-3.5 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" /> Add Field
        </button>
      </div>

      {usageCount > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          This service is used in {usageCount} invoice{usageCount === 1 ? "" : "s"}. Removing a field archives it; stored values on historical invoices remain intact.
        </div>
      ) : null}

      {active.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-6 text-center text-sm text-[#64748B]">
          No dynamic fields configured. Add fields to collect service-specific information on new invoices.
        </div>
      ) : null}

      <div className="space-y-3">
        {active.map((f, idx) => {
          const supportsOptions = PURPOSE_OPTION_FIELD_TYPES.includes(f.type);
          const sourceFields = active.filter((x) => x.key !== f.key);
          const cond = f.condition;
          return (
            <div key={f.key} className="rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="rounded-md border border-[#E2E8F0] bg-[#0B1120] px-2 py-1 font-mono text-[0.62rem] font-semibold text-[#7DD3FC]">
                    {f.key}
                  </span>
                  <span className="truncate text-sm font-bold text-[#0F172A]">{f.label}</span>
                  <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2 py-0.5 text-[0.6rem] font-bold text-[#0369A1]">
                    {PURPOSE_FIELD_TYPE_LABELS[f.type] || f.type}
                  </span>
                  {f.required ? <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[0.6rem] font-bold text-rose-700">Required</span> : null}
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" title="Move up" disabled={disabled || idx === 0} onClick={() => move(idx, -1)} className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#475569] disabled:opacity-35">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" title="Move down" disabled={disabled || idx === active.length - 1} onClick={() => move(idx, 1)} className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#475569] disabled:opacity-35">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" title="Duplicate field" disabled={disabled} onClick={() => duplicateField(f)} className="rounded-lg border border-[#E2E8F0] p-1.5 text-[#475569]">
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" title="Archive field" disabled={disabled} onClick={() => removeField(f)} className="rounded-lg border border-rose-200 p-1.5 text-rose-600">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-[0.68rem] font-bold text-[#475569]">
                  Label
                  <input className="gp-input mt-1 text-sm" disabled={disabled} value={f.label} onChange={(e) => updateField(idx, { label: e.target.value })} />
                </label>
                <label className="text-[0.68rem] font-bold text-[#475569]">
                  Field type
                  <select
                    className="gp-input mt-1 text-sm"
                    disabled={disabled}
                    value={f.type}
                    onChange={(e) => {
                      const type = e.target.value as PurposeFieldType;
                      updateField(idx, {
                        type,
                        options: PURPOSE_OPTION_FIELD_TYPES.includes(type) ? f.options || [] : [],
                        condition: null,
                      });
                    }}
                  >
                    {PURPOSE_FIELD_TYPES.map((t) => (
                      <option key={t} value={t}>{PURPOSE_FIELD_TYPE_LABELS[t]}</option>
                    ))}
                  </select>
                </label>
                <label className="text-[0.68rem] font-bold text-[#475569]">
                  Placeholder
                  <input className="gp-input mt-1 text-sm" disabled={disabled} value={f.placeholder || ""} onChange={(e) => updateField(idx, { placeholder: e.target.value })} />
                </label>
                <label className="flex items-center gap-2 self-end rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#334155]">
                  <input type="checkbox" className="h-4 w-4 accent-[#0EA5E9]" disabled={disabled} checked={Boolean(f.required)} onChange={(e) => updateField(idx, { required: e.target.checked })} />
                  Required by default
                </label>
                <label className="text-[0.68rem] font-bold text-[#475569] sm:col-span-2">
                  Help text
                  <input className="gp-input mt-1 text-sm" disabled={disabled} value={f.helpText || ""} onChange={(e) => updateField(idx, { helpText: e.target.value })} />
                </label>
                <label className="text-[0.68rem] font-bold text-[#475569] sm:col-span-2">
                  Default value (optional)
                  <input className="gp-input mt-1 text-sm" disabled={disabled} value={f.defaultValue || ""} onChange={(e) => updateField(idx, { defaultValue: e.target.value })} />
                </label>
              </div>

              {supportsOptions ? (
                <label className="mt-2 block text-[0.68rem] font-bold text-[#475569]">
                  Options (one per line or comma separated)
                  <textarea
                    rows={Math.min(6, Math.max(2, (f.options || []).length + 1))}
                    className="gp-input mt-1 text-sm"
                    disabled={disabled}
                    value={(f.options || []).join("\n")}
                    onChange={(e) => updateField(idx, { options: e.target.value.split(/\r?\n|,/).map((v) => v.trim()).filter(Boolean) })}
                  />
                  {(f.options || []).length === 0 ? <span className="mt-1 block text-[0.66rem] font-semibold text-rose-600">At least one option is required for this field type.</span> : null}
                </label>
              ) : null}

              <div className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                <label className="flex items-center gap-2 text-xs font-bold text-[#334155]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#0EA5E9]"
                    disabled={disabled || sourceFields.length === 0}
                    checked={Boolean(cond)}
                    onChange={(e) => {
                      if (!e.target.checked || sourceFields.length === 0) {
                        updateField(idx, { condition: null });
                        return;
                      }
                      const first = sourceFields[0];
                      updateField(idx, {
                        condition: { field: first.key, operator: "equals", value: first.type === "checkbox" ? "true" : "", action: "show" },
                      });
                    }}
                  />
                  <GitBranch className="h-3.5 w-3.5 text-[#0284C7]" /> Conditional rule
                  {sourceFields.length === 0 ? <span className="font-normal text-[#64748B]">(add another field to enable rules)</span> : null}
                </label>
                {cond ? (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="text-[0.68rem] font-bold text-[#475569]">
                      When field
                      <select
                        className="gp-input mt-1 text-sm"
                        disabled={disabled}
                        value={cond.field}
                        onChange={(e) => {
                          const src = active.find((x) => x.key === e.target.value);
                          updateField(idx, {
                            condition: { ...cond, field: e.target.value, value: src?.type === "checkbox" ? "true" : cond.value || "" },
                          });
                        }}
                      >
                        {sourceFields.map((s) => (
                          <option key={s.key} value={s.key}>{s.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-[0.68rem] font-bold text-[#475569]">
                      Operator
                      <select
                        className="gp-input mt-1 text-sm"
                        disabled={disabled}
                        value={cond.operator}
                        onChange={(e) => updateField(idx, { condition: { ...cond, operator: e.target.value as PurposeConditionOperator } })}
                      >
                        {PURPOSE_CONDITION_OPERATORS.map((op) => (
                          <option key={op} value={op}>{PURPOSE_CONDITION_OPERATOR_LABELS[op]}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-[0.68rem] font-bold text-[#475569]">
                      Value
                      <input
                        className="gp-input mt-1 text-sm"
                        disabled={disabled || cond.operator === "truthy" || cond.operator === "falsy"}
                        placeholder={cond.operator === "in" || cond.operator === "not_in" ? "Comma separated" : "Expected value"}
                        value={cond.value || ""}
                        onChange={(e) => updateField(idx, { condition: { ...cond, value: e.target.value } })}
                      />
                    </label>
                    <label className="text-[0.68rem] font-bold text-[#475569]">
                      Action
                      <select
                        className="gp-input mt-1 text-sm"
                        disabled={disabled}
                        value={cond.action}
                        onChange={(e) => updateField(idx, { condition: { ...cond, action: e.target.value as PurposeConditionAction } })}
                      >
                        {PURPOSE_CONDITION_ACTIONS.map((a) => (
                          <option key={a} value={a}>{PURPOSE_CONDITION_ACTION_LABELS[a]}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {archived.length ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3">
          <p className="text-xs font-bold text-[#475569]">Archived fields ({archived.length}) — retained for historical invoices</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {archived.map((f) => (
              <span key={f.key} className="inline-flex items-center gap-2 rounded-full border border-[#E2E8F0] bg-white px-2.5 py-1 text-[0.68rem] font-semibold text-[#475569]">
                {f.label} <span className="font-mono text-[0.6rem] text-[#94A3B8]">{f.key}</span>
                <button type="button" disabled={disabled} onClick={() => restoreArchived(f)} className="inline-flex items-center gap-0.5 rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-1.5 py-0.5 text-[0.6rem] font-bold text-[#0369A1]">
                  <RotateCcw className="h-2.5 w-2.5" /> Restore
                </button>
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
