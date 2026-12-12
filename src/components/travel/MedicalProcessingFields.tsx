"use client";

import {
  AlertCircle,
  BadgeCheck,
  CalendarClock,
  FileText,
  Loader2,
  Stethoscope,
  Upload,
  X,
} from "lucide-react";
import MedicalNameCombobox, { type MedicalCenterOption } from "@/components/travel/MedicalNameCombobox";
import { Field } from "@/components/ui";

export type MedicalStage = "pending" | "in_progress" | "completed" | "rejected";

export type MedicalDocMeta = {
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
};

export type MedicalDocKind = "slip" | "certificate" | "report";

export type MedicalFormState = {
  status: MedicalStage;
  medicalCenterName: string;
  medicalVendorId: string;
  processingDate: string;
  medicalFee: string;
  medicalExpiryDate: string;
  medicalIncompleteReason: string;
};

export type MedicalDocsState = {
  slip: MedicalDocMeta | null;
  certificate: MedicalDocMeta | null;
  report: MedicalDocMeta | null;
};

export type VendorOption = { _id: string; name: string; category?: string };

export const MEDICAL_STAGE_LABEL: Record<MedicalStage, string> = {
  pending: "Pending",
  in_progress: "Pending in Medical",
  completed: "Complete",
  rejected: "Incomplete",
};

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

export function formatDocSize(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function medicalDaysLeft(expiry: string | null | undefined, today = new Date()): number | null {
  if (!expiry) return null;
  const d = new Date(`${String(expiry).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const base = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return Math.round((d.getTime() - base) / 86_400_000);
}

export function medicalExpiryTone(expiry: string | null | undefined) {
  const days = medicalDaysLeft(expiry);
  if (days === null) return { days, tone: "none" as const, label: "" };
  if (days < 0) return { days, tone: "expired" as const, label: "Expired" };
  if (days <= 60) return { days, tone: "soon" as const, label: `Expires in ${days}d` };
  return { days, tone: "valid" as const, label: "Valid" };
}

function DocSlot({
  label,
  hint,
  doc,
  busy,
  onPick,
  onClear,
}: {
  label: string;
  hint: string;
  doc: MedicalDocMeta | null;
  busy?: boolean;
  onPick: (file: File | null) => void;
  onClear: () => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
        <span>{label}</span>
        <span className="text-[11px] font-normal text-[#64748B]">{hint}</span>
      </div>

      {doc ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/60 p-2">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white text-[#0284C7]">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-[#0F172A]" title={doc.fileName}>
                {doc.fileName}
              </p>
              <p className="text-[11px] font-medium text-emerald-700">
                Ready to save · {formatDocSize(doc.fileSize)}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
            onClick={onClear}
            title="Remove file"
          >
            <X className="h-3.5 w-3.5" />
            Remove
          </button>
        </div>
      ) : (
        <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-white px-3 py-2.5 text-center transition hover:border-[#0EA5E9] hover:bg-[#F8FAFC]">
          {busy ? (
            <span className="flex items-center gap-2 text-xs font-semibold text-[#0284C7]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Reading file...
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
              <Upload className="h-4 w-4 text-[#0284C7]" />
              Choose File
            </span>
          )}
          <input
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0] || null;
              e.target.value = "";
              onPick(file);
            }}
          />
        </label>
      )}
    </div>
  );
}

export default function MedicalProcessingFields({
  value,
  onChange,
  docs,
  onDocPick,
  onDocClear,
  centers,
  centersLoading,
  vendors,
}: {
  value: MedicalFormState;
  onChange: (patch: Partial<MedicalFormState>) => void;
  docs: MedicalDocsState;
  onDocPick: (kind: MedicalDocKind, file: File | null) => void;
  onDocClear: (kind: MedicalDocKind) => void;
  centers: MedicalCenterOption[];
  centersLoading: boolean;
  vendors: VendorOption[];
}) {
  const expiry = medicalExpiryTone(value.medicalExpiryDate);
  const medicalVendors = vendors.filter((v) => (v.category || "").toLowerCase() === "medical");
  const vendorOptions = medicalVendors.length ? medicalVendors : vendors;

  return (
    <div className="space-y-3 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3">
      <Field label="Medical Stage">
        <select
          className="gp-input"
          value={value.status}
          onChange={(e) => onChange({ status: e.target.value as MedicalStage })}
        >
          {(Object.keys(MEDICAL_STAGE_LABEL) as MedicalStage[]).map((stage) => (
            <option key={stage} value={stage}>
              {MEDICAL_STAGE_LABEL[stage]}
            </option>
          ))}
        </select>
      </Field>

      {value.status === "pending" ? (
        <p className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs text-[#475569]">
          Nothing sent to a medical centre yet. Choose <b>Pending in Medical</b> when the passenger
          is booked at a centre.
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={value.status === "pending" ? "Medical Name (optional)" : "Medical Name *"}>
          <MedicalNameCombobox
            value={value.medicalCenterName}
            onChange={(val) => onChange({ medicalCenterName: val })}
            options={centers}
            loading={centersLoading}
            placeholder="Type or select medical name..."
          />
        </Field>

        <Field label="Vendor *">
          <select
            className="gp-input"
            value={value.medicalVendorId}
            onChange={(e) => onChange({ medicalVendorId: e.target.value })}
          >
            <option value="">Select vendor…</option>
            {vendorOptions.map((v) => (
              <option key={v._id} value={v._id}>
                {v.name}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Medical Date">
          <input
            type="date"
            className="gp-input"
            value={value.processingDate}
            onChange={(e) => onChange({ processingDate: e.target.value })}
          />
        </Field>

        <Field label="Medical Fee (BDT)">
          <input
            type="number"
            min={0}
            step="0.01"
            className="gp-input"
            value={value.medicalFee}
            onChange={(e) => onChange({ medicalFee: e.target.value })}
            placeholder="0"
          />
        </Field>
      </div>

      {value.status === "in_progress" ? (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#0284C7]">
            <Stethoscope className="h-3.5 w-3.5" />
            Sent to medical — attach the slip
          </p>
          <DocSlot
            label="Medical Slip"
            hint="Image/PDF ≤ 10MB"
            doc={docs.slip}
            onPick={(file) => onDocPick("slip", file)}
            onClear={() => onDocClear("slip")}
          />
        </div>
      ) : null}

      {value.status === "completed" ? (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-700">
            <BadgeCheck className="h-3.5 w-3.5" />
            Medical complete — expiry &amp; certificate
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Medical Expiry Date *">
              <input
                type="date"
                className="gp-input"
                value={value.medicalExpiryDate}
                onChange={(e) => onChange({ medicalExpiryDate: e.target.value })}
              />
            </Field>
            <div className="flex items-end">
              {expiry.tone === "none" ? (
                <p className="pb-2 text-[11px] text-[#64748B]">
                  Set the date printed on the certificate — alerts start 60 days before.
                </p>
              ) : (
                <p
                  className={`pb-2 inline-flex items-center gap-1 text-[11px] font-bold ${
                    expiry.tone === "expired"
                      ? "text-rose-700"
                      : expiry.tone === "soon"
                        ? "text-amber-700"
                        : "text-emerald-700"
                  }`}
                >
                  <CalendarClock className="h-3.5 w-3.5" />
                  {expiry.tone === "expired"
                    ? `Expired ${Math.abs(expiry.days ?? 0)} day(s) ago`
                    : expiry.label}
                </p>
              )}
            </div>
          </div>
          <DocSlot
            label="Medical Certificate *"
            hint="Image/PDF ≤ 10MB"
            doc={docs.certificate}
            onPick={(file) => onDocPick("certificate", file)}
            onClear={() => onDocClear("certificate")}
          />
        </div>
      ) : null}

      {value.status === "rejected" ? (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-rose-700">
            <AlertCircle className="h-3.5 w-3.5" />
            Incomplete — reason &amp; report
          </p>
          <Field label="Reason *">
            <textarea
              rows={2}
              className="gp-input"
              value={value.medicalIncompleteReason}
              onChange={(e) => onChange({ medicalIncompleteReason: e.target.value })}
              placeholder="e.g. unfit, report mismatch, passenger did not attend..."
            />
          </Field>
          <DocSlot
            label="Medical Report (optional)"
            hint="Image/PDF ≤ 10MB"
            doc={docs.report}
            onPick={(file) => onDocPick("report", file)}
            onClear={() => onDocClear("report")}
          />
        </div>
      ) : null}
    </div>
  );
}

export { MAX_DOCUMENT_BYTES };
