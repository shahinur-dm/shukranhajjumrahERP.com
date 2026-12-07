import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { extractMrzCandidates, parseTd3Mrz, type ParsedMrz } from "./mrz";
import {
  mergeAndCrossValidate,
  parseOcrLabeledFields,
  type ExtractedPassportResult,
} from "./fields";

const require = createRequire(import.meta.url);

type SharpFactory = (typeof import("sharp"))["default"];
let cachedSharp: SharpFactory | null | undefined;

async function getSharpSafe(): Promise<SharpFactory | null> {
  if (cachedSharp !== undefined) return cachedSharp;
  try {
    const mod = await import("sharp");
    const fn = ((mod as unknown as { default?: SharpFactory }).default ??
      (mod as unknown as SharpFactory)) as SharpFactory;
    await fn({
      create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 255, b: 255 } },
    })
      .png()
      .toBuffer();
    cachedSharp = fn;
  } catch {
    cachedSharp = null;
  }
  return cachedSharp;
}

export const SCANNER_MAX_FILE_BYTES = Number(
  process.env.PASSPORT_SCAN_MAX_BYTES || 10 * 1024 * 1024,
); // Default 10MB configurable
const MAX_PDF_PAGES = 10;
const MAX_PDF_OCR_PAGES = 5;
const MIN_IMAGE_WIDTH = 200;
const MIN_IMAGE_HEIGHT = 140;
const MAX_IMAGE_DIM = 12000;

export type DetectedMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

export function detectFileSignature(buf: Buffer): DetectedMime | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "image/png";
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  // PDF: %PDF-
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

export type ScannedPassportPageCandidate = {
  pageNumber: number;
  passportNumber: string;
  fullName: string;
  result: ExtractedPassportResult;
  pagePreviewDataUrl: string;
  suggestedPortraitDataUrl: string;
  portraitBox: { xPct: number; yPct: number; wPct: number; hPct: number };
};

export type PassportScanResponse = {
  fileName: string;
  detectedMime: DetectedMime;
  originalBytes: number;
  pageCount: number;
  storedDocumentDataUrl: string;
  storedDocumentMime: string;
  selected: ScannedPassportPageCandidate;
  multiplePassports?: ScannedPassportPageCandidate[];
  warning?: string;
};

function resolveLangPath(): string {
  try {
    const engData = require("@tesseract.js-data/eng") as { langPath: string };
    if (engData?.langPath && fs.existsSync(engData.langPath)) {
      return engData.langPath;
    }
  } catch {
    // fallback below
  }
  const cwdPath = path.resolve(process.cwd(), "node_modules/@tesseract.js-data/eng/4.0.0");
  return fs.existsSync(cwdPath) ? cwdPath : "";
}

function resolveTesseractWorkerPath(): string | undefined {
  const candidates = [
    path.resolve(process.cwd(), "node_modules/tesseract.js/src/worker-script/node/index.js"),
  ];
  try {
    candidates.push(require.resolve("tesseract.js/src/worker-script/node/index.js"));
  } catch {
    // ignore
  }
  return candidates.find((p) => fs.existsSync(p));
}

async function runTesseractOnBuffers(buffers: Buffer[]): Promise<{ text: string; confidence: number }> {
  const { createWorker } = await import("tesseract.js");
  const langPath = resolveLangPath();
  const workerPath = resolveTesseractWorkerPath();
  const worker = await createWorker("eng", 1, {
    ...(langPath ? { langPath } : {}),
    ...(workerPath ? { workerPath } : {}),
    cacheMethod: "none",
  });
  try {
    const texts: string[] = [];
    let confSum = 0;
    let confCount = 0;
    for (const buf of buffers) {
      const res = await worker.recognize(buf);
      if (res.data.text) texts.push(res.data.text);
      if (typeof res.data.confidence === "number" && res.data.text?.trim()) {
        confSum += res.data.confidence;
        confCount += 1;
      }
    }
    return {
      text: texts.join("\n"),
      confidence: confCount > 0 ? confSum / confCount : 0,
    };
  } finally {
    await worker.terminate();
  }
}

async function preprocessWithCanvas(
  inputBuf: Buffer,
  rotateDeg = 0,
): Promise<{
  fullOcrBuf: Buffer;
  mrzOcrBuf: Buffer;
  previewBuf: Buffer;
  portraitBuf: Buffer | null;
  width: number;
  height: number;
}> {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas");
  const img = await loadImage(inputBuf);
  const swap = rotateDeg === 90 || rotateDeg === 270;
  const width = swap ? img.height : img.width;
  const height = swap ? img.width : img.height;

  if (Math.max(width, height) < MIN_IMAGE_WIDTH || Math.min(width, height) < MIN_IMAGE_HEIGHT) {
    throw new Error("image_too_small");
  }
  if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
    throw new Error("image_too_large_dimensions");
  }

  // Render oriented base image onto canvas
  const baseCanvas = createCanvas(width, height);
  const bctx = baseCanvas.getContext("2d");
  bctx.fillStyle = "#FFFFFF";
  bctx.fillRect(0, 0, width, height);
  bctx.save();
  bctx.translate(width / 2, height / 2);
  bctx.rotate((rotateDeg * Math.PI) / 180);
  bctx.drawImage(img, -img.width / 2, -img.height / 2);
  bctx.restore();

  const targetWidth = width < 1200 ? Math.min(1800, Math.round(width * 1.6)) : Math.min(2000, width);
  const targetHeight = Math.max(1, Math.round((height * targetWidth) / width));

  const ocrCanvas = createCanvas(targetWidth, targetHeight);
  const octx = ocrCanvas.getContext("2d");
  octx.drawImage(baseCanvas, 0, 0, targetWidth, targetHeight);

  // Grayscale + contrast normalization for crisp OCR
  const imgData = octx.getImageData(0, 0, targetWidth, targetHeight);
  const px = imgData.data;
  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < px.length; i += 4) {
    const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }
  const span = Math.max(1, maxLum - minLum);
  for (let i = 0; i < px.length; i += 4) {
    const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const norm = Math.max(0, Math.min(255, Math.round(((lum - minLum) / span) * 255)));
    px[i] = norm;
    px[i + 1] = norm;
    px[i + 2] = norm;
  }
  octx.putImageData(imgData, 0, 0);
  const fullOcrBuf = ocrCanvas.toBuffer("image/png");

  // Bottom 38% MRZ strip upscaled ~1.35x
  const mrzTop = Math.max(0, Math.floor(targetHeight * 0.62));
  const mrzH = Math.max(60, targetHeight - mrzTop);
  const mrzOutW = Math.min(2400, Math.round(targetWidth * 1.35));
  const mrzOutH = Math.max(60, Math.round((mrzH * mrzOutW) / targetWidth));
  const mrzCanvas = createCanvas(mrzOutW, mrzOutH);
  const mctx = mrzCanvas.getContext("2d");
  mctx.drawImage(ocrCanvas, 0, mrzTop, targetWidth, mrzH, 0, 0, mrzOutW, mrzOutH);
  const mrzOcrBuf = mrzCanvas.toBuffer("image/png");

  // Compressed preview <1.35MB
  const prevW = Math.min(1600, width);
  const prevH = Math.max(1, Math.round((height * prevW) / width));
  const prevCanvas = createCanvas(prevW, prevH);
  prevCanvas.getContext("2d").drawImage(baseCanvas, 0, 0, prevW, prevH);
  let previewBuf = prevCanvas.toBuffer("image/jpeg", 84);
  if (previewBuf.length > 1_350_000) {
    const smW = Math.min(1200, width);
    const smH = Math.max(1, Math.round((height * smW) / width));
    const smCanvas = createCanvas(smW, smH);
    smCanvas.getContext("2d").drawImage(baseCanvas, 0, 0, smW, smH);
    previewBuf = smCanvas.toBuffer("image/jpeg", 72);
  }

  // Portrait crop (4%-31% x, 18%-70% y)
  let portraitBuf: Buffer | null = null;
  try {
    const pxX = Math.max(0, Math.round(width * 0.04));
    const pxY = Math.max(0, Math.round(height * 0.18));
    const pw = Math.max(60, Math.min(width - pxX, Math.round(width * 0.27)));
    const ph = Math.max(80, Math.min(height - pxY, Math.round(height * 0.52)));
    if (pw >= 60 && ph >= 80) {
      const portCanvas = createCanvas(320, 400);
      portCanvas.getContext("2d").drawImage(baseCanvas, pxX, pxY, pw, ph, 0, 0, 320, 400);
      portraitBuf = portCanvas.toBuffer("image/jpeg", 88);
    }
  } catch {
    portraitBuf = null;
  }

  return { fullOcrBuf, mrzOcrBuf, previewBuf, portraitBuf, width, height };
}

async function preprocessForOcr(inputBuf: Buffer, rotateDeg = 0): Promise<{
  fullOcrBuf: Buffer;
  mrzOcrBuf: Buffer;
  previewBuf: Buffer;
  portraitBuf: Buffer | null;
  width: number;
  height: number;
}> {
  const sharpFn = await getSharpSafe();
  if (!sharpFn) {
    return preprocessWithCanvas(inputBuf, rotateDeg);
  }

  // Always orient via EXIF first, then apply optional manual rotation angle
  let base = sharpFn(inputBuf, { failOn: "error" }).rotate();
  if (rotateDeg !== 0) {
    base = base.rotate(rotateDeg);
  }

  // Normalize max working width for crisp readable OCR without excessive CPU
  const orientedBuf = await base.png().toBuffer();
  const meta = await sharpFn(orientedBuf).metadata();
  const width = meta.width || 0;
  const height = meta.height || 0;

  if (Math.max(width, height) < MIN_IMAGE_WIDTH || Math.min(width, height) < MIN_IMAGE_HEIGHT) {
    throw new Error("image_too_small");
  }
  if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
    throw new Error("image_too_large_dimensions");
  }

  const targetWidth = width < 1200 ? Math.min(1800, Math.round(width * 1.6)) : Math.min(2000, width);
  const fullOcrBuf = await sharpFn(orientedBuf)
    .resize({ width: targetWidth, withoutEnlargement: false })
    .grayscale()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();

  // Extract bottom ~38% strip containing the ICAO MRZ zone and sharpen contrast
  const fullMeta = await sharpFn(fullOcrBuf).metadata();
  const fw = fullMeta.width || targetWidth;
  const fh = fullMeta.height || Math.round(height * (targetWidth / width));
  const mrzTop = Math.max(0, Math.floor(fh * 0.62));
  const mrzHeight = Math.max(60, fh - mrzTop);
  const mrzOcrBuf = await sharpFn(fullOcrBuf)
    .extract({ left: 0, top: mrzTop, width: fw, height: mrzHeight })
    .resize({ width: Math.min(2400, Math.round(fw * 1.35)) })
    .normalize()
    .sharpen({ sigma: 1.4 })
    .png()
    .toBuffer();

  // Compressed preview (<1.4MB) safe for MongoDB storage & UI display while retaining readability
  let previewBuf = await sharpFn(orientedBuf)
    .resize({ width: Math.min(1600, width), withoutEnlargement: true })
    .jpeg({ quality: 84, mozjpeg: true })
    .toBuffer();
  if (previewBuf.length > 1_350_000) {
    previewBuf = await sharpFn(orientedBuf)
      .resize({ width: 1200, withoutEnlargement: true })
      .jpeg({ quality: 72 })
      .toBuffer();
  }

  // Extract printed portrait candidate from left ICAO portrait zone (~4%-31% x ~18%-72%)
  let portraitBuf: Buffer | null = null;
  try {
    const px = Math.max(0, Math.round(width * 0.04));
    const py = Math.max(0, Math.round(height * 0.18));
    const pw = Math.max(60, Math.min(width - px, Math.round(width * 0.27)));
    const ph = Math.max(80, Math.min(height - py, Math.round(height * 0.52)));
    if (pw >= 60 && ph >= 80) {
      portraitBuf = await sharpFn(orientedBuf)
        .extract({ left: px, top: py, width: pw, height: ph })
        .resize({ width: 320, height: 400, fit: "inside" })
        .jpeg({ quality: 88 })
        .toBuffer();
    }
  } catch {
    portraitBuf = null;
  }

  return { fullOcrBuf, mrzOcrBuf, previewBuf, portraitBuf, width, height };
}

function scoreExtraction(ext: ExtractedPassportResult): number {
  let score = 0;
  if (ext.mrz?.detected) score += 30;
  if (ext.mrz?.checks.allValid) score += 50;
  if (ext.fields.passportNumber) score += 20;
  if (ext.fields.fullName) score += 15;
  if (ext.fields.dateOfBirth) score += 10;
  if (ext.fields.passportExpiryDate) score += 10;
  if (ext.fields.nationality) score += 5;
  return score;
}

async function analyzeImagePage(
  imgBuf: Buffer,
  pageNumber: number,
  embeddedPdfText = "",
): Promise<ScannedPassportPageCandidate> {
  const prep0 = await preprocessForOcr(imgBuf, 0);
  const ocr0 = await runTesseractOnBuffers([prep0.fullOcrBuf, prep0.mrzOcrBuf]);
  const combinedText = [embeddedPdfText, ocr0.text].filter(Boolean).join("\n");

  let bestPrep = prep0;
  let bestConfidence = ocr0.confidence;
  let bestResult = extractFromCombinedText(combinedText, bestConfidence, pageNumber);

  // If 0 deg yielded poor signal (<40 score), probe 90 / 180 / 270 degree auto-rotation
  if (scoreExtraction(bestResult) < 40) {
    for (const deg of [90, 270, 180]) {
      const prepRot = await preprocessForOcr(imgBuf, deg);
      const ocrRot = await runTesseractOnBuffers([prepRot.fullOcrBuf, prepRot.mrzOcrBuf]);
      const rotText = [embeddedPdfText, ocrRot.text].filter(Boolean).join("\n");
      const candidate = extractFromCombinedText(rotText, ocrRot.confidence, pageNumber);
      if (scoreExtraction(candidate) > scoreExtraction(bestResult)) {
        bestResult = candidate;
        bestPrep = prepRot;
        bestConfidence = ocrRot.confidence;
      }
      if (bestResult.mrz?.checks.allValid) break;
    }
  }

  return {
    pageNumber,
    passportNumber: bestResult.fields.passportNumber,
    fullName: bestResult.fields.fullName,
    result: bestResult,
    pagePreviewDataUrl: `data:image/jpeg;base64,${bestPrep.previewBuf.toString("base64")}`,
    suggestedPortraitDataUrl: bestPrep.portraitBuf
      ? `data:image/jpeg;base64,${bestPrep.portraitBuf.toString("base64")}`
      : "",
    portraitBox: { xPct: 4, yPct: 18, wPct: 27, hPct: 52 },
  };
}

export function extractFromCombinedText(
  rawText: string,
  ocrConfidence: number,
  pageCount: number,
): ExtractedPassportResult {
  const candidates = extractMrzCandidates(rawText);
  let bestMrz: ParsedMrz | null = null;
  for (const [l1, l2] of candidates) {
    const parsed = parseTd3Mrz(l1, l2);
    if (!bestMrz || (parsed.checks.allValid && !bestMrz.checks.allValid)) {
      bestMrz = parsed;
    }
  }
  const ocrFields = parseOcrLabeledFields(rawText);
  return mergeAndCrossValidate({
    mrz: bestMrz,
    ocr: ocrFields,
    ocrConfidence,
    pageCount,
  });
}

async function processPdfPassport(
  pdfBuf: Buffer,
  fileName: string,
): Promise<PassportScanResponse> {
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const workerFile = path.resolve(
    process.cwd(),
    "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
  );
  pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(workerFile).href;

  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(pdfBuf), verbosity: 0 }).promise;
  const pageCount = pdf.numPages;
  if (pageCount < 1) throw new Error("empty_pdf");
  if (pageCount > MAX_PDF_PAGES) throw new Error("pdf_too_many_pages");

  const pagesToInspect = Math.min(pageCount, MAX_PDF_OCR_PAGES);
  const perPageCandidates: ScannedPassportPageCandidate[] = [];
  const allPageTexts: string[] = [];

  for (let p = 1; p <= pagesToInspect; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const pageText = tc.items
      .map((item) => ("str" in item ? String(item.str || "") : ""))
      .join(" ")
      .replace(/\s{2,}/g, "\n");
    allPageTexts.push(pageText);

    // Render PDF page to raster buffer for OCR + visual preview + portrait crop
    const vp = page.getViewport({ scale: 2.0 });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = canvas.getContext("2d");
    await page.render({
      canvasContext: ctx as unknown as CanvasRenderingContext2D,
      viewport: vp,
      canvas: canvas as unknown as HTMLCanvasElement,
    }).promise;
    const pngBuf = canvas.toBuffer("image/png");

    // Reconstruct newline-separated lines cleanly using text item transforms when text layer exists
    const lineBuckets = new Map<number, string[]>();
    for (const item of tc.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y = "transform" in item && Array.isArray(item.transform) ? Math.round(item.transform[5] / 4) * 4 : 0;
      const arr = lineBuckets.get(y) || [];
      arr.push(String(item.str));
      lineBuckets.set(y, arr);
    }
    const structuredPdfText = Array.from(lineBuckets.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([, parts]) => parts.join(" "))
      .join("\n");

    const cand = await analyzeImagePage(pngBuf, p, structuredPdfText);
    perPageCandidates.push(cand);
  }

  // Group pages by distinct passport number if multi-page PDF contains multiple people
  const distinctByPassport = new Map<string, ScannedPassportPageCandidate[]>();
  for (const c of perPageCandidates) {
    if (c.passportNumber) {
      const list = distinctByPassport.get(c.passportNumber) || [];
      list.push(c);
      distinctByPassport.set(c.passportNumber, list);
    }
  }

  let selected: ScannedPassportPageCandidate;
  let multiplePassports: ScannedPassportPageCandidate[] | undefined;

  if (distinctByPassport.size > 1) {
    // Multiple distinct passport holders found inside one PDF: ask user to pick one!
    const choices: ScannedPassportPageCandidate[] = [];
    for (const group of distinctByPassport.values()) {
      group.sort((a, b) => scoreExtraction(b.result) - scoreExtraction(a.result));
      choices.push(group[0]!);
    }
    selected = choices[0]!;
    multiplePassports = choices;
  } else if (perPageCandidates.length > 1) {
    // Same person across pages (e.g. Page 1 biodata + Page 2 Father/Mother/Emergency) -> merge additional info!
    const sorted = [...perPageCandidates].sort((a, b) => scoreExtraction(b.result) - scoreExtraction(a.result));
    const primary = sorted[0]!;
    for (const other of sorted.slice(1)) {
      const of = other.result.fields;
      const pf = primary.result.fields;
      if (!pf.fatherName && of.fatherName) pf.fatherName = of.fatherName;
      if (!pf.motherName && of.motherName) pf.motherName = of.motherName;
      if (!pf.spouseName && of.spouseName) pf.spouseName = of.spouseName;
      if (!pf.address && of.address) pf.address = of.address;
      if (!pf.previousPassportNumber && of.previousPassportNumber) pf.previousPassportNumber = of.previousPassportNumber;
      for (const extra of other.result.additionalPassportData) {
        if (!primary.result.additionalPassportData.some((e) => e.key === extra.key)) {
          primary.result.additionalPassportData.push(extra);
        }
      }
      if (!primary.result.detectedEmergencyPhone && other.result.detectedEmergencyPhone) {
        primary.result.detectedEmergencyPhone = other.result.detectedEmergencyPhone;
      }
    }
    selected = primary;
  } else {
    selected = perPageCandidates[0]!;
  }

  // Retain original PDF if <= 1.5MB for DB persistence, else store compressed primary page JPEG
  const canKeepRawPdf = pdfBuf.length <= 1_450_000;
  return {
    fileName,
    detectedMime: "application/pdf",
    originalBytes: pdfBuf.length,
    pageCount,
    storedDocumentDataUrl: canKeepRawPdf
      ? `data:application/pdf;base64,${pdfBuf.toString("base64")}`
      : selected.pagePreviewDataUrl,
    storedDocumentMime: canKeepRawPdf ? "application/pdf" : "image/jpeg",
    selected,
    multiplePassports,
    warning:
      pageCount > MAX_PDF_OCR_PAGES
        ? `Only the first ${MAX_PDF_OCR_PAGES} of ${pageCount} pages were scanned.`
        : undefined,
  };
}

export async function processUploadedPassport(
  rawBuf: Buffer,
  fileName: string,
  claimedMime?: string,
): Promise<PassportScanResponse> {
  if (rawBuf.length === 0) throw new Error("empty_file");
  if (rawBuf.length > SCANNER_MAX_FILE_BYTES) {
    throw new Error("file_too_large");
  }

  const sigMime = detectFileSignature(rawBuf);
  if (!sigMime) {
    throw new Error("invalid_file_signature");
  }
  if (claimedMime && claimedMime !== sigMime && !(claimedMime === "image/jpg" && sigMime === "image/jpeg")) {
    throw new Error("mime_mismatch");
  }

  if (sigMime === "application/pdf") {
    return processPdfPassport(rawBuf, fileName);
  }

  const candidate = await analyzeImagePage(rawBuf, 1);
  return {
    fileName,
    detectedMime: sigMime,
    originalBytes: rawBuf.length,
    pageCount: 1,
    storedDocumentDataUrl: candidate.pagePreviewDataUrl,
    storedDocumentMime: "image/jpeg",
    selected: candidate,
  };
}
