"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, FileText, Plane, Save, Upload, X } from "lucide-react";
import { Field, Modal } from "@/components/ui";
import { FLIGHT_AIRPORTS, findFlightAirport } from "@/lib/travel/flight-airports";
import {
  FLIGHT_SERVICE_TYPES,
  FLIGHT_STATUSES,
} from "@/lib/travel/flight-constants";
import type { FlightRow } from "@/components/travel/flight/FlightUI";

export type VendorLite = { _id: string; name: string; category?: string };
export type GroupOption = { id: string; label: string };

type StagedFile = { file: File; dataUrl: string };

type FormState = {
  airlineName: string;
  airlineVendorId: string;
  flightNumber: string;
  serviceType: string;
  depAirport: string;
  arrAirport: string;
  depCountry: string;
  arrCountry: string;
  depDate: string;
  depTime: string;
  arrDate: string;
  arrTime: string;
  depTz: string;
  arrTz: string;
  journeyType: "one_way" | "round_trip";
  returnAirlineName: string;
  returnFlightNumber: string;
  returnDepAirport: string;
  returnArrAirport: string;
  returnDepDate: string;
  returnDepTime: string;
  returnArrDate: string;
  returnArrTime: string;
  ticketVendorId: string;
  umrahGroupId: string;
  hajjSeasonId: string;
  seatCapacity: string;
  status: string;
  notes: string;
};

function splitLocal(value?: string | null): { date: string; time: string } {
  const raw = String(value || "");
  if (!raw) return { date: "", time: "" };
  const [date, time] = raw.split("T");
  return { date: date || "", time: (time || "").slice(0, 5) };
}

const EMPTY: FormState = {
  airlineName: "",
  airlineVendorId: "",
  flightNumber: "",
  serviceType: "umrah",
  depAirport: "DAC",
  arrAirport: "JED",
  depCountry: "Bangladesh",
  arrCountry: "Saudi Arabia",
  depDate: "",
  depTime: "",
  arrDate: "",
  arrTime: "",
  depTz: "Asia/Dhaka",
  arrTz: "Asia/Riyadh",
  journeyType: "one_way",
  returnAirlineName: "",
  returnFlightNumber: "",
  returnDepAirport: "",
  returnArrAirport: "",
  returnDepDate: "",
  returnDepTime: "",
  returnArrDate: "",
  returnArrTime: "",
  ticketVendorId: "",
  umrahGroupId: "",
  hajjSeasonId: "",
  seatCapacity: "",
  status: "scheduled",
  notes: "",
};

function fromRow(row: FlightRow): FormState {
  const dep = splitLocal(row.departureLocal);
  const arr = splitLocal(row.arrivalLocal);
  return {
    ...EMPTY,
    airlineName: row.airlineName || "",
    airlineVendorId: typeof row.airlineVendorId === "object" && row.airlineVendorId ? row.airlineVendorId._id : String(row.airlineVendorId || ""),
    flightNumber: row.flightNumber || "",
    serviceType: row.serviceType || "umrah",
    depAirport: row.departureAirport || "",
    arrAirport: row.arrivalAirport || "",
    depCountry: row.departureCountry || "",
    arrCountry: row.arrivalCountry || "",
    depDate: dep.date,
    depTime: dep.time,
    arrDate: arr.date,
    arrTime: arr.time,
    depTz: row.departureTimezone || "Asia/Dhaka",
    arrTz: row.arrivalTimezone || "Asia/Riyadh",
    journeyType: row.journeyType === "round_trip" ? "round_trip" : "one_way",
    returnAirlineName: row.segmentType === "return" ? row.airlineName || "" : "",
    returnFlightNumber: row.segmentType === "return" ? row.flightNumber || "" : "",
    returnDepAirport: row.segmentType === "return" ? row.departureAirport || "" : "",
    returnArrAirport: row.segmentType === "return" ? row.arrivalAirport || "" : "",
    ticketVendorId: typeof row.ticketVendorId === "object" && row.ticketVendorId ? row.ticketVendorId._id : String(row.ticketVendorId || ""),
    umrahGroupId: typeof row.umrahGroupId === "object" && row.umrahGroupId ? row.umrahGroupId._id : String(row.umrahGroupId || ""),
    hajjSeasonId: typeof row.hajjSeasonId === "object" && row.hajjSeasonId ? row.hajjSeasonId._id : String(row.hajjSeasonId || ""),
    seatCapacity: row.seatCapacity === null || row.seatCapacity === undefined ? "" : String(row.seatCapacity),
    status: row.status || "draft",
    notes: row.notes || "",
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

export default function FlightFormModal({
  open,
  initial,
  vendors,
  umrahGroups,
  hajjSeasons,
  onClose,
  onSaved,
}: {
  open: boolean;
  initial: FlightRow | null;
  vendors: VendorLite[];
  umrahGroups: GroupOption[];
  hajjSeasons: GroupOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [files, setFiles] = useState<StagedFile[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isEdit = Boolean(initial?._id);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      setForm(initial ? fromRow(initial) : EMPTY);
      setFiles([]);
      setError("");
    }, 0);
    return () => clearTimeout(timer);
  }, [open, initial]);

  const airlines = useMemo(
    () => vendors.filter((v) => (v.category || "").toLowerCase() === "airlines"),
    [vendors],
  );

  function set(patch: Partial<FormState>) {
    setForm((prev) => ({ ...prev, ...patch }));
  }

  function onAirport(code: string, side: "dep" | "arr") {
    const upper = code.trim().toUpperCase().slice(0, 3);
    const info = findFlightAirport(upper);
    if (side === "dep") {
      set({
        depAirport: upper,
        ...(info ? { depCountry: info.country, depTz: info.timezone } : {}),
      });
    } else {
      set({
        arrAirport: upper,
        ...(info ? { arrCountry: info.country, arrTz: info.timezone } : {}),
      });
    }
  }

  function pickVendor(id: string) {
    const vendor = vendors.find((v) => v._id === id);
    set({
      airlineVendorId: id,
      ...(vendor && !form.airlineName ? { airlineName: vendor.name } : {}),
    });
  }

  function combine(date: string, time: string): string {
    if (!date) return "";
    return `${date}T${time || "00:00"}`;
  }

  async function readFiles(list: FileList | null) {
    if (!list) return;
    const next: StagedFile[] = [];
    for (const file of Array.from(list)) {
      if (file.size > 10 * 1024 * 1024) {
        setError("Each document must be 10MB or smaller.");
        return;
      }
      try {
        next.push({ file, dataUrl: await readFileAsDataUrl(file) });
      } catch {
        setError("Could not read a selected file.");
        return;
      }
    }
    setFiles((prev) => [...prev, ...next]);
  }

  async function save(e: { preventDefault: () => void }, forceStatus?: string) {
    e.preventDefault?.();
    if (saving) return;
    setSaving(true);
    setError("");
    const status = forceStatus || form.status;

    try {
      const payload: Record<string, unknown> = {
        airlineName: form.airlineName,
        airlineVendorId: form.airlineVendorId || undefined,
        flightNumber: form.flightNumber,
        serviceType: form.serviceType,
        departureCountry: form.depCountry,
        departureAirport: form.depAirport,
        arrivalCountry: form.arrCountry,
        arrivalAirport: form.arrAirport,
        departureLocal: combine(form.depDate, form.depTime),
        arrivalLocal: combine(form.arrDate, form.arrTime),
        departureTimezone: form.depTz,
        arrivalTimezone: form.arrTz,
        journeyType: form.journeyType,
        ticketVendorId: form.ticketVendorId || undefined,
        umrahGroupId: form.umrahGroupId || undefined,
        hajjSeasonId: form.hajjSeasonId || undefined,
        seatCapacity: form.seatCapacity.trim() === "" ? null : Number(form.seatCapacity),
        status,
        notes: form.notes,
      };

      if (!isEdit) {
        if (form.journeyType === "round_trip") {
          payload.returnAirlineName = form.returnAirlineName || form.airlineName;
          payload.returnFlightNumber = form.returnFlightNumber;
          payload.returnDepartureAirport = form.returnDepAirport || form.arrAirport;
          payload.returnArrivalAirport = form.returnArrAirport || form.depAirport;
          payload.returnDepartureLocal = combine(form.returnDepDate, form.returnDepTime);
          payload.returnArrivalLocal = combine(form.returnArrDate, form.returnArrTime);
        }
      }

      const res = await fetch(
        isEdit ? `/api/travel/flights/${initial!._id}` : "/api/travel/flights",
        {
          method: isEdit ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");

      // Upload staged documents against the created/updated flight.
      let flightId = isEdit ? initial!._id : "";
      if (!flightId && json?.data?.journeyId) {
        const listRes = await fetch(`/api/travel/flights?q=${encodeURIComponent(json.data.outboundReference || "")}&limit=1`);
        const listJson = await listRes.json().catch(() => ({}));
        flightId = listJson?.data?.[0]?._id || "";
      }
      if (flightId && files.length) {
        for (const entry of files) {
          const up = await fetch(`/api/travel/flights/${flightId}/documents`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fileName: entry.file.name,
              claimedMime: entry.file.type,
              dataUrl: entry.dataUrl,
            }),
          });
          if (!up.ok) {
            const upJson = await up.json().catch(() => ({}));
            throw new Error(upJson.message || "Flight saved, but a document failed to upload.");
          }
        }
      }

      onSaved(isEdit ? "Flight updated" : "Flight saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  const sectionTitle = "text-[0.68rem] font-extrabold uppercase tracking-[0.14em] text-[#0284C7]";
  const activeStatus = form.status;

  return (
    <Modal
      open={open}
      title={`${isEdit ? "Edit Flight" : "Add Flight"}${isEdit && initial?.flightReference ? ` · ${initial.flightReference}` : ""}`}
      onClose={onClose}
      wide
      scrollBody
    >
      <form onSubmit={(e) => save(e)} className="space-y-4">
        {error ? (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <section className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
          <h3 className={`${sectionTitle} mb-2 flex items-center gap-1.5`}>
            <Plane className="h-3.5 w-3.5" /> A · Flight Information
          </h3>
          <div className="gp-form-grid">
            <Field label="Airline *">
              <input
                className="gp-input"
                list="flight-airline-options"
                value={form.airlineName}
                onChange={(e) => set({ airlineName: e.target.value })}
                placeholder="e.g. Biman Bangladesh Airlines"
              />
              <datalist id="flight-airline-options">
                {airlines.map((v) => (
                  <option key={v._id} value={v.name} />
                ))}
              </datalist>
            </Field>
            <Field label="Flight Number *">
              <input
                className="gp-input uppercase"
                value={form.flightNumber}
                onChange={(e) => set({ flightNumber: e.target.value.toUpperCase() })}
                placeholder="e.g. BG 4101"
              />
            </Field>
            <Field label="Service Type">
              <select className="gp-input" value={form.serviceType} onChange={(e) => set({ serviceType: e.target.value })}>
                {FLIGHT_SERVICE_TYPES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Flight Reference">
              <input
                className="gp-input bg-[#F1F5F9]"
                readOnly
                value={isEdit && initial?.flightReference ? initial.flightReference : "Auto-generated after save"}
              />
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-[#E2E8F0] bg-white p-3">
          <h3 className={`${sectionTitle} mb-2`}>B · Route &amp; Schedule</h3>
          <div className="gp-form-grid">
            <Field label="Departure Airport *">
              <input
                className="gp-input uppercase"
                list="flight-airport-options"
                value={form.depAirport}
                onChange={(e) => onAirport(e.target.value, "dep")}
                placeholder="e.g. DAC"
              />
            </Field>
            <Field label="Arrival Airport *">
              <input
                className="gp-input uppercase"
                list="flight-airport-options"
                value={form.arrAirport}
                onChange={(e) => onAirport(e.target.value, "arr")}
                placeholder="e.g. JED"
              />
            </Field>
            <Field label="Departure Country">
              <input className="gp-input" value={form.depCountry} onChange={(e) => set({ depCountry: e.target.value })} />
            </Field>
            <Field label="Arrival Country">
              <input className="gp-input" value={form.arrCountry} onChange={(e) => set({ arrCountry: e.target.value })} />
            </Field>
            <Field label="Departure Date">
              <input type="date" className="gp-input" value={form.depDate} onChange={(e) => set({ depDate: e.target.value })} />
            </Field>
            <Field label="Departure Time">
              <input type="time" className="gp-input" value={form.depTime} onChange={(e) => set({ depTime: e.target.value })} />
            </Field>
            <Field label="Arrival Date">
              <input type="date" className="gp-input" value={form.arrDate} onChange={(e) => set({ arrDate: e.target.value })} />
            </Field>
            <Field label="Arrival Time">
              <input type="time" className="gp-input" value={form.arrTime} onChange={(e) => set({ arrTime: e.target.value })} />
            </Field>
            <Field label="Departure Timezone">
              <input className="gp-input" value={form.depTz} onChange={(e) => set({ depTz: e.target.value })} />
            </Field>
            <Field label="Arrival Timezone">
              <input className="gp-input" value={form.arrTz} onChange={(e) => set({ arrTz: e.target.value })} />
            </Field>
          </div>
          <datalist id="flight-airport-options">
            {FLIGHT_AIRPORTS.map((a) => (
              <option key={a.code} value={a.code}>
                {a.name} — {a.city}, {a.country}
              </option>
            ))}
          </datalist>
        </section>

        <section className="rounded-xl border border-[#E2E8F0] bg-white p-3">
          <h3 className={`${sectionTitle} mb-2`}>C · Journey Type</h3>
          <div className="grid grid-cols-2 gap-2">
            {(["one_way", "round_trip"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => set({ journeyType: value })}
                className={`rounded-lg border px-3 py-2 text-xs font-extrabold transition ${
                  form.journeyType === value
                    ? "border-[#0EA5E9] bg-[#F0F9FF] text-[#0284C7]"
                    : "border-[#E2E8F0] bg-white text-[#475569] hover:border-[#0EA5E9]"
                }`}
              >
                {value === "one_way" ? "One Way" : "Round Trip"}
              </button>
            ))}
          </div>
          {form.journeyType === "round_trip" && isEdit ? (
            <div className="mt-3 rounded-lg border border-dashed border-[#BAE6FD] bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
              Return segments are edited independently from their own flight row in the Flight List.
            </div>
          ) : null}
          {form.journeyType === "round_trip" && !isEdit ? (
            <div className="mt-3 rounded-lg border border-dashed border-[#BAE6FD] bg-[#F8FAFC] p-3">
              <p className="mb-2 text-[0.7rem] font-bold text-[#0284C7]">
                Return segment — saved as its own flight record in the same journey
              </p>
              <div className="gp-form-grid">
                <Field label="Return Airline">
                  <input
                    className="gp-input"
                    value={form.returnAirlineName}
                    onChange={(e) => set({ returnAirlineName: e.target.value })}
                    placeholder={form.airlineName || "Same as outbound"}
                  />
                </Field>
                <Field label="Return Flight Number">
                  <input
                    className="gp-input uppercase"
                    value={form.returnFlightNumber}
                    onChange={(e) => set({ returnFlightNumber: e.target.value.toUpperCase() })}
                  />
                </Field>
                <Field label="Return From">
                  <input
                    className="gp-input uppercase"
                    value={form.returnDepAirport}
                    onChange={(e) => set({ returnDepAirport: e.target.value.toUpperCase() })}
                    placeholder={form.arrAirport || "e.g. JED"}
                  />
                </Field>
                <Field label="Return To">
                  <input
                    className="gp-input uppercase"
                    value={form.returnArrAirport}
                    onChange={(e) => set({ returnArrAirport: e.target.value.toUpperCase() })}
                    placeholder={form.depAirport || "e.g. DAC"}
                  />
                </Field>
                <Field label="Return Departure Date">
                  <input type="date" className="gp-input" value={form.returnDepDate} onChange={(e) => set({ returnDepDate: e.target.value })} />
                </Field>
                <Field label="Return Departure Time">
                  <input type="time" className="gp-input" value={form.returnDepTime} onChange={(e) => set({ returnDepTime: e.target.value })} />
                </Field>
                <Field label="Return Arrival Date">
                  <input type="date" className="gp-input" value={form.returnArrDate} onChange={(e) => set({ returnArrDate: e.target.value })} />
                </Field>
                <Field label="Return Arrival Time">
                  <input type="time" className="gp-input" value={form.returnArrTime} onChange={(e) => set({ returnArrTime: e.target.value })} />
                </Field>
              </div>
            </div>
          ) : null}
        </section>

        <section className="rounded-xl border border-[#E2E8F0] bg-white p-3">
          <h3 className={`${sectionTitle} mb-2`}>D · Supplier &amp; Group</h3>
          <div className="gp-form-grid">
            <Field label="Airline Reference (Vendor)">
              <select className="gp-input" value={form.airlineVendorId} onChange={(e) => pickVendor(e.target.value)}>
                <option value="">Not selected</option>
                {vendors.map((v) => (
                  <option key={v._id} value={v._id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ticket Vendor">
              <select className="gp-input" value={form.ticketVendorId} onChange={(e) => set({ ticketVendorId: e.target.value })}>
                <option value="">Not selected</option>
                {vendors.map((v) => (
                  <option key={v._id} value={v._id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Umrah Group">
              <select className="gp-input" value={form.umrahGroupId} onChange={(e) => set({ umrahGroupId: e.target.value })}>
                <option value="">Not linked</option>
                {umrahGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Hajj Group (Season)">
              <select className="gp-input" value={form.hajjSeasonId} onChange={(e) => set({ hajjSeasonId: e.target.value })}>
                <option value="">Not linked</option>
                {hajjSeasons.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-[#E2E8F0] bg-white p-3">
          <h3 className={`${sectionTitle} mb-2`}>E · Capacity</h3>
          <div className="gp-form-grid">
            <Field label="Total Seat Capacity (optional)">
              <input
                type="number"
                min={0}
                className="gp-input"
                value={form.seatCapacity}
                onChange={(e) => set({ seatCapacity: e.target.value })}
                placeholder="Leave blank if not set"
              />
            </Field>
            <Field label="Assigned / Available">
              <input
                className="gp-input bg-[#F1F5F9]"
                readOnly
                value={
                  isEdit
                    ? `${initial?.seatsUsed ?? 0} seats used · ${
                        form.seatCapacity.trim() === ""
                          ? "Not Set"
                          : `${Math.max(0, Number(form.seatCapacity) - (initial?.seatsUsed ?? 0))} available`
                      }`
                    : "Calculated after passengers are assigned"
                }
              />
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-[#E2E8F0] bg-white p-3">
          <h3 className={`${sectionTitle} mb-2`}>F · Flight Documents (optional)</h3>
          <div className="flex flex-wrap items-center gap-2">
            <label className="gp-btn gp-btn-ghost cursor-pointer">
              <Upload className="h-3.5 w-3.5" /> Attach files
              <input
                type="file"
                className="hidden"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  void readFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            <span className="text-[11px] text-[#64748B]">PDF / JPG / PNG / WebP · max 10MB each</span>
          </div>
          {files.length ? (
            <ul className="mt-2 space-y-1.5">
              {files.map((entry, idx) => (
                <li key={`${entry.file.name}-${idx}`} className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5">
                  <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-[#0F172A]">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-[#0284C7]" />
                    <span className="truncate">{entry.file.name}</span>
                    <span className="text-[11px] font-normal text-[#64748B]">{(entry.file.size / 1024).toFixed(1)} KB</span>
                  </span>
                  <button
                    type="button"
                    className="gp-btn gp-btn-ghost px-2 py-1 text-[11px] text-rose-700"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X className="h-3 w-3" /> Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {isEdit ? (
            <p className="mt-2 text-[11px] text-[#64748B]">
              Existing documents can be previewed, replaced, or removed from the flight&apos;s Documents tab.
            </p>
          ) : null}
        </section>

        <section className="rounded-xl border border-[#E2E8F0] bg-white p-3">
          <h3 className={`${sectionTitle} mb-2`}>G · Status &amp; Notes</h3>
          <div className="gp-form-grid">
            <Field label="Flight Status">
              <select className="gp-input" value={activeStatus} onChange={(e) => set({ status: e.target.value })}>
                {FLIGHT_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <textarea rows={2} className="gp-input" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
            </Field>
          </div>
        </section>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E2E8F0] pt-3">
          <button type="button" className="gp-btn gp-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          {activeStatus !== "draft" ? (
            <button
              type="button"
              disabled={saving}
              className="gp-btn gp-btn-ghost"
              onClick={(e) => void save(e, "draft")}
            >
              <Save className="h-3.5 w-3.5" /> Save as Draft
            </button>
          ) : null}
          <button type="submit" disabled={saving} className="gp-btn gp-btn-primary">
            {saving ? "Saving..." : "Save Flight"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
