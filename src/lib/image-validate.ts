/**
 * Safe image validation for company branding uploads (logo / favicon).
 * No SVG is accepted (avoids scriptable content), no remote URL injection.
 * Validates data-URL MIME, magic bytes, byte size and pixel dimensions.
 */
export type ImageKind = "logo" | "favicon";

export type ImageCheck =
  | { ok: true; dataUrl: string; mime: string; bytes: number; width: number; height: number }
  | { ok: false; error: string };

const LIMITS: Record<ImageKind, { maxBytes: number; maxDim: number }> = {
  logo: { maxBytes: 1_500_000, maxDim: 4000 },
  favicon: { maxBytes: 512_000, maxDim: 1024 },
};

const ALLOWED_MIME = new Set(["image/png", "image/jpeg", "image/jpg", "image/x-icon", "image/vnd.microsoft.icon"]);

function pngSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (!(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function jpegSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const len = buf.readUInt16BE(offset + 2);
    if (len < 2) return null;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (offset + 9 >= buf.length) return null;
      return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
    }
    offset += 2 + len;
  }
  return null;
}

function icoSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 6) return null;
  if (!(buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00)) return null;
  const width = buf[6] === 0 ? 256 : buf[6];
  const height = buf[7] === 0 ? 256 : buf[7];
  return { width, height };
}

export function validateImageDataUrl(raw: string, kind: ImageKind): ImageCheck {
  const input = String(raw || "").trim();
  if (!input) return { ok: false, error: "image_required" };
  if (!input.startsWith("data:")) return { ok: false, error: "invalid_format" };
  const match = input.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return { ok: false, error: "invalid_format" };
  const mime = match[1].toLowerCase();
  if (mime.includes("svg")) return { ok: false, error: "svg_not_allowed" };
  if (!ALLOWED_MIME.has(mime)) return { ok: false, error: "unsupported_format" };
  let buf: Buffer;
  try {
    buf = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
  } catch {
    return { ok: false, error: "invalid_image" };
  }
  const limits = LIMITS[kind];
  if (buf.length < 16) return { ok: false, error: "invalid_image" };
  if (buf.length > limits.maxBytes) return { ok: false, error: "too_large" };

  const png = pngSize(buf);
  const jpeg = png ? null : jpegSize(buf);
  const ico = png || jpeg ? null : icoSize(buf);
  const dims = png || jpeg || ico;
  if (!dims) return { ok: false, error: "invalid_or_unsupported_image" };
  if (!dims.width || !dims.height) return { ok: false, error: "invalid_dimensions" };
  if (dims.width > limits.maxDim || dims.height > limits.maxDim) return { ok: false, error: "dimensions_too_large" };
  // PNG must match declared MIME; JPEG accepts jpeg/jpg; ICO accepts both ico MIMEs.
  if (mime === "image/png" && !png) return { ok: false, error: "content_mismatch" };
  if ((mime === "image/jpeg" || mime === "image/jpg") && !jpeg) return { ok: false, error: "content_mismatch" };
  if ((mime === "image/x-icon" || mime === "image/vnd.microsoft.icon") && !ico) return { ok: false, error: "content_mismatch" };

  return {
    ok: true,
    dataUrl: `data:${mime};base64,${buf.toString("base64")}`,
    mime,
    bytes: buf.length,
    width: dims.width,
    height: dims.height,
  };
}
