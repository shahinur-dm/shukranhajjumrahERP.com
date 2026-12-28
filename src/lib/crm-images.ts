const MAX_AVATAR_LEN = 2_200_000;

/**
 * Validates client/lead avatar image URLs safely (compressed raster data URLs or safe static avatar SVGs).
 */
export function sanitizeClientAvatarUrl(value: unknown): string {
  const s = String(value || "").trim();
  if (!s) return "";
  if (s.length > MAX_AVATAR_LEN) return "";
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return s;
  }
  if (/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    try {
      const decoded = Buffer.from(s.split(",")[1] || "", "base64").toString("utf8");
      if (/<script|on\w+\s*=|javascript:|foreignObject/i.test(decoded)) return "";
      return s;
    } catch {
      return "";
    }
  }
  return "";
}

/** Generates a clean SVG monogram portrait avatar data URL for seeded demo CRM profiles. */
export function makeDemoAvatarSvg(name: string, bgHex: string, accentHex: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "C";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bgHex}"/><stop offset="100%" stop-color="${accentHex}"/></linearGradient></defs><rect width="96" height="96" rx="28" fill="url(#g)"/><circle cx="76" cy="20" r="14" fill="rgba(255,255,255,0.16)"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#FFFFFF" font-family="system-ui, -apple-system, sans-serif" font-size="34" font-weight="800">${initials}</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}
