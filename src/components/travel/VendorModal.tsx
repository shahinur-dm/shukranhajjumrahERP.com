"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { animateModalIn } from "@/lib/gsap";

/**
 * Vendor-module only modal shell.
 * The shared ERP Modal is used by every module, so this premium deep-navy
 * variant lives here instead of changing global behaviour.
 */
export default function VendorModal({
  open,
  title,
  subtitle,
  icon: Icon,
  accent = "#0EA5E9",
  onClose,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  accent?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "md" | "lg";
}) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const mouseDownOnBackdropRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      // A category dropdown (portaled listbox) owns Escape while it is open.
      if (document.querySelector('[role="listbox"]')) return;
      onCloseRef.current();
    }
    document.addEventListener("keydown", onKey);

    const frame = requestAnimationFrame(() => {
      animateModalIn(backdropRef.current, panelRef.current);
      panelRef.current?.focus();
    });

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={backdropRef}
      className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto p-3 pb-10 sm:items-center sm:p-6"
      style={{ background: "rgba(11, 17, 32, 0.62)", backdropFilter: "blur(4px)" }}
      role="presentation"
      onMouseDown={(event) => {
        mouseDownOnBackdropRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        const startedOnBackdrop = mouseDownOnBackdropRef.current;
        mouseDownOnBackdropRef.current = false;
        if (startedOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cn(
          "w-full overflow-hidden rounded-2xl border border-[#1E293B]/40 bg-white shadow-[0_30px_80px_rgba(11,17,32,0.45)] focus:outline-none",
          size === "lg" ? "max-w-4xl" : "max-w-2xl",
        )}
      >
        <div
          className="relative flex items-start justify-between gap-4 px-5 py-4 text-white"
          style={{
            background: `linear-gradient(135deg, #0B1120 0%, #0F172A 55%, ${accent}22 100%)`,
            borderBottom: `3px solid ${accent}`,
          }}
        >
          <div className="flex min-w-0 items-start gap-3">
            {Icon ? (
              <span
                className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15"
                style={{ backgroundColor: `${accent}26` }}
              >
                <Icon className="h-5 w-5" style={{ color: accent }} />
              </span>
            ) : null}
            <div className="min-w-0">
              <h2 className="truncate text-base font-extrabold tracking-tight text-white sm:text-lg">{title}</h2>
              {subtitle ? <p className="mt-0.5 text-xs font-medium text-[#CBD5E1]">{subtitle}</p> : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/15 text-[#E2E8F0] transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>

        {footer ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
