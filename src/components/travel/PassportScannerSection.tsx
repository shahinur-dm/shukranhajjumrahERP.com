"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Crop,
  FileText,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCw,
  ScanLine,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

export type FieldReviewStatus =
  | "validated"
  | "extracted"
  | "needs_review"
  | "conflicting"
  | "not_detected"
  | "manual_edited";

export type FieldMetadata = {
  status: FieldReviewStatus;
  source: "mrz" | "ocr" | "both" | "none";
  confidence: number;
  note?: string;
};

export type AdditionalPassportItem = {
  key: string;
  label: string;
  value: string;
  page?: number;
  confidence?: number;
  status: string;
};

export type ScannedCandidate = {
  pageNumber: number;
  passportNumber: string;
  fullName: string;
  result: {
    extractionStatus: "success" | "partial" | "failed";
    validationStatus: "mrz_validated" | "mrz_partial" | "ocr_only" | "failed";
    statusMessage: string;
    summaryStats?: {
      validatedCount: number;
      extractedCount: number;
      reviewCount: number;
      conflictCount: number;
    };
    mrz: {
      valid: boolean;
      compositeValid: boolean;
      checks: {
        passportNumberValid: boolean;
        dateOfBirthValid: boolean;
        expiryDateValid: boolean;
        personalNumberValid: boolean;
      };
      line1: string;
      line2: string;
    } | null;
    fields: {
      fullName: string;
      givenName: string;
      surname: string;
      passportNumber: string;
      passportType: string;
      issuingCountry: string;
      issuingCountryCode: string;
      issuingAuthority: string;
      nationality: string;
      dateOfBirth: string;
      passportIssueDate: string;
      passportExpiryDate: string;
      gender: "male" | "female" | "other";
      placeOfBirth: string;
      fatherName: string;
      motherName: string;
      spouseName: string;
      personalNumber: string;
      nationalId: string;
      previousPassportNumber: string;
      address: string;
    };
    reviewMetadata: Record<string, FieldMetadata>;
    additionalPassportData: AdditionalPassportItem[];
    detectedEmergencyPhone?: string;
  };
  pagePreviewDataUrl: string;
  bioPagePreviewDataUrl?: string;
  personalPagePreviewDataUrl?: string;
  layoutMode?: string;
  suggestedPortraitDataUrl: string;
  portraitPlausible?: boolean;
  portraitBox: { xPct: number; yPct: number; wPct: number; hPct: number };
};

export type ScanPassportPayload = {
  fileName: string;
  detectedMime: string;
  originalBytes: number;
  pageCount: number;
  storedDocumentDataUrl: string;
  storedDocumentMime: string;
  selected: ScannedCandidate;
  multiplePassports?: ScannedCandidate[];
  warning?: string;
  duplicateMatch?: {
    _id: string;
    paxCode: string;
    fullName: string;
    passportNumber: string;
  } | null;
};

type ScanStage = "idle" | "uploading" | "converting" | "reading" | "done" | "error";

interface Props {
  hasExistingManualInputs: () => boolean;
  onApplyScan: (
    candidate: ScannedCandidate,
    payload: ScanPassportPayload,
    mode: "fill_empty" | "overwrite_all",
  ) => void;
  onApplyPortrait: (dataUrl: string, mime: string, name: string) => void;
  onApplyEmergencyPhone: (phone: string) => void;
  onClearScan: () => void;
  externalFileTrigger?: { file: File; seq: number } | null;
  currentPassportCopyName?: string;
}

const MAX_CLIENT_BYTES = 10 * 1024 * 1024;
const SERVER_SAFE_IMAGE_BYTES = 3_200_000;
const ALLOWED_EXT_RE = /\.(jpe?g|png|webp|pdf)$/i;

async function preparePassportFileForUpload(file: File): Promise<File> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if (isPdf || file.size <= SERVER_SAFE_IMAGE_BYTES) {
    return file;
  }

  // Resize large 3.2MB-10MB smartphone photos in-browser so serverless payload stays < 4.5MB while keeping crisp OCR resolution
  try {
    const imgUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("image_load_failed"));
        el.src = imgUrl;
      });
      const maxSide = 2400;
      const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(200, Math.round((img.width || maxSide) * scale));
      const h = Math.max(140, Math.round((img.height || maxSide) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (!blob || blob.size >= file.size) return file;
      const baseName = file.name.replace(/\.[^.]+$/, "") || "passport";
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  } catch {
    return file;
  }
}

async function parseScanApiResponse(
  res: Response,
  fallbackError: string,
): Promise<{
  ok: boolean;
  message?: string;
  data?: ScanPassportPayload;
}> {
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const rawText = await res.text();
  const trimmed = rawText.trimStart();
  const looksHtml = trimmed.startsWith("<") || /^<!doctype/i.test(trimmed);

  if (looksHtml || (!contentType.includes("application/json") && !trimmed.startsWith("{"))) {
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: "Your session has expired. Please log in again." };
    }
    if (res.status === 413) {
      return {
        ok: false,
        message: "The uploaded file exceeds the server upload limit (4.5MB). Please upload a smaller image or PDF.",
      };
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      return {
        ok: false,
        message: "Passport scanning service timed out or is temporarily unavailable. Please retry.",
      };
    }
    return {
      ok: false,
      message: `Passport scanning service returned an unexpected server response (HTTP ${res.status}). Please retry.`,
    };
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    const val = JSON.parse(rawText);
    if (val && typeof val === "object" && !Array.isArray(val)) {
      parsed = val as Record<string, unknown>;
    }
  } catch {
    return { ok: false, message: fallbackError };
  }

  if (!parsed) {
    return { ok: false, message: fallbackError };
  }

  const errObj =
    parsed.error && typeof parsed.error === "object"
      ? (parsed.error as Record<string, unknown>)
      : null;
  const errDetail =
    parsed.errorDetail && typeof parsed.errorDetail === "object"
      ? (parsed.errorDetail as Record<string, unknown>)
      : null;
  const msg = String(
    parsed.message ||
      errDetail?.message ||
      errObj?.message ||
      (typeof parsed.error === "string" ? parsed.error : "") ||
      fallbackError,
  );

  if (!res.ok || parsed.success === false) {
    if (res.status === 401) {
      return { ok: false, message: "Your session has expired. Please log in again." };
    }
    return { ok: false, message: msg };
  }

  const payload = parsed.data as ScanPassportPayload | undefined;
  if (!payload || !payload.selected || !payload.selected.result) {
    return { ok: false, message: fallbackError };
  }

  return { ok: true, data: payload };
}

export default function PassportScannerSection({
  hasExistingManualInputs,
  onApplyScan,
  onApplyPortrait,
  onApplyEmergencyPhone,
  onClearScan,
  externalFileTrigger,
  currentPassportCopyName,
}: Props) {
  const t = useTranslations("passportScanner");

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scanSeqRef = useRef(0);
  const lastExternalSeqRef = useRef(0);

  const [dragActive, setDragActive] = useState(false);
  const [stage, setStage] = useState<ScanStage>("idle");
  const [errorText, setErrorText] = useState("");
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [scanData, setScanData] = useState<ScanPassportPayload | null>(null);
  const [selectedCandidateIdx, setSelectedCandidateIdx] = useState(0);
  const [pendingOverwriteCandidate, setPendingOverwriteCandidate] = useState<{
    candidate: ScannedCandidate;
    payload: ScanPassportPayload;
  } | null>(null);

  // Portrait crop confirmation & manual adjuster
  const [cropAdjustOpen, setCropAdjustOpen] = useState(false);
  const [portraitApplied, setPortraitApplied] = useState(false);
  const [cropBox, setCropBox] = useState({ xPct: 4, yPct: 22, wPct: 26, hPct: 50 });
  const [adjustedPortraitUrl, setAdjustedPortraitUrl] = useState("");

  // Preview tab, zoom & rotation inspection state
  const [previewTab, setPreviewTab] = useState<"bio" | "personal" | "full">("bio");
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewRotate, setPreviewRotate] = useState(0);

  // Non-blocking worker pool pre-warm when scanner modal opens so first scan hits warm latency
  useEffect(() => {
    const ac = new AbortController();
    fetch("/api/travel/passengers/scan-passport", { method: "GET", signal: ac.signal }).catch(() => {});
    return () => ac.abort();
  }, []);

  async function processFile(file: File) {
    if (!ALLOWED_EXT_RE.test(file.name) && !file.type.match(/^image\/(jpeg|png|webp)$|^application\/pdf$/)) {
      setStage("error");
      setErrorText(t("errorUnsupported"));
      return;
    }
    if (file.size > MAX_CLIENT_BYTES) {
      setStage("error");
      setErrorText(t("errorTooLarge"));
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const mySeq = ++scanSeqRef.current;
    setLastFile(file);
    setErrorText("");
    setPendingOverwriteCandidate(null);
    setPortraitApplied(false);
    setCropAdjustOpen(false);
    setStage("uploading");

    let timedOut = false;
    const stageTimer1 = setTimeout(() => {
      if (scanSeqRef.current === mySeq) setStage((prev) => (prev === "uploading" ? "converting" : prev));
    }, 350);
    const stageTimer2 = setTimeout(() => {
      if (scanSeqRef.current === mySeq) setStage((prev) => (prev === "converting" ? "reading" : prev));
    }, 900);
    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 55_000);

    try {
      const uploadFile = await preparePassportFileForUpload(file);
      if (scanSeqRef.current !== mySeq) return;

      const fd = new FormData();
      fd.append("file", uploadFile);

      const res = await fetch("/api/travel/passengers/scan-passport", {
        method: "POST",
        body: fd,
        signal: controller.signal,
      });

      clearTimeout(stageTimer1);
      clearTimeout(stageTimer2);
      clearTimeout(timeoutTimer);

      // Guard against stale async scans if user cleared or uploaded another file
      if (scanSeqRef.current !== mySeq) return;

      const parsed = await parseScanApiResponse(res, t("errorGeneric"));
      if (!parsed.ok || !parsed.data) {
        setStage("error");
        setErrorText(parsed.message || t("errorGeneric"));
        return;
      }

      const payload = parsed.data;
      setScanData(payload);
      setSelectedCandidateIdx(0);
      setStage("done");

      const candidate = payload.selected;
      setCropBox(candidate.portraitBox || { xPct: 4, yPct: 22, wPct: 26, hPct: 50 });
      setAdjustedPortraitUrl(candidate.suggestedPortraitDataUrl || "");
      setPreviewTab(candidate.bioPagePreviewDataUrl ? "bio" : "full");
      setPreviewZoom(1);
      setPreviewRotate(0);

      if (hasExistingManualInputs()) {
        setPendingOverwriteCandidate({ candidate, payload });
      } else {
        onApplyScan(candidate, payload, "fill_empty");
      }
    } catch (err) {
      clearTimeout(stageTimer1);
      clearTimeout(stageTimer2);
      clearTimeout(timeoutTimer);
      if (scanSeqRef.current !== mySeq) return;
      if (timedOut) {
        setStage("error");
        setErrorText("Passport processing timed out. Please retry with a clearer or smaller file.");
        return;
      }
      if (controller.signal.aborted) return;
      setStage("error");
      setErrorText(err instanceof Error ? err.message : t("errorGeneric"));
    }
  }

  useEffect(() => {
    if (externalFileTrigger && externalFileTrigger.seq !== lastExternalSeqRef.current) {
      lastExternalSeqRef.current = externalFileTrigger.seq;
      const timer = setTimeout(() => {
        void processFile(externalFileTrigger.file);
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalFileTrigger]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function cancelActiveScan() {
    scanSeqRef.current += 1;
    abortRef.current?.abort();
    setStage("idle");
    setErrorText("");
  }

  function handleClearAll() {
    scanSeqRef.current += 1;
    abortRef.current?.abort();
    setStage("idle");
    setErrorText("");
    setLastFile(null);
    setScanData(null);
    setPendingOverwriteCandidate(null);
    setPortraitApplied(false);
    setCropAdjustOpen(false);
    setAdjustedPortraitUrl("");
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    onClearScan();
  }

  function switchCandidate(idx: number) {
    if (!scanData?.multiplePassports?.[idx]) return;
    const candidate = scanData.multiplePassports[idx];
    setSelectedCandidateIdx(idx);
    setCropBox(candidate.portraitBox || { xPct: 4, yPct: 22, wPct: 26, hPct: 50 });
    setAdjustedPortraitUrl(candidate.suggestedPortraitDataUrl || "");
    setPortraitApplied(false);
    onApplyScan(candidate, scanData, "overwrite_all");
  }

  function renderAdjustedCrop(box = cropBox) {
    const activeCandidate =
      scanData?.multiplePassports?.[selectedCandidateIdx] || scanData?.selected;
    if (!activeCandidate?.pagePreviewDataUrl) return;

    const img = new Image();
    img.onload = () => {
      const sx = Math.max(0, Math.round((box.xPct / 100) * img.width));
      const sy = Math.max(0, Math.round((box.yPct / 100) * img.height));
      const sw = Math.max(60, Math.min(img.width - sx, Math.round((box.wPct / 100) * img.width)));
      const sh = Math.max(80, Math.min(img.height - sy, Math.round((box.hPct / 100) * img.height)));
      const canvas = document.createElement("canvas");
      canvas.width = 360;
      canvas.height = 440;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
      setAdjustedPortraitUrl(dataUrl);
    };
    img.src = activeCandidate.pagePreviewDataUrl;
  }

  const activeCandidate =
    scanData?.multiplePassports?.[selectedCandidateIdx] || scanData?.selected || null;

  const progressPct =
    stage === "uploading" ? 30 : stage === "converting" ? 60 : stage === "reading" ? 88 : stage === "done" ? 100 : 0;

  return (
    <div className="sm:col-span-2 rounded-xl border border-[#BAE6FD] bg-gradient-to-br from-[#F0F9FF] via-[#FFFFFF] to-[#F8FAFC] p-3.5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0B0F19] text-[#38BDF8] shadow-xs">
            <ScanLine className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h4 className="text-sm font-bold text-[#0F172A]">{t("title")}</h4>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E0F2FE] px-2 py-0.5 text-[10px] font-bold text-[#0284C7]">
                <Sparkles className="h-2.5 w-2.5" />
                OCR + MRZ
              </span>
            </div>
            <p className="text-[11px] text-[#475569]">{t("subtitle")}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {stage === "uploading" || stage === "converting" || stage === "reading" ? (
            <button
              type="button"
              onClick={cancelActiveScan}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <X className="h-3.5 w-3.5" />
              {t("cancelScan")}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0EA5E9] px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-[#0284C7] transition cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {scanData ? t("replaceFile") : t("chooseFile")}
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#0EA5E9] hover:text-[#0284C7] transition cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" />
                {t("camera")}
              </button>
              {(scanData || stage === "error") && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#475569] hover:bg-slate-50 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  {t("clearScan")}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Hidden inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = "";
          if (f) void processFile(f);
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = "";
          if (f) void processFile(f);
        }}
      />

      {/* Dropzone when idle */}
      {stage === "idle" && !scanData ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void processFile(f);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`mt-2.5 flex items-center justify-between gap-3 rounded-lg border-2 border-dashed px-3.5 py-2.5 text-xs transition cursor-pointer ${
            dragActive
              ? "border-[#0EA5E9] bg-[#E0F2FE]/60 text-[#0284C7]"
              : "border-[#CBD5E1] bg-white/80 text-[#475569] hover:border-[#38BDF8]"
          }`}
        >
          <span className="truncate font-medium">
            {currentPassportCopyName ? `${t("attachedFile")}: ${currentPassportCopyName}` : t("dropHint")}
          </span>
          <span className="shrink-0 rounded bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-semibold text-[#475569]">
            JPG · PNG · WebP · PDF ≤ 10MB
          </span>
        </div>
      ) : null}

      {/* Processing Progress */}
      {stage === "uploading" || stage === "converting" || stage === "reading" ? (
        <div className="mt-3 rounded-lg border border-[#BAE6FD] bg-white p-3">
          <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0EA5E9]" />
              {stage === "uploading"
                ? t("statusUploading")
                : stage === "converting"
                  ? t("statusConverting")
                  : t("statusReading")}
            </span>
            <span className="font-mono text-[#0284C7]">{progressPct}%</span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E0F2FE]">
            <div
              className="h-full rounded-full bg-[#0EA5E9] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      ) : null}

      {/* Error State with Retry */}
      {stage === "error" ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          <span className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
            {errorText}
          </span>
          {lastFile ? (
            <button
              type="button"
              onClick={() => void processFile(lastFile)}
              className="inline-flex items-center gap-1 rounded bg-white px-2.5 py-1 font-bold text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              {t("retryScan")}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Scan Result Summary */}
      {stage === "done" && scanData && activeCandidate ? (
        <div className="mt-3 space-y-2.5">
          {/* Status Header */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
              activeCandidate.result.extractionStatus === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : activeCandidate.result.extractionStatus === "failed"
                  ? "border-rose-200 bg-rose-50 text-rose-900"
                  : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            <div className="flex items-start gap-2">
              {activeCandidate.result.extractionStatus === "success" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle
                  className={`h-4 w-4 shrink-0 mt-0.5 ${
                    activeCandidate.result.extractionStatus === "failed" ? "text-rose-600" : "text-amber-600"
                  }`}
                />
              )}
              <div>
                <div>
                  <span className="font-bold">
                    {activeCandidate.result.extractionStatus === "success"
                      ? t("scanCompleted")
                      : activeCandidate.result.extractionStatus === "failed"
                        ? t("scanFailed")
                        : t("reviewRequired")}
                  </span>
                  <span className="ml-2 text-[11px] opacity-85">
                    · {activeCandidate.result.statusMessage}
                  </span>
                </div>
                {activeCandidate.result.summaryStats ? (
                  <div className="mt-1 flex flex-wrap gap-1.5 text-[10px] font-bold">
                    <span className="rounded bg-white/80 px-1.5 py-0.5 text-emerald-700 border border-emerald-200">
                      {activeCandidate.result.summaryStats.validatedCount} Validated
                    </span>
                    <span className="rounded bg-white/80 px-1.5 py-0.5 text-[#0284C7] border border-[#BAE6FD]">
                      {activeCandidate.result.summaryStats.extractedCount} Extracted
                    </span>
                    {activeCandidate.result.summaryStats.reviewCount > 0 ? (
                      <span className="rounded bg-white/80 px-1.5 py-0.5 text-amber-800 border border-amber-300">
                        {activeCandidate.result.summaryStats.reviewCount} Review
                      </span>
                    ) : null}
                    {activeCandidate.result.summaryStats.conflictCount > 0 ? (
                      <span className="rounded bg-white/80 px-1.5 py-0.5 text-rose-700 border border-rose-300">
                        {activeCandidate.result.summaryStats.conflictCount} Conflict
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {lastFile ? (
                <button
                  type="button"
                  onClick={() => void processFile(lastFile)}
                  className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[11px] font-bold text-[#0F172A] border border-[#CBD5E1] hover:border-[#0EA5E9] cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  {t("retryScan")}
                </button>
              ) : null}
              <span className="inline-flex items-center gap-1 font-mono text-[11px] opacity-80">
                <FileText className="h-3 w-3" />
                {scanData.fileName} ({scanData.pageCount}p)
              </span>
            </div>
          </div>

          {scanData.warning ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-[11px] font-medium text-amber-800">
              {scanData.warning}
            </div>
          ) : null}

          {/* Multi-passport PDF selector */}
          {scanData.multiplePassports && scanData.multiplePassports.length > 1 ? (
            <div className="rounded-lg border border-[#BAE6FD] bg-white p-2.5">
              <p className="text-[11px] font-bold text-[#0F172A] mb-1.5">
                {t("multiPassportPrompt")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {scanData.multiplePassports.map((cand, idx) => (
                  <button
                    key={`${cand.pageNumber}-${cand.passportNumber}`}
                    type="button"
                    onClick={() => switchCandidate(idx)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                      idx === selectedCandidateIdx
                        ? "bg-[#0EA5E9] text-white"
                        : "border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:border-[#0EA5E9]"
                    }`}
                  >
                    Page {cand.pageNumber}: {cand.fullName || "Unknown"} ({cand.passportNumber || "N/A"})
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Manual Overwrite Confirmation Prompt */}
          {pendingOverwriteCandidate ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="font-semibold">{t("overwritePrompt")}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onApplyScan(
                      pendingOverwriteCandidate.candidate,
                      pendingOverwriteCandidate.payload,
                      "fill_empty",
                    );
                    setPendingOverwriteCandidate(null);
                  }}
                  className="rounded border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  {t("fillEmptyOnly")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApplyScan(
                      pendingOverwriteCandidate.candidate,
                      pendingOverwriteCandidate.payload,
                      "overwrite_all",
                    );
                    setPendingOverwriteCandidate(null);
                  }}
                  className="rounded bg-[#0B0F19] px-2.5 py-1 font-bold text-white hover:bg-[#1E293B] cursor-pointer"
                >
                  {t("confirmOverwrite")}
                </button>
              </div>
            </div>
          ) : null}

          {/* Duplicate Passport Warning */}
          {scanData.duplicateMatch ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
                <span>
                  <b>{t("duplicateFound")}:</b> {scanData.duplicateMatch.fullName} (
                  {scanData.duplicateMatch.paxCode} ·{" "}
                  <span className="font-mono">{scanData.duplicateMatch.passportNumber}</span>)
                </span>
              </div>
              <Link
                href={`/travel/passengers/${scanData.duplicateMatch._id}`}
                target="_blank"
                className="font-bold text-rose-700 underline hover:text-rose-900"
              >
                {t("viewExisting")}
              </Link>
            </div>
          ) : null}

          {/* Detected Emergency Contact Offer (never auto-overwrites Passenger mobile blindly) */}
          {activeCandidate.result.detectedEmergencyPhone ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BAE6FD] bg-white px-3 py-2 text-xs">
              <span className="text-[#0F172A]">
                {t("emergencyPhoneDetected")}:{" "}
                <b className="font-mono text-[#0284C7]">{activeCandidate.result.detectedEmergencyPhone}</b>
              </span>
              <button
                type="button"
                onClick={() => onApplyEmergencyPhone(activeCandidate.result.detectedEmergencyPhone!)}
                className="rounded bg-[#E0F2FE] px-2.5 py-1 font-bold text-[#0284C7] hover:bg-[#BAE6FD] cursor-pointer"
              >
                {t("useAsMobile")}
              </button>
            </div>
          ) : null}

          {/* Side-by-side Passport Preview & Portrait Crop Review */}
          <div className="grid gap-3 sm:grid-cols-12 rounded-lg border border-[#E2E8F0] bg-white p-2.5">
            {activeCandidate.pagePreviewDataUrl ? (
              <div className="sm:col-span-7">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    {activeCandidate.bioPagePreviewDataUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewTab("bio")}
                        className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                          previewTab === "bio" ? "bg-[#0B0F19] text-white" : "bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A]"
                        }`}
                      >
                        Bio-Data Page
                      </button>
                    ) : null}
                    {activeCandidate.personalPagePreviewDataUrl ? (
                      <button
                        type="button"
                        onClick={() => setPreviewTab("personal")}
                        className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                          previewTab === "personal" ? "bg-[#0B0F19] text-white" : "bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A]"
                        }`}
                      >
                        Personal Data
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setPreviewTab("full")}
                      className={`rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                        previewTab === "full" ? "bg-[#0B0F19] text-white" : "bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A]"
                      }`}
                    >
                      Original View
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewZoom((z) => Math.max(1, Number((z - 0.35).toFixed(2))))}
                      className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-1 text-[#475569] hover:border-[#0EA5E9] cursor-pointer"
                      title="Zoom Out"
                    >
                      <ZoomOut className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setPreviewZoom(1); setPreviewRotate(0); }}
                      className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-1 text-[#475569] hover:border-[#0EA5E9] cursor-pointer"
                      title="Fit to View"
                    >
                      <Maximize2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewZoom((z) => Math.min(2.75, Number((z + 0.35).toFixed(2))))}
                      className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-1 text-[#475569] hover:border-[#0EA5E9] cursor-pointer"
                      title="Zoom In"
                    >
                      <ZoomIn className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewRotate((r) => (r + 90) % 360)}
                      className="rounded border border-[#E2E8F0] bg-[#F8FAFC] p-1 text-[#475569] hover:border-[#0EA5E9] cursor-pointer"
                      title="Rotate 90°"
                    >
                      <RotateCw className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="max-h-52 w-full overflow-auto rounded border border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-center p-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      previewTab === "bio" && activeCandidate.bioPagePreviewDataUrl
                        ? activeCandidate.bioPagePreviewDataUrl
                        : previewTab === "personal" && activeCandidate.personalPagePreviewDataUrl
                          ? activeCandidate.personalPagePreviewDataUrl
                          : activeCandidate.pagePreviewDataUrl
                    }
                    alt="Scanned passport preview"
                    className="max-h-48 object-contain transition-transform duration-150"
                    style={{
                      transform: `scale(${previewZoom}) rotate(${previewRotate}deg)`,
                      transformOrigin: "center center",
                    }}
                  />
                </div>
              </div>
            ) : null}

            <div className="sm:col-span-5 flex flex-col justify-between">
              <div>
                <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-[#475569]">
                  {t("detectedPortrait")}
                </p>
                {(adjustedPortraitUrl || activeCandidate.suggestedPortraitDataUrl) ? (
                  <div className="flex items-center gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={adjustedPortraitUrl || activeCandidate.suggestedPortraitDataUrl}
                      alt="Passport portrait crop"
                      className="h-24 w-20 rounded border border-[#CBD5E1] object-cover bg-white shrink-0"
                    />
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const portraitSrc =
                            adjustedPortraitUrl || activeCandidate.suggestedPortraitDataUrl;
                          onApplyPortrait(
                            portraitSrc,
                            "image/jpeg",
                            `portrait_${activeCandidate.passportNumber || "pax"}.jpg`,
                          );
                          setPortraitApplied(true);
                        }}
                        className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-bold cursor-pointer ${
                          portraitApplied
                            ? "bg-emerald-600 text-white"
                            : "bg-[#0B0F19] text-white hover:bg-[#1E293B]"
                        }`}
                      >
                        <Check className="h-3 w-3" />
                        {portraitApplied ? t("portraitApplied") : t("confirmPortrait")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCropAdjustOpen((v) => !v)}
                        className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:border-[#0EA5E9] cursor-pointer"
                      >
                        <Crop className="h-3 w-3" />
                        {t("adjustCrop")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5 rounded border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-2.5 text-[11px] text-[#475569]">
                    <p>Portrait photo could not be confidently detected. Use Adjust Crop or upload Passenger Photo manually.</p>
                    {activeCandidate.pagePreviewDataUrl ? (
                      <button
                        type="button"
                        onClick={() => {
                          setCropAdjustOpen((v) => !v);
                          renderAdjustedCrop(cropBox);
                        }}
                        className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:border-[#0EA5E9] cursor-pointer"
                      >
                        <Crop className="h-3 w-3" />
                        {t("adjustCrop")}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>

                {cropAdjustOpen ? (
                  <div className="mt-2 grid grid-cols-2 gap-1.5 rounded border border-[#E2E8F0] bg-[#F8FAFC] p-2 text-[10px]">
                    <label className="flex flex-col">
                      <span className="font-semibold text-[#475569]">X ({cropBox.xPct}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={65}
                        value={cropBox.xPct}
                        onChange={(e) => {
                          const next = { ...cropBox, xPct: Number(e.target.value) };
                          setCropBox(next);
                          renderAdjustedCrop(next);
                        }}
                      />
                    </label>
                    <label className="flex flex-col">
                      <span className="font-semibold text-[#475569]">Y ({cropBox.yPct}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={65}
                        value={cropBox.yPct}
                        onChange={(e) => {
                          const next = { ...cropBox, yPct: Number(e.target.value) };
                          setCropBox(next);
                          renderAdjustedCrop(next);
                        }}
                      />
                    </label>
                    <label className="flex flex-col">
                      <span className="font-semibold text-[#475569]">W ({cropBox.wPct}%)</span>
                      <input
                        type="range"
                        min={15}
                        max={45}
                        value={cropBox.wPct}
                        onChange={(e) => {
                          const next = { ...cropBox, wPct: Number(e.target.value) };
                          setCropBox(next);
                          renderAdjustedCrop(next);
                        }}
                      />
                    </label>
                    <label className="flex flex-col">
                      <span className="font-semibold text-[#475569]">H ({cropBox.hPct}%)</span>
                      <input
                        type="range"
                        min={20}
                        max={75}
                        value={cropBox.hPct}
                        onChange={(e) => {
                          const next = { ...cropBox, hPct: Number(e.target.value) };
                          setCropBox(next);
                          renderAdjustedCrop(next);
                        }}
                      />
                    </label>
                  </div>
                ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
