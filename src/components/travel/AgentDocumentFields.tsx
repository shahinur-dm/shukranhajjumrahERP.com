"use client";

import { useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  CreditCard,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";

export type StagedAgentDocument = {
  documentType: "PHOTO" | "ID_CARD" | "PASSPORT";
  documentSide: "FRONT" | "BACK" | "COMBINED";
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
};

type SlotKey = `${StagedAgentDocument["documentType"]}:${StagedAgentDocument["documentSide"]}`;

/** Keep in sync with AGENT_PHOTO_MAX_BYTES / AGENT_DOCUMENT_MAX_BYTES on the server. */
const PHOTO_MAX_BYTES = 1.5 * 1024 * 1024;
const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

function limitFor(docType: StagedAgentDocument["documentType"]) {
  return docType === "PHOTO" ? PHOTO_MAX_BYTES : DOCUMENT_MAX_BYTES;
}

function replaceExtension(name: string, ext: string) {
  return `${name.replace(/\.[^./\\]+$/, "")}${ext}`;
}

/**
 * Phone camera photos are routinely 2–6 MB, which used to trip the server size
 * limit. Downscale/compress oversized images in the browser so any normal photo
 * uploads without the user having to resize it first.
 */
async function shrinkImageToLimit(file: File, maxBytes: number): Promise<File> {
  const isImage = !file.type || file.type.startsWith("image/");
  if (!isImage || file.size <= maxBytes) return file;

  let source: ImageBitmap | HTMLImageElement | null = null;
  let sourceUrl: string | null = null;
  try {
    if (typeof createImageBitmap === "function") {
      source = await createImageBitmap(file);
    } else {
      sourceUrl = URL.createObjectURL(file);
      source = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Image could not be loaded."));
        img.src = sourceUrl as string;
      });
    }
  } catch {
    return file; // let the server return its precise reason
  }

  const naturalWidth = source.width;
  const naturalHeight = source.height;
  let scale = Math.min(1, 2400 / Math.max(naturalWidth, naturalHeight));
  let best: Blob | null = null;

  for (let attempt = 0; attempt < 7; attempt += 1) {
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source as CanvasImageSource, 0, 0, width, height);

    const quality = Math.max(0.45, 0.92 - attempt * 0.08);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality),
    );
    if (blob) {
      best = blob;
      if (blob.size <= maxBytes) break;
    }
    scale *= 0.78;
  }

  if (sourceUrl) URL.revokeObjectURL(sourceUrl);
  if ("close" in (source as ImageBitmap)) {
    (source as ImageBitmap).close?.();
  }
  if (!best) return file;

  return new File([best], replaceExtension(file.name || "document.jpg", ".jpg"), {
    type: "image/jpeg",
    lastModified: Date.now(),
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AgentDocumentFields({
  documents,
  onChange,
  validationError,
  onClearValidationError,
}: {
  documents: StagedAgentDocument[];
  onChange: (next: StagedAgentDocument[]) => void;
  validationError?: string;
  onClearValidationError?: () => void;
}) {
  const [idMode, setIdMode] = useState<"sides" | "combined_pdf">("sides");
  const [busySlot, setBusySlot] = useState<SlotKey | null>(null);
  const [slotErrors, setSlotErrors] = useState<Partial<Record<SlotKey, string>>>({});

  const findDoc = (docType: StagedAgentDocument["documentType"], side: StagedAgentDocument["documentSide"]) =>
    documents.find((d) => d.documentType === docType && d.documentSide === side) || null;

  async function handleFileSelect(
    docType: StagedAgentDocument["documentType"],
    side: StagedAgentDocument["documentSide"],
    file: File | null,
  ) {
    if (!file) return;
    const key: SlotKey = `${docType}:${side}`;
    setSlotErrors((prev) => ({ ...prev, [key]: undefined }));
    onClearValidationError?.();
    setBusySlot(key);

    try {
      const prepared = await shrinkImageToLimit(file, limitFor(docType));

      const fd = new FormData();
      fd.append("documentType", docType);
      fd.append("documentSide", side);
      fd.append("file", prepared);

      const res = await fetch("/api/travel/agents/validate-document", {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok || !json?.data) {
        throw new Error(json?.message || "Failed to validate identification file.");
      }

      const validated = json.data as StagedAgentDocument;
      const filtered = documents.filter((d) => {
        if (d.documentType !== docType) return true;
        if (docType === "ID_CARD") {
          // Switching to combined PDF clears individual sides and vice versa
          if (side === "COMBINED") return false;
          return d.documentSide !== side && d.documentSide !== "COMBINED";
        }
        return false;
      });
      onChange([...filtered, validated]);
    } catch (err) {
      setSlotErrors((prev) => ({
        ...prev,
        [key]: err instanceof Error ? err.message : "Invalid identification document.",
      }));
    } finally {
      setBusySlot(null);
    }
  }

  function removeDoc(docType: StagedAgentDocument["documentType"], side: StagedAgentDocument["documentSide"]) {
    const key: SlotKey = `${docType}:${side}`;
    setSlotErrors((prev) => ({ ...prev, [key]: undefined }));
    onChange(documents.filter((d) => !(d.documentType === docType && d.documentSide === side)));
  }

  function renderSlotBody(opts: {
    docType: StagedAgentDocument["documentType"];
    side: StagedAgentDocument["documentSide"];
    label: string;
    accept: string;
    hint: string;
  }) {
    const key: SlotKey = `${opts.docType}:${opts.side}`;
    const existing = findDoc(opts.docType, opts.side);
    const isBusy = busySlot === key;
    const errText = slotErrors[key];

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-semibold text-[#334155]">
          <span>{opts.label}</span>
          <span className="text-[11px] font-normal text-[#64748B]">{opts.hint}</span>
        </div>

        {existing ? (
          <div className="space-y-1.5 rounded-lg border border-sky-200 bg-sky-50/60 p-2">
            <div className="flex min-w-0 items-center gap-2.5">
              {existing.mimeType === "application/pdf" ? (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-sky-200 bg-white text-[#0284C7]">
                  <FileText className="h-5 w-5" />
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={existing.dataUrl}
                  alt={existing.originalFileName}
                  className="h-10 w-10 shrink-0 rounded-lg border border-sky-200 bg-white object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-[#0F172A]" title={existing.originalFileName}>
                  {existing.originalFileName}
                </p>
                <p className="truncate text-[11px] font-medium text-emerald-700">
                  Attached · {formatFileSize(existing.fileSize)}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-1 border-t border-sky-200/70 pt-1.5">
              <label className="gp-btn gp-btn-ghost cursor-pointer px-2 py-1 text-[11px]" title="Replace document">
                <RefreshCw className="h-3.5 w-3.5" />
                Replace
                <input
                  type="file"
                  accept={opts.accept}
                  className="hidden"
                  disabled={isBusy}
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    e.target.value = "";
                    void handleFileSelect(opts.docType, opts.side, f);
                  }}
                />
              </label>
              <button
                type="button"
                className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
                onClick={() => removeDoc(opts.docType, opts.side)}
                title="Remove document"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
            </div>
          </div>
        ) : (
          <label
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-3 py-3 text-center transition ${
              isBusy
                ? "border-[#0EA5E9] bg-[#F0F9FF]"
                : "border-[#CBD5E1] bg-white hover:border-[#0EA5E9] hover:bg-[#F8FAFC]"
            }`}
          >
            {isBusy ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0284C7]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Validating &amp; attaching...
              </div>
            ) : (
              <>
                <Upload className="mb-1 h-4 w-4 text-[#0284C7]" />
                <span className="text-xs font-semibold text-[#0F172A]">Choose File</span>
              </>
            )}
            <input
              type="file"
              accept={opts.accept}
              className="hidden"
              disabled={isBusy}
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                e.target.value = "";
                void handleFileSelect(opts.docType, opts.side, f);
              }}
            />
          </label>
        )}

        {errText ? (
          <p className="flex items-center gap-1.5 text-xs font-medium text-rose-700">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {errText}
          </p>
        ) : null}
      </div>
    );
  }

  const hasValidDoc = documents.length > 0 && !busySlot;

  return (
    <div className="sm:col-span-2 mt-1 space-y-3 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-[#0B0F19]">
            <ShieldCheck className="h-4 w-4 text-[#0284C7]" />
            Agent Identification Documents *
          </h3>
          <p className="mt-0.5 text-xs text-[#475569]">
            Upload at least one agent photo, national ID card, or passport copy to register the agent.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
            hasValidDoc
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          {hasValidDoc ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" />
              Identification document attached.
            </>
          ) : (
            <>
              <AlertCircle className="h-3.5 w-3.5" />
              At least one identification document is required.
            </>
          )}
        </span>
      </div>

      {validationError ? (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {validationError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* OPTION 1 — AGENT PHOTO */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 border-b border-[#F1F5F9] pb-1.5">
            <Camera className="h-4 w-4 text-[#0284C7]" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B0F19]">
              Option 1 — Agent Photo
            </span>
          </div>
          {renderSlotBody({
            docType: "PHOTO",
            side: "COMBINED",
            label: "Profile Photo",
            accept: ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp",
            hint: "JPG/PNG/WebP ≤ 1.5MB",
          })}
        </div>

        {/* OPTION 2 — ID CARD */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-1 border-b border-[#F1F5F9] pb-1.5">
            <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#0B0F19]">
              <CreditCard className="h-4 w-4 text-[#0284C7]" />
              Option 2 — ID Card
            </span>
            <div className="flex rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setIdMode("sides")}
                className={`rounded px-1.5 py-0.5 cursor-pointer ${
                  idMode === "sides" ? "bg-[#0B0F19] text-white" : "text-slate-600"
                }`}
              >
                Front / Back
              </button>
              <button
                type="button"
                onClick={() => setIdMode("combined_pdf")}
                className={`rounded px-1.5 py-0.5 cursor-pointer ${
                  idMode === "combined_pdf" ? "bg-[#0B0F19] text-white" : "text-slate-600"
                }`}
              >
                Combined PDF
              </button>
            </div>
          </div>

          {idMode === "sides" ? (
            <div className="space-y-2.5">
              {renderSlotBody({
                docType: "ID_CARD",
                side: "FRONT",
                label: "Front Side",
                accept: ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf",
                hint: "Image/PDF ≤ 10MB",
              })}
              {renderSlotBody({
                docType: "ID_CARD",
                side: "BACK",
                label: "Back Side (Optional)",
                accept: ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf",
                hint: "Image/PDF ≤ 10MB",
              })}
            </div>
          ) : (
            renderSlotBody({
              docType: "ID_CARD",
              side: "COMBINED",
              label: "Single PDF (Both Sides)",
              accept: ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp",
              hint: "PDF/Image ≤ 10MB",
            })
          )}
        </div>

        {/* OPTION 3 — PASSPORT COPY */}
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 border-b border-[#F1F5F9] pb-1.5">
            <FileText className="h-4 w-4 text-[#0284C7]" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-[#0B0F19]">
              Option 3 — Passport Copy
            </span>
          </div>
          {renderSlotBody({
            docType: "PASSPORT",
            side: "COMBINED",
            label: "Passport Image / PDF",
            accept: ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf",
            hint: "Image/PDF ≤ 10MB",
          })}
        </div>
      </div>
    </div>
  );
}
