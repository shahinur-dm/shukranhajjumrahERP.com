"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export type MedicalCenterOption = {
  _id: string;
  name: string;
  normalizedName: string;
};

export default function MedicalNameCombobox({
  value,
  onChange,
  options,
  placeholder = "Type or select medical name...",
  loading = false,
}: {
  value: string;
  onChange: (val: string) => void;
  options: MedicalCenterOption[];
  placeholder?: string;
  loading?: boolean;
}) {
  const listId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [filterActive, setFilterActive] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const normalizedInput = value.trim().replace(/\s+/g, " ").toLowerCase();
  const cleanedDisplay = value.trim().replace(/\s+/g, " ");

  const filtered = useMemo(() => {
    if (!filterActive || !normalizedInput) return options;
    return options.filter(
      (opt) =>
        opt.normalizedName.includes(normalizedInput) ||
        opt.name.toLowerCase().includes(normalizedInput),
    );
  }, [options, filterActive, normalizedInput]);

  const exactMatchExists = useMemo(
    () => Boolean(normalizedInput) && options.some((opt) => opt.normalizedName === normalizedInput),
    [options, normalizedInput],
  );

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  function selectOption(name: string) {
    onChange(name);
    setOpen(false);
    setFilterActive(false);
    setActiveIndex(-1);
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          className="gp-input pr-9"
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            setFilterActive(false);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setFilterActive(true);
            setOpen(true);
            setActiveIndex(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((prev) =>
                filtered.length === 0 ? -1 : prev < filtered.length - 1 ? prev + 1 : 0,
              );
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              setActiveIndex((prev) =>
                filtered.length === 0 ? -1 : prev > 0 ? prev - 1 : filtered.length - 1,
              );
            } else if (e.key === "Enter" && open && activeIndex >= 0 && filtered[activeIndex]) {
              e.preventDefault();
              selectOption(filtered[activeIndex]!.name);
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              e.nativeEvent.stopPropagation();
              setOpen(false);
              setActiveIndex(-1);
            } else if (e.key === "Tab") {
              setOpen(false);
              setActiveIndex(-1);
            }
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Toggle saved medical names dropdown"
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (next) {
                setFilterActive(false);
                setActiveIndex(-1);
                inputRef.current?.focus();
              }
              return next;
            });
          }}
          className="absolute right-2 flex h-6 w-6 items-center justify-center rounded text-[#475569] hover:bg-[#F0F9FF] hover:text-[#0EA5E9]"
        >
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180 text-[#0EA5E9]" : ""}`} />
        </button>
      </div>

      {open ? (
        <div
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-44 overflow-y-auto rounded-lg border border-[#CBD5E1] bg-white shadow-lg"
        >
          {loading ? (
            <div className="px-3 py-2 text-xs text-[#64748B]">Loading saved medical names...</div>
          ) : null}

          {!loading && filtered.length === 0 && !cleanedDisplay ? (
            <div className="px-3 py-2.5 text-xs text-[#64748B]">
              No saved medical names yet. Type a new name to save it.
            </div>
          ) : null}

          {!loading && filtered.length === 0 && cleanedDisplay ? (
            <div className="px-3 py-2 text-xs text-[#475569]">
              No saved match for <span className="font-semibold text-[#0B0F19]">&ldquo;{cleanedDisplay}&rdquo;</span>. Click Save Status to add it.
            </div>
          ) : null}

          {!loading
            ? filtered.map((opt, idx) => {
                const isSelected = opt.normalizedName === normalizedInput;
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={opt._id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectOption(opt.name);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors ${
                      isHighlighted
                        ? "bg-[#E0F2FE] text-[#0B0F19]"
                        : isSelected
                          ? "bg-[#F0F9FF] font-semibold text-[#0284C7]"
                          : "text-[#0B0F19] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <span className="truncate">{opt.name}</span>
                    {isSelected ? <Check className="h-3.5 w-3.5 shrink-0 text-[#0EA5E9]" /> : null}
                  </button>
                );
              })
            : null}

          {!loading && cleanedDisplay && !exactMatchExists && filtered.length > 0 ? (
            <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-3 py-1.5 text-[11px] text-[#475569]">
              New name <span className="font-semibold text-[#0B0F19]">&ldquo;{cleanedDisplay}&rdquo;</span> will be saved on Save Status.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
