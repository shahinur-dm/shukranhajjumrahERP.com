import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import {
  assessPortraitCandidatePlausibility,
  detectBrightPaperBounds,
  extractWordsAndLines,
  segmentPassportLayout,
  trimPortraitBorders,
  type OcrWordBox,
  type PixelRect,
  type SegmentedPassportLayout,
} from "./layout";
import { extractMrzCandidates, parseTd3Mrz, type ParsedMrz } from "./mrz";
import {
  extractBioFieldsFromBoxes,
  extractPersonalFieldsFromBoxes,
  extractVisualFallbackFields,
  mergeAndCrossValidate,
  mergeExtractedFields,
  parseOcrLabeledFields,
  type ExtractedPassportResult,
  type OcrExtractedFields,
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
);
const MAX_PDF_PAGES = 10;
const MAX_PDF_OCR_PAGES = 5;
const MIN_IMAGE_WIDTH = 200;
const MIN_IMAGE_HEIGHT = 140;
const MAX_IMAGE_DIM = 12000;

export type DetectedMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

export function detectFileSignature(buf: Buffer): DetectedMime | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buf.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
}

export type ScannedPassportPageCandidate = {
  pageNumber: number;
  passportNumber: string;
  fullName: string;
  result: ExtractedPassportResult;
  pagePreviewDataUrl: string;
  bioPagePreviewDataUrl?: string;
  personalPagePreviewDataUrl?: string;
  layoutMode?: SegmentedPassportLayout["mode"];
  suggestedPortraitDataUrl: string;
  portraitPlausible: boolean;
  portraitBox: { xPct: number; yPct: number; wPct: number; hPct: number };
};

export type OcrStageDiagnostics = {
  totalMs: number;
  pdfDecodeMs: number;
  pdfRenderMs: number;
  workerInitMs: number;
  preprocessMs: number;
  coarseOcrMs: number;
  orientationProbes: number;
  pageSegmentMs: number;
  bioOcrMs: number;
  mrzOcrMs: number;
  personalOcrMs: number;
  portraitMs: number;
  validationMs: number;
  ocrPasses: number;
  pagesProcessed: number;
  imageWidth: number;
  imageHeight: number;
  paperRect: PixelRect;
  bioRect: PixelRect;
  mrzRect: PixelRect;
  coarseWords: number;
  bioWords: number;
  personalWords: number;
  mrzCandidatePairs: number;
  coarseConfidence: number;
  bioConfidence: number;
  detectedFieldCount: number;
  acceptedFieldCount: number;
  rejectedFieldCount: number;
  rejectionReasons: string[];
  failureStage?: string;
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
  diagnostics?: OcrStageDiagnostics;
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

async function createLocalTesseractWorker() {
  const { createWorker } = await import("tesseract.js");
  const langPath = resolveLangPath();
  const workerPath = resolveTesseractWorkerPath();
  return createWorker("eng", 1, {
    ...(langPath ? { langPath } : {}),
    ...(workerPath ? { workerPath } : {}),
    cacheMethod: "none",
  });
}

type WorkerType = Awaited<ReturnType<typeof createLocalTesseractWorker>>;

// Warm singleton OCR worker + mutex queue (eliminates per-scan WASM/model reload overhead)
let sharedWorkerPromise: Promise<WorkerType> | null = null;
let workerQueue: Promise<unknown> = Promise.resolve();

async function getOrInitSharedWorker(): Promise<WorkerType> {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = createLocalTesseractWorker().catch((err) => {
      sharedWorkerPromise = null;
      throw err;
    });
  }
  return sharedWorkerPromise;
}

async function withSharedOcrWorker<T>(fn: (worker: WorkerType) => Promise<T>): Promise<T> {
  const prev = workerQueue;
  let release!: () => void;
  workerQueue = new Promise<void>((r) => {
    release = r;
  });
  await prev;
  try {
    const worker = await getOrInitSharedWorker();
    return await fn(worker);
  } catch (err) {
    // Reset corrupted worker instance so subsequent scans self-heal
    const broken = sharedWorkerPromise;
    sharedWorkerPromise = null;
    if (broken) {
      broken.then((w) => w.terminate().catch(() => undefined)).catch(() => undefined);
    }
    throw err;
  } finally {
    release();
  }
}

async function recognizeWithBoxes(
  worker: WorkerType,
  buf: Buffer,
  options?: { psm?: string; whitelist?: string },
) {
  if (options?.psm || options?.whitelist !== undefined) {
    await worker.setParameters({
      ...(options.psm ? { tessedit_pageseg_mode: options.psm as never } : {}),
      tessedit_char_whitelist: options.whitelist ?? "",
    });
  }
  const res = await worker.recognize(buf, {}, { text: true, blocks: true });
  return extractWordsAndLines(res.data);
}

/**
 * Decode, orient (EXIF + optional degrees), validate bounds, and expose RGBA + cropping helpers
 * cleanly via sharp or @napi-rs/canvas fallback.
 */
async function loadOrientedRaster(inputBuf: Buffer, rotateDeg = 0): Promise<{
  width: number;
  height: number;
  orientedPng: Buffer;
  rgba: Uint8Array;
  cropOcrVariants: (
    rect: PixelRect,
    opts: { targetWidth: number; gammaContrast?: boolean; redSharpen?: boolean },
  ) => Promise<{ kind: string; buf: Buffer; w: number; h: number }[]>;
  cropJpeg: (
    rect: PixelRect,
    maxW: number,
    quality?: number,
  ) => Promise<{ buf: Buffer; rgba: Uint8Array; w: number; h: number }>;
  makePreviewJpeg: (maxW?: number) => Promise<Buffer>;
}> {
  const sharpFn = await getSharpSafe();

  if (sharpFn) {
    let base = sharpFn(inputBuf, { failOn: "error" }).rotate();
    if (rotateDeg !== 0) base = base.rotate(rotateDeg);
    const orientedPng = await base.png().toBuffer();
    const meta = await sharpFn(orientedPng).metadata();
    const width = meta.width || 0;
    const height = meta.height || 0;

    if (Math.max(width, height) < MIN_IMAGE_WIDTH || Math.min(width, height) < MIN_IMAGE_HEIGHT) {
      throw new Error("image_too_small");
    }
    if (width > MAX_IMAGE_DIM || height > MAX_IMAGE_DIM) {
      throw new Error("image_too_large_dimensions");
    }

    const { data: rgba } = await sharpFn(orientedPng)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const cropOcrVariants = async (
      rect: PixelRect,
      opts: { targetWidth: number; gammaContrast?: boolean; redSharpen?: boolean },
    ) => {
      const variants: { kind: string; buf: Buffer; w: number; h: number }[] = [];
      const w = Math.max(10, Math.min(width - rect.left, Math.round(rect.width)));
      const h = Math.max(10, Math.min(height - rect.top, Math.round(rect.height)));
      const scaleW = Math.min(2400, Math.max(w, opts.targetWidth));
      const outH = Math.max(10, Math.round((h * scaleW) / w));

      // Variant 1: Gentle Lanczos grayscale + normalize (keeps clean letter shapes without halo noise)
      const gentle = await sharpFn(orientedPng)
        .extract({ left: rect.left, top: rect.top, width: w, height: h })
        .resize({ width: scaleW, kernel: "lanczos3", withoutEnlargement: false })
        .grayscale()
        .normalize()
        .png()
        .toBuffer();
      variants.push({ kind: "gentle", buf: gentle, w: scaleW, h: outH });

      // Variant 2: Cubic gamma-contrast enhancement (proven on blurry/low-res MRZ strips without destructive binary threshold)
      if (opts.gammaContrast) {
        const gammaBuf = await sharpFn(orientedPng)
          .extract({ left: rect.left, top: rect.top, width: w, height: h })
          .resize({ width: scaleW, kernel: "cubic", withoutEnlargement: false })
          .grayscale()
          .gamma(1.38)
          .linear(1.55, -50)
          .png()
          .toBuffer();
        variants.push({ kind: "gamma", buf: gammaBuf, w: scaleW, h: outH });
      }

      // Variant 3: Red channel + mild sharpen (cuts through cyan/blue/green security inks & holograms)
      if (opts.redSharpen) {
        const redBuf = await sharpFn(orientedPng)
          .extract({ left: rect.left, top: rect.top, width: w, height: h })
          .extractChannel("red")
          .resize({ width: scaleW, kernel: "lanczos3", withoutEnlargement: false })
          .normalize()
          .sharpen({ sigma: 0.9 })
          .png()
          .toBuffer();
        variants.push({ kind: "red_sharpen", buf: redBuf, w: scaleW, h: outH });
      }
      return variants;
    };

    const cropJpeg = async (rect: PixelRect, maxW: number, quality = 88) => {
      const w = Math.max(10, Math.min(width - rect.left, Math.round(rect.width)));
      const h = Math.max(10, Math.min(height - rect.top, Math.round(rect.height)));
      const outW = Math.min(maxW, w);
      const { data: rawData, info } = await sharpFn(orientedPng)
        .extract({ left: rect.left, top: rect.top, width: w, height: h })
        .resize({ width: outW, withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const buf = await sharpFn(orientedPng)
        .extract({ left: rect.left, top: rect.top, width: w, height: h })
        .resize({ width: outW, withoutEnlargement: true })
        .jpeg({ quality, mozjpeg: true })
        .toBuffer();
      return { buf, rgba: rawData, w: info.width, h: info.height };
    };

    const makePreviewJpeg = async (maxW = 1800) => {
      let buf = await sharpFn(orientedPng)
        .resize({ width: Math.min(maxW, width), withoutEnlargement: true })
        .jpeg({ quality: 86, mozjpeg: true })
        .toBuffer();
      if (buf.length > 1_350_000) {
        buf = await sharpFn(orientedPng)
          .resize({ width: 1300, withoutEnlargement: true })
          .jpeg({ quality: 74 })
          .toBuffer();
      }
      return buf;
    };

    return { width, height, orientedPng, rgba, cropOcrVariants, cropJpeg, makePreviewJpeg };
  }

  // Fallback: pure @napi-rs/canvas (Skia) pipeline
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

  const baseCanvas = createCanvas(width, height);
  const bctx = baseCanvas.getContext("2d");
  bctx.fillStyle = "#FFFFFF";
  bctx.fillRect(0, 0, width, height);
  bctx.save();
  bctx.translate(width / 2, height / 2);
  bctx.rotate((rotateDeg * Math.PI) / 180);
  bctx.drawImage(img, -img.width / 2, -img.height / 2);
  bctx.restore();
  const orientedPng = baseCanvas.toBuffer("image/png");
  const rgba = new Uint8Array(bctx.getImageData(0, 0, width, height).data);

  const cropOcrVariants = async (
    rect: PixelRect,
    opts: { targetWidth: number; gammaContrast?: boolean; redSharpen?: boolean },
  ) => {
    const w = Math.max(10, Math.min(width - rect.left, Math.round(rect.width)));
    const h = Math.max(10, Math.min(height - rect.top, Math.round(rect.height)));
    const outW = Math.min(2400, Math.max(w, opts.targetWidth));
    const outH = Math.max(10, Math.round((h * outW) / w));

    const makeCanvasGray = (contrastMul: number, useRedOnly: boolean) => {
      const c = createCanvas(outW, outH);
      const ctx = c.getContext("2d");
      ctx.drawImage(baseCanvas, rect.left, rect.top, w, h, 0, 0, outW, outH);
      const id = ctx.getImageData(0, 0, outW, outH);
      const d = id.data;
      let minL = 255;
      let maxL = 0;
      for (let i = 0; i < d.length; i += 4) {
        const lum = useRedOnly ? d[i]! : 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
        if (lum < minL) minL = lum;
        if (lum > maxL) maxL = lum;
      }
      const span = Math.max(1, maxL - minL);
      for (let i = 0; i < d.length; i += 4) {
        const lum = useRedOnly ? d[i]! : 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
        let val = ((lum - minL) / span) * 255;
        if (contrastMul !== 1) val = (val - 128) * contrastMul + 128;
        const c8 = Math.max(0, Math.min(255, Math.round(val)));
        d[i] = c8;
        d[i + 1] = c8;
        d[i + 2] = c8;
      }
      ctx.putImageData(id, 0, 0);
      return c.toBuffer("image/png");
    };

    const variants: { kind: string; buf: Buffer; w: number; h: number }[] = [
      { kind: "gentle", buf: makeCanvasGray(1.0, false), w: outW, h: outH },
    ];
    if (opts.gammaContrast) variants.push({ kind: "gamma", buf: makeCanvasGray(1.45, false), w: outW, h: outH });
    if (opts.redSharpen) variants.push({ kind: "red_sharpen", buf: makeCanvasGray(1.25, true), w: outW, h: outH });
    return variants;
  };

  const cropJpeg = async (rect: PixelRect, maxW: number, quality = 88) => {
    const w = Math.max(10, Math.min(width - rect.left, Math.round(rect.width)));
    const h = Math.max(10, Math.min(height - rect.top, Math.round(rect.height)));
    const outW = Math.min(maxW, w);
    const outH = Math.max(1, Math.round((h * outW) / w));
    const c = createCanvas(outW, outH);
    const ctx = c.getContext("2d");
    ctx.drawImage(baseCanvas, rect.left, rect.top, w, h, 0, 0, outW, outH);
    const rawData = new Uint8Array(ctx.getImageData(0, 0, outW, outH).data);
    return { buf: c.toBuffer("image/jpeg", quality), rgba: rawData, w: outW, h: outH };
  };

  const makePreviewJpeg = async (maxW = 1800) => {
    const outW = Math.min(maxW, width);
    const outH = Math.max(1, Math.round((height * outW) / width));
    const c = createCanvas(outW, outH);
    c.getContext("2d").drawImage(baseCanvas, 0, 0, outW, outH);
    let buf = c.toBuffer("image/jpeg", 86);
    if (buf.length > 1_350_000) {
      const smW = Math.min(1250, width);
      const smH = Math.max(1, Math.round((height * smW) / width));
      const sc = createCanvas(smW, smH);
      sc.getContext("2d").drawImage(baseCanvas, 0, 0, smW, smH);
      buf = sc.toBuffer("image/jpeg", 74);
    }
    return buf;
  };

  return { width, height, orientedPng, rgba, cropOcrVariants, cropJpeg, makePreviewJpeg };
}

function scoreMrzCandidate(m: ParsedMrz): number {
  let s = 0;
  if (m.checks.passportNumberValid) s += 35;
  if (m.checks.dobValid) s += 30;
  if (m.checks.expiryValid) s += 30;
  if (m.checks.compositeValid) s += 20;
  if (m.checks.issuingCountryValid) s += 15;
  if (m.checks.nationalityValid) s += 15;
  if (m.checks.nameClean) s += 25;
  if (!m.nameHasNoise) s += 10;
  const cleanedSeparator = m.rawLine1.slice(5).replace(/<[KL]<[KL]?/g, "<<");
  if (/<[KL][A-Z]/.test(cleanedSeparator)) s -= 8;
  return s;
}

function pickBestMrzFromText(rawText: string): ParsedMrz | null {
  const candidates = extractMrzCandidates(rawText);
  let best: ParsedMrz | null = null;
  for (const [l1, l2] of candidates) {
    const parsed = parseTd3Mrz(l1, l2);
    // Reject standalone Line-2 candidates unless >= 2 independent ICAO check digits validate cleanly
    if (!l1.trim()) {
      const checkHits = [
        parsed.checks.passportNumberValid,
        parsed.checks.dobValid,
        parsed.checks.expiryValid,
        parsed.checks.compositeValid,
      ].filter(Boolean).length;
      if (checkHits < 2) continue;
    }
    if (!best || scoreMrzCandidate(parsed) > scoreMrzCandidate(best)) {
      best = parsed;
    }
  }
  return best;
}

function scoreLayoutPassText(text: string): number {
  let s = 0;
  if (/PASSPORT|REPUBLIC|BANGLADESH/i.test(text)) s += 20;
  if (/SURNAME|GIVEN\s*NAME/i.test(text)) s += 20;
  if (/DATE\s*OF\s*(?:BIRTH|EXPIRY|ISSUE)/i.test(text)) s += 15;
  if (/PERSONAL\s*DATA|FATHER'?S?\s*NAME|EMERGENCY/i.test(text)) s += 15;
  if (/\d{1,2}\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s+\d{4}/i.test(text)) s += 15;
  const bestMrz = pickBestMrzFromText(text);
  if (bestMrz) s += 25 + scoreMrzCandidate(bestMrz);
  return s;
}

function scoreFinalResult(ext: ExtractedPassportResult): number {
  let s = 0;
  if (ext.mrz?.checks.allValid) s += 80;
  else if (ext.mrz?.checks.passportNumberValid) s += 35;
  if (ext.fields.passportNumber) s += 25;
  if (ext.fields.fullName) s += 20;
  if (ext.fields.dateOfBirth) s += 15;
  if (ext.fields.passportExpiryDate) s += 15;
  if (ext.fields.passportIssueDate) s += 10;
  if (ext.fields.issuingAuthority) s += 10;
  if (ext.fields.fatherName) s += 10;
  if (ext.fields.motherName) s += 10;
  s += ext.summaryStats.validatedCount * 6 - ext.summaryStats.conflictCount * 10;
  return s;
}

function rescaleWords(
  words: OcrWordBox[],
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): OcrWordBox[] {
  const sx = dstW / Math.max(1, srcW);
  const sy = dstH / Math.max(1, srcH);
  return words.map((w) => ({
    ...w,
    x0: w.x0 * sx,
    x1: w.x1 * sx,
    y0: w.y0 * sy,
    y1: w.y1 * sy,
  }));
}

const SCAN_SOFT_BUDGET_MS = 22_000;

async function analyzeImagePage(
  imgBuf: Buffer,
  pageNumber: number,
  embeddedPdfText = "",
): Promise<{
  candidate: ScannedPassportPageCandidate;
  rawExtractedFields: OcrExtractedFields;
  mrz: ParsedMrz | null;
  confidence: number;
  diag: OcrStageDiagnostics;
}> {
  return withSharedOcrWorker(async (worker) => {
    const tStart = performance.now();
    const workerInitMs = 0; // Amortized via shared singleton worker
    let preprocessMs = 0;
    let coarseOcrMs = 0;
    let orientationProbes = 0;
    let bioOcrMs = 0;
    let mrzOcrMs = 0;
    let personalOcrMs = 0;
    let ocrPasses = 0;
    let bioWordsCount = 0;
    let personalWordsCount = 0;
    let mrzCandidatePairs = 0;
    const rejectionReasons: string[] = [];

    // Stage 1: Fast Upright-First Coarse Pass (~1150px) — probe rotations ONLY if document does not read horizontally
    const tPre0 = performance.now();
    let raster = await loadOrientedRaster(imgBuf, 0);
    let paperRect = detectBrightPaperBounds(raster.rgba, raster.width, raster.height);

    const coarseVariants0 = await raster.cropOcrVariants(paperRect, {
      targetWidth: Math.min(1450, Math.max(900, paperRect.width)),
    });
    preprocessMs += Math.round(performance.now() - tPre0);

    const tC0 = performance.now();
    const coarseRes0 = await recognizeWithBoxes(worker, coarseVariants0[0]!.buf, { psm: "3", whitelist: "" });
    coarseOcrMs += Math.round(performance.now() - tC0);
    ocrPasses += 1;
    let bestCoarseWords = rescaleWords(
      coarseRes0.words,
      coarseVariants0[0]!.w,
      coarseVariants0[0]!.h,
      paperRect.width,
      paperRect.height,
    ).map((w) => ({
      ...w,
      x0: w.x0 + paperRect.left,
      x1: w.x1 + paperRect.left,
      y0: w.y0 + paperRect.top,
      y1: w.y1 + paperRect.top,
    }));
    let bestCoarseText = coarseRes0.text;
    let bestCoarseConf = coarseRes0.confidence;
    let bestLayoutScore = scoreLayoutPassText([embeddedPdfText, coarseRes0.text].filter(Boolean).join("\n"));

    const buildLines = (ws: OcrWordBox[], conf: number) => {
      const m = new Map<number, OcrWordBox[]>();
      for (const w of ws) {
        const arr = m.get(w.lineIdx) || [];
        arr.push(w);
        m.set(w.lineIdx, arr);
      }
      return Array.from(m.values()).map((items) => ({
        text: items.map((w) => w.text).join(" "),
        x0: Math.min(...items.map((w) => w.x0)),
        x1: Math.max(...items.map((w) => w.x1)),
        y0: Math.min(...items.map((w) => w.y0)),
        y1: Math.max(...items.map((w) => w.y1)),
        confidence: conf,
        words: items,
      }));
    };

    const coarseLines0 = buildLines(bestCoarseWords, bestCoarseConf);
    const horizLines0 = coarseLines0.filter((l) => (l.x1 - l.x0) > (l.y1 - l.y0) * 1.4).length;
    const isAlreadyUpright =
      bestLayoutScore >= 40 ||
      (horizLines0 >= 5 && bestCoarseWords.length >= 16);

    if (!isAlreadyUpright) {
      for (const deg of [90, 270, 180]) {
        if (performance.now() - tStart > 10_000) break;
        orientationProbes += 1;
        try {
          const tp = performance.now();
          const rotRaster = await loadOrientedRaster(imgBuf, deg);
          const rotPaper = detectBrightPaperBounds(rotRaster.rgba, rotRaster.width, rotRaster.height);
          const rotVar = await rotRaster.cropOcrVariants(rotPaper, {
            targetWidth: Math.min(950, Math.max(600, rotPaper.width)),
          });
          preprocessMs += Math.round(performance.now() - tp);
          const tc = performance.now();
          const rotRes = await recognizeWithBoxes(worker, rotVar[0]!.buf, { psm: "3", whitelist: "" });
          coarseOcrMs += Math.round(performance.now() - tc);
          ocrPasses += 1;
          const sc = scoreLayoutPassText([embeddedPdfText, rotRes.text].filter(Boolean).join("\n"));
          if (sc > bestLayoutScore) {
            raster = rotRaster;
            paperRect = rotPaper;
            bestLayoutScore = sc;
            bestCoarseText = rotRes.text;
            bestCoarseConf = rotRes.confidence;
            bestCoarseWords = rescaleWords(
              rotRes.words,
              rotVar[0]!.w,
              rotVar[0]!.h,
              rotPaper.width,
              rotPaper.height,
            ).map((w) => ({
              ...w,
              x0: w.x0 + rotPaper.left,
              x1: w.x1 + rotPaper.left,
              y0: w.y0 + rotPaper.top,
              y1: w.y1 + rotPaper.top,
            }));
            if (sc >= 65) break; // Stop orientation search early once upright passport found
          }
        } catch {
          // skip rotation if aspect fails
        }
      }
    }

    const coarseLines = buildLines(bestCoarseWords, bestCoarseConf);

    // Stage 2: Page Segmentation (Single Bio vs Dual Vertical / Dual Horizontal Open Passport)
    const tSeg0 = performance.now();
    const layout = segmentPassportLayout({
      width: raster.width,
      height: raster.height,
      paperRect,
      lines: coarseLines,
      words: bestCoarseWords,
    });
    const pageSegmentMs = Math.round(performance.now() - tSeg0);

    // Stage 3: FAST MRZ-FIRST RECOGNITION on zoomed high-res MRZ crop (max 3-4 passes, stops immediately on valid checks)
    let bestMrz: ParsedMrz | null = pickBestMrzFromText([embeddedPdfText, bestCoarseText].join("\n"));

    {
      const tightTop = layout.bioPageRect.top + Math.round(layout.bioPageRect.height * 0.78);
      const mrzMainBand: PixelRect = {
        left: layout.bioPageRect.left,
        top: Math.max(tightTop, layout.mrzRect.top),
        width: layout.bioPageRect.width,
        height: Math.min(
          raster.height - Math.max(tightTop, layout.mrzRect.top),
          layout.bioPageRect.top + layout.bioPageRect.height - Math.max(tightTop, layout.mrzRect.top),
        ),
      };
      const tpM = performance.now();
      const mrzVars = await raster.cropOcrVariants(mrzMainBand, {
        targetWidth: 2300,
        gammaContrast: true,
        redSharpen: false,
      });
      preprocessMs += Math.round(performance.now() - tpM);

      // For low-res scans (<750px), try gamma contrast first; for normal/high-res, try gentle zoomed strip first
      const gammaVar = mrzVars.find((v) => v.kind === "gamma") || mrzVars[0]!;
      const gentleVar = mrzVars.find((v) => v.kind === "gentle") || mrzVars[0]!;
      const mrzAttempts: Array<{ buf: Buffer; wl: string }> =
        raster.width < 750
          ? [
              { buf: gammaVar.buf, wl: "" },
              { buf: gammaVar.buf, wl: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<" },
              { buf: gentleVar.buf, wl: "" },
            ]
          : [
              { buf: gentleVar.buf, wl: "" },
              { buf: gammaVar.buf, wl: "" },
              { buf: gammaVar.buf, wl: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<" },
            ];

      for (const att of mrzAttempts) {
        const tM0 = performance.now();
        const res = await recognizeWithBoxes(worker, att.buf, { psm: "6", whitelist: att.wl });
        mrzOcrMs += Math.round(performance.now() - tM0);
        ocrPasses += 1;
        mrzCandidatePairs += extractMrzCandidates(res.text).length;
        const cand = pickBestMrzFromText(res.text);
        if (cand && (!bestMrz || scoreMrzCandidate(cand) > scoreMrzCandidate(bestMrz))) {
          bestMrz = cand;
        }
        const cleanedSep = bestMrz?.rawLine1.slice(5).replace(/<[KL]<[KL]?/g, "<<") || "";
        const hasChevronKNoise = Boolean(cleanedSep.match(/<[KL][A-Z]/));
        if (
          bestMrz?.checks.passportNumberValid &&
          bestMrz.checks.dobValid &&
          bestMrz.checks.expiryValid &&
          bestMrz.checks.nameClean &&
          !hasChevronKNoise
        ) {
          break;
        }
      }

      // Red-channel hologram-removal fallback only if core MRZ checks still incomplete & within budget
      if (
        !(bestMrz?.checks.passportNumberValid && bestMrz.checks.dobValid && bestMrz.checks.expiryValid) &&
        performance.now() - tStart < SCAN_SOFT_BUDGET_MS - 6_000
      ) {
        const tightBand: PixelRect = {
          left: layout.bioPageRect.left,
          top: layout.bioPageRect.top + Math.round(layout.bioPageRect.height * 0.77),
          width: layout.bioPageRect.width,
          height: Math.min(raster.height - (layout.bioPageRect.top + Math.round(layout.bioPageRect.height * 0.77)), Math.round(layout.bioPageRect.height * 0.22)),
        };
        const tpR = performance.now();
        const redVars = await raster.cropOcrVariants(tightBand, {
          targetWidth: 1650,
          redSharpen: true,
        });
        preprocessMs += Math.round(performance.now() - tpR);
        const redV = redVars.find((v) => v.kind === "red_sharpen") || redVars[0]!;
        const tM1 = performance.now();
        const resRed = await recognizeWithBoxes(worker, redV.buf, { psm: "6", whitelist: "" });
        mrzOcrMs += Math.round(performance.now() - tM1);
        ocrPasses += 1;
        mrzCandidatePairs += extractMrzCandidates(resRed.text).length;
        const candRed = pickBestMrzFromText(resRed.text);
        if (candRed && (!bestMrz || scoreMrzCandidate(candRed) > scoreMrzCandidate(bestMrz))) {
          bestMrz = candRed;
        }
      }
    }

    // Stage 4: Bio-Data Page Visual OCR (adaptive resolution + targeted red-sharpen fallback)
    const isLowResScan = raster.width < 750;
    const tpBio = performance.now();
    const bioVariants = await raster.cropOcrVariants(layout.bioPageRect, {
      targetWidth: isLowResScan ? 1280 : 1500,
      redSharpen: true,
    });
    preprocessMs += Math.round(performance.now() - tpBio);
    let bioFieldsBox: Partial<OcrExtractedFields> = {};
    let bioText = "";
    let bioConf = bestCoarseConf;

    // On low-res scans where MRZ already validated, run red_sharpen ONCE for dates/authority (saves ~4s)
    const bioRunList =
      isLowResScan && bestMrz?.checks.allValid
        ? [bioVariants.find((v) => v.kind === "red_sharpen") || bioVariants[0]!]
        : bioVariants;

    for (let i = 0; i < bioRunList.length; i++) {
      if (i > 0 && performance.now() - tStart > SCAN_SOFT_BUDGET_MS - 4_500) break;
      const bv = bioRunList[i]!;
      const tB0 = performance.now();
      const res = await recognizeWithBoxes(worker, bv.buf, { psm: "6", whitelist: "" });
      bioOcrMs += Math.round(performance.now() - tB0);
      ocrPasses += 1;
      bioWordsCount = Math.max(bioWordsCount, res.words.length);
      const rescaled = rescaleWords(
        res.words,
        bv.w,
        bv.h,
        layout.bioPageRect.width,
        layout.bioPageRect.height,
      );
      const boxExtracted = extractBioFieldsFromBoxes(
        rescaled,
        layout.bioPageRect.width,
        layout.bioPageRect.height,
      );
      bioFieldsBox = mergeExtractedFields(bioFieldsBox, boxExtracted);
      bioText = bioText ? `${bioText}\n${res.text}` : res.text;
      if (res.confidence > bioConf) bioConf = res.confidence;

      const hasAllBioBasics =
        (bestMrz?.checks.passportNumberValid || bioFieldsBox.passportNumber) &&
        (bestMrz?.checks.nameClean || (bioFieldsBox.surname && bioFieldsBox.givenName)) &&
        bioFieldsBox.issueDate &&
        bioFieldsBox.issuingAuthority;
      if (hasAllBioBasics) break;
    }

    // Also inspect bioText for MRZ in case Stage 3 band shifted slightly
    if (!(bestMrz?.checks.allValid)) {
      const mrzFromBio = pickBestMrzFromText(bioText);
      if (mrzFromBio && (!bestMrz || scoreMrzCandidate(mrzFromBio) > scoreMrzCandidate(bestMrz))) {
        bestMrz = mrzFromBio;
      }
    }

    // Stage 5: Personal Data & Emergency Contact Page OCR (fast psm 6, bounded budget)
    let personalFieldsBox: Partial<OcrExtractedFields> = {};
    let personalText = "";
    let personalPreviewUrl: string | undefined;

    if (layout.personalPageRect) {
      if (performance.now() - tStart < SCAN_SOFT_BUDGET_MS - 2_000) {
        const tpPer = performance.now();
        const personalVars = await raster.cropOcrVariants(layout.personalPageRect, {
          targetWidth: 1300,
          gammaContrast: !isLowResScan,
        });
        preprocessMs += Math.round(performance.now() - tpPer);
        for (let i = 0; i < personalVars.length; i++) {
          if (i > 0 && performance.now() - tStart > SCAN_SOFT_BUDGET_MS - 3_000) break;
          const pv = personalVars[i]!;
          const tP0 = performance.now();
          const res = await recognizeWithBoxes(worker, pv.buf, { psm: "6", whitelist: "" });
          personalOcrMs += Math.round(performance.now() - tP0);
          ocrPasses += 1;
          personalWordsCount = Math.max(personalWordsCount, res.words.length);
          const rescaled = rescaleWords(
            res.words,
            pv.w,
            pv.h,
            layout.personalPageRect.width,
            layout.personalPageRect.height,
          );
          const extracted = extractPersonalFieldsFromBoxes(rescaled, layout.personalPageRect.width);
          personalFieldsBox = mergeExtractedFields(personalFieldsBox, extracted);
          personalText = personalText ? `${personalText}\n${res.text}` : res.text;
          if (
            personalFieldsBox.fatherName &&
            personalFieldsBox.motherName &&
            personalFieldsBox.permanentAddress
          ) {
            break;
          }
        }
      }
      const pPrev = await raster.cropJpeg(layout.personalPageRect, 1400, 82);
      personalPreviewUrl = `data:image/jpeg;base64,${pPrev.buf.toString("base64")}`;
    }

    // Stage 6: Merge Spatial Bio + Spatial Personal + Fallback Text + Label-less Visual Recovery + Cross-Validate
    const tVal0 = performance.now();
    const fallbackTextFields = parseOcrLabeledFields(
      [embeddedPdfText, bioText, personalText, bestCoarseText].filter(Boolean).join("\n"),
    );
    const mergedSpatial = mergeExtractedFields(bioFieldsBox, personalFieldsBox);
    const mergedOcr = mergeExtractedFields(mergedSpatial, fallbackTextFields);
    const finalOcrFields = extractVisualFallbackFields({
      bioText: [bioText, bestCoarseText, embeddedPdfText].filter(Boolean).join("\n"),
      personalText,
      mrz: bestMrz,
      current: mergedOcr,
    });

    const avgConf = Math.max(bioConf, bestCoarseConf);
    const result = mergeAndCrossValidate({
      mrz: bestMrz,
      ocr: finalOcrFields,
      ocrConfidence: avgConf,
      pageCount: 1,
    });
    const validationMs = Math.round(performance.now() - tVal0);

    // Stage 7: Bio-Page-Relative Portrait Extraction + Verification + Clean Border Trimming
    const tPort0 = performance.now();
    const bioPrev = await raster.cropJpeg(layout.bioPageRect, 1400, 84);
    const fullPreviewBuf = await raster.makePreviewJpeg(1700);

    let bestPortraitRect = layout.portraitRect;
    let bestPortrait = await raster.cropJpeg(bestPortraitRect, 360, 88);
    let portraitAssess = assessPortraitCandidatePlausibility(
      bestPortrait.rgba,
      bestPortrait.w,
      bestPortrait.h,
    );

    if (!portraitAssess.plausible) {
      const shifts = [
        { dx: 0.02, dy: 0.04 },
        { dx: 0.04, dy: -0.03 },
        { dx: -0.02, dy: 0.05 },
      ];
      for (const sh of shifts) {
        const probeRect: PixelRect = {
          left: Math.max(0, Math.round(bestPortraitRect.left + layout.bioPageRect.width * sh.dx)),
          top: Math.max(0, Math.round(bestPortraitRect.top + layout.bioPageRect.height * sh.dy)),
          width: bestPortraitRect.width,
          height: bestPortraitRect.height,
        };
        const probeCrop = await raster.cropJpeg(probeRect, 360, 88);
        const probeAssess = assessPortraitCandidatePlausibility(
          probeCrop.rgba,
          probeCrop.w,
          probeCrop.h,
        );
        if (probeAssess.score > portraitAssess.score) {
          portraitAssess = probeAssess;
          bestPortrait = probeCrop;
          bestPortraitRect = probeRect;
        }
      }
    }

    if (portraitAssess.plausible) {
      const trimmedRect = trimPortraitBorders(
        bestPortraitRect,
        bestPortrait.rgba,
        bestPortrait.w,
        bestPortrait.h,
      );
      if (
        trimmedRect.width !== bestPortraitRect.width ||
        trimmedRect.height !== bestPortraitRect.height
      ) {
        bestPortraitRect = trimmedRect;
        bestPortrait = await raster.cropJpeg(bestPortraitRect, 360, 88);
      }
    }
    const portraitMs = Math.round(performance.now() - tPort0);

    const metas = Object.entries(result.reviewMetadata);
    const acceptedFieldCount = metas.filter(
      ([, m]) => m.status === "validated" || m.status === "extracted",
    ).length;
    const rejectedFieldCount = metas.filter(
      ([, m]) => m.status === "needs_review" || m.status === "conflicting",
    ).length;
    for (const [k, m] of metas) {
      if (m.status === "needs_review" || m.status === "conflicting") {
        rejectionReasons.push(`${k}:${m.status}`);
      }
    }
    if (!bestMrz) rejectionReasons.push("mrz:not_detected");

    const diag: OcrStageDiagnostics = {
      totalMs: Math.round(performance.now() - tStart),
      pdfDecodeMs: 0,
      pdfRenderMs: 0,
      workerInitMs,
      preprocessMs,
      coarseOcrMs,
      orientationProbes,
      pageSegmentMs,
      bioOcrMs,
      mrzOcrMs,
      personalOcrMs,
      portraitMs,
      validationMs,
      ocrPasses,
      pagesProcessed: 1,
      imageWidth: raster.width,
      imageHeight: raster.height,
      paperRect,
      bioRect: layout.bioPageRect,
      mrzRect: layout.mrzRect,
      coarseWords: bestCoarseWords.length,
      bioWords: bioWordsCount,
      personalWords: personalWordsCount,
      mrzCandidatePairs,
      coarseConfidence: bestCoarseConf,
      bioConfidence: bioConf,
      detectedFieldCount: Object.values(finalOcrFields).filter(Boolean).length,
      acceptedFieldCount,
      rejectedFieldCount,
      rejectionReasons,
      failureStage: result.extractionStatus === "failed" ? "extraction_empty" : undefined,
    };

    const portraitBox = {
      xPct: Math.round((bestPortraitRect.left / Math.max(1, raster.width)) * 100),
      yPct: Math.round((bestPortraitRect.top / Math.max(1, raster.height)) * 100),
      wPct: Math.max(12, Math.round((bestPortraitRect.width / Math.max(1, raster.width)) * 100)),
      hPct: Math.max(16, Math.round((bestPortraitRect.height / Math.max(1, raster.height)) * 100)),
    };

    const candidate: ScannedPassportPageCandidate = {
      pageNumber,
      passportNumber: result.fields.passportNumber,
      fullName: result.fields.fullName,
      result,
      pagePreviewDataUrl: `data:image/jpeg;base64,${fullPreviewBuf.toString("base64")}`,
      bioPagePreviewDataUrl: `data:image/jpeg;base64,${bioPrev.buf.toString("base64")}`,
      personalPagePreviewDataUrl: personalPreviewUrl,
      layoutMode: layout.mode,
      suggestedPortraitDataUrl: portraitAssess.plausible
        ? `data:image/jpeg;base64,${bestPortrait.buf.toString("base64")}`
        : "",
      portraitPlausible: portraitAssess.plausible,
      portraitBox,
    };

    return {
      candidate,
      rawExtractedFields: finalOcrFields,
      mrz: bestMrz,
      confidence: avgConf,
      diag,
    };
  });
}

export function extractFromCombinedText(
  rawText: string,
  ocrConfidence: number,
  pageCount: number,
): ExtractedPassportResult {
  const bestMrz = pickBestMrzFromText(rawText);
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
  const tPdf0 = performance.now();
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const workerFile = path.resolve(
    process.cwd(),
    "node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
  );
  pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(workerFile).href;

  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(pdfBuf), verbosity: 0 }).promise;
  const pdfDecodeMs = Math.round(performance.now() - tPdf0);
  const pageCount = pdf.numPages;
  if (pageCount < 1) throw new Error("empty_pdf");
  if (pageCount > MAX_PDF_PAGES) throw new Error("pdf_too_many_pages");

  const pagesToInspect = Math.min(pageCount, MAX_PDF_OCR_PAGES);
  const analyzedPages: Array<Awaited<ReturnType<typeof analyzeImagePage>>> = [];
  let totalRenderMs = 0;

  const sharpFn = await getSharpSafe();
  for (let p = 1; p <= pagesToInspect; p++) {
    const tR0 = performance.now();
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();

    let pngBuf: Buffer | null = null;
    // Fast native XObject image extraction for image-only scanned PDFs (avoids blurry A4 margin scaling)
    if (tc.items.length === 0 && sharpFn) {
      try {
        const ops = await page.getOperatorList();
        const imgNames: string[] = [];
        for (let k = 0; k < ops.fnArray.length; k++) {
          if (
            ops.fnArray[k] === pdfjsLib.OPS.paintImageXObject &&
            typeof ops.argsArray[k]?.[0] === "string"
          ) {
            imgNames.push(ops.argsArray[k][0] as string);
          }
        }
        if (imgNames.length === 1) {
          const obj = await new Promise<{
            width?: number;
            height?: number;
            data?: Uint8Array | Uint8ClampedArray;
          } | null>((resolve) => {
            try {
              page.objs.get(imgNames[0]!, (val: unknown) => resolve(val as never));
            } catch {
              resolve(null);
            }
          });
          if (
            obj?.data &&
            obj.width &&
            obj.height &&
            obj.width >= MIN_IMAGE_WIDTH &&
            obj.height >= MIN_IMAGE_HEIGHT
          ) {
            const pxCount = obj.width * obj.height;
            const channels =
              obj.data.length === pxCount * 4
                ? 4
                : obj.data.length === pxCount * 3
                  ? 3
                  : obj.data.length === pxCount
                    ? 1
                    : 0;
            if (channels === 1 || channels === 3 || channels === 4) {
              pngBuf = await sharpFn(Buffer.from(obj.data), {
                raw: { width: obj.width, height: obj.height, channels },
              })
                .png()
                .toBuffer();
            }
          }
        }
      } catch {
        pngBuf = null;
      }
    }

    if (!pngBuf) {
      const baseVp = page.getViewport({ scale: 1.0 });
      // Adaptive scale targeting ~1800-2400px longest side (avoid slow 3200px full-A4 overhead)
      const targetScale = Math.min(
        3.2,
        Math.max(2.0, 2000 / Math.max(300, baseVp.width)),
        2600 / Math.max(baseVp.width, baseVp.height, 1),
      );
      const vp = page.getViewport({ scale: targetScale });
      const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      const ctx = canvas.getContext("2d");
      await page.render({
        canvasContext: ctx as unknown as CanvasRenderingContext2D,
        viewport: vp,
        canvas: canvas as unknown as HTMLCanvasElement,
      }).promise;
      pngBuf = canvas.toBuffer("image/png");
    }
    totalRenderMs += Math.round(performance.now() - tR0);

    // Reconstruct newline-separated lines from embedded PDF text layer when available
    const lineBuckets = new Map<number, string[]>();
    for (const item of tc.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y =
        "transform" in item && Array.isArray(item.transform)
          ? Math.round(item.transform[5] / 4) * 4
          : 0;
      const arr = lineBuckets.get(y) || [];
      arr.push(String(item.str));
      lineBuckets.set(y, arr);
    }
    const structuredPdfText = Array.from(lineBuckets.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([, parts]) => parts.join(" "))
      .join("\n");

    const analyzed = await analyzeImagePage(pngBuf, p, structuredPdfText);
    analyzedPages.push(analyzed);
  }

  // Group pages by distinct valid passport number if PDF contains multiple travelers
  const distinctByPassport = new Map<string, Array<Awaited<ReturnType<typeof analyzeImagePage>>>>();
  for (const ap of analyzedPages) {
    const pp = ap.candidate.passportNumber;
    if (pp) {
      const list = distinctByPassport.get(pp) || [];
      list.push(ap);
      distinctByPassport.set(pp, list);
    }
  }

  let selected: ScannedPassportPageCandidate;
  let multiplePassports: ScannedPassportPageCandidate[] | undefined;

  if (distinctByPassport.size > 1) {
    const choices: ScannedPassportPageCandidate[] = [];
    for (const group of distinctByPassport.values()) {
      group.sort((a, b) => scoreFinalResult(b.candidate.result) - scoreFinalResult(a.candidate.result));
      choices.push(group[0]!.candidate);
    }
    selected = choices[0]!;
    multiplePassports = choices;
  } else if (analyzedPages.length > 1) {
    // Multi-page same person (e.g. Page 1 Bio + Page 2 Personal/Emergency):
    // Combine OCR fields across all pages cleanly, then run mergeAndCrossValidate ONCE!
    const sorted = [...analyzedPages].sort(
      (a, b) => scoreFinalResult(b.candidate.result) - scoreFinalResult(a.candidate.result),
    );
    const primary = sorted[0]!;
    let combinedOcr = primary.rawExtractedFields;
    let bestMrz = primary.mrz;
    let maxConf = primary.confidence;
    let personalPreview = primary.candidate.personalPagePreviewDataUrl;

    for (const other of sorted.slice(1)) {
      combinedOcr = mergeExtractedFields(combinedOcr, other.rawExtractedFields);
      if (other.mrz && (!bestMrz || scoreMrzCandidate(other.mrz) > scoreMrzCandidate(bestMrz))) {
        bestMrz = other.mrz;
      }
      if (other.confidence > maxConf) maxConf = other.confidence;
      if (!personalPreview) {
        personalPreview =
          other.candidate.personalPagePreviewDataUrl || other.candidate.pagePreviewDataUrl;
      }
    }

    const mergedResult = mergeAndCrossValidate({
      mrz: bestMrz,
      ocr: combinedOcr,
      ocrConfidence: maxConf,
      pageCount,
    });

    selected = {
      ...primary.candidate,
      passportNumber: mergedResult.fields.passportNumber,
      fullName: mergedResult.fields.fullName,
      result: mergedResult,
      personalPagePreviewDataUrl: personalPreview,
    };
  } else {
    selected = analyzedPages[0]!.candidate;
  }

  const primaryDiag = analyzedPages[0]!.diag;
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
    diagnostics: {
      ...primaryDiag,
      pdfDecodeMs,
      pdfRenderMs: totalRenderMs,
      pagesProcessed: pagesToInspect,
      totalMs: Math.round(performance.now() - tPdf0),
    },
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
  if (
    claimedMime &&
    claimedMime !== sigMime &&
    !(claimedMime === "image/jpg" && sigMime === "image/jpeg")
  ) {
    throw new Error("mime_mismatch");
  }

  if (sigMime === "application/pdf") {
    return processPdfPassport(rawBuf, fileName);
  }

  const analyzed = await analyzeImagePage(rawBuf, 1);
  return {
    fileName,
    detectedMime: sigMime,
    originalBytes: rawBuf.length,
    pageCount: 1,
    storedDocumentDataUrl: analyzed.candidate.pagePreviewDataUrl,
    storedDocumentMime: "image/jpeg",
    selected: analyzed.candidate,
    diagnostics: analyzed.diag,
  };
}
