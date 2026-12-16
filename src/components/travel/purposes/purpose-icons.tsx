"use client";

import type { LucideIcon } from "lucide-react";
import {
  Briefcase,
  Bus,
  ClipboardList,
  Compass,
  FileText,
  Fingerprint,
  Globe2,
  Hotel,
  IdCard,
  Map,
  Plane,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Ticket,
  Users,
} from "lucide-react";
import { defaultPurposeColor, defaultPurposeIcon } from "@/lib/travel/purpose-schema";

const ICONS: Record<string, LucideIcon> = {
  plane: Plane,
  compass: Compass,
  hotel: Hotel,
  medical: Stethoscope,
  fingerprint: Fingerprint,
  id: IdCard,
  globe: Globe2,
  bus: Bus,
  clipboard: ClipboardList,
  shield: ShieldCheck,
  file: FileText,
  ticket: Ticket,
  users: Users,
  sparkles: Sparkles,
  briefcase: Briefcase,
  map: Map,
};

export function PurposeIcon({
  icon,
  code,
  category,
  className,
}: {
  icon?: string;
  code?: string;
  category?: string;
  className?: string;
}) {
  const key = icon || defaultPurposeIcon(code, category);
  const Icon = ICONS[key] || Sparkles;
  return <Icon className={className} />;
}

export function purposeVisual(purpose: { icon?: string; color?: string; code?: string; category?: string }) {
  return {
    icon: purpose.icon || defaultPurposeIcon(purpose.code, purpose.category),
    color: purpose.color || defaultPurposeColor(purpose.code, purpose.category),
  };
}

export const WORK_PURPOSE_ICON_OPTIONS = Array.from(new Set(Object.keys(ICONS)));
