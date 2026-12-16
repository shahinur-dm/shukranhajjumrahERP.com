"use client";

import { Field } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  isPurposeFieldRequired,
  isPurposeFieldVisible,
  isUmrahHiddenField,
  type PurposeFieldDef,
} from "@/lib/travel/purpose-schema";

export type PurposeFieldValues = Record<string, string>;

/**
 * Shared renderer used by both the Smart Invoice create form and the Purpose
 * Master live preview, so previews follow exactly the same field rules.
 */
export function DynamicPurposeFields({
  fields,
  values,
  onChange,
  purposeCode,
  hideKeys = [],
  idPrefix = "purpose-field",
  disabled = false,
}: {
  fields: PurposeFieldDef[];
  values: PurposeFieldValues;
  onChange: (key: string, value: string) => void;
  purposeCode?: string;
  hideKeys?: string[];
  idPrefix?: string;
  disabled?: boolean;
}) {
  const all = fields || [];
  const visible = all.filter(
    (f) =>
      !f.archived &&
      !isUmrahHiddenField(f, purposeCode) &&
      !hideKeys.includes(f.key) &&
      isPurposeFieldVisible(f, values, all),
  );

  return (
    <div className="gp-form-grid">
      {visible.map((f) => {
        const id = `${idPrefix}-${f.key}`;
        const value = String(values[f.key] ?? "");
        const required = isPurposeFieldRequired(f, values, all);
        const label = (
          <>
            {f.label}
            {required ? <span className="text-[#BE123C]"> *</span> : null}
          </>
        );
        const help = f.helpText ? <p className="text-[0.7rem] leading-snug text-[#64748B]">{f.helpText}</p> : null;
        const placeholder = f.placeholder || undefined;

        if (f.type === "radio") {
          return (
            <div key={f.key} className="block space-y-1.5 sm:col-span-2">
              <span className="gp-field-label">{label}</span>
              <div role="radiogroup" aria-label={f.label} className="flex flex-wrap gap-2">
                {(f.options || []).map((opt, index) => (
                  <label key={opt} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155]">
                    <input
                      type="radio"
                      name={id}
                      value={opt}
                      required={required && index === 0}
                      disabled={disabled}
                      checked={value === opt}
                      onChange={() => onChange(f.key, opt)}
                      className="accent-[#0EA5E9]"
                    />
                    {opt}
                  </label>
                ))}
              </div>
              {help}
            </div>
          );
        }

        if (f.type === "checkbox") {
          return (
            <div key={f.key} className="block space-y-1.5">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-semibold text-[#334155]">
                <input
                  type="checkbox"
                  id={id}
                  required={required}
                  disabled={disabled}
                  checked={value === "true"}
                  onChange={(e) => onChange(f.key, e.target.checked ? "true" : "")}
                  className="h-4 w-4 accent-[#0EA5E9]"
                />
                {label}
              </label>
              {help}
            </div>
          );
        }

        if (f.type === "multiselect") {
          const selected = value.split(",").map((v) => v.trim()).filter(Boolean);
          return (
            <Field key={f.key} label={label} className="sm:col-span-2">
              <select
                id={id}
                multiple
                required={required}
                disabled={disabled}
                value={selected}
                onChange={(e) => onChange(f.key, Array.from(e.target.selectedOptions).map((o) => o.value).join(", "))}
                className="gp-input min-h-[84px]"
              >
                {(f.options || []).map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
              {help}
            </Field>
          );
        }

        if (f.type === "select") {
          return (
            <Field key={f.key} label={label}>
              <select
                id={id}
                required={required}
                disabled={disabled}
                value={value}
                onChange={(e) => onChange(f.key, e.target.value)}
                className="gp-input"
              >
                <option value="">{placeholder || "-- Select --"}</option>
                {(f.options || []).map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
              {help}
            </Field>
          );
        }

        if (f.type === "searchable_select") {
          const listId = `${id}-options`;
          return (
            <Field key={f.key} label={label}>
              <input
                id={id}
                list={listId}
                required={required}
                disabled={disabled}
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange(f.key, e.target.value)}
                className="gp-input"
              />
              <datalist id={listId}>
                {(f.options || []).map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
              {help}
            </Field>
          );
        }

        if (f.type === "textarea") {
          return (
            <Field key={f.key} label={label} className="sm:col-span-2">
              <textarea
                id={id}
                rows={3}
                required={required}
                disabled={disabled}
                placeholder={placeholder}
                value={value}
                onChange={(e) => onChange(f.key, e.target.value)}
                className="gp-input"
              />
              {help}
            </Field>
          );
        }

        const inputType =
          f.type === "number" || f.type === "currency"
            ? "number"
            : f.type === "date"
              ? "date"
              : f.type === "datetime"
                ? "datetime-local"
                : f.type === "email"
                  ? "email"
                  : f.type === "phone"
                    ? "tel"
                    : "text";
        const extraClass = cn(f.type === "currency" ? "font-semibold tabular-nums" : "");
        return (
          <Field key={f.key} label={label}>
            <input
              id={id}
              type={inputType}
              {...(f.type === "number" || f.type === "currency" ? { step: f.type === "currency" ? "0.01" : "any" } : {})}
              required={required}
              disabled={disabled}
              placeholder={placeholder}
              value={value}
              onChange={(e) => onChange(f.key, e.target.value)}
              className={cn("gp-input", extraClass)}
            />
            {help}
          </Field>
        );
      })}
    </div>
  );
}
