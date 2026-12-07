import path from "node:path";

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
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

function extensionMatchesMime(fileName: string, sigMime: TicketDocumentMime): boolean {
  const ext = path.extname(fileName || "").toLowerCase();
  if (!ext) return true;
  if (sigMime === "image/jpeg") return ext === ".jpg" || ext === ".jpeg";
  if (sigMime === "image/png") return ext === ".png";
  if (sigMime === "image/webp") return ext === ".webp";
  if (sigMime === "application/pdf") return ext === ".pdf";
  return false;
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

  if (sigMime === "application/pdf") {
    if (buf.length < 32) {
      throw new Error("Uploaded PDF file appears corrupted or incomplete.");
    }
  } else {
    try {
      const sharpMod = await import("sharp");
      const meta = await sharpMod.default(buf).metadata();
      if (!meta.width || !meta.height) {
        throw new Error("Invalid image dimensions.");
      }
    } catch {
      throw new Error("Uploaded ticket image is unreadable or corrupted.");
    }
  }

  const normalizedDataUrl = `data:${sigMime};base64,${buf.toString("base64")}`;

  return {
    originalFileName,
    mimeType: sigMime,
    fileSize: buf.length,
    dataUrl: normalizedDataUrl,
  };
}
