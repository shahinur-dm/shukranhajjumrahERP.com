import {
  assertDocumentReadable,
  detectDocumentSignature,
  extensionMatchesMime,
} from "@/lib/travel/document-files";

export const FLIGHT_DOCUMENT_MAX_BYTES = Number(
  process.env.FLIGHT_DOCUMENT_MAX_BYTES || 10 * 1024 * 1024,
);

const ALLOWED_MIMES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export type ValidatedFlightDocument = {
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
};

/** Same dependency-free validation used by other travel document uploads. */
export function validateFlightDocumentInput(input: {
  fileName?: unknown;
  claimedMime?: unknown;
  dataUrl?: unknown;
}): ValidatedFlightDocument {
  const originalFileName =
    String(input.fileName || "flight-document").trim().slice(0, 140) || "flight-document";

  let claimedMime = String(input.claimedMime || "").toLowerCase().trim();

  const rawDataUrl = String(input.dataUrl || "");
  const m = rawDataUrl.match(/^data:([^;,]+);base64,(.+)$/);
  if (!m) throw new Error("Invalid file encoding. Please upload a PDF, JPG, PNG, or WebP file.");
  if (!claimedMime) claimedMime = m[1].toLowerCase().trim();
  const buf = Buffer.from(m[2], "base64");

  if (buf.length === 0) throw new Error("Uploaded flight document is empty.");
  if (buf.length > FLIGHT_DOCUMENT_MAX_BYTES) {
    throw new Error("Flight document exceeds the 10MB maximum size limit.");
  }

  const sigMime = detectDocumentSignature(buf);
  if (!sigMime || !ALLOWED_MIMES.has(sigMime)) {
    throw new Error("Unsupported file. Only PDF, JPG, PNG, or WebP flight documents are accepted.");
  }
  if (claimedMime && claimedMime !== sigMime && !(claimedMime === "image/jpg" && sigMime === "image/jpeg")) {
    throw new Error("File content does not match the declared file type.");
  }
  if (!extensionMatchesMime(originalFileName, sigMime)) {
    throw new Error("File extension does not match the actual file content.");
  }

  assertDocumentReadable(buf, sigMime);

  return {
    originalFileName,
    mimeType: sigMime,
    fileSize: buf.length,
    dataUrl: `data:${sigMime};base64,${buf.toString("base64")}`,
  };
}
