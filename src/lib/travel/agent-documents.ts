import { pathToFileURL } from "node:url";
import path from "node:path";

export const AGENT_DOC_TYPES = ["PHOTO", "ID_CARD", "PASSPORT"] as const;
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

export function detectAgentFileSignature(
  buf: Buffer,
): "image/jpeg" | "image/png" | "image/webp" | "application/pdf" | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

function validateExtensionMatchesMime(fileName: string, sigMime: string): boolean {
  const ext = path.extname(fileName || "").toLowerCase();
  if (!ext) return true;
  if (sigMime === "image/jpeg") return ext === ".jpg" || ext === ".jpeg";
  if (sigMime === "image/png") return ext === ".png";
  if (sigMime === "image/webp") return ext === ".webp";
  if (sigMime === "application/pdf") return ext === ".pdf";
  return false;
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

  const sigMime = detectAgentFileSignature(buf);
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

  if (!validateExtensionMatchesMime(originalFileName, sigMime)) {
    throw new Error("File extension does not match the actual file content.");
  }

  // Deep structural validation: image dimensions OR valid PDF page structure
  if (sigMime === "application/pdf") {
    try {
      const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const workerFile = path.resolve(
        process.cwd(),
        "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      );
      pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(workerFile).href;
      const doc = await pdfjsLib.getDocument({
        data: new Uint8Array(buf),
        disableFontFace: true,
        verbosity: 0,
      }).promise;
      if (doc.numPages < 1 || doc.numPages > 20) {
        throw new Error(doc.numPages < 1 ? "PDF file contains no pages." : "PDF exceeds 20 page limit.");
      }
    } catch (err) {
      if (err instanceof Error && (err.message.includes("no pages") || err.message.includes("20 page"))) {
        throw err;
      }
      throw new Error("Corrupted or unreadable PDF file.");
    }
  } else {
    try {
      const { default: sharp } = await import("sharp");
      const meta = await sharp(buf, { failOn: "error" }).metadata();
      const w = meta.width || 0;
      const h = meta.height || 0;
      if (w < 40 || h < 40 || w > 10000 || h > 10000) {
        throw new Error("Image dimensions are invalid for identification preview.");
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("dimensions")) {
        throw err;
      }
      throw new Error("Corrupted or invalid image file.");
    }
  }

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
