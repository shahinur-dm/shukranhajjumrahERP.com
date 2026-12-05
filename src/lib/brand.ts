export const SHUKRAN_THEME = {
  colors: {
    deepBrown: "#30251B",
    secondaryBrown: "#75634F",
    royalGold: "#C99536",
    lightGold: "#E5C58B",
    warmCream: "#F5EFE5",
    softBeige: "#E9E1D5",
    pureWhite: "#FFFFFF",
    mainBackground: "#F8F7F4",
    primaryText: "#30251B",
    secondaryText: "#756F67",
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
