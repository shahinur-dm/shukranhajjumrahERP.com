"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Loader2, Search, UserCheck, X } from "lucide-react";

export type PassengerLite = {
  _id: string;
  fullName: string;
  passportNumber?: string;
  paxCode?: string;
  mobile?: string;
  clientType?: string;
};

export type ActiveMembershipLite = {
  passengerId: string;
  groupId: string;
  groupName: string;
  groupCode: string;
  travelMonth: string;
  departureDate: string | null;
  returnDate: string | null;
  groupStatus: string;
  memberId: string;
  packageSubOption: string;
  agreedPrice: number;
  assignedAt: string | null;
};

function normalizeMobileQuery(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length >= 6 && /^\+?[\d\s\-()]+$/.test(trimmed)) {
    let d = digits;
    if (d.startsWith("880")) d = `0${d.slice(3)}`;
    else if (d.startsWith("88")) d = `0${d.slice(2)}`;
    else if (d.length === 10 && d.startsWith("1")) d = `0${d}`;
    return d;
  }
  return trimmed;
}

function shortDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric" }).format(d);
}

export default function PassengerSearchSelect({
  selectedId,
  selectedLabel,
  onSelect,
  onClear,
  onBlocked,
  placeholder = "Search name, passport, mobile or PAX code...",
  disabled,
}: {
  selectedId: string;
  selectedLabel?: string;
  onSelect: (passenger: PassengerLite) => void;
  onClear?: () => void;
  onBlocked?: (passenger: PassengerLite, membership: ActiveMembershipLite) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<PassengerLite[]>([]);
  const [memberships, setMemberships] = useState<Record<string, ActiveMembershipLite[]>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [touched, setTouched] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const requestRef = useRef(0);

  // Close when clicking outside.
  useEffect(() => {
    function onDocDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, []);

  // Debounced server-side search.
  useEffect(() => {
    if (!open) return;
    const text = query.trim();
    if (text.length < 2) {
      const t = setTimeout(() => {
        setResults([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const timer = setTimeout(async () => {
      const requestId = ++requestRef.current;
      setLoading(true);
      setError("");
      try {
        const q = normalizeMobileQuery(text);
        const res = await fetch(`/api/travel/passengers?limit=8&q=${encodeURIComponent(q)}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (requestId !== requestRef.current) return;
        if (!res.ok) throw new Error(json.message || "Passenger search failed.");
        const list: PassengerLite[] = json.data || [];
        setResults(list);
        setHighlight(0);
        if (list.length) {
          const ids = list.map((p) => p._id).join(",");
          const memRes = await fetch(`/api/travel/umrah/active-memberships?passengerIds=${encodeURIComponent(ids)}`, { cache: "no-store" });
          const memJson = await memRes.json().catch(() => ({}));
          if (requestId !== requestRef.current) return;
          const map: Record<string, ActiveMembershipLite[]> = {};
          for (const m of (memJson.data || []) as ActiveMembershipLite[]) {
            map[m.passengerId] = [...(map[m.passengerId] || []), m];
          }
          setMemberships(map);
        } else {
          setMemberships({});
        }
      } catch (err) {
        if (requestId === requestRef.current) setError(err instanceof Error ? err.message : "Search failed");
      } finally {
        if (requestId === requestRef.current) setLoading(false);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [query, open]);

  function choose(p: PassengerLite) {
    const conflict = (memberships[p._id] || [])[0];
    if (conflict) {
      onBlocked?.(p, conflict);
      setOpen(false);
      return;
    }
    onSelect(p);
    setQuery("");
    setTouched(false);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setHighlight((h) => Math.min(results.length - 1, h + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) => Math.max(0, h - 1));
    } else if (e.key === "Enter") {
      if (open && results[highlight]) {
        e.preventDefault();
        choose(results[highlight]);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    }
  }

  const displayValue = open ? query : selectedId ? selectedLabel || "" : "";

  return (
    <div className="relative" ref={rootRef}>
      <div className={`flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5 ${disabled ? "opacity-60" : ""} ${open ? "border-[#0EA5E9] ring-2 ring-[#0EA5E9]/20" : "border-[#CBD5E1]"}`}>
        <Search className="h-4 w-4 shrink-0 text-[#64748B]" />
        <input
          ref={inputRef}
          className="min-w-0 flex-1 bg-transparent text-sm text-[#0F172A] outline-none placeholder:text-[#94A3B8]"
          value={displayValue}
          disabled={disabled}
          placeholder={selectedId && !open ? "" : placeholder}
          onFocus={() => {
            setOpen(true);
            setTouched(true);
            if (selectedId) setQuery("");
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setTouched(true);
          }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={open}
          aria-controls="passenger-search-listbox"
          aria-autocomplete="list"
          autoComplete="off"
        />
        {loading ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#0EA5E9]" /> : null}
        {selectedId && !disabled ? (
          <button
            type="button"
            className="rounded p-0.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            title="Clear selection"
            onClick={() => {
              setQuery("");
              onClear?.();
              inputRef.current?.focus();
              setOpen(true);
            }}
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
        <ChevronDown className="h-4 w-4 shrink-0 text-[#64748B]" />
      </div>

      {open ? (
        <div className="absolute left-0 right-0 z-40 mt-1 max-h-72 overflow-auto rounded-xl border border-[#CBD5E1] bg-white shadow-xl" role="listbox" id="passenger-search-listbox">
          {query.trim().length < 2 && !selectedId ? (
            <p className="px-3 py-3 text-xs text-[#64748B]">Type at least 2 characters to search by name, passport, mobile or PAX code.</p>
          ) : loading ? (
            <p className="px-3 py-3 text-xs text-[#64748B]">Searching…</p>
          ) : error ? (
            <p className="px-3 py-3 text-xs font-semibold text-rose-700">{error}</p>
          ) : results.length === 0 ? (
            <p className="px-3 py-3 text-xs text-[#64748B]">No passengers found.</p>
          ) : (
            results.map((p, i) => {
              const mem = (memberships[p._id] || [])[0];
              return (
                <button
                  key={p._id}
                  type="button"
                  role="option"
                  aria-selected={i === highlight}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => choose(p)}
                  className={`block w-full border-b border-[#F1F5F9] px-3 py-2 text-left transition last:border-b-0 ${i === highlight ? "bg-[#F0F9FF]" : "bg-white hover:bg-[#F8FAFC]"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-[#0F172A]">{p.fullName}</p>
                      <p className="text-[11px] text-[#64748B]">
                        <span className="font-mono">{p.passportNumber || "No passport"}</span>
                        {p.paxCode ? ` · PAX ${p.paxCode}` : ""}
                        {p.mobile ? ` · ${p.mobile}` : ""}
                      </p>
                    </div>
                    {mem ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold uppercase text-amber-800">
                        <UserCheck className="h-3 w-3" /> Already in {mem.groupCode}
                      </span>
                    ) : null}
                  </div>
                  {mem ? (
                    <p className="mt-0.5 text-[10px] text-amber-700">
                      {mem.groupName} · {mem.travelMonth} · {shortDate(mem.departureDate)} → {shortDate(mem.returnDate)} · {mem.groupStatus}
                    </p>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      ) : null}
      {touched && query.trim().length > 0 && !loading && results.length > 0 && !open ? (
        <p className="mt-1 text-[10px] text-[#64748B]">Press Enter to select the highlighted passenger.</p>
      ) : null}
    </div>
  );
}
