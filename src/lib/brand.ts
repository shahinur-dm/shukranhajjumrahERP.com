export const SHUKRAN_THEME = {
  colors: {
    primaryBlack: "#0B0F19",
    charcoalSurface: "#111827",
    darkSlate: "#1E293B",
    skyBlue: "#0EA5E9",
    skyBlueDeep: "#0284C7",
    skyBlueBright: "#38BDF8",
    skySoftBg: "#F0F9FF",
    skyTintBorder: "#BAE6FD",
    pureWhite: "#FFFFFF",
    mainBackground: "#F8FAFC",
    borderLight: "#E2E8F0",
    primaryText: "#0F172A",
    secondaryText: "#475569",
    mutedText: "#64748B",
  },
} as const;

export const BRAND = {
  appName: "Shukran Hajj Umrah",
  appNameBn: "শুকরান হজ্ব ওমরাহ",
  subtitleEn: "Premium ERP",
  subtitleBn: "প্রিমিয়াম ইআরপি",
  company: "Shukran Hajj Umrah",
  companyBn: "শুকরান হজ্ব ওমরাহ",
  tagline: "Premium ERP & Operations Management",
  taglineBn: "প্রিমিয়াম ইআরপি ও অপারেশনস ম্যানেজমেন্ট",
  shortTag: "Shukran Hajj Umrah",
  shortTagBn: "শুকরান হজ্ব ওমরাহ",
  description:
    "Shukran Hajj Umrah Premium ERP — Bilingual enterprise operations, CRM, accounting, HR, and service management",
  documentTagline: "Serving with Excellence, Integrity & Dedication",
  logoMark: "S",
  logoMarkFull: "SHUKRAN HAJJ UMRAH",
  logoPath: "/shukran-logo.png",
  markPath: "/shukran-mark.png",
  demoEmail: "sukranhajj@gmail.com",
  demoPassword: "Shukran@Demo2027!",
  infoEmail: "info@shukranhajjumrah.com",
  invoicePrefix: "SHU",
  quotationPrefix: "SHU",
} as const;

export function companyLetterhead(name?: string) {
  const v = String(name || "").trim();
  if (!v || /erp|\bpos\b|royal\s*group|sigma\s*elevator/i.test(v) || /[^\u0000-\u007f]/.test(v)) {
    return "SHUKRAN HAJJ UMRAH";
  }
  return v;
}

export function displayBusinessName(name?: string, nameBn?: string, bn?: boolean) {
  const raw = String((bn && nameBn ? nameBn : name) || "").trim();
  if (!raw || /royal\s*group|sigma|সিগমা|রয়েল|রয়েল/i.test(raw)) {
    return bn ? BRAND.appNameBn : BRAND.appName;
  }
  return raw;
}
