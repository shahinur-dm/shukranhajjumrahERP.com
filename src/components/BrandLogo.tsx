"use client";

import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/utils";

export function BrandLogo({
  variant = "full",
  customUrl,
  className,
  imgClassName,
  alt = BRAND.appName,
}: {
  variant?: "full" | "mark";
  customUrl?: string;
  className?: string;
  imgClassName?: string;
  alt?: string;
}) {
  const src = customUrl || (variant === "mark" ? BRAND.markPath : BRAND.logoPath);

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden bg-white",
        variant === "mark" ? "rounded-lg p-0.5" : "rounded-lg px-2 py-1",
        className,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        className={cn("h-full w-full object-contain", imgClassName)}
      />
    </span>
  );
}

export function DualBrandLogos({
  customUrl,
  className,
  compact = false,
  size,
}: {
  customUrl?: string;
  className?: string;
  compact?: boolean;
  size?: "default" | "compact" | "invoice";
}) {
  const hasCustomLogo = Boolean(
    customUrl && customUrl !== BRAND.logoPath && customUrl !== BRAND.markPath,
  );
  if (hasCustomLogo) {
    return <BrandLogo variant={compact || size === "compact" ? "mark" : "full"} customUrl={customUrl} className={className} />;
  }
  const mode = size || (compact ? "compact" : "default");
  const imgMax =
    mode === "compact"
      ? "max-h-[34px] w-[46%]"
      : mode === "invoice"
        ? "max-h-full w-[45%]"
        : "max-h-[60px] w-[46%]";
  const dividerClass =
    mode === "compact"
      ? "mx-1 h-6 w-[1.5px]"
      : mode === "invoice"
        ? "mx-2 h-8 sm:h-10 w-[1.5px]"
        : "mx-1.5 h-11 w-[2px]";

  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden bg-white", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/shukran-air-logo.png"
        alt="Shukran Air International"
        className={cn("h-auto shrink-0 object-contain", imgMax)}
      />
      <span
        aria-hidden="true"
        className={cn("shrink-0 rounded-full bg-[#7C828D]", dividerClass)}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/separa-overseas-logo.png"
        alt="Separa Overseas"
        className={cn(
          "h-auto shrink-0 object-contain",
          imgMax,
          mode === "compact" ? "-translate-y-[1px]" : "-translate-y-[2px]",
        )}
      />
    </span>
  );
}
