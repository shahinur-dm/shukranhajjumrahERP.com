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
  appName: "Shukran Air International",
  appNameBn: "শুকরান এয়ার ইন্টারন্যাশনাল",
  subtitleEn: "Premium ERP",
  subtitleBn: "প্রিমিয়াম ইআরপি",
  company: "Shukran Air International",
  companyBn: "শুকরান এয়ার ইন্টারন্যাশনাল",
  tagline: "Premium ERP & Operations Management",
  taglineBn: "প্রিমিয়াম ইআরপি ও অপারেশনস ম্যানেজমেন্ট",
  shortTag: "Shukran Air International",
  shortTagBn: "শুকরান এয়ার ইন্টারন্যাশনাল",
  description:
    "Shukran Air International Premium ERP — Unified enterprise operations, travel, CRM, accounting, HR, and service management",
  documentTagline: "Serving with Excellence, Integrity & Dedication",
  logoMark: "S",
  logoMarkFull: "SHUKRAN AIR INTERNATIONAL",
  logoPath: "/shukran-logo.png",
  markPath: "/shukran-mark.png",
  demoEmail: "sukranhajj@gmail.com",
  demoPassword: "Shukran@Demo2027!",
  infoEmail: "info@shukranhajjumrah.com",
  invoicePrefix: "SHU",
  quotationPrefix: "SHU",
} as const;

export const DUAL_LOGO_PRINT_HTML = `<span style="display:inline-flex;align-items:center;gap:10px;background:#ffffff"><img src="/shukran-air-logo.png" alt="Shukran Air International" style="height:48px;width:auto;object-fit:contain"/><span style="display:inline-block;width:1.5px;height:36px;background:#7C828D;border-radius:2px"></span><img src="/separa-overseas-logo.png" alt="Separa Overseas" style="height:46px;width:auto;object-fit:contain"/></span>`;

export function companyLetterhead(name?: string) {
  const v = String(name || "").trim();
  if (!v || /erp|\bpos\b|royal\s*group|sigma\s*elevator/i.test(v) || /[^\u0000-\u007f]/.test(v)) {
    return "SHUKRAN AIR INTERNATIONAL";
  }
  return v;
}

export function displayBusinessName(name?: string, _nameBn?: string, _bn?: boolean) {
  void _nameBn;
  void _bn;
  const raw = String(name || "").trim();
  if (!raw || /royal\s*group|sigma|সিগমা|রয়েল|রয়েল/i.test(raw)) {
    return BRAND.appName;
  }
  return raw;
}
