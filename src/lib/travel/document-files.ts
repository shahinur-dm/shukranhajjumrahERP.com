import path from "node:path";

export type ImageMime = "image/jpeg" | "image/png" | "image/webp";
export type DocumentMime = ImageMime | "application/pdf";
export type ImageDimensions = { width: number; height: number };

/**
 * Detects the real content type from the file signature (magic bytes).
 * Deliberately dependency-free: native modules such as `sharp` cannot be
 * loaded in serverless runtimes, and a failed import there used to be
 * reported to users as "corrupted file" for perfectly valid uploads.
 */
export function detectDocumentSignature(buf: Buffer): DocumentMime | null {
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

/** Reads intrinsic pixel dimensions from the container header (no decoding). */
export function readImageDimensions(buf: Buffer, mime: ImageMime): ImageDimensions | null {
  if (mime === "image/jpeg") return readJpegDimensions(buf);
  if (mime === "image/webp") return readWebpDimensions(buf);
  if (buf.length < 24) return null;
  if (buf.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

/** Structural PDF check that needs no PDF engine (pdfjs is too heavy for serverless). */
export function assertPdfStructure(buf: Buffer, maxPages = 20) {
  if (buf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("PDF file header is missing. Please upload a valid PDF.");
  }
  const tail = buf.subarray(Math.max(0, buf.length - 2048)).toString("latin1");
  if (!tail.includes("%%EOF")) {
    throw new Error("PDF file looks incomplete or corrupted. Please upload the original PDF.");
  }
  const matches = buf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g);
  if (matches && matches.length > maxPages) {
    throw new Error(`PDF exceeds ${maxPages} page limit.`);
  }
}

export function extensionMatchesMime(fileName: string, sigMime: DocumentMime): boolean {
  const ext = path.extname(fileName || "").toLowerCase();
  if (!ext) return true;
  if (sigMime === "image/jpeg") return ext === ".jpg" || ext === ".jpeg";
  if (sigMime === "image/png") return ext === ".png";
  if (sigMime === "image/webp") return ext === ".webp";
  if (sigMime === "application/pdf") return ext === ".pdf";
  return false;
}

/**
 * Rejects corrupt/incomplete images and PDFs without loading a native image
 * library, so the same check works on a laptop and on Vercel.
 */
export function assertDocumentReadable(buf: Buffer, sigMime: DocumentMime) {
  if (sigMime === "application/pdf") {
    assertPdfStructure(buf);
    return;
  }
  const dims = readImageDimensions(buf, sigMime);
  if (!dims) {
    throw new Error(
      "Image file looks incomplete or corrupted. Please upload the original JPG, PNG, or WebP file.",
    );
  }
  const { width, height } = dims;
  if (width < 40 || height < 40 || width > 10000 || height > 10000) {
    throw new Error("Image dimensions are invalid for this document.");
  }
}
