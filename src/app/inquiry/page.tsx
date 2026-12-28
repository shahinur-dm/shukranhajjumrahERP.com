"use client";

import { FormEvent, Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, PhoneCall, Send, Sparkles } from "lucide-react";
import { BRAND } from "@/lib/brand";

function InquiryFormInner() {
  const sp = useSearchParams();
  const utmSource = sp.get("utm_source") || "";
  const utmCampaign = sp.get("utm_campaign") || "";

  const [form, setForm] = useState({
    name: "",
    mobile: "",
    whatsapp: "",
    email: "",
    city: "",
    pkg: "VIP Umrah Package",
    budget: "",
    notes: "",
    website_url: "", // honeypot
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doneMsg, setDoneMsg] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/crm/public-inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          mobile: form.mobile,
          whatsapp: form.whatsapp || form.mobile,
          email: form.email,
          city: form.city,
          package: form.pkg,
          budget: Number(form.budget || 0),
          notes: form.notes,
          website_url: form.website_url,
          utm_source: utmSource,
          utm_campaign: utmCampaign,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || "Could not submit your inquiry.");
      setDoneMsg(json.message || "Inquiry received! Our team will contact you shortly.");
      setForm({
        name: "",
        mobile: "",
        whatsapp: "",
        email: "",
        city: "",
        pkg: "VIP Umrah Package",
        budget: "",
        notes: "",
        website_url: "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="min-h-screen px-4 py-8 sm:py-12"
      style={{ background: "linear-gradient(135deg, #0B1120 0%, #0F2744 55%, #0C4A6E 100%)" }}
    >
      <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl border border-white/15 bg-white shadow-[0_30px_80px_rgba(0,0,0,0.45)]">
        <div
          className="border-b-4 border-[#0EA5E9] px-6 py-5 text-white"
          style={{ background: "linear-gradient(125deg, #0B1120 0%, #0F172A 65%, #0369A1 100%)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 rounded-xl bg-white px-3 py-1.5 shadow-sm">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={BRAND.logoPath} alt={BRAND.company} className="h-9 w-auto object-contain" />
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-[#38BDF8]">
              <Sparkles className="h-3 w-3" /> Instant Hajj &amp; Umrah Desk
            </span>
          </div>
          <h1 className="mt-4 text-xl font-extrabold tracking-tight sm:text-2xl">
            Book Hajj, Umrah, Visa &amp; Air Ticket Consultation
          </h1>
          <p className="mt-1 text-xs text-[#CBD5E1]">
            Submit your details below. Our dedicated consultant will call you right away with exact packages and pricing.
          </p>
        </div>

        <div className="p-6">
          {doneMsg ? (
            <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
              <h2 className="text-lg font-extrabold text-emerald-900">JazakAllahu Khayran!</h2>
              <p className="text-sm font-medium text-emerald-800">{doneMsg}</p>
              <button
                type="button"
                onClick={() => setDoneMsg("")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-extrabold text-white cursor-pointer"
              >
                <PhoneCall className="h-3.5 w-3.5" /> Submit Another Inquiry
              </button>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-3.5">
              {/* Honeypot */}
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={form.website_url}
                onChange={(e) => setForm({ ...form, website_url: e.target.value })}
                className="hidden"
                aria-hidden="true"
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="gp-field-label">Full Name *</span>
                  <input
                    className="gp-input"
                    required
                    placeholder="e.g. Md. Tariqul Islam"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="gp-field-label">Mobile Number *</span>
                  <input
                    className="gp-input"
                    required
                    placeholder="01XXXXXXXXX"
                    value={form.mobile}
                    onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="gp-field-label">WhatsApp Number</span>
                  <input
                    className="gp-input"
                    placeholder="Same as mobile if blank"
                    value={form.whatsapp}
                    onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="gp-field-label">Email Address</span>
                  <input
                    type="email"
                    className="gp-input"
                    placeholder="name@example.com"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </label>
                <label className="block">
                  <span className="gp-field-label">Interested Package / Service</span>
                  <select
                    className="gp-input"
                    value={form.pkg}
                    onChange={(e) => setForm({ ...form, pkg: e.target.value })}
                  >
                    <option value="VIP Umrah Package">VIP Umrah Package</option>
                    <option value="Economy Umrah Package">Economy Umrah Package</option>
                    <option value="Ramadan Umrah">Ramadan Umrah</option>
                    <option value="Hajj Package 2027">Hajj Package 2027</option>
                    <option value="Air Ticket">Air Ticket (International / Domestic)</option>
                    <option value="Work / Tourist Visa">Work / Tourist Visa Processing</option>
                  </select>
                </label>
                <label className="block">
                  <span className="gp-field-label">City / District</span>
                  <input
                    className="gp-input"
                    placeholder="e.g. Dhaka, Sylhet, Chattogram"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="gp-field-label">Estimated Budget (BDT, Optional)</span>
                  <input
                    type="number"
                    min="0"
                    className="gp-input"
                    placeholder="e.g. 160000"
                    value={form.budget}
                    onChange={(e) => setForm({ ...form, budget: e.target.value })}
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="gp-field-label">Additional Details / Preferred Travel Date</span>
                  <textarea
                    className="gp-input min-h-20"
                    placeholder="Number of passengers, preferred month, or special requests..."
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </label>
              </div>

              {error ? (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-5 py-3 text-sm font-extrabold text-white shadow-lg transition hover:opacity-95 disabled:opacity-60 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {busy ? "Submitting..." : "Submit Inquiry Now"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PublicInquiryPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0B1120] p-8 text-center text-sm text-white">Loading inquiry form...</div>}>
      <InquiryFormInner />
    </Suspense>
  );
}
