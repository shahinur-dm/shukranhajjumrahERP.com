import {
  assertDocumentReadable,
  detectDocumentSignature,
  extensionMatchesMime,
  type DocumentMime,
} from "@/lib/travel/document-files";

export const AGENT_DOC_TYPES = ["PHOTO", "ID_CARD", "PASSPORT", "PREVIOUS_LEDGER"] as const;
export type AgentDocumentType = (typeof AGENT_DOC_TYPES)[number];

export const AGENT_DOC_SIDES = ["FRONT", "BACK", "COMBINED"] as const;
export type AgentDocumentSide = (typeof AGENT_DOC_SIDES)[number];

export const AGENT_PHOTO_MAX_BYTES = Number(
  process.env.AGENT_PHOTO_MAX_BYTES || 1.5 * 1024 * 1024,
);
export const AGENT_DOCUMENT_MAX_BYTES = Number(
  process.env.AGENT_DOCUMENT_MAX_BYTES || 10 * 1024 * 1024,
);

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_DOC_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

export type ValidatedAgentDocument = {
  documentType: AgentDocumentType;
  documentSide: AgentDocumentSide;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
};

export function detectAgentFileSignature(buf: Buffer): DocumentMime | null {
  return detectDocumentSignature(buf);
}

export async function validateAgentDocumentInput(input: {
  documentType?: unknown;
  documentSide?: unknown;
  fileName?: unknown;
  claimedMime?: unknown;
  rawBuffer?: Buffer;
  dataUrl?: unknown;
}): Promise<ValidatedAgentDocument> {
  const docTypeRaw = String(input.documentType || "").toUpperCase();
  if (!AGENT_DOC_TYPES.includes(docTypeRaw as AgentDocumentType)) {
    throw new Error("Invalid identification document category.");
  }
  const documentType = docTypeRaw as AgentDocumentType;

  const docSideRaw = String(input.documentSide || "COMBINED").toUpperCase();
  const documentSide: AgentDocumentSide = AGENT_DOC_SIDES.includes(docSideRaw as AgentDocumentSide)
    ? (docSideRaw as AgentDocumentSide)
    : "COMBINED";

  const originalFileName =
    String(input.fileName || `${documentType.toLowerCase()}`).trim().slice(0, 140) ||
    `${documentType.toLowerCase()}`;

  let buf: Buffer;
  let claimedMime = String(input.claimedMime || "").toLowerCase().trim();

  if (input.rawBuffer) {
    buf = input.rawBuffer;
  } else {
    const rawDataUrl = String(input.dataUrl || "");
    const m = rawDataUrl.match(/^data:([^;,]+);base64,(.+)$/);
    if (!m) {
      throw new Error("Invalid file encoding. Please upload JPG, PNG, WebP, or PDF.");
    }
    if (!claimedMime) claimedMime = m[1].toLowerCase().trim();
    buf = Buffer.from(m[2], "base64");
  }

  if (buf.length === 0) {
    throw new Error("Uploaded identification file is empty.");
  }

  const maxBytes = documentType === "PHOTO" ? AGENT_PHOTO_MAX_BYTES : AGENT_DOCUMENT_MAX_BYTES;
  if (buf.length > maxBytes) {
    const limitLabel = documentType === "PHOTO" ? "1.5MB" : "10MB";
    throw new Error(`File exceeds the ${limitLabel} maximum size limit.`);
  }

  const sigMime = detectDocumentSignature(buf);
  if (!sigMime) {
    throw new Error("Unsupported or corrupted file. Allowed formats: JPG, JPEG, PNG, WebP, or PDF.");
  }

  if (documentType === "PHOTO" && !ALLOWED_IMAGE_MIMES.has(sigMime)) {
    throw new Error("Agent photo must be a JPG, JPEG, PNG, or WebP image.");
  }
  if (!ALLOWED_DOC_MIMES.has(sigMime)) {
    throw new Error("Unsupported identification file type.");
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

  const finalDataUrl = `data:${sigMime};base64,${buf.toString("base64")}`;
  return {
    documentType,
    documentSide,
    originalFileName,
    mimeType: sigMime,
    fileSize: buf.length,
    dataUrl: finalDataUrl,
  };
}
