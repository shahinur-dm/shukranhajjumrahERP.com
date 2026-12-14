"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  ImageUp,
  Loader2,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  AlertTriangle,
  Building2,
  UserCircle,
} from "lucide-react";
import { BRAND } from "@/lib/brand";
import { applySiteFavicon } from "@/components/SiteFavicon";

type Preset = { key: string; name: string; description: string; tone: string; swatches: string[]; tokens: Record<string, string> };
type Appearance = { theme: string; motion: boolean; glass: boolean };
type AppearanceData = {
  company: Appearance;
  personal: Appearance | null;
  effective: Appearance;
  presets: Preset[];
  canManageCompany: boolean;
  canManageBranding: boolean;
  branding: { logoUrl: string; faviconUrl: string };
};

function applyAppearanceToDom(state: Appearance, preset?: Preset) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const tokens = preset?.tokens || {};
  for (const [k, v] of Object.entries(tokens)) root.style.setProperty(k, v);
  root.setAttribute("data-theme", state.theme);
  root.setAttribute("data-motion", state.motion ? "on" : "off");
  root.setAttribute("data-glass", state.glass ? "on" : "off");
}

const brandErrors: Record<string, string> = {
  image_required: "Choose an image file first.",
  invalid_format: "The file could not be read. Choose a PNG, JPEG or ICO image.",
  unsupported_format: "Only PNG, JPEG and ICO images are accepted.",
  svg_not_allowed: "SVG uploads are rejected for security. Use PNG, JPEG or ICO.",
  too_large: "The image is too large. Logo limit is 1.5 MB and favicon limit is 512 KB.",
  dimensions_too_large: "The image dimensions are too large for this slot.",
  invalid_or_unsupported_image: "The file content is not a valid supported image.",
  content_mismatch: "The file type does not match its content.",
};

export default function ThemePanel() {
  const router = useRouter();
  const [data, setData] = useState<AppearanceData | null>(null);
  const savedRef = useRef<AppearanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [scope, setScope] = useState<"user" | "company">("user");
  const [draft, setDraft] = useState<Appearance | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [uploading, setUploading] = useState<"logo" | "favicon" | null>(null);
  const [brandError, setBrandError] = useState("");
  const logoInput = useRef<HTMLInputElement>(null);
  const faviconInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/settings/appearance", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setData(json);
      setLoadError("");
      setDraft(json.effective as Appearance);
      applyAppearanceToDom(json.effective, json.presets.find((p: Preset) => p.key === json.effective.theme));
    } catch {
      setLoadError("Could not load appearance settings. Your role may not have access.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    savedRef.current = data;
  }, [data]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => {
      clearTimeout(timer);
      // Never leave an unsaved preview theme active after leaving the page.
      const saved = savedRef.current;
      if (saved) {
        applyAppearanceToDom(saved.effective, saved.presets.find((p) => p.key === saved.effective.theme));
      }
    };
  }, [load]);

  const savedForScope = useMemo<Appearance | null>(() => {
    if (!data) return null;
    if (scope === "company") return data.company;
    return data.personal || data.company;
  }, [data, scope]);

  const activePreset = data?.presets.find((p) => p.key === draft?.theme) || data?.presets[0];
  const dirty = Boolean(data && draft && savedForScope && (draft.theme !== savedForScope.theme || draft.motion !== savedForScope.motion || draft.glass !== savedForScope.glass));

  function preview(next: Appearance) {
    setMessage(null);
    setDraft(next);
    applyAppearanceToDom(next, data?.presets.find((p) => p.key === next.theme));
  }

  function changeScope(nextScope: "user" | "company") {
    if (!data) return;
    setScope(nextScope);
    const base = nextScope === "company" ? data.company : data.personal || data.company;
    preview({ ...base });
  }

  function cancel() {
    if (!data || !savedForScope) return;
    preview({ ...savedForScope });
    setMessage({ kind: "ok", text: "Preview discarded. Saved appearance restored." });
  }

  async function saveAppearance(payload: Appearance, successMessage: string) {
    if (!data) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/settings/appearance", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope, ...payload }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      const nextData: AppearanceData = {
        ...data,
        company: json.company,
        personal: json.personal ?? data.personal,
        effective: json.effective,
      };
      setData(nextData);
      const saved = scope === "company" ? json.company : json.personal || json.company;
      setDraft({ ...(saved as Appearance) });
      applyAppearanceToDom(json.effective, nextData.presets.find((p) => p.key === json.effective.theme));
      setMessage({ kind: "ok", text: successMessage });
      router.refresh();
    } catch (err) {
      setMessage({ kind: "err", text: err instanceof Error && err.message === "forbidden" ? "Only an authorised administrator can change the company theme." : "Could not save appearance. Please try again." });
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    if (!draft) return;
    await saveAppearance(draft, scope === "company" ? "Company default appearance saved." : "Personal appearance saved.");
  }

  async function restoreDefault() {
    if (!draft || !savedForScope) return;
    await saveAppearance({ theme: "shukran", motion: savedForScope.motion, glass: savedForScope.glass }, "Shukran Signature restored as the default theme for this scope.");
  }

  async function uploadBranding(kind: "logo" | "favicon", file?: File) {
    if (!file || !data?.canManageBranding) return;
    setBrandError("");
    const maxBytes = kind === "logo" ? 1_500_000 : 512_000;
    if (!["image/png", "image/jpeg", "image/x-icon", "image/vnd.microsoft.icon"].includes(file.type)) {
      setBrandError("Only PNG, JPEG and ICO files are accepted (SVG is rejected).");
      return;
    }
    if (file.size > maxBytes) {
      setBrandError(kind === "logo" ? "Logo must be under 1.5 MB." : "Favicon must be under 512 KB.");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("read"));
      reader.readAsDataURL(file);
    }).catch(() => "");
    if (!dataUrl) {
      setBrandError("The file could not be read.");
      return;
    }
    setUploading(kind);
    try {
      const res = await fetch("/api/settings/branding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, dataUrl }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setData((d) => (d ? { ...d, branding: { ...d.branding, ...(kind === "logo" ? { logoUrl: json.logoUrl || dataUrl } : { faviconUrl: json.faviconUrl || dataUrl }) } } : d));
      setMessage({ kind: "ok", text: kind === "logo" ? "Company logo updated." : "Favicon updated. The browser tab icon refreshes on this page." });
      if (kind === "favicon") applySiteFavicon();
      router.refresh();
    } catch (err) {
      const code = err instanceof Error ? err.message : "error";
      setBrandError(brandErrors[code] || "Upload failed. Check the file format, size and dimensions.");
    } finally {
      setUploading(null);
    }
  }

  async function restoreBranding(kind: "logo" | "favicon") {
    if (!data?.canManageBranding) return;
    setBrandError("");
    setUploading(kind);
    try {
      const res = await fetch(`/api/settings/branding?kind=${kind}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      setData((d) => (d ? { ...d, branding: { ...d.branding, ...(kind === "logo" ? { logoUrl: "" } : { faviconUrl: "" }) } } : d));
      if (kind === "favicon") applySiteFavicon();
      setMessage({ kind: "ok", text: kind === "logo" ? "Official default logo restored." : "Official default favicon restored." });
      router.refresh();
    } catch {
      setBrandError("Could not restore the default. Please try again.");
    } finally {
      setUploading(null);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-6 text-sm text-[#475569]">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading appearance settings…
      </div>
    );
  }
  if (loadError || !data || !draft) {
    return <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm font-semibold text-amber-900">{loadError || "Appearance settings are unavailable."}</div>;
  }

  const previewTokens = activePreset?.tokens || {};

  return (
    <div className="space-y-4">
      {message ? (
        <div className={`rounded-xl border px-4 py-3 text-sm font-semibold ${message.kind === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>
          {message.text}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
        <div className="space-y-4">
          {/* Scope */}
          <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold text-[#0F172A]"><Palette className="h-4 w-4 text-[#0284C7]" /> Appearance Scope</h2>
                <p className="mt-1 text-xs text-[#64748B]">Personal settings only affect you. The company default applies to everyone without a personal preference.</p>
              </div>
              {dirty ? <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[0.65rem] font-bold uppercase tracking-wide text-amber-700">Unsaved preview</span> : <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[0.65rem] font-bold uppercase tracking-wide text-[#64748B]">Saved</span>}
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => changeScope("user")} className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition ${scope === "user" ? "border-[#0EA5E9] bg-[#F0F9FF]" : "border-[#E2E8F0] hover:bg-[#F8FAFC]"}`}>
                <UserCircle className={`mt-0.5 h-4 w-4 ${scope === "user" ? "text-[#0284C7]" : "text-[#94A3B8]"}`} />
                <span><span className="block font-semibold text-[#0F172A]">Personal appearance</span><span className="text-xs text-[#64748B]">Only your account</span></span>
              </button>
              <button type="button" disabled={!data.canManageCompany} onClick={() => changeScope("company")} className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${scope === "company" ? "border-[#0EA5E9] bg-[#F0F9FF]" : "border-[#E2E8F0] hover:bg-[#F8FAFC]"}`}>
                <Building2 className={`mt-0.5 h-4 w-4 ${scope === "company" ? "text-[#0284C7]" : "text-[#94A3B8]"}`} />
                <span><span className="block font-semibold text-[#0F172A]">Company default</span><span className="text-xs text-[#64748B]">{data.canManageCompany ? "Applies to all users without a personal theme" : "Administrator access required"}</span></span>
              </button>
            </div>
          </section>

          {/* Theme presets */}
          <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#0F172A]"><Sparkles className="h-4 w-4 text-[#0284C7]" /> Theme Presets</h2>
            <p className="mt-1 text-xs text-[#64748B]">Select a preset to preview it live. Nothing is saved until you press Save Appearance.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {data.presets.map((p) => {
                const selected = draft.theme === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => preview({ ...draft, theme: p.key })}
                    aria-pressed={selected}
                    className={`group overflow-hidden rounded-2xl border text-left transition ${selected ? "border-[#0EA5E9] ring-2 ring-[#0EA5E9]/25" : "border-[#E2E8F0] hover:border-[#BAE6FD]"}`}
                  >
                    <span className="block h-20 w-full" style={{ background: `linear-gradient(120deg, ${p.swatches[0]} 0%, ${p.swatches[1]} 55%, ${p.swatches[2]} 100%)` }}>
                      <span className="flex h-full items-end justify-between p-2">
                        <span className="flex gap-1">
                          {p.swatches.slice(0, 3).map((c) => (
                            <span key={c} className="h-4 w-4 rounded-full border border-white/60" style={{ background: c }} />
                          ))}
                        </span>
                        {selected ? <span className="rounded-full bg-white/95 px-1.5 py-0.5 text-[0.6rem] font-bold text-[#0F172A]"><Check className="mr-0.5 inline h-3 w-3" />Selected</span> : null}
                      </span>
                    </span>
                    <span className="block px-3 py-2.5">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#0F172A]">{p.name}</span>
                        <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[0.58rem] font-bold uppercase text-[#64748B]">{p.tone}</span>
                      </span>
                      <span className="mt-0.5 block text-[0.72rem] leading-snug text-[#64748B]">{p.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Motion & glass */}
          <section className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-[#0EA5E9]" checked={draft.motion} onChange={(e) => preview({ ...draft, motion: e.target.checked })} />
              <span>
                <span className="block text-sm font-bold text-[#0F172A]">Dynamic Motion Background</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-[#64748B]">Subtle pilgrimage-inspired aurora glow behind the workspace. Disabled by default, pauses for reduced-motion users and is removed from print.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-[#0EA5E9]" checked={draft.glass} onChange={(e) => preview({ ...draft, glass: e.target.checked })} />
              <span>
                <span className="block text-sm font-bold text-[#0F172A]">Glass / Transparent Panels</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-[#64748B]">Restrained frosted glass on main panels while keeping amounts, tables and dialogs readable. Opaque remains the safe default.</span>
              </span>
            </label>
          </section>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void save()} disabled={saving || !dirty} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-45">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save Appearance
            </button>
            <button type="button" onClick={cancel} disabled={saving || !dirty} className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-semibold text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-45">
              <RotateCcw className="h-4 w-4" /> Cancel Changes
            </button>
            <button type="button" onClick={() => void restoreDefault()} disabled={saving || (draft.theme === "shukran")} className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 text-sm font-semibold text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-45">
              <RotateCcw className="h-4 w-4" /> Restore Default Theme
            </button>
          </div>
        </div>

        {/* Live preview */}
        <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0F172A]">Live Preview</h2>
            <span className="rounded-full border border-[#BAE6FD] bg-[#F0F9FF] px-2.5 py-1 text-[0.65rem] font-bold text-[#0369A1]">{activePreset?.name}</span>
          </div>
          <p className="mt-1 text-xs text-[#64748B]">Preview only — not saved yet.</p>
          <div className="mt-3 overflow-hidden rounded-2xl border" style={{ borderColor: previewTokens["--gp-line"] || "#E2E8F0", background: previewTokens["--gp-bg"] || "#F8FAFC" }}>
            <div className="flex">
              <aside className="w-[74px] shrink-0 space-y-1.5 p-2" style={{ background: previewTokens["--gp-sidebar"] || "#111827" }}>
                <div className="mb-2 h-7 rounded-lg" style={{ background: previewTokens["--gp-sidebar-elevated"] || "#1E293B" }} />
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-4 rounded-md" style={{ background: i === 1 ? previewTokens["--gp-sidebar-active"] || "#0EA5E9" : previewTokens["--gp-sidebar-elevated"] || "#1E293B", opacity: i === 1 ? 1 : 0.75 }} />
                ))}
              </aside>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between px-3 py-2" style={{ background: previewTokens["--gp-surface"] || "#fff", borderBottom: `1px solid ${previewTokens["--gp-line"] || "#E2E8F0"}` }}>
                  <div className="h-2.5 w-24 rounded" style={{ background: previewTokens["--gp-text"] || "#0F172A", opacity: 0.75 }} />
                  <div className="h-5 w-14 rounded-full" style={{ background: previewTokens["--gp-primary"] || "#0EA5E9" }} />
                </div>
                <div className="space-y-3 p-3">
                  <div className="grid grid-cols-2 gap-2">
                    {[0, 1].map((i) => (
                      <div key={i} className="rounded-xl p-2.5" style={{ background: previewTokens["--gp-surface"] || "#fff", border: `1px solid ${previewTokens["--gp-line"] || "#E2E8F0"}` }}>
                        <div className="h-1.5 w-10 rounded" style={{ background: previewTokens["--gp-text-muted"] || "#64748B", opacity: 0.7 }} />
                        <div className="mt-1.5 h-3 w-16 rounded" style={{ background: previewTokens["--gp-primary"] || "#0EA5E9" }} />
                      </div>
                    ))}
                  </div>
                  <div className="overflow-hidden rounded-xl" style={{ border: `1px solid ${previewTokens["--gp-line"] || "#E2E8F0"}`, background: previewTokens["--gp-surface"] || "#fff" }}>
                    <div className="grid grid-cols-3 gap-2 px-2.5 py-1.5" style={{ background: previewTokens["--gp-surface-2"] || "#F0F9FF" }}>
                      {[0, 1, 2].map((i) => <div key={i} className="h-1.5 rounded" style={{ background: previewTokens["--gp-text-muted"] || "#64748B", opacity: 0.65 }} />)}
                    </div>
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="grid grid-cols-3 gap-2 px-2.5 py-2" style={{ borderTop: `1px solid ${previewTokens["--gp-line"] || "#E2E8F0"}` }}>
                        <div className="h-1.5 w-16 rounded" style={{ background: previewTokens["--gp-text"] || "#0F172A", opacity: 0.55 }} />
                        <div className="h-1.5 w-10 rounded" style={{ background: previewTokens["--gp-text-muted"] || "#64748B", opacity: 0.55 }} />
                        <div className="h-1.5 w-8 rounded-full" style={{ background: i === 0 ? "#10B981" : i === 1 ? "#F59E0B" : "#0EA5E9", opacity: 0.85 }} />
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-lg px-2.5 py-1.5 text-[0.62rem] font-bold text-white" style={{ background: previewTokens["--gp-primary"] || "#0EA5E9" }}>Primary action</span>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[0.6rem] font-bold text-emerald-700">Paid</span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[0.6rem] font-bold text-amber-700">Due</span>
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[0.6rem] font-bold text-sky-700">Info</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-[0.7rem] text-[#475569]">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"><span className="block font-bold text-[#0F172A]">Readability</span>Token-driven surfaces, crisp text and status colours stay semantic.</div>
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"><span className="block font-bold text-[#0F172A]">Print-safe</span>Motion is disabled and glass stays opaque in print/PDF.</div>
          </div>
        </section>
      </div>

      {/* Branding */}
      <section className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-[#0F172A]"><ImageUp className="h-4 w-4 text-[#0284C7]" /> Company Logo &amp; Favicon</h2>
            <p className="mt-1 text-xs text-[#64748B]">
              {data.canManageBranding ? "Uploads are validated on the server (PNG, JPEG or ICO; SVG is rejected). Replacing an asset never deletes the working one until the new file is saved." : "Only the highest administrator can replace the company logo or favicon. You can view the current assets here."}
            </p>
          </div>
          {!data.canManageBranding ? <span className="rounded-full border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[0.65rem] font-bold text-[#64748B]">Read-only</span> : null}
        </div>
        {brandError ? <div className="mt-3 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700"><AlertTriangle className="h-3.5 w-3.5" /> {brandError}</div> : null}
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Company Logo</p>
            <div className="mt-2 flex h-24 items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={data.branding.logoUrl || BRAND.logoPath} alt="Company logo" className="max-h-full max-w-full object-contain" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/x-icon,image/vnd.microsoft.icon" className="hidden" onChange={(e) => void uploadBranding("logo", e.target.files?.[0])} />
              <button type="button" disabled={!data.canManageBranding || uploading !== null} onClick={() => logoInput.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-45">
                {uploading === "logo" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageUp className="h-3.5 w-3.5" />} {data.branding.logoUrl ? "Replace Logo" : "Upload Logo"}
              </button>
              <button type="button" disabled={!data.canManageBranding || uploading !== null || !data.branding.logoUrl} onClick={() => void restoreBranding("logo")} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-45">
                <Trash2 className="h-3.5 w-3.5" /> Restore Default Logo
              </button>
            </div>
            <p className="mt-2 text-[0.68rem] text-[#64748B]">PNG, JPEG or ICO · up to 1.5 MB · max 4000 × 4000 px. Used by the sidebar, login and branded documents.</p>
          </div>
          <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-[#64748B]">Browser Tab Favicon</p>
            <div className="mt-2 flex h-24 items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/api/favicon" alt="Favicon" className="h-12 w-12 rounded-lg object-contain" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input ref={faviconInput} type="file" accept="image/png,image/x-icon,image/vnd.microsoft.icon" className="hidden" onChange={(e) => void uploadBranding("favicon", e.target.files?.[0])} />
              <button type="button" disabled={!data.canManageBranding || uploading !== null} onClick={() => faviconInput.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-45">
                {uploading === "favicon" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageUp className="h-3.5 w-3.5" />} {data.branding.faviconUrl ? "Replace Favicon" : "Upload Favicon"}
              </button>
              <button type="button" disabled={!data.canManageBranding || uploading !== null || !data.branding.faviconUrl} onClick={() => void restoreBranding("favicon")} className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#334155] disabled:opacity-45">
                <Trash2 className="h-3.5 w-3.5" /> Restore Default Favicon
              </button>
            </div>
            <p className="mt-2 text-[0.68rem] text-[#64748B]">PNG or ICO · up to 512 KB · max 1024 × 1024 px. Served by /api/favicon and applied to the browser tab.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
