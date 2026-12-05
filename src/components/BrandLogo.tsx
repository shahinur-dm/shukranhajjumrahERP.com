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
