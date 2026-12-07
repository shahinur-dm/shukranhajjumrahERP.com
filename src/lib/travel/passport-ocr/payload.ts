export interface AdditionalPassportEntryPayload {
  key: string;
  label: string;
  value: string;
  page?: number;
  confidence?: number;
  status: "extracted" | "needs_review" | "conflicting" | "verified";
}

const VALID_EXTRACTION_STATUS = new Set([
  "none",
  "partial",
  "completed",
  "needs_review",
  "failed",
]);

const VALID_VALIDATION_STATUS = new Set([
  "not_checked",
  "valid",
  "mrz_valid",
  "needs_review",
  "invalid_check_digit",
]);

const VALID_ENTRY_STATUS = new Set([
  "extracted",
  "needs_review",
  "conflicting",
  "verified",
]);

function normalizeEntryStatus(raw: string): AdditionalPassportEntryPayload["status"] {
  if (raw === "manual_edited" || raw === "verified" || raw === "validated") return "verified";
  if (raw === "not_detected" || raw === "needs_review") return "needs_review";
  if (raw === "conflicting") return "conflicting";
  return VALID_ENTRY_STATUS.has(raw) ? (raw as AdditionalPassportEntryPayload["status"]) : "extracted";
}

function normalizeExtractionStatus(raw: string): string {
  if (raw === "success") return "completed";
  return VALID_EXTRACTION_STATUS.has(raw) ? raw : "none";
}

function normalizeValidationStatus(raw: string): string {
  if (raw === "mrz_validated") return "mrz_valid";
  if (raw === "mrz_partial" || raw === "ocr_only") return "needs_review";
  if (raw === "failed") return "invalid_check_digit";
  return VALID_VALIDATION_STATUS.has(raw) ? raw : "not_checked";
}

export function sanitizeAdditionalPassportData(raw: unknown): AdditionalPassportEntryPayload[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: AdditionalPassportEntryPayload[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.key ?? "").trim().slice(0, 80);
    const label = String(rec.label ?? key).trim().slice(0, 120);
    const value = String(rec.value ?? "").trim().slice(0, 500);
    if (!key && !label && !value) continue;
    const status = normalizeEntryStatus(String(rec.status ?? "extracted"));
    const entry: AdditionalPassportEntryPayload = {
      key: key || label.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
      label: label || key,
      value,
      status,
    };
    if (typeof rec.page === "number" && Number.isFinite(rec.page) && rec.page > 0) {
      entry.page = Math.floor(rec.page);
    }
    if (typeof rec.confidence === "number" && Number.isFinite(rec.confidence)) {
      entry.confidence = Math.max(0, Math.min(1, rec.confidence));
    }
    cleaned.push(entry);
    if (cleaned.length >= 60) break;
  }
  return cleaned;
}

export function extractOptionalPassportPayload(
  body: Record<string, unknown>,
  options?: { partial?: boolean },
): Record<string, unknown> {
  const partial = options?.partial ?? false;
  const out: Record<string, unknown> = {};

  const stringFields = [
    "givenName",
    "surname",
    "placeOfBirth",
    "fatherName",
    "motherName",
    "spouseName",
    "personalNumber",
    "nationalId",
    "passportType",
    "issuingCountry",
    "issuingAuthority",
    "email",
  ] as const;

  for (const field of stringFields) {
    if (!partial || body[field] !== undefined) {
      out[field] = String(body[field] ?? "").trim();
    }
  }

  const upperFields = ["issuingCountryCode", "previousPassportNumber"] as const;
  for (const field of upperFields) {
    if (!partial || body[field] !== undefined) {
      out[field] = String(body[field] ?? "").trim().toUpperCase();
    }
  }

  if (!partial || body.additionalPassportData !== undefined) {
    out.additionalPassportData = sanitizeAdditionalPassportData(body.additionalPassportData);
  }

  if (!partial || body.extractionStatus !== undefined) {
    out.extractionStatus = normalizeExtractionStatus(String(body.extractionStatus ?? "none"));
  }

  if (!partial || body.validationStatus !== undefined) {
    out.validationStatus = normalizeValidationStatus(String(body.validationStatus ?? "not_checked"));
  }

  if (!partial || body.extractionReviewMetadata !== undefined) {
    out.extractionReviewMetadata =
      body.extractionReviewMetadata && typeof body.extractionReviewMetadata === "object" && !Array.isArray(body.extractionReviewMetadata)
        ? body.extractionReviewMetadata
        : {};
  }

  return out;
}
