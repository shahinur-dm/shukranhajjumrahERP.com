/**
 * Local PaddleOCR PP-OCRv4 visual recognizer (ONNX Runtime).
 * Detection: ch_PP-OCRv4 mobile. Recognition: en_PP-OCRv4.
 * Models stay on the server. No passport image leaves the process.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { OcrWordBox } from "./layout";

const require = createRequire(import.meta.url);

type OrtModule = typeof import("onnxruntime-node");
type InferenceSession = import("onnxruntime-node").InferenceSession;

type Sessions = {
  ort: OrtModule;
  det: InferenceSession;
  rec: InferenceSession;
  charset: string[];
};

export type PaddleVisualResult = {
  words: OcrWordBox[];
  text: string;
  confidence: number;
  detMs: number;
  recMs: number;
  sideways: boolean;
};

let sessionsPromise: Promise<Sessions> | null = null;
let runChain: Promise<unknown> = Promise.resolve();

function modelPath(file: string): string {
  const fromPkg = path.join(
    path.dirname(require.resolve("paddle-ocr-onnx-models/package.json")),
    "models",
    file,
  );
  if (fs.existsSync(fromPkg)) return fromPkg;
  return path.resolve(process.cwd(), "node_modules/paddle-ocr-onnx-models/models", file);
}

function loadCharset(): string[] {
  const candidates = [
    path.resolve(process.cwd(), "src/lib/travel/passport-ocr/assets/en_dict.txt"),
  ];
  const dictPath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!dictPath) throw new Error("paddle_dict_missing");
  const raw = fs.readFileSync(dictPath, "utf8");
  const lines = raw.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

async function loadSessions(): Promise<Sessions> {
  const ort = await import("onnxruntime-node");
  const charset = loadCharset();
  const sessionOpts: import("onnxruntime-node").InferenceSession.SessionOptions = {
    executionProviders: ["cpu"],
    graphOptimizationLevel: "all",
    intraOpNumThreads: 4,
    interOpNumThreads: 1,
  };
  const [det, rec] = await Promise.all([
    ort.InferenceSession.create(modelPath("ch_PP-OCRv4_det_infer.onnx"), sessionOpts),
    ort.InferenceSession.create(modelPath("en_PP-OCRv4_rec.onnx"), sessionOpts),
  ]);
  return { ort, det, rec, charset };
}

export function warmPaddleOcr(): Promise<void> {
  if (!sessionsPromise) sessionsPromise = loadSessions();
  return sessionsPromise.then(() => undefined);
}

function withSessionLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = runChain.then(fn, fn);
  runChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function rgbFromRgba(rgba: Uint8Array, width: number, height: number): Uint8Array {
  if (rgba.length === width * height * 3) return rgba;
  const rgb = new Uint8Array(width * height * 3);
  const pixels = width * height;
  for (let i = 0; i < pixels; i++) {
    rgb[i * 3] = rgba[i * 4]!;
    rgb[i * 3 + 1] = rgba[i * 4 + 1]!;
    rgb[i * 3 + 2] = rgba[i * 4 + 2]!;
  }
  return rgb;
}

function detSize(width: number, height: number, limit = 960): { rw: number; rh: number } {
  const maxSide = Math.max(width, height);
  const ratio = maxSide > limit ? limit / maxSide : 1;
  const rw = Math.max(32, Math.round((width * ratio) / 32) * 32);
  const rh = Math.max(32, Math.round((height * ratio) / 32) * 32);
  return { rw, rh };
}

type RawBox = { x0: number; y0: number; x1: number; y1: number; score: number };

function connectedBoxes(map: Float32Array, mapW: number, mapH: number, thresh: number): RawBox[] {
  const seen = new Uint8Array(mapW * mapH);
  const boxes: RawBox[] = [];
  const stack = new Int32Array(mapW * mapH);
  for (let y = 0; y < mapH; y++) {
    for (let x = 0; x < mapW; x++) {
      const start = y * mapW + x;
      if (seen[start] || map[start]! < thresh) continue;
      let sp = 0;
      stack[sp++] = start;
      seen[start] = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;
      let scoreSum = 0;
      while (sp > 0) {
        const p = stack[--sp]!;
        const px = p % mapW;
        const py = (p / mapW) | 0;
        count += 1;
        scoreSum += map[p]!;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        const neighbors = [p - 1, p + 1, p - mapW, p + mapW];
        for (const n of neighbors) {
          if (n < 0 || n >= seen.length || seen[n]) continue;
          const nx = n % mapW;
          const ny = (n / mapW) | 0;
          if (Math.abs(nx - px) + Math.abs(ny - py) !== 1) continue;
          if (map[n]! < thresh) continue;
          seen[n] = 1;
          stack[sp++] = n;
        }
      }
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (count < 12 || bw < 3 || bh < 3) continue;
      boxes.push({
        x0: minX,
        y0: minY,
        x1: maxX + 1,
        y1: maxY + 1,
        score: scoreSum / count,
      });
    }
  }
  return boxes;
}

function expandAndScale(box: RawBox, scaleX: number, scaleY: number, width: number, height: number): RawBox {
  const cx = ((box.x0 + box.x1) / 2) * scaleX;
  const cy = ((box.y0 + box.y1) / 2) * scaleY;
  const bw = Math.max(4, (box.x1 - box.x0) * scaleX * 1.35);
  const bh = Math.max(4, (box.y1 - box.y0) * scaleY * 1.55);
  const x0 = Math.max(0, Math.floor(cx - bw / 2));
  const y0 = Math.max(0, Math.floor(cy - bh / 2));
  const x1 = Math.min(width, Math.ceil(cx + bw / 2));
  const y1 = Math.min(height, Math.ceil(cy + bh / 2));
  return { x0, y0, x1, y1, score: box.score };
}

function mergeIntoLines(boxes: RawBox[]): RawBox[] {
  const sorted = [...boxes].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2 || a.x0 - b.x0);
  const lines: RawBox[] = [];
  for (const box of sorted) {
    const cy = (box.y0 + box.y1) / 2;
    const bh = Math.max(8, box.y1 - box.y0);
    const host = lines.find((line) => Math.abs((line.y0 + line.y1) / 2 - cy) <= bh * 0.55);
    if (!host) {
      lines.push({ ...box });
      continue;
    }
    const gap = box.x0 - host.x1;
    if (gap > bh * 1.6) {
      lines.push({ ...box });
      continue;
    }
    host.x0 = Math.min(host.x0, box.x0);
    host.y0 = Math.min(host.y0, box.y0);
    host.x1 = Math.max(host.x1, box.x1);
    host.y1 = Math.max(host.y1, box.y1);
    host.score = Math.max(host.score, box.score);
  }
  return lines.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
}

function splitWide(box: RawBox): RawBox[] {
  const w = box.x1 - box.x0;
  const h = Math.max(1, box.y1 - box.y0);
  if (w / h <= 14) return [box];
  const parts = Math.min(3, Math.ceil(w / h / 12));
  const slice = Math.ceil(w / parts);
  const out: RawBox[] = [];
  for (let i = 0; i < parts; i++) {
    const x0 = box.x0 + i * slice;
    const x1 = i === parts - 1 ? box.x1 : Math.min(box.x1, x0 + slice + Math.round(h * 0.4));
    if (x1 - x0 > 6) out.push({ ...box, x0, x1 });
  }
  return out;
}

function sampleCropTensor(
  rgb: Uint8Array,
  width: number,
  box: RawBox,
): { data: Float32Array; recW: number } {
  const cropW = Math.max(1, box.x1 - box.x0);
  const cropH = Math.max(1, box.y1 - box.y0);
  const recH = 48;
  let recW = Math.round(recH * (cropW / cropH));
  recW = Math.max(16, Math.min(480, recW));
  recW = Math.ceil(recW / 8) * 8;
  const data = new Float32Array(3 * recH * recW);
  data.fill(-1);
  for (let y = 0; y < recH; y++) {
    const sy = Math.min(cropH - 1, Math.floor(((y + 0.5) * cropH) / recH));
    for (let x = 0; x < recW; x++) {
      const sx = Math.min(cropW - 1, Math.floor(((x + 0.5) * cropW) / recW));
      const src = ((box.y0 + sy) * width + (box.x0 + sx)) * 3;
      const dst = y * recW + x;
      data[dst] = (rgb[src]! / 255) * 2 - 1;
      data[recH * recW + dst] = (rgb[src + 1]! / 255) * 2 - 1;
      data[2 * recH * recW + dst] = (rgb[src + 2]! / 255) * 2 - 1;
    }
  }
  return { data, recW };
}

function ctcDecode(
  probs: Float32Array,
  timeSteps: number,
  classes: number,
  charset: string[],
): { text: string; confidence: number } {
  let text = "";
  let prev = -1;
  let confSum = 0;
  let confCount = 0;
  for (let t = 0; t < timeSteps; t++) {
    let best = 0;
    let bestV = -1;
    const base = t * classes;
    for (let c = 0; c < classes; c++) {
      const v = probs[base + c]!;
      if (v > bestV) {
        bestV = v;
        best = c;
      }
    }
    if (best !== 0 && best !== prev) {
      const ch = charset[best - 1] ?? "";
      text += ch;
      confSum += bestV;
      confCount += 1;
    }
    prev = best;
  }
  return { text: text.trim(), confidence: confCount ? confSum / confCount : 0 };
}

function wordsFromLine(text: string, box: RawBox, confidence: number, lineIdx: number): OcrWordBox[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const tokens = cleaned.split(" ").filter(Boolean);
  const total = cleaned.length;
  const width = Math.max(1, box.x1 - box.x0);
  let cursor = 0;
  const words: OcrWordBox[] = [];
  for (const token of tokens) {
    const start = cursor;
    const end = cursor + token.length;
    const x0 = box.x0 + Math.round((start / total) * width);
    const x1 = box.x0 + Math.max(Math.round((end / total) * width), x0 + 2);
    words.push({
      text: token,
      x0,
      y0: box.y0,
      x1,
      y1: box.y1,
      confidence: Math.round(confidence * 100),
      lineIdx,
    });
    cursor = end + 1;
  }
  return words;
}

function looksSideways(boxes: RawBox[]): boolean {
  if (boxes.length < 5) return false;
  const aspects = boxes.map((b) => (b.x1 - b.x0) / Math.max(1, b.y1 - b.y0)).sort((a, b) => a - b);
  const median = aspects[Math.floor(aspects.length / 2)] || 1;
  return median < 0.8;
}

async function recognizeLocked(
  rgba: Uint8Array,
  width: number,
  height: number,
): Promise<PaddleVisualResult> {
  if (!sessionsPromise) sessionsPromise = loadSessions();
  const sessions = await sessionsPromise;
  const rgb = rgbFromRgba(rgba, width, height);
  const sharp = require("sharp") as (
    input: Buffer,
    options: { raw: { width: number; height: number; channels: number } },
  ) => {
    resize(
      width: number,
      height: number,
      options: { fit: "fill" },
    ): {
      removeAlpha(): { raw(): { toBuffer(): Promise<Buffer> } };
    };
  };
  const { rw, rh } = detSize(width, height, 960);
  const tDet = performance.now();
  const resized = await sharp(Buffer.from(rgb), { raw: { width, height, channels: 3 } })
    .resize(rw, rh, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer();
  const input = new Float32Array(3 * rh * rw);
  const plane = rh * rw;
  for (let i = 0; i < plane; i++) {
    const r = resized[i * 3]! / 255;
    const g = resized[i * 3 + 1]! / 255;
    const b = resized[i * 3 + 2]! / 255;
    input[i] = (r - 0.485) / 0.229;
    input[plane + i] = (g - 0.456) / 0.224;
    input[plane * 2 + i] = (b - 0.406) / 0.225;
  }
  const detTensor = new sessions.ort.Tensor("float32", input, [1, 3, rh, rw]);
  const detOut = await sessions.det.run({ x: detTensor });
  const detTensorOut = detOut[sessions.det.outputNames[0]!]!;
  const dims = detTensorOut.dims;
  const mapH = Number(dims[2] || rh);
  const mapW = Number(dims[3] || rw);
  const map = detTensorOut.data as Float32Array;
  const rawBoxes = connectedBoxes(map, mapW, mapH, 0.32);
  const scaled = rawBoxes
    .map((box) => expandAndScale(box, width / mapW, height / mapH, width, height))
    .filter((box) => box.x1 - box.x0 >= 8 && box.y1 - box.y0 >= 8 && box.score >= 0.35);
  const lines = mergeIntoLines(scaled).filter((box) => box.y1 - box.y0 >= 8);
  const detMs = Math.round(performance.now() - tDet);
  if (looksSideways(lines)) {
    return { words: [], text: "", confidence: 0, detMs, recMs: 0, sideways: true };
  }

  const pieces = lines.flatMap((line) => splitWide(line).map((part) => ({ part, line })));
  const tRec = performance.now();
  const recognized: Array<{ line: RawBox; text: string; confidence: number; order: number }> = [];
  const recH = 48;
  for (const item of pieces) {
    const prepared = sampleCropTensor(rgb, width, item.part);
    const recTensor = new sessions.ort.Tensor("float32", prepared.data, [1, 3, recH, prepared.recW]);
    const recOut = await sessions.rec.run({ x: recTensor });
    const recData = recOut[sessions.rec.outputNames[0]!]!;
    const timeSteps = Number(recData.dims[1]);
    const classes = Number(recData.dims[2]);
    const decoded = ctcDecode(recData.data as Float32Array, timeSteps, classes, sessions.charset);
    if (!decoded.text) continue;
    recognized.push({
      line: item.line,
      text: decoded.text,
      confidence: decoded.confidence,
      order: item.part.x0,
    });
  }
  const recMs = Math.round(performance.now() - tRec);

  const grouped = new Map<RawBox, Array<{ text: string; confidence: number; order: number }>>();
  for (const item of recognized) {
    const arr = grouped.get(item.line) || [];
    arr.push(item);
    grouped.set(item.line, arr);
  }
  const words: OcrWordBox[] = [];
  const lineTexts: string[] = [];
  let confSum = 0;
  let confCount = 0;
  let lineIdx = 0;
  for (const line of lines) {
    const parts = (grouped.get(line) || []).sort((a, b) => a.order - b.order);
    const text = parts
      .map((p) => p.text)
      .filter(Boolean)
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    const confidence =
      parts.reduce((sum, p) => sum + p.confidence, 0) / Math.max(1, parts.length);
    lineTexts.push(text);
    words.push(...wordsFromLine(text, line, confidence, lineIdx));
    confSum += confidence;
    confCount += 1;
    lineIdx += 1;
  }
  return {
    words,
    text: lineTexts.join("\n"),
    confidence: Math.round((confCount ? confSum / confCount : 0) * 100),
    detMs,
    recMs,
    sideways: false,
  };
}

export function recognizePassportRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
): Promise<PaddleVisualResult> {
  return withSessionLock(() => recognizeLocked(rgba, width, height));
}
