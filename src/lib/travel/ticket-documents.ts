import {
  assertDocumentReadable,
  detectDocumentSignature,
  extensionMatchesMime,
} from "@/lib/travel/document-files";

export const TICKET_DOCUMENT_MAX_BYTES = Number(
  process.env.TICKET_DOCUMENT_MAX_BYTES || 10 * 1024 * 1024,
);

const ALLOWED_TICKET_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export type TicketDocumentMime = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

export type ValidatedTicketDocument = {
  originalFileName: string;
  mimeType: TicketDocumentMime;
  fileSize: number;
  dataUrl: string;
};

export function detectTicketFileSignature(buf: Buffer): TicketDocumentMime | null {
  const sig = detectDocumentSignature(buf);
  return sig && ALLOWED_TICKET_MIMES.has(sig) ? sig : null;
}

export async function validateTicketDocumentInput(input: {
  fileName?: unknown;
  claimedMime?: unknown;
  rawBuffer?: Buffer;
  dataUrl?: unknown;
}): Promise<ValidatedTicketDocument> {
  const originalFileName =
    String(input.fileName || "ticket-document").trim().slice(0, 140) || "ticket-document";

  let buf: Buffer;
  let claimedMime = String(input.claimedMime || "").toLowerCase().trim();

  if (input.rawBuffer) {
    buf = input.rawBuffer;
  } else {
    const rawDataUrl = String(input.dataUrl || "");
    const m = rawDataUrl.match(/^data:([^;,]+);base64,(.+)$/);
    if (!m) {
      throw new Error("Invalid file encoding. Please upload a valid PDF, JPG, JPEG, PNG, or WEBP file.");
    }
    if (!claimedMime) claimedMime = m[1].toLowerCase().trim();
    buf = Buffer.from(m[2], "base64");
  }

  if (buf.length === 0) {
    throw new Error("Uploaded ticket file is empty.");
  }

  if (buf.length > TICKET_DOCUMENT_MAX_BYTES) {
    throw new Error("Ticket document exceeds the 10MB maximum size limit.");
  }

  const sigMime = detectTicketFileSignature(buf);
  if (!sigMime || !ALLOWED_TICKET_MIMES.has(sigMime)) {
    throw new Error("Unsupported ticket file. Only PDF, JPG, JPEG, PNG, or WEBP files are accepted.");
  }

  if (claimedMime && claimedMime !== sigMime) {
    if (!(claimedMime === "image/jpg" && sigMime === "image/jpeg")) {
      throw new Error("File signature does not match the declared file type.");
    }
  }

  if (!extensionMatchesMime(originalFileName, sigMime)) {
    throw new Error("File extension does not match the detected ticket document content.");
  }

  assertDocumentReadable(buf, sigMime);

  const normalizedDataUrl = `data:${sigMime};base64,${buf.toString("base64")}`;

  return {
    originalFileName,
    mimeType: sigMime,
    fileSize: buf.length,
    dataUrl: normalizedDataUrl,
  };
}
