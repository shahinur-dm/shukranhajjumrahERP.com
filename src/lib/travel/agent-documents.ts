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

export type ImageDimensions = { width: number; height: number };

/**
 * Read intrinsic pixel dimensions straight from the container headers.
 * Pure JS on purpose: `sharp` is a native module that is unavailable in
 * serverless runtimes, and a failed import used to be reported as a
 * "corrupted image" even for perfectly valid uploads.
 */
function readJpegDimensions(buf: Buffer): ImageDimensions | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    let marker = buf[i + 1];
    while (marker === 0xff && i + 2 < buf.length) {
      i += 1;
      marker = buf[i + 1];
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    // Entropy-coded data reached without any SOF marker -> unusable JPEG.
    if (marker === 0xd9 || marker === 0xda) return null;
    if (i + 4 > buf.length) return null;
    const segmentLength = buf.readUInt16BE(i + 2);
    const isStartOfFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isStartOfFrame) {
      if (i + 9 > buf.length) return null;
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (segmentLength < 2) return null;
    i += 2 + segmentLength;
  }
  return null;
}

function readWebpDimensions(buf: Buffer): ImageDimensions | null {
  if (buf.length < 30) return null;
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X") {
    return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
  }
  if (chunk === "VP8L") {
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8 ") {
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

export function readImageDimensions(
  buf: Buffer,
  mime: "image/jpeg" | "image/png" | "image/webp",
): ImageDimensions | null {
  if (mime === "image/jpeg") return readJpegDimensions(buf);
  if (mime === "image/webp") return readWebpDimensions(buf);
  if (buf.length < 24) return null;
  if (buf.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** Structural PDF check that works without a PDF engine (pdfjs is too heavy for serverless). */
function assertPdfStructure(buf: Buffer) {
  if (buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("PDF file header is missing. Please upload a valid PDF.");
  }
  const tail = buf.subarray(Math.max(0, buf.length - 2048)).toString("latin1");
  if (!tail.includes("%%EOF")) {
    throw new Error("PDF file looks incomplete or corrupted. Please upload the original PDF.");
  }
  const matches = buf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g);
  if (matches && matches.length > 20) {
    throw new Error("PDF exceeds 20 page limit.");
  }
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
    assertPdfStructure(buf);
  } else {
    const dims = readImageDimensions(buf, sigMime);
    if (!dims) {
      throw new Error(
        "Image file looks incomplete or corrupted. Please upload the original JPG, PNG, or WebP file.",
      );
    }
    const { width: w, height: h } = dims;
    if (w < 40 || h < 40 || w > 10000 || h > 10000) {
      throw new Error("Image dimensions are invalid for identification preview.");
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
