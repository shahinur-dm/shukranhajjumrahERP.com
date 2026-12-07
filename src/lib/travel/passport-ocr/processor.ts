import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import {
  assessPortraitCandidatePlausibility,
  detectBrightPaperBounds,
  extractWordsAndLines,
  segmentPassportLayout,
  type OcrWordBox,
  type PixelRect,
  type SegmentedPassportLayout,
} from "./layout";
import { extractMrzCandidates, parseTd3Mrz, type ParsedMrz } from "./mrz";
import {
  extractBioFieldsFromBoxes,
  extractPersonalFieldsFromBoxes,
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
    opts: { targetWidth: number; highContrast?: boolean; threshold?: boolean },
  ) => Promise<{ buf: Buffer; w: number; h: number }[]>;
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
      opts: { targetWidth: number; highContrast?: boolean; threshold?: boolean },
    ) => {
      const variants: { buf: Buffer; w: number; h: number }[] = [];
      const w = Math.max(10, Math.min(width - rect.left, Math.round(rect.width)));
      const h = Math.max(10, Math.min(height - rect.top, Math.round(rect.height)));
      const scaleW = Math.min(2600, Math.max(w, opts.targetWidth));
      const outH = Math.max(10, Math.round((h * scaleW) / w));

      // Variant 1: Gentle grayscale + normalize WITHOUT edge-halo sharpening (keeps crisp thin 'I'/'1' stems in MRZ)
      const gentle = await sharpFn(orientedPng)
        .extract({ left: rect.left, top: rect.top, width: w, height: h })
        .resize({ width: scaleW, withoutEnlargement: false })
        .grayscale()
        .normalize()
        .png()
        .toBuffer();
      variants.push({ buf: gentle, w: scaleW, h: outH });

      // Variant 2: High contrast linear stretch + sharpen (helps faint Personal Data & watermarked bio text)
      if (opts.highContrast) {
        const crisp = await sharpFn(orientedPng)
          .extract({ left: rect.left, top: rect.top, width: w, height: h })
          .resize({ width: scaleW, withoutEnlargement: false })
          .grayscale()
          .linear(1.45, -45)
          .sharpen({ sigma: 1.3 })
          .png()
          .toBuffer();
        variants.push({ buf: crisp, w: scaleW, h: outH });
      }

      // Variant 3: Soft adaptive-like threshold (dedicated MRZ OCR enhancement)
      if (opts.threshold) {
        const thresh = await sharpFn(orientedPng)
          .extract({ left: rect.left, top: rect.top, width: w, height: h })
          .resize({ width: scaleW, withoutEnlargement: false })
          .grayscale()
          .normalize()
          .threshold(138)
          .png()
          .toBuffer();
        variants.push({ buf: thresh, w: scaleW, h: outH });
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
    opts: { targetWidth: number; highContrast?: boolean; threshold?: boolean },
  ) => {
    const w = Math.max(10, Math.min(width - rect.left, Math.round(rect.width)));
    const h = Math.max(10, Math.min(height - rect.top, Math.round(rect.height)));
    const outW = Math.min(2600, Math.max(w, opts.targetWidth));
    const outH = Math.max(10, Math.round((h * outW) / w));

    const makeCanvasGray = (contrastMul: number, thresholdVal: number | null) => {
      const c = createCanvas(outW, outH);
      const ctx = c.getContext("2d");
      ctx.drawImage(baseCanvas, rect.left, rect.top, w, h, 0, 0, outW, outH);
      const id = ctx.getImageData(0, 0, outW, outH);
      const d = id.data;
      let minL = 255;
      let maxL = 0;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
        if (lum < minL) minL = lum;
        if (lum > maxL) maxL = lum;
      }
      const span = Math.max(1, maxL - minL);
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
        let val = ((lum - minL) / span) * 255;
        if (contrastMul !== 1) val = (val - 128) * contrastMul + 128;
        if (thresholdVal !== null) val = val >= thresholdVal ? 255 : 0;
        const c8 = Math.max(0, Math.min(255, Math.round(val)));
        d[i] = c8;
        d[i + 1] = c8;
        d[i + 2] = c8;
      }
      ctx.putImageData(id, 0, 0);
      return c.toBuffer("image/png");
    };

    const variants: { buf: Buffer; w: number; h: number }[] = [
      { buf: makeCanvasGray(1.0, null), w: outW, h: outH },
    ];
    if (opts.highContrast) variants.push({ buf: makeCanvasGray(1.4, null), w: outW, h: outH });
    if (opts.threshold) variants.push({ buf: makeCanvasGray(1.2, 138), w: outW, h: outH });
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
  return s;
}

function pickBestMrzFromText(rawText: string): ParsedMrz | null {
  const candidates = extractMrzCandidates(rawText);
  let best: ParsedMrz | null = null;
  for (const [l1, l2] of candidates) {
    const parsed = parseTd3Mrz(l1, l2);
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

async function analyzeImagePage(
  imgBuf: Buffer,
  pageNumber: number,
  embeddedPdfText = "",
): Promise<{
  candidate: ScannedPassportPageCandidate;
  rawExtractedFields: OcrExtractedFields;
  mrz: ParsedMrz | null;
  confidence: number;
}> {
  const worker = await createLocalTesseractWorker();

  try {
    // Stage 1: Orient image (test 0 deg first; probe 90/270/180 only if layout/text score is weak)
    let raster = await loadOrientedRaster(imgBuf, 0);
    let paperRect = detectBrightPaperBounds(raster.rgba, raster.width, raster.height);

    const coarseVariants0 = await raster.cropOcrVariants(paperRect, {
      targetWidth: Math.min(1600, paperRect.width),
      highContrast: false,
    });
    const coarseRes0 = await recognizeWithBoxes(worker, coarseVariants0[0]!.buf, { psm: "3", whitelist: "" });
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

    if (bestLayoutScore < 55) {
      for (const deg of [90, 270, 180]) {
        try {
          const rotRaster = await loadOrientedRaster(imgBuf, deg);
          const rotPaper = detectBrightPaperBounds(rotRaster.rgba, rotRaster.width, rotRaster.height);
          const rotVar = await rotRaster.cropOcrVariants(rotPaper, {
            targetWidth: Math.min(1500, rotPaper.width),
            highContrast: false,
          });
          const rotRes = await recognizeWithBoxes(worker, rotVar[0]!.buf, { psm: "3", whitelist: "" });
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
          }
        } catch {
          // skip rotation if aspect fails
        }
      }
    }

    // Reconstruct coarse lines with original raster coordinates for layout segmentation
    const coarseLineMap = new Map<number, OcrWordBox[]>();
    for (const w of bestCoarseWords) {
      const arr = coarseLineMap.get(w.lineIdx) || [];
      arr.push(w);
      coarseLineMap.set(w.lineIdx, arr);
    }
    const coarseLines = Array.from(coarseLineMap.values()).map((ws) => ({
      text: ws.map((w) => w.text).join(" "),
      x0: Math.min(...ws.map((w) => w.x0)),
      x1: Math.max(...ws.map((w) => w.x1)),
      y0: Math.min(...ws.map((w) => w.y0)),
      y1: Math.max(...ws.map((w) => w.y1)),
      confidence: bestCoarseConf,
      words: ws,
    }));

    // Stage 2: Page Segmentation (Single Bio vs Dual Vertical / Dual Horizontal Open Passport)
    const layout = segmentPassportLayout({
      width: raster.width,
      height: raster.height,
      paperRect,
      lines: coarseLines,
      words: bestCoarseWords,
    });

    // Stage 3: High-Res Bio-Data Page OCR (spatial word bounding boxes + fallback regex)
    const bioVariants = await raster.cropOcrVariants(layout.bioPageRect, {
      targetWidth: 2100,
      highContrast: true,
    });
    let bioFieldsBox: Partial<OcrExtractedFields> = {};
    let bioText = "";
    let bioConf = bestCoarseConf;

    for (const bv of bioVariants) {
      const res = await recognizeWithBoxes(worker, bv.buf, { psm: "6", whitelist: "" });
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
      // Stop after Variant 1 if almost all key bio fields extracted cleanly
      if (
        bioFieldsBox.passportNumber &&
        bioFieldsBox.surname &&
        bioFieldsBox.givenName &&
        bioFieldsBox.issueDate &&
        bioFieldsBox.expiryDate &&
        bioFieldsBox.issuingAuthority
      ) {
        break;
      }
    }

    // Stage 4: Tight MRZ Strip Recognition (multi-band + multi-threshold + ICAO whitelist)
    // Band 1: detected mrzRect (~72-98% bio); Band 2: tight bottom 78-96% bio (skirts hologram ribbon!)
    const mrzBands: PixelRect[] = [
      layout.mrzRect,
      {
        left: layout.bioPageRect.left,
        top: layout.bioPageRect.top + Math.round(layout.bioPageRect.height * 0.78),
        width: layout.bioPageRect.width,
        height: Math.round(layout.bioPageRect.height * 0.21),
      },
    ];
    let bestMrz: ParsedMrz | null = pickBestMrzFromText([embeddedPdfText, bioText, bestCoarseText].join("\n"));

    for (const band of mrzBands) {
      const mrzVars = await raster.cropOcrVariants(band, {
        targetWidth: 2300,
        highContrast: true,
        threshold: true,
      });
      for (const mv of mrzVars) {
        // Run WITHOUT char whitelist first so LSTM preserves '<' filler chevrons accurately;
        // fallback to strict MRZ whitelist only if needed
        for (const wl of ["", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<"]) {
          const res = await recognizeWithBoxes(worker, mv.buf, {
            psm: "6",
            whitelist: wl,
          });
          const cand = pickBestMrzFromText(res.text);
          if (cand && (!bestMrz || scoreMrzCandidate(cand) > scoreMrzCandidate(bestMrz))) {
            bestMrz = cand;
          }
          if (bestMrz?.checks.allValid && bestMrz.checks.compositeValid) break;
        }
        if (bestMrz?.checks.allValid && bestMrz.checks.compositeValid) break;
      }
      if (bestMrz?.checks.allValid && bestMrz.checks.compositeValid) break;
    }

    // Stage 5: Personal Data & Emergency Contact Page OCR (when detected)
    let personalFieldsBox: Partial<OcrExtractedFields> = {};
    let personalText = "";
    let personalPreviewUrl: string | undefined;

    if (layout.personalPageRect) {
      const personalVars = await raster.cropOcrVariants(layout.personalPageRect, {
        targetWidth: 2100,
        highContrast: true,
      });
      // For faint gray security print on BD Personal Data page, check both gentle and high-contrast variants
      for (const pv of personalVars) {
        const res = await recognizeWithBoxes(worker, pv.buf, { psm: "4", whitelist: "" });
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
          personalFieldsBox.permanentAddress &&
          personalFieldsBox.emergencyPhone
        ) {
          break;
        }
      }
      const pPrev = await raster.cropJpeg(layout.personalPageRect, 1400, 82);
      personalPreviewUrl = `data:image/jpeg;base64,${pPrev.buf.toString("base64")}`;
    }

    // Stage 6: Merge Spatial Bio + Spatial Personal + Fallback Text Anchors + Cross-Validate with MRZ
    const fallbackTextFields = parseOcrLabeledFields(
      [embeddedPdfText, bioText, personalText, bestCoarseText].filter(Boolean).join("\n"),
    );
    const mergedSpatial = mergeExtractedFields(bioFieldsBox, personalFieldsBox);
    const finalOcrFields = mergeExtractedFields(mergedSpatial, fallbackTextFields);

    const avgConf = Math.max(bioConf, bestCoarseConf);
    const result = mergeAndCrossValidate({
      mrz: bestMrz,
      ocr: finalOcrFields,
      ocrConfidence: avgConf,
      pageCount: 1,
    });

    // Stage 7: Bio-Page-Relative Portrait Extraction + Verification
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
      // Probe slight left-side offsets inside bioPageRect before rejecting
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
    };
  } finally {
    await worker.terminate();
  }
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
  const analyzedPages: Array<Awaited<ReturnType<typeof analyzeImagePage>>> = [];

  for (let p = 1; p <= pagesToInspect; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();

    const baseVp = page.getViewport({ scale: 1.0 });
    // Target ~300 DPI equivalent (min width ~2200px, capped at 3200px max dimension)
    const targetScale = Math.min(
      4.0,
      Math.max(2.4, 2400 / Math.max(300, baseVp.width)),
      3200 / Math.max(baseVp.width, baseVp.height, 1),
    );
    const vp = page.getViewport({ scale: targetScale });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = canvas.getContext("2d");
    await page.render({
      canvasContext: ctx as unknown as CanvasRenderingContext2D,
      viewport: vp,
      canvas: canvas as unknown as HTMLCanvasElement,
    }).promise;
    const pngBuf = canvas.toBuffer("image/png");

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
  };
}
