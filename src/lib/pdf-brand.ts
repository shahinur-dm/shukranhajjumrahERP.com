import { readFile } from "node:fs/promises";
import path from "node:path";
import type { jsPDF } from "jspdf";

const SHUKRAN_AIR_ASPECT = 828 / 342;
const SEPARA_OVERSEAS_ASPECT = 752 / 372;

export type DualLogoDataUrls = { shukran: string; separa: string };

let cachedDualLogoDataUrls: DualLogoDataUrls | null = null;

export async function loadDualLogoDataUrls(): Promise<DualLogoDataUrls> {
  if (cachedDualLogoDataUrls) return cachedDualLogoDataUrls;
  const [shukranBuf, separaBuf] = await Promise.all([
    readFile(path.join(process.cwd(), "public", "shukran-air-logo.png")),
    readFile(path.join(process.cwd(), "public", "separa-overseas-logo.png")),
  ]);
  cachedDualLogoDataUrls = {
    shukran: `data:image/png;base64,${shukranBuf.toString("base64")}`,
    separa: `data:image/png;base64,${separaBuf.toString("base64")}`,
  };
  return cachedDualLogoDataUrls;
}

export function dualLogosPdfWidth(heightMm: number) {
  const shukranW = heightMm * SHUKRAN_AIR_ASPECT;
  const separaH = heightMm * 0.96;
  const separaW = separaH * SEPARA_OVERSEAS_ASPECT;
  const gap = Math.max(1.8, heightMm * 0.21);
  return shukranW + gap * 2 + separaW;
}

export function drawHorizontalDualLogosPdfSync(
  doc: jsPDF,
  logos: DualLogoDataUrls,
  opts: { x: number; y: number; heightMm: number },
): number {
  const h = opts.heightMm;
  const shukranW = h * SHUKRAN_AIR_ASPECT;
  const separaH = h * 0.96;
  const separaW = separaH * SEPARA_OVERSEAS_ASPECT;
  const gap = Math.max(1.8, h * 0.21);

  doc.addImage(logos.shukran, "PNG", opts.x, opts.y, shukranW, h);

  const divX = opts.x + shukranW + gap;
  doc.setDrawColor(124, 130, 141);
  doc.setLineWidth(0.45);
  doc.line(divX, opts.y + 0.8, divX, opts.y + h - 0.8);

  const separaX = divX + gap;
  const separaY = opts.y + (h - separaH) / 2 - 0.25;
  doc.addImage(logos.separa, "PNG", separaX, separaY, separaW, separaH);

  return shukranW + gap * 2 + separaW;
}

/**
 * Draws the horizontal dual brand header (Shukran Air International | Separa Overseas)
 * inside a jsPDF document while preserving both logos' original aspect ratios.
 */
export async function drawHorizontalDualLogosPdf(
  doc: jsPDF,
  opts: { x: number; y: number; heightMm: number },
): Promise<number> {
  const logos = await loadDualLogoDataUrls();
  return drawHorizontalDualLogosPdfSync(doc, logos, opts);
}
