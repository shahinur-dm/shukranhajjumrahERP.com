import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { recordTravelAudit } from "@/lib/travel/defaults";
import { requireTravelPermission } from "@/lib/travel/rbac";
import { Passenger } from "@/models/travel";

export const runtime = "nodejs";
export const maxDuration = 60;

const SCANNER_MAX_FILE_BYTES = Number(
  process.env.PASSPORT_SCAN_MAX_BYTES || 10 * 1024 * 1024,
);

// Simple sliding-window rate limiter per authenticated user (default 40 scans / 5 mins)
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX = Number(process.env.PASSPORT_SCAN_RATE_LIMIT || 40);
const scanTimestamps = new Map<string, number[]>();

function checkScanRateLimit(userId: string): boolean {
  const now = Date.now();
  const prev = (scanTimestamps.get(userId) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (prev.length >= RATE_LIMIT_MAX) {
    scanTimestamps.set(userId, prev);
    return false;
  }
  prev.push(now);
  scanTimestamps.set(userId, prev);
  return true;
}

export async function GET() {
  const { error } = await requireTravelPermission("travel:passengers.create");
  if (error) return error;
  const { warmUpOcrWorkers } = await import("@/lib/travel/passport-ocr/processor");
  void warmUpOcrWorkers();
  return NextResponse.json({ ok: true, warmed: true });
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireTravelPermission("travel:passengers.create");
  if (error || !session) return error!;

  if (!checkScanRateLimit(session.id)) {
    return NextResponse.json(
      { error: "rate_limited", message: "Too many passport scan requests. Please wait a moment and try again." },
      { status: 429 },
    );
  }

  try {
    const contentLength = Number(req.headers.get("content-length") || 0);
    if (contentLength > SCANNER_MAX_FILE_BYTES + 4096) {
      return NextResponse.json(
        {
          error: "file_too_large",
          message: `Passport file exceeds the ${Math.round(SCANNER_MAX_FILE_BYTES / (1024 * 1024))}MB limit.`,
        },
        { status: 400 },
      );
    }

    const contentType = req.headers.get("content-type") || "";
    let rawBuf: Buffer;
    let fileName = "passport";
    let claimedMime = "";

    if (contentType.includes("multipart/form-data")) {
      let formData: FormData;
      try {
        formData = await req.formData();
      } catch {
        return NextResponse.json(
          {
            error: "file_too_large",
            message: `Could not read upload. Ensure file is a valid image or PDF under ${Math.round(SCANNER_MAX_FILE_BYTES / (1024 * 1024))}MB.`,
          },
          { status: 400 },
        );
      }
      const file = formData.get("file");
      if (!file || !(file instanceof File)) {
        return NextResponse.json({ error: "file_required", message: "Please select a passport file." }, { status: 400 });
      }
      if (file.size > SCANNER_MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: "file_too_large", message: `Passport file exceeds the ${Math.round(SCANNER_MAX_FILE_BYTES / (1024 * 1024))}MB limit.` },
          { status: 400 },
        );
      }
      fileName = file.name.slice(0, 120);
      claimedMime = file.type || "";
      rawBuf = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json().catch(() => ({}));
      const dataUrl = String(body.dataUrl || "");
      fileName = String(body.fileName || "passport").slice(0, 120);
      const m = dataUrl.match(/^data:([^;,]+);base64,(.+)$/);
      if (!m) {
        return NextResponse.json({ error: "invalid_file_format", message: "Invalid uploaded file encoding." }, { status: 400 });
      }
      claimedMime = m[1];
      rawBuf = Buffer.from(m[2], "base64");
    }

    const { processUploadedPassport, warmUpOcrWorkers } = await import("@/lib/travel/passport-ocr/processor");
    void warmUpOcrWorkers();
    const scan = await processUploadedPassport(rawBuf, fileName, claimedMime);

    await connectDB();
    // Live duplicate passport check without returning sensitive documents
    const extractedPp = scan.selected.passportNumber;
    let duplicateMatch: { _id: string; paxCode: string; fullName: string; passportNumber: string } | null = null;
    if (extractedPp) {
      const dup = await Passenger.findOne({ passportNumber: extractedPp, isDeleted: false })
        .select("_id paxCode fullName passportNumber")
        .lean() as { _id: unknown; paxCode: string; fullName: string; passportNumber: string } | null;
      if (dup) {
        duplicateMatch = {
          _id: String(dup._id),
          paxCode: dup.paxCode,
          fullName: dup.fullName,
          passportNumber: dup.passportNumber,
        };
      }
    }

    // Record anonymized audit event (never log raw PII / passport numbers / OCR text)
    await recordTravelAudit({
      module: "passengers",
      entityType: "PassportScan",
      entityId: String(session.id),
      action: "scan_passport",
      summary: `Passport OCR scan completed (${scan.selected.result.extractionStatus}, ${scan.selected.result.validationStatus})`,
      meta: {
        mime: scan.detectedMime,
        pages: scan.pageCount,
        extractionStatus: scan.selected.result.extractionStatus,
        validationStatus: scan.selected.result.validationStatus,
        duplicateDetected: Boolean(duplicateMatch),
      },
      actorId: session.id,
      actorName: session.name,
    });

    return NextResponse.json({
      success: true,
      message: "Passport scanned successfully.",
      data: {
        ...scan,
        duplicateMatch,
      },
    });
  } catch (err) {
    const code = err instanceof Error ? err.message : "scan_failed";
    const statusMap: Record<string, { status: number; message: string }> = {
      empty_file: { status: 400, message: "Uploaded file is empty." },
      file_too_large: {
        status: 400,
        message: `File exceeds ${Math.round(SCANNER_MAX_FILE_BYTES / (1024 * 1024))}MB limit.`,
      },
      invalid_file_signature: {
        status: 400,
        message: "Unsupported or corrupted file. Upload JPG, PNG, WebP, or PDF.",
      },
      mime_mismatch: {
        status: 400,
        message: "File content does not match the declared file type.",
      },
      image_too_small: {
        status: 400,
        message: "Image resolution is too low to read passport text. Upload a clearer image.",
      },
      image_too_large_dimensions: {
        status: 400,
        message: "Image dimensions exceed supported maximum size.",
      },
      empty_pdf: { status: 400, message: "Uploaded PDF contains no pages." },
      pdf_too_many_pages: {
        status: 400,
        message: "PDF exceeds maximum 10 pages. Upload only passport bio/back pages.",
      },
    };
    const mapped = statusMap[code];
    if (mapped) {
      return NextResponse.json(
        {
          success: false,
          error: code,
          errorDetail: { code, message: mapped.message },
          message: mapped.message,
        },
        { status: mapped.status },
      );
    }
    console.error("[scan-passport] processing error:", code.slice(0, 120));
    const fallbackMessage =
      "Unable to read this passport clearly. Upload a clearer image or enter the details manually.";
    return NextResponse.json(
      {
        success: false,
        error: "ocr_processing_error",
        errorDetail: { code: "PASSPORT_SCAN_FAILED", message: fallbackMessage },
        message: fallbackMessage,
      },
      { status: 422 },
    );
  }
}
