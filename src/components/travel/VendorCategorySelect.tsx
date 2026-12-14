"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { normalizeCategoryKey, normalizeCategoryDisplay } from "@/lib/travel/vendor-categories";
import { categoryVisual } from "@/components/travel/VendorCategoryBadge";

export type CategoryOption = { value: string; label: string; custom?: boolean };
type MenuRect = { left: number; width: number; top?: number; bottom?: number; maxHeight: number };
type Row =
  | { kind: "option"; value: string; label: string }
  | { kind: "create"; value: string };

/**
 * Vendor-scoped category combobox: pick an existing category or type a new
 * one. New names are only staged here — the backend creates the category when
 * the vendor is actually saved, so cancelling never leaves stray categories.
 * The panel renders in a portal so a scrolling modal never clips it.
 */
export default function VendorCategorySelect({
  value,
  onChange,
  categories,
  allowAll = false,
  allLabel = "All Categories",
  creatable = false,
  ariaLabel = "Vendor category",
  className,
  disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  categories: CategoryOption[];
  allowAll?: boolean;
  allLabel?: string;
  creatable?: boolean;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  const [rect, setRect] = useState<MenuRect | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selected = useMemo(
    () => categories.find((c) => c.value === value) || (value ? { value, label: value } : null),
    [categories, value],
  );
  const selectedVisual = categoryVisual(selected?.value || "other");

  const rows: Row[] = useMemo(() => {
    const q = normalizeCategoryKey(query);
    const list: Row[] = [];
    if (allowAll && !q) list.push({ kind: "option", value: "", label: allLabel });

    for (const c of categories) {
      const keyValue = normalizeCategoryKey(c.value);
      const keyLabel = normalizeCategoryKey(c.label);
      if (!q || keyValue.includes(q) || keyLabel.includes(q)) {
        list.push({ kind: "option", value: c.value, label: c.label });
      }
    }

    const display = normalizeCategoryDisplay(query);
    const qKey = normalizeCategoryKey(display);
    if (creatable && qKey) {
      const exact = categories.some(
        (c) =>
          normalizeCategoryKey(c.value) === qKey || normalizeCategoryKey(c.label) === qKey,
      );
      if (!exact) list.push({ kind: "create", value: display });
    }
    return list;
  }, [categories, query, allowAll, allLabel, creatable]);

  /** Measure the trigger so the portal panel sits exactly under (or above) it. */
  const measure = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const box = button.getBoundingClientRect();
    const spaceBelow = window.innerHeight - box.bottom - 14;
    const spaceAbove = box.top - 14;
    const placeAbove = spaceBelow < 260 && spaceAbove > spaceBelow;
    const available = Math.max(200, Math.min(380, placeAbove ? spaceAbove : spaceBelow));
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
      if (panelRef.current?.contains(target)) return;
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
    inputRef.current?.focus();
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  function openList() {
    if (disabled) return;
    measure();
    setQuery("");
    const idx = rows.findIndex((r) => r.kind === "option" && r.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    setOpen(true);
  }

  function closeList(focusTrigger = true) {
    setOpen(false);
    setQuery("");
    if (focusTrigger) buttonRef.current?.focus();
  }

  function commitRow(row: Row | undefined) {
    if (!row) return;
    onChange(row.value);
    closeList();
  }

  function onTriggerKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      openList();
    }
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => Math.min(rows.length - 1, (i < 0 ? -1 : i) + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => Math.max(0, (i < 0 ? rows.length : i) - 1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(rows.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (rows.length === 0) return;
      if (activeIndex >= 0 && rows[activeIndex]) commitRow(rows[activeIndex]);
      else if (creatable && query.trim()) commitRow(rows[rows.length - 1]);
      else commitRow(rows[0]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeList();
    } else if (event.key === "Tab") {
      closeList(false);
    }
  }

  function onQueryChange(next: string) {
    setQuery(next);
    setActiveIndex(0);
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
        onClick={() => (open ? closeList() : openList())}
        onKeyDown={onTriggerKeyDown}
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
            <div
              ref={panelRef}
              style={{
                position: "fixed",
                left: rect.left,
                width: rect.width,
                top: rect.top,
                bottom: rect.bottom,
                zIndex: 95,
              }}
              className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_18px_40px_rgba(11,17,32,0.18)]"
            >
              <div className="border-b border-[#E2E8F0] p-1.5">
                <input
                  ref={inputRef}
                  type="text"
                  role="combobox"
                  aria-expanded={open}
                  aria-controls={listId}
                  aria-autocomplete="list"
                  aria-label={ariaLabel}
                  value={query}
                  onChange={(event) => onQueryChange(event.target.value)}
                  onKeyDown={onInputKeyDown}
                  placeholder="Type or select category..."
                  autoComplete="off"
                  spellCheck={false}
                  className="h-9 w-full rounded-lg border border-transparent bg-[#F8FAFC] px-2.5 text-sm font-semibold text-[#0F172A] outline-none placeholder:font-normal placeholder:text-[#94A3B8] focus:border-[#0EA5E9] focus:bg-white"
                />
              </div>

              <ul
                ref={listRef}
                id={listId}
                role="listbox"
                aria-label={ariaLabel}
                style={{ maxHeight: Math.max(120, rect.maxHeight - 52) }}
                className="overflow-auto p-1.5 focus:outline-none"
              >
                {rows.length === 0 ? (
                  <li className="px-2.5 py-2 text-xs font-medium text-[#64748B]">
                    No category matches. {creatable ? "Type a name to create one." : ""}
                  </li>
                ) : null}
                {rows.map((row, index) => {
                  const isActive = index === activeIndex;
                  if (row.kind === "create") {
                    return (
                      <li key={`create-${row.value}`} role="none">
                        <button
                          type="button"
                          role="option"
                          aria-selected={false}
                          data-index={index}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => commitRow(row)}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm font-bold transition",
                            isActive ? "bg-[#F0F9FF] text-[#0284C7]" : "text-[#334155] hover:bg-[#F8FAFC]",
                          )}
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#BAE6FD] bg-[#F0F9FF]">
                            <Plus className="h-3.5 w-3.5 text-[#0EA5E9]" />
                          </span>
                          <span className="min-w-0 flex-1 truncate">
                            + Create &ldquo;{row.value}&rdquo;
                          </span>
                        </button>
                      </li>
                    );
                  }

                  const visual = categoryVisual(row.value || "other");
                  const Icon = visual.icon;
                  const isSelected = row.value === value;
                  return (
                    <li key={row.value || "all"} role="none">
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-index={index}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => commitRow(row)}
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
                        <span className="min-w-0 flex-1 truncate">{row.label}</span>
                        {isSelected ? <Check className="h-4 w-4 shrink-0" style={{ color: visual.accent }} /> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
