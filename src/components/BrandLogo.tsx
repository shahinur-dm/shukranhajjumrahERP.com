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
}: {
  customUrl?: string;
  className?: string;
  compact?: boolean;
}) {
  const hasCustomLogo = Boolean(
    customUrl && customUrl !== BRAND.logoPath && customUrl !== BRAND.markPath,
  );
  if (hasCustomLogo) {
    return <BrandLogo variant={compact ? "mark" : "full"} customUrl={customUrl} className={className} />;
  }
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden bg-white", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/shukran-air-logo.png"
        alt="Shukran Air International"
        className={cn(
          "h-auto shrink-0 object-contain",
          compact ? "max-h-[34px] w-[46%]" : "max-h-[60px] w-[46%]",
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "shrink-0 rounded-full bg-[#7C828D]",
          compact ? "mx-1 h-6 w-[1.5px]" : "mx-1.5 h-11 w-[2px]",
        )}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/separa-overseas-logo.png"
        alt="Separa Overseas"
        className={cn(
          "h-auto shrink-0 object-contain",
          compact ? "max-h-[34px] w-[46%] -translate-y-[1px]" : "max-h-[60px] w-[46%] -translate-y-[2px]",
        )}
      />
    </span>
  );
}
