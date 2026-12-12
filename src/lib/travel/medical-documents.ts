import {
  assertDocumentReadable,
  detectDocumentSignature,
  extensionMatchesMime,
} from "@/lib/travel/document-files";

export const MEDICAL_DOC_KINDS = ["slip", "certificate", "report"] as const;
export type MedicalDocumentKind = (typeof MEDICAL_DOC_KINDS)[number];

export const MEDICAL_DOCUMENT_MAX_BYTES = Number(
  process.env.MEDICAL_DOCUMENT_MAX_BYTES || 10 * 1024 * 1024,
);

const ALLOWED_MEDICAL_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export type ValidatedMedicalDocument = {
  kind: MedicalDocumentKind;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
};

export function validateMedicalDocumentInput(input: {
  kind?: unknown;
  fileName?: unknown;
  claimedMime?: unknown;
  rawBuffer?: Buffer;
  dataUrl?: unknown;
}): ValidatedMedicalDocument {
  const kind = String(input.kind || "").toLowerCase();
  if (!MEDICAL_DOC_KINDS.includes(kind as MedicalDocumentKind)) {
    throw new Error("Invalid medical document type.");
  }

  const originalFileName =
    String(input.fileName || `medical-${kind}`).trim().slice(0, 140) || `medical-${kind}`;

  let buf: Buffer;
  let claimedMime = String(input.claimedMime || "").toLowerCase().trim();

  if (input.rawBuffer) {
    buf = input.rawBuffer;
  } else {
    const rawDataUrl = String(input.dataUrl || "");
    const m = rawDataUrl.match(/^data:([^;,]+);base64,(.+)$/);
    if (!m) {
      throw new Error("Invalid file encoding. Please upload a PDF, JPG, PNG, or WebP file.");
    }
    if (!claimedMime) claimedMime = m[1].toLowerCase().trim();
    buf = Buffer.from(m[2], "base64");
  }

  if (buf.length === 0) {
    throw new Error("Uploaded medical file is empty.");
  }
  if (buf.length > MEDICAL_DOCUMENT_MAX_BYTES) {
    throw new Error("Medical document exceeds the 10MB maximum size limit.");
  }

  const sigMime = detectDocumentSignature(buf);
  if (!sigMime || !ALLOWED_MEDICAL_MIMES.has(sigMime)) {
    throw new Error("Unsupported file. Only PDF, JPG, PNG, or WebP medical documents are accepted.");
  }

  if (
    claimedMime &&
    claimedMime !== sigMime &&
    !(claimedMime === "image/jpg" && sigMime === "image/jpeg")
  ) {
    throw new Error("File content does not match the declared file type.");
  }

  if (!extensionMatchesMime(originalFileName, sigMime)) {
    throw new Error("File extension does not match the actual file content.");
  }

  assertDocumentReadable(buf, sigMime);

  return {
    kind: kind as MedicalDocumentKind,
    originalFileName,
    mimeType: sigMime,
    fileSize: buf.length,
    dataUrl: `data:${sigMime};base64,${buf.toString("base64")}`,
  };
}
