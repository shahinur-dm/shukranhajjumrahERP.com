"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Baby, CheckCircle2, Loader2, RotateCcw, Save, ShieldAlert, User, Users } from "lucide-react";
import { AGE_POLICY_DEFAULTS } from "@/lib/travel/purpose-schema";

type Policy = { childMinAge: number; adultMinAge: number; agePolicyNote: string };

export default function AgePolicyPanel({ canManage }: { canManage: boolean }) {
  const [saved, setSaved] = useState<Policy | null>(null);
  const [draft, setDraft] = useState<Policy>(AGE_POLICY_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/travel/purposes/age-policy", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      const p = json.data as Policy;
      setSaved(p);
      setDraft(p);
      setError("");
    } catch {
      setError("Could not load the age category policy.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const dirty = useMemo(() => Boolean(saved) && JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  const child = Number(draft.childMinAge);
  const adult = Number(draft.adultMinAge);
  const valid = Number.isInteger(child) && Number.isInteger(adult) && child >= 0 && adult >= 1 && child < adult;
  const bandError = !valid ? "Child minimum age must be a whole number less than Adult minimum age." : "";

  function bandFor(age: number) {
    if (age < child) return "infant";
    if (age < adult) return "child";
    return "adult";
  }
  const samples = [0, 1, 2, 5, 11, 12, 17, 40].map((age) => ({ age, band: bandFor(age) }));

  async function save(policy: Policy) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/travel/purposes/age-policy", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(policy),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      const p = json.data as Policy;
      setSaved(p);
      setDraft(p);
      setMessage("Age category policy saved. Existing passenger records and historical invoices were not recalculated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  function restoreDefaults() {
    if (!window.confirm("Restore the approved default age policy (Infant <2, Child 2–<12, Adult 12+)?")) return;
    setDraft(AGE_POLICY_DEFAULTS);
    void save(AGE_POLICY_DEFAULTS);
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-8 text-sm text-[#475569]">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading age category policy…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{message}</div> : null}
      {error ? <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"><ShieldAlert className="h-4 w-4" /> {error}</div> : null}

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-2xl border border-[#DDD6FE] bg-gradient-to-br from-[#F5F3FF] to-white p-4 shadow-sm">
          <div className="flex items-center justify-between"><p className="text-[0.66rem] font-bold uppercase tracking-[0.14em] text-[#6D28D9]">Infant</p><span className="rounded-lg bg-[#6D28D9] p-1.5 text-white"><Baby className="h-4 w-4" /></span></div>
          <p className="mt-2 text-xl font-extrabold text-[#0F172A]">{Number.isFinite(child) ? `Under ${child}` : "—"}</p>
          <p className="text-xs text-[#64748B]">years old · categorized from date of birth</p>
        </div>
        <div className="rounded-2xl border border-[#BAE6FD] bg-gradient-to-br from-[#F0F9FF] to-white p-4 shadow-sm">
          <div className="flex items-center justify-between"><p className="text-[0.66rem] font-bold uppercase tracking-[0.14em] text-[#0369A1]">Child</p><span className="rounded-lg bg-[#0EA5E9] p-1.5 text-white"><Users className="h-4 w-4" /></span></div>
          <p className="mt-2 text-xl font-extrabold text-[#0F172A]">{Number.isFinite(child) && Number.isFinite(adult) ? `${child} – under ${adult}` : "—"}</p>
          <p className="text-xs text-[#64748B]">years old</p>
        </div>
        <div className="rounded-2xl border border-[#A7F3D0] bg-gradient-to-br from-[#ECFDF5] to-white p-4 shadow-sm">
          <div className="flex items-center justify-between"><p className="text-[0.66rem] font-bold uppercase tracking-[0.14em] text-[#047857]">Adult</p><span className="rounded-lg bg-[#047857] p-1.5 text-white"><User className="h-4 w-4" /></span></div>
          <p className="mt-2 text-xl font-extrabold text-[#0F172A]">{Number.isFinite(adult) ? `${adult}+` : "—"}</p>
          <p className="text-xs text-[#64748B]">years old</p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#0F172A]">Category Boundaries</h2>
              <p className="mt-1 text-xs text-[#64748B]">Actual passenger age is calculated from the date of birth in completed calendar years. Airline-specific rules remain separate.</p>
            </div>
            {dirty ? <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-wide text-amber-800">Unsaved preview</span> : null}
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold text-[#334155]">
              Child minimum age (years)
              <input type="number" min={0} step={1} disabled={!canManage} className="gp-input mt-1" value={Number.isFinite(child) ? child : ""} onChange={(e) => setDraft((prev) => ({ ...prev, childMinAge: Number(e.target.value) }))} />
              <span className="mt-1 block text-[0.66rem] font-medium text-[#64748B]">Below this age: Infant (also the child minimum boundary).</span>
            </label>
            <label className="text-xs font-bold text-[#334155]">
              Adult minimum age (years)
              <input type="number" min={1} step={1} disabled={!canManage} className="gp-input mt-1" value={Number.isFinite(adult) ? adult : ""} onChange={(e) => setDraft((prev) => ({ ...prev, adultMinAge: Number(e.target.value) }))} />
              <span className="mt-1 block text-[0.66rem] font-medium text-[#64748B]">From this age: Adult.</span>
            </label>
          </div>
          {bandError ? <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{bandError}</div> : null}
          <label className="mt-3 block text-xs font-bold text-[#334155]">
            Policy note
            <textarea rows={3} disabled={!canManage} className="gp-input mt-1" value={draft.agePolicyNote} onChange={(e) => setDraft((prev) => ({ ...prev, agePolicyNote: e.target.value }))} />
          </label>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {canManage ? (
              <>
                <button type="button" disabled={busy || !dirty || !valid} onClick={() => void save(draft)} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save Age Policy
                </button>
                <button type="button" disabled={busy} onClick={() => { setDraft(saved || AGE_POLICY_DEFAULTS); setError(""); }} className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#334155]">
                  Discard
                </button>
                <button type="button" disabled={busy} onClick={restoreDefaults} className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#334155]">
                  <RotateCcw className="h-3.5 w-3.5" /> Restore Approved Defaults
                </button>
              </>
            ) : (
              <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#475569]">Read-only: changing the age policy requires service-management permission.</p>
            )}
          </div>
          <p className="mt-2 text-[0.68rem] leading-relaxed text-[#64748B]">
            Changing this policy affects how new passenger records are categorized. Existing passengers, invoices, tickets and financial agreements are not rewritten. Historical recalculation, if ever required, needs explicit authorization.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-bold text-[#0F172A]"><CheckCircle2 className="h-4 w-4 text-[#047857]" /> Live Category Preview</h2>
          <p className="mt-1 text-xs text-[#64748B]">Preview uses the current draft inputs — nothing is saved until you press Save Age Policy.</p>
          <div className="mt-3 overflow-hidden rounded-xl border border-[#E2E8F0]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[0.62rem] uppercase tracking-[0.1em] text-[#64748B]">
                <tr><th className="px-3 py-2 font-bold">Passenger age (example)</th><th className="px-3 py-2 font-bold">Category</th><th className="px-3 py-2 font-bold">Rule</th></tr>
              </thead>
              <tbody>
                {samples.map((s) => (
                  <tr key={s.age} className="border-t border-[#F1F5F9]">
                    <td className="px-3 py-2 font-semibold text-[#334155]">{s.age} years</td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-[0.62rem] font-bold ${s.band === "infant" ? "bg-[#F5F3FF] text-[#6D28D9]" : s.band === "child" ? "bg-[#F0F9FF] text-[#0369A1]" : "bg-[#ECFDF5] text-[#047857]"}`}>
                        {s.band === "infant" ? "Infant" : s.band === "child" ? "Child" : "Adult"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[#64748B]">
                      {s.band === "infant" ? `age < ${child}` : s.band === "child" ? `${child} ≤ age < ${adult}` : `age ≥ ${adult}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[0.68rem] text-[#475569]">
            <span className="font-bold text-[#0F172A]">Saved policy:</span>{" "}
            {saved ? `Child ≥ ${saved.childMinAge}, Adult ≥ ${saved.adultMinAge}` : "not loaded"}
            {saved?.agePolicyNote ? <p className="mt-1 leading-snug">{saved.agePolicyNote}</p> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
