/**
 * Document Layout & Page Segmentation for Passports.
 * Distinguishes single bio-data pages vs open two-page passports (top/bottom or side-by-side),
 * isolates Personal Data & Emergency Contact vs Bio-Data vs MRZ zones,
 * and locates/validates the main passenger portrait strictly inside the bio-data page.
 */

export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface OcrWordBox {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence: number;
  lineIdx: number;
}

export interface OcrLineBox {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence: number;
  words: OcrWordBox[];
}

export interface SegmentedPassportLayout {
  mode: "single_bio" | "dual_vertical" | "dual_horizontal";
  documentRect: PixelRect;
  bioPageRect: PixelRect;
  personalPageRect: PixelRect | null;
  mrzRect: PixelRect;
  portraitRect: PixelRect;
}

type TesseractPageLike = {
  text?: string;
  confidence?: number;
  blocks?: Array<{
    paragraphs?: Array<{
      lines?: Array<{
        text?: string;
        confidence?: number;
        bbox?: { x0: number; y0: number; x1: number; y1: number };
        words?: Array<{
          text?: string;
          confidence?: number;
          bbox?: { x0: number; y0: number; x1: number; y1: number };
        }>;
      }>;
    }>;
  }> | null;
};

export function extractWordsAndLines(data: TesseractPageLike): {
  text: string;
  confidence: number;
  words: OcrWordBox[];
  lines: OcrLineBox[];
} {
  const words: OcrWordBox[] = [];
  const lines: OcrLineBox[] = [];
  let lineIdx = 0;

  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        const lineWords: OcrWordBox[] = [];
        for (const w of line.words || []) {
          const txt = String(w.text || "").trim();
          if (!txt || !w.bbox) continue;
          const wb: OcrWordBox = {
            text: txt,
            x0: w.bbox.x0,
            y0: w.bbox.y0,
            x1: w.bbox.x1,
            y1: w.bbox.y1,
            confidence: Number(w.confidence || 0),
            lineIdx,
          };
          words.push(wb);
          lineWords.push(wb);
        }
        if (lineWords.length > 0) {
          const lx0 = line.bbox?.x0 ?? Math.min(...lineWords.map((w) => w.x0));
          const ly0 = line.bbox?.y0 ?? Math.min(...lineWords.map((w) => w.y0));
          const lx1 = line.bbox?.x1 ?? Math.max(...lineWords.map((w) => w.x1));
          const ly1 = line.bbox?.y1 ?? Math.max(...lineWords.map((w) => w.y1));
          lines.push({
            text: String(line.text || lineWords.map((w) => w.text).join(" ")).trim(),
            x0: lx0,
            y0: ly0,
            x1: lx1,
            y1: ly1,
            confidence: Number(line.confidence || 0),
            words: lineWords,
          });
          lineIdx += 1;
        }
      }
    }
  }

  return {
    text: String(data.text || ""),
    confidence: Number(data.confidence || 0),
    words,
    lines,
  };
}

function clampRect(r: PixelRect, maxW: number, maxH: number): PixelRect {
  const left = Math.max(0, Math.min(maxW - 10, Math.round(r.left)));
  const top = Math.max(0, Math.min(maxH - 10, Math.round(r.top)));
  const width = Math.max(10, Math.min(maxW - left, Math.round(r.width)));
  const height = Math.max(10, Math.min(maxH - top, Math.round(r.height)));
  return { left, top, width, height };
}

/**
 * Find the bright paper bounding box from raw RGB pixel buffer (if colored/dark margin surrounds passport).
 */
export function detectBrightPaperBounds(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): PixelRect {
  // Compute brightness projection along rows and cols (sampling step=4 for speed)
  const step = Math.max(2, Math.floor(Math.min(width, height) / 350));
  const rowScores = new Float64Array(Math.ceil(height / step));
  const colScores = new Float64Array(Math.ceil(width / step));

  for (let y = 0; y < height; y += step) {
    let brightCount = 0;
    let total = 0;
    const ry = Math.floor(y / step);
    for (let x = 0; x < width; x += step) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx] || 0;
      const g = rgba[idx + 1] || 0;
      const b = rgba[idx + 2] || 0;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const lum = (r + g + b) / 3;
      const sat = maxC - minC;
      // Paper tends to be light (lum >= 120) with moderate/low saturation (sat <= 65)
      if (lum >= 118 && sat <= 72) {
        brightCount += 1;
        colScores[Math.floor(x / step)] += 1;
      }
      total += 1;
    }
    rowScores[ry] = total > 0 ? brightCount / total : 0;
  }

  const colDenom = Math.max(1, Math.ceil(height / step));
  let xMin = 0;
  let xMax = width - 1;
  let yMin = 0;
  let yMax = height - 1;

  for (let i = 0; i < colScores.length; i++) {
    if (colScores[i]! / colDenom > 0.16) {
      xMin = i * step;
      break;
    }
  }
  for (let i = colScores.length - 1; i >= 0; i--) {
    if (colScores[i]! / colDenom > 0.16) {
      xMax = Math.min(width - 1, (i + 1) * step);
      break;
    }
  }
  for (let i = 0; i < rowScores.length; i++) {
    if (rowScores[i]! > 0.24) {
      yMin = i * step;
      break;
    }
  }
  for (let i = rowScores.length - 1; i >= 0; i--) {
    if (rowScores[i]! > 0.24) {
      yMax = Math.min(height - 1, (i + 1) * step);
      break;
    }
  }

  const rect = clampRect(
    {
      left: xMin,
      top: yMin,
      width: xMax - xMin,
      height: yMax - yMin,
    },
    width,
    height,
  );
  // Sanity guard: if detected paper < 35% of canvas area, return full frame
  if (rect.width * rect.height < width * height * 0.35) {
    return { left: 0, top: 0, width, height };
  }
  return rect;
}

const BIO_ANCHOR_RE = /^(?:PASSPORT|REPUBLIC|BANGLADESH|SURNAME|GIVEN|NATIONALITY|EXPIRY|AUTHORITY|PERSONAL|BGD|P<)/i;
const PERSONAL_ANCHOR_RE = /^(?:EMERGENCY|FATHER|FATHERS|FATHER'S|MOTHER|MOTHERS|MOTHER'S|PERMANENT|GUARDIAN|RELATIONSHIP|TELEPHONE|SPOUSE|DATA)$/i;
const MRZ_LIKE_RE = /[A-Z0-9<]{12,}/;

/**
 * Segment an image into Bio-Data Page, optional Personal Data / Emergency Contact Page,
 * MRZ zone, and left-side Portrait candidate zone.
 */
export function segmentPassportLayout(opts: {
  width: number;
  height: number;
  paperRect: PixelRect;
  lines: OcrLineBox[];
  words: OcrWordBox[];
}): SegmentedPassportLayout {
  const { width, height, paperRect, lines, words } = opts;

  const personalYs: number[] = [];
  const personalXs: number[] = [];
  const bioYs: number[] = [];
  const bioXs: number[] = [];
  const mrzCandidateLines: OcrLineBox[] = [];

  for (const w of words) {
    const clean = w.text.replace(/[^A-Za-z0-9<']/g, "");
    if (!clean) continue;
    const cy = (w.y0 + w.y1) / 2;
    const cx = (w.x0 + w.x1) / 2;
    if (PERSONAL_ANCHOR_RE.test(clean)) {
      personalYs.push(cy);
      personalXs.push(cx);
    } else if (BIO_ANCHOR_RE.test(clean)) {
      bioYs.push(cy);
      bioXs.push(cx);
    }
  }

  for (const l of lines) {
    const dense = l.text.toUpperCase().replace(/\s+/g, "");
    if (
      dense.length >= 24 &&
      (dense.includes("<<") || /^P[<A-Z]/.test(dense) || (MRZ_LIKE_RE.test(dense) && /\d{6}/.test(dense)))
    ) {
      // Ignore vertical perforated passport number margins (tall narrow bbox)
      const lw = l.x1 - l.x0;
      const lh = l.y1 - l.y0;
      if (lw > lh * 2.5) {
        mrzCandidateLines.push(l);
      }
    }
  }

  const minMrzY0 = mrzCandidateLines.length
    ? Math.min(...mrzCandidateLines.map((l) => l.y0))
    : paperRect.top + paperRect.height * 0.78;
  const maxMrzY1 = mrzCandidateLines.length
    ? Math.max(...mrzCandidateLines.map((l) => l.y1))
    : paperRect.top + paperRect.height * 0.94;

  const avgPersonalY = personalYs.length
    ? personalYs.reduce((a, b) => a + b, 0) / personalYs.length
    : null;
  const maxPersonalY = personalYs.length ? Math.max(...personalYs) : null;
  const minBioY = bioYs.length ? Math.min(...bioYs) : null;

  // Determine whether image contains 2 stacked pages (top personal data + bottom bio page)
  // OR tall open booklet (height / width > 1.05 of bright paper!)
  const paperAspect = paperRect.height / Math.max(1, paperRect.width);
  const hasTopPersonalKeywords =
    avgPersonalY !== null &&
    ((minBioY !== null && avgPersonalY < minBioY - paperRect.height * 0.08) ||
      avgPersonalY < paperRect.top + paperRect.height * 0.45);
  const looksStackedDualByGeometry =
    paperAspect >= 1.05 &&
    (hasTopPersonalKeywords || (maxMrzY1 - paperRect.top) > paperRect.width * 0.85);

  if (looksStackedDualByGeometry) {
    // Estimate standard TD3 bio-page height from booklet width (~0.70-0.75 * paperWidth)
    const estimatedBioH = Math.round(paperRect.width * 0.72);
    const bioBottom = Math.min(
      height,
      Math.round(Math.max(maxMrzY1 + estimatedBioH * 0.06, paperRect.top + paperRect.height * 0.96)),
    );
    let bioTop = Math.max(paperRect.top + Math.round(paperRect.height * 0.36), bioBottom - estimatedBioH);

    // Refine split using actual lowest Personal Data keyword and highest Bio-Data header if close
    if (maxPersonalY !== null && minBioY !== null && minBioY > maxPersonalY) {
      const gapMid = Math.round((maxPersonalY + minBioY) / 2);
      // Keep gapMid only if it respects realistic bio aspect ratio
      if (bioBottom - gapMid >= paperRect.width * 0.56 && bioBottom - gapMid <= paperRect.width * 0.86) {
        bioTop = gapMid;
      }
    } else if (maxPersonalY !== null && bioTop < maxPersonalY + 12) {
      bioTop = Math.min(Math.round(paperRect.top + paperRect.height * 0.54), Math.round(maxPersonalY + 18));
    }

    const bioPageRect = clampRect(
      {
        left: paperRect.left,
        top: bioTop,
        width: paperRect.width,
        height: bioBottom - bioTop,
      },
      width,
      height,
    );

    const personalPageRect = clampRect(
      {
        left: paperRect.left,
        top: paperRect.top,
        width: paperRect.width,
        height: Math.max(120, bioTop - paperRect.top + 12),
      },
      width,
      height,
    );

    const mrzTop = Math.max(
      bioPageRect.top + Math.round(bioPageRect.height * 0.72),
      mrzCandidateLines.length ? Math.round(minMrzY0 - bioPageRect.height * 0.04) : bioPageRect.top + Math.round(bioPageRect.height * 0.74),
    );
    const mrzRect = clampRect(
      {
        left: bioPageRect.left,
        top: mrzTop,
        width: bioPageRect.width,
        height: bioPageRect.top + bioPageRect.height - mrzTop,
      },
      width,
      height,
    );

    const portraitRect = clampRect(
      {
        left: bioPageRect.left + Math.round(bioPageRect.width * 0.045),
        top: bioPageRect.top + Math.round(bioPageRect.height * 0.21),
        width: Math.round(bioPageRect.width * 0.275),
        height: Math.round(bioPageRect.height * 0.51),
      },
      width,
      height,
    );

    return {
      mode: "dual_vertical",
      documentRect: paperRect,
      bioPageRect,
      personalPageRect,
      mrzRect,
      portraitRect,
    };
  }

  // Check horizontal side-by-side (left personal data, right bio page)
  const avgPersonalX = personalXs.length
    ? personalXs.reduce((a, b) => a + b, 0) / personalXs.length
    : null;
  const avgBioX = bioXs.length ? bioXs.reduce((a, b) => a + b, 0) / bioXs.length : null;
  if (
    paperRect.width / Math.max(1, paperRect.height) > 1.75 &&
    avgPersonalX !== null &&
    avgBioX !== null &&
    Math.abs(avgBioX - avgPersonalX) > paperRect.width * 0.28
  ) {
    const midX = Math.round(paperRect.left + paperRect.width / 2);
    const bioOnRight = avgBioX > midX;
    const bioPageRect = clampRect(
      {
        left: bioOnRight ? midX - 8 : paperRect.left,
        top: paperRect.top,
        width: Math.round(paperRect.width / 2) + 8,
        height: paperRect.height,
      },
      width,
      height,
    );
    const personalPageRect = clampRect(
      {
        left: bioOnRight ? paperRect.left : midX - 8,
        top: paperRect.top,
        width: Math.round(paperRect.width / 2) + 8,
        height: paperRect.height,
      },
      width,
      height,
    );
    const mrzRect = clampRect(
      {
        left: bioPageRect.left,
        top: bioPageRect.top + Math.round(bioPageRect.height * 0.72),
        width: bioPageRect.width,
        height: Math.round(bioPageRect.height * 0.28),
      },
      width,
      height,
    );
    const portraitRect = clampRect(
      {
        left: bioPageRect.left + Math.round(bioPageRect.width * 0.045),
        top: bioPageRect.top + Math.round(bioPageRect.height * 0.20),
        width: Math.round(bioPageRect.width * 0.275),
        height: Math.round(bioPageRect.height * 0.52),
      },
      width,
      height,
    );
    return {
      mode: "dual_horizontal",
      documentRect: paperRect,
      bioPageRect,
      personalPageRect,
      mrzRect,
      portraitRect,
    };
  }

  // Standard single bio-data page
  const bioPageRect = paperRect;
  const mrzTop = mrzCandidateLines.length
    ? Math.max(
        bioPageRect.top + Math.round(bioPageRect.height * 0.68),
        Math.round(minMrzY0 - bioPageRect.height * 0.04),
      )
    : bioPageRect.top + Math.round(bioPageRect.height * 0.72);
  const mrzRect = clampRect(
    {
      left: bioPageRect.left,
      top: mrzTop,
      width: bioPageRect.width,
      height: bioPageRect.top + bioPageRect.height - mrzTop,
    },
    width,
    height,
  );
  const portraitRect = clampRect(
    {
      left: bioPageRect.left + Math.round(bioPageRect.width * 0.04),
      top: bioPageRect.top + Math.round(bioPageRect.height * 0.19),
      width: Math.round(bioPageRect.width * 0.275),
      height: Math.round(bioPageRect.height * 0.52),
    },
    width,
    height,
  );

  return {
    mode: "single_bio",
    documentRect: paperRect,
    bioPageRect,
    personalPageRect: null,
    mrzRect,
    portraitRect,
  };
}

/**
 * Evaluate whether an extracted portrait buffer looks like an actual photographic portrait
 * rather than blank paper, a hinge seam, or high-contrast text lines.
 */
export function assessPortraitCandidatePlausibility(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): { plausible: boolean; score: number } {
  if (width < 40 || height < 50) return { plausible: false, score: 0 };

  let lumSum = 0;
  let lumSqSum = 0;
  let colorDiffSum = 0;
  let skinLikePixels = 0;
  let total = 0;

  // Sample central 65% where face/shoulders live
  const xStart = Math.floor(width * 0.15);
  const xEnd = Math.ceil(width * 0.85);
  const yStart = Math.floor(height * 0.12);
  const yEnd = Math.ceil(height * 0.88);

  for (let y = yStart; y < yEnd; y += 2) {
    for (let x = xStart; x < xEnd; x += 2) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx] || 0;
      const g = rgba[idx + 1] || 0;
      const b = rgba[idx + 2] || 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumSum += lum;
      lumSqSum += lum * lum;
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      colorDiffSum += spread;
      // Wide skin-tone range across complexions + dark hair in upper third
      if (
        (r > 70 && g > 45 && b > 30 && r >= g && g >= b * 0.78 && spread >= 12) ||
        (y < height * 0.45 && lum < 75)
      ) {
        skinLikePixels += 1;
      }
      total += 1;
    }
  }

  if (total === 0) return { plausible: false, score: 0 };
  const meanLum = lumSum / total;
  const variance = Math.max(0, lumSqSum / total - meanLum * meanLum);
  const stdDev = Math.sqrt(variance);
  const avgColorSpread = colorDiffSum / total;
  const featureRatio = skinLikePixels / total;

  // Blank cream hinge: stdDev < 18 and avgColorSpread < 12; valid photo has strong tonal + hair/skin variation
  const plausible = stdDev >= 18 && (featureRatio >= 0.06 || avgColorSpread >= 10);
  const score = Math.round(stdDev * 0.6 + avgColorSpread * 1.2 + featureRatio * 100);
  return { plausible, score };
}
