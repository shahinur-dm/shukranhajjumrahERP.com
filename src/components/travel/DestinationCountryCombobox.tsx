"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import {
  listCanonicalCountries,
  searchCanonicalCountries,
  type NormalizedCountry,
} from "@/lib/travel/country-utils";

const NOT_ASSIGNED = "";

type Option = NormalizedCountry | { countryKey: ""; countryName: "Not assigned"; isoCode: ""; isKnown: false };

export default function DestinationCountryCombobox({
  value,
  onChange,
}: {
  value: string;
  onChange: (countryKey: string) => void;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const countries = useMemo(() => listCanonicalCountries(), []);
  const selected = countries.find((country) => country.countryKey === value) || null;
  const selectedLabel = selected?.countryName || "Not assigned";
  const selectedLabelRef = useRef(selectedLabel);
  useEffect(() => {
    selectedLabelRef.current = selectedLabel;
  }, [selectedLabel]);
  const [open, setOpen] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [draft, setDraft] = useState(selectedLabel);
  const [activeIndex, setActiveIndex] = useState(0);
  const [seenValue, setSeenValue] = useState(value);
  if (!open && value !== seenValue) {
    setSeenValue(value);
    setDraft(selectedLabel);
  }

  const matches = useMemo(() => {
    if (!filtering || !draft.trim() || draft === "Not assigned") return countries;
    return searchCanonicalCountries(draft);
  }, [countries, draft, filtering]);

  const options: Option[] = filtering && draft.trim() && draft !== "Not assigned"
    ? matches
    : [{ countryKey: NOT_ASSIGNED, countryName: "Not assigned", isoCode: "", isKnown: false }, ...countries];

  useEffect(() => {
    function onDoc(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setFiltering(false);
        setDraft(selectedLabelRef.current);
      }
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function commit(key: string) {
    onChange(key);
    const next = countries.find((country) => country.countryKey === key);
    setDraft(next?.countryName || "Not assigned");
    setFiltering(false);
    setOpen(false);
    setActiveIndex(0);
  }

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (options.length === 0 ? 0 : index < options.length - 1 ? index + 1 : 0));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (options.length === 0 ? 0 : index > 0 ? index - 1 : options.length - 1));
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setFiltering(false);
      setDraft(selected?.countryName || "Not assigned");
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (open && options[activeIndex]) {
        commit(options[activeIndex].countryKey);
        return;
      }
      if (matches.length === 1) {
        commit(matches[0].countryKey);
        return;
      }
      const exact = countries.find((country) => country.countryName.toLowerCase() === draft.trim().toLowerCase());
      if (exact) commit(exact.countryKey);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="Destination Country"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        className="gp-input pr-8"
        value={draft}
        onFocus={() => {
          setOpen(true);
          setFiltering(false);
          if (!value) setDraft("");
          else inputRef.current?.select();
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          setFiltering(true);
          setOpen(true);
          setActiveIndex(0);
        }}
        onBlur={() => {
          window.setTimeout(() => {
            if (rootRef.current?.contains(document.activeElement)) return;
            const typed = draft.trim();
            if (!typed) {
              commit(NOT_ASSIGNED);
              return;
            }
            const exact = countries.find((country) => country.countryName.toLowerCase() === typed.toLowerCase());
            const found = searchCanonicalCountries(typed);
            if (exact) commit(exact.countryKey);
            else if (found.length === 1) commit(found[0].countryKey);
            else {
              setDraft(selected?.countryName || "Not assigned");
              setFiltering(false);
              setOpen(false);
            }
          }, 0);
        }}
        onKeyDown={onInputKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Open destination countries"
        className="absolute inset-y-0 right-0 flex w-8 items-center justify-center text-slate-500"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          setFiltering(false);
          setOpen((current) => !current);
          setDraft(selected?.countryName || "Not assigned");
          inputRef.current?.focus();
        }}
      >
        <ChevronDown className="h-4 w-4" />
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-[var(--gp-radius)] border border-[var(--gp-line-strong)] bg-white py-1 shadow-lg"
        >
          {options.length === 0 ? (
            <li className="px-3 py-2 text-sm text-slate-500">No matching country</li>
          ) : (
            options.map((option, index) => (
              <li key={option.countryKey || "not-assigned"} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={option.countryKey === value}
                  className={`flex w-full px-3 py-1.5 text-left text-sm ${
                    index === activeIndex ? "bg-sky-50 text-sky-950" : "text-slate-800"
                  }`}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => commit(option.countryKey)}
                >
                  {option.countryName}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
