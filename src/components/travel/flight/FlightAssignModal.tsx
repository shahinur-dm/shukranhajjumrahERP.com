"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Search, Users } from "lucide-react";
import { Modal } from "@/components/ui";
import type { GroupOption } from "@/components/travel/flight/FlightFormModal";
import type { FlightRow } from "@/components/travel/flight/FlightUI";

type PassengerOption = {
  _id: string;
  fullName: string;
  passportNumber: string;
  paxCode: string;
  mobile: string;
  ageCategory: string;
  destinationCountry?: string;
};

export default function FlightAssignModal({
  open,
  flight,
  alreadyIds,
  seatsUsed,
  umrahGroups,
  hajjSeasons,
  onClose,
  onDone,
}: {
  open: boolean;
  flight: FlightRow | null;
  alreadyIds: string[];
  seatsUsed: number;
  umrahGroups: GroupOption[];
  hajjSeasons: GroupOption[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<PassengerOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [groupKey, setGroupKey] = useState("");

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      setQ("");
      setSelected(new Set());
      setError("");
      setGroupKey("");
    }, 0);
    return () => clearTimeout(timer);
  }, [open]);

  const search = useCallback(async (term: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "20" });
      if (term.trim()) qs.set("q", term.trim());
      const res = await fetch(`/api/travel/passengers?${qs}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Search failed");
      setRows(
        (json.data || []).map((p: PassengerOption) => ({
          _id: p._id,
          fullName: p.fullName,
          passportNumber: p.passportNumber,
          paxCode: p.paxCode,
          mobile: p.mobile,
          ageCategory: p.ageCategory,
          destinationCountry: p.destinationCountry,
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => void search(q), 300);
    return () => clearTimeout(timer);
  }, [open, q, search]);

  const assignedSet = useMemo(() => new Set(alreadyIds), [alreadyIds]);
  const selectedRows = rows.filter((r) => selected.has(r._id));
  const selectedSeats = selectedRows.reduce((s, r) => s + (r.ageCategory === "infant" ? 0 : 1), 0);
  const capacity = flight?.seatCapacity ?? null;
  const available = capacity === null ? null : Math.max(0, capacity - seatsUsed);
  const overCapacity = available !== null && selectedSeats > available;

  async function assignSelected() {
    if (!flight || !selected.size) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/travel/flights/${flight._id}/passengers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passengerIds: [...selected] }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Assignment failed");
      onDone(
        `${json.data?.assigned ?? 0} passenger(s) assigned${json.data?.alreadyAssigned ? `, ${json.data.alreadyAssigned} already on this flight` : ""}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Assignment failed");
    } finally {
      setBusy(false);
    }
  }

  async function assignGroup() {
    if (!flight || !groupKey) return;
    setBusy(true);
    setError("");
    try {
      const [groupType, groupId] = groupKey.split(":");
      const res = await fetch(`/api/travel/flights/${flight._id}/passengers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groupType, groupId }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Group assignment failed");
      onDone(`${json.data?.assigned ?? 0} group passenger(s) assigned`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Group assignment failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      title={`Assign Passengers${flight ? ` · ${flight.flightNumber || flight.flightReference} ${flight.departureAirport || ""} → ${flight.arrivalAirport || ""}` : ""}`}
      onClose={onClose}
      wide
      scrollBody
    >
      <div className="space-y-3">
        {error ? (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="grid gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:grid-cols-3">
          <div>
            <p className="text-[0.65rem] font-extrabold uppercase tracking-wide text-[#64748B]">Selected</p>
            <p className="text-lg font-extrabold text-[#0F172A]">
              {selectedRows.length} pax <span className="text-xs font-semibold text-[#64748B]">({selectedSeats} seats)</span>
            </p>
          </div>
          <div>
            <p className="text-[0.65rem] font-extrabold uppercase tracking-wide text-[#64748B]">Already on this flight</p>
            <p className="text-lg font-extrabold text-[#0F172A]">{alreadyIds.length} pax</p>
          </div>
          <div>
            <p className="text-[0.65rem] font-extrabold uppercase tracking-wide text-[#64748B]">Available seats</p>
            <p className={`text-lg font-extrabold ${available === null ? "text-[#64748B]" : available === 0 ? "text-rose-700" : "text-emerald-700"}`}>
              {available === null ? "Not Set" : available}
            </p>
          </div>
        </div>

        {overCapacity ? (
          <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Only {available} seat(s) available — {selectedSeats} selected. The server will reject the overbooking.
          </div>
        ) : null}

        <div className="flex flex-wrap items-end gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              className="gp-input gp-input-icon-left"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, passport, PAX code, mobile..."
            />
          </div>
          <select className="gp-input w-auto" value={groupKey} onChange={(e) => setGroupKey(e.target.value)}>
            <option value="">Assign whole group…</option>
            {umrahGroups.map((g) => (
              <option key={`umrah:${g.id}`} value={`umrah:${g.id}`}>
                Umrah · {g.label}
              </option>
            ))}
            {hajjSeasons.map((g) => (
              <option key={`hajj:${g.id}`} value={`hajj:${g.id}`}>
                Hajj · {g.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="gp-btn gp-btn-ghost"
            disabled={busy || !groupKey}
            onClick={() => void assignGroup()}
          >
            Assign Group
          </button>
          <button
            type="button"
            className="gp-btn gp-btn-primary"
            disabled={busy || selected.size === 0}
            onClick={() => void assignSelected()}
          >
            <Users className="h-4 w-4" /> Assign Selected ({selected.size})
          </button>
        </div>

        <div className="max-h-[320px] overflow-auto rounded-xl border border-[#E2E8F0]">
          <table className="gp-table w-full">
            <thead className="sticky top-0 bg-[#F8FAFC]">
              <tr>
                <th className="w-10"></th>
                <th>Passenger</th>
                <th>Passport</th>
                <th>PAX Code</th>
                <th>Mobile</th>
                <th>Age</th>
                <th>Destination</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-xs text-[#64748B]">
                    Searching passengers…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-xs text-[#64748B]">
                    No passengers match this search.
                  </td>
                </tr>
              ) : (
                rows.map((p) => {
                  const onFlight = assignedSet.has(p._id);
                  const checked = selected.has(p._id);
                  return (
                    <tr key={p._id} className={onFlight ? "bg-[#F8FAFC]" : ""}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.fullName}`}
                          disabled={onFlight}
                          checked={checked}
                          onChange={(e) => {
                            setSelected((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(p._id);
                              else next.delete(p._id);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td>
                        <div className="font-bold text-[#0F172A]">{p.fullName}</div>
                        {onFlight ? (
                          <span className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Already on this flight
                          </span>
                        ) : null}
                      </td>
                      <td className="font-mono text-xs">{p.passportNumber}</td>
                      <td className="font-mono text-xs">{p.paxCode}</td>
                      <td className="text-xs">{p.mobile}</td>
                      <td className="text-xs capitalize">{p.ageCategory}</td>
                      <td className="text-xs">{p.destinationCountry || "—"}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" className="gp-btn gp-btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
