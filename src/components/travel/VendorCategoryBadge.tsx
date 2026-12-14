"use client";

import type { LucideIcon } from "lucide-react";
import {
  Bus,
  Building2,
  HeartPulse,
  Hotel,
  IdCard,
  Plane,
  Stamp,
  Tag,
  Ticket,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { vendorCategoryLabel } from "@/lib/travel/vendor-categories";

export type CategoryVisual = {
  icon: LucideIcon;
  /** Deep accent used for icons, dots and active states. */
  accent: string;
  /** Very light tint used behind the badge. */
  soft: string;
  border: string;
  ink: string;
};

const DEFAULT_VISUAL: CategoryVisual = {
  icon: Building2,
  accent: "#475569",
  soft: "#F1F5F9",
  border: "#CBD5E1",
  ink: "#334155",
};

/** Deep, category-specific accents — never the only signal, always paired with the label. */
export const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  airlines: { icon: Plane, accent: "#2563EB", soft: "#EFF6FF", border: "#BFDBFE", ink: "#1D4ED8" },
  ticket: { icon: Ticket, accent: "#0EA5E9", soft: "#F0F9FF", border: "#BAE6FD", ink: "#0284C7" },
  medical: { icon: HeartPulse, accent: "#059669", soft: "#ECFDF5", border: "#A7F3D0", ink: "#047857" },
  stamping: { icon: Stamp, accent: "#7C3AED", soft: "#F5F3FF", border: "#DDD6FE", ink: "#6D28D9" },
  visa_processing: { icon: IdCard, accent: "#0F766E", soft: "#F0FDFA", border: "#99F6E4", ink: "#0F766E" },
  hotel: { icon: Hotel, accent: "#D97706", soft: "#FFFBEB", border: "#FDE68A", ink: "#B45309" },
  transport: { icon: Bus, accent: "#EA580C", soft: "#FFF7ED", border: "#FED7AA", ink: "#C2410C" },
  other: { icon: Building2, accent: "#475569", soft: "#F1F5F9", border: "#CBD5E1", ink: "#334155" },
};

/** Stable palette for team-created categories — the colour never changes between refreshes. */
const CUSTOM_VISUALS: CategoryVisual[] = [
  { icon: Tag, accent: "#0891B2", soft: "#ECFEFF", border: "#A5F3FC", ink: "#0E7490" },
  { icon: Tag, accent: "#4F46E5", soft: "#EEF2FF", border: "#C7D2FE", ink: "#4338CA" },
  { icon: Tag, accent: "#0D9488", soft: "#F0FDFA", border: "#99F6E4", ink: "#0F766E" },
  { icon: Tag, accent: "#9333EA", soft: "#FAF5FF", border: "#E9D5FF", ink: "#7E22CE" },
  { icon: Tag, accent: "#C2410C", soft: "#FFF7ED", border: "#FED7AA", ink: "#C2410C" },
  { icon: Tag, accent: "#BE123C", soft: "#FFF1F2", border: "#FECDD3", ink: "#BE123C" },
];

function stableHash(value: string): number {
  let hash = 0;
  for (const ch of value) {
    hash = (hash * 31 + (ch.codePointAt(0) || 0)) | 0;
  }
  return Math.abs(hash);
}

export function categoryVisual(category: string | undefined | null): CategoryVisual {
  const key = String(category || "");
  if (CATEGORY_VISUALS[key]) return CATEGORY_VISUALS[key];
  if (!key) return DEFAULT_VISUAL;
  return CUSTOM_VISUALS[stableHash(key.toLowerCase()) % CUSTOM_VISUALS.length];
}

export function VendorCategoryBadge({
  category,
  className,
  compact = false,
}: {
  category: string;
  className?: string;
  compact?: boolean;
}) {
  const visual = categoryVisual(category);
  const Icon = visual.icon;
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border font-bold whitespace-nowrap",
        compact ? "px-2 py-0.5 text-[0.68rem]" : "px-2.5 py-1 text-[0.7rem]",
        className,
      )}
      style={{ backgroundColor: visual.soft, borderColor: visual.border, color: visual.ink }}
      title={vendorCategoryLabel(category)}
    >
      <Icon className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} style={{ color: visual.accent }} />
      <span className="truncate">{vendorCategoryLabel(category)}</span>
    </span>
  );
}
