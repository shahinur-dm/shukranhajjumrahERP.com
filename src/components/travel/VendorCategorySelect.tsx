"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { VENDOR_CATEGORIES, vendorCategoryLabel } from "@/lib/travel/vendor-categories";
import { categoryVisual } from "@/components/travel/VendorCategoryBadge";

type Option = { value: string; label: string };
type MenuRect = { left: number; width: number; top?: number; bottom?: number; maxHeight: number };

/**
 * Vendor-scoped category picker: icons + deep accents, full keyboard support.
 * The list renders in a portal so it is never clipped by a scrolling modal.
 */
export default function VendorCategorySelect({
  value,
  onChange,
  allowAll = false,
  allLabel = "All Categories",
  ariaLabel = "Vendor category",
  className,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  allowAll?: boolean;
  allLabel?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [rect, setRect] = useState<MenuRect | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const options: Option[] = useMemo(
    () => [
      ...(allowAll ? [{ value: "", label: allLabel }] : []),
      ...VENDOR_CATEGORIES.map((c) => ({ value: c.value, label: c.label })),
    ],
    [allowAll, allLabel],
  );

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = options[selectedIndex] || options[0];
  const selectedVisual = categoryVisual(selected?.value || "other");

  /** Measure the trigger so the portal list can sit exactly under (or above) it. */
  const measure = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const box = button.getBoundingClientRect();
    const spaceBelow = window.innerHeight - box.bottom - 14;
    const spaceAbove = box.top - 14;
    const placeAbove = spaceBelow < 220 && spaceAbove > spaceBelow;
    const available = Math.max(180, Math.min(360, placeAbove ? spaceAbove : spaceBelow));
    setRect({
      left: box.left,
      width: box.width,
      ...(placeAbove
        ? { bottom: window.innerHeight - box.top + 6 }
        : { top: box.bottom + 6 }),
      maxHeight: available,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    function onOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onReposition() {
      measure();
    }
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, measure]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  function openList() {
    if (disabled) return;
    measure();
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }

  function commit(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
    buttonRef.current?.focus();
  }

  function onButtonKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      openList();
    }
  }

  function onListKeyDown(event: React.KeyboardEvent<HTMLUListElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => Math.min(options.length - 1, (i < 0 ? -1 : i) + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => Math.max(0, (i < 0 ? options.length : i) - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      commit(activeIndex);
    } else if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      setOpen(false);
      buttonRef.current?.focus();
    }
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onButtonKeyDown}
        className={cn(
          "group flex h-[38px] w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-sm font-semibold text-[#0F172A] transition",
          "border-[#CBD5E1] hover:border-[#0EA5E9] hover:shadow-[0_0_0_3px_rgba(14,165,233,0.10)]",
          "focus-visible:border-[#0EA5E9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0EA5E9]/40",
          disabled && "cursor-not-allowed opacity-60",
          open && "border-[#0EA5E9] ring-2 ring-[#0EA5E9]/25",
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selected ? (
            <span
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md"
              style={{ backgroundColor: selectedVisual.soft }}
            >
              <selectedVisual.icon className="h-3.5 w-3.5" style={{ color: selectedVisual.accent }} />
            </span>
          ) : null}
          <span className="truncate">{selected?.label || "Select category"}</span>
        </span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-[#64748B] transition-transform", open && "rotate-180 text-[#0284C7]")}
        />
      </button>

      {open && rect && typeof document !== "undefined"
        ? createPortal(
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              tabIndex={-1}
              onKeyDown={onListKeyDown}
              style={{
                position: "fixed",
                left: rect.left,
                width: rect.width,
                top: rect.top,
                bottom: rect.bottom,
                maxHeight: rect.maxHeight,
                zIndex: 95,
              }}
              className="overflow-auto rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-[0_18px_40px_rgba(11,17,32,0.18)] focus:outline-none"
            >
              {options.map((option, index) => {
                const visual = categoryVisual(option.value || "other");
                const Icon = visual.icon;
                const isSelected = option.value === value;
                const isActive = index === activeIndex;
                return (
                  <li key={option.value || "all"} role="none">
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-index={index}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => commit(index)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm font-semibold transition",
                        isActive ? "bg-[#F0F9FF] text-[#0284C7]" : "text-[#0F172A] hover:bg-[#F8FAFC]",
                      )}
                    >
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border"
                        style={{ backgroundColor: visual.soft, borderColor: visual.border }}
                      >
                        <Icon className="h-3.5 w-3.5" style={{ color: visual.accent }} />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{option.label}</span>
                      {isSelected ? <Check className="h-4 w-4 shrink-0" style={{ color: visual.accent }} /> : null}
                    </button>
                  </li>
                );
              })}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}

export { vendorCategoryLabel };
