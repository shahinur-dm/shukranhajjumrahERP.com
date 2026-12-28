"use client";

import { useState } from "react";
import { Camera, Loader2, Trash2, Upload } from "lucide-react";

const GRADIENTS = [
  "from-[#0EA5E9] to-[#2563EB]",
  "from-[#8B5CF6] to-[#EC4899]",
  "from-[#10B981] to-[#0284C7]",
  "from-[#F59E0B] to-[#EF4444]",
  "from-[#06B6D4] to-[#6366F1]",
];

function pickGradient(name: string) {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return GRADIENTS[sum % GRADIENTS.length];
}

function getInitials(name: string) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "C";
}

export function ClientAvatar({
  name,
  avatarUrl,
  size = "md",
  ring = true,
}: {
  name: string;
  avatarUrl?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  ring?: boolean;
}) {
  const dims =
    size === "sm"
      ? "h-8 w-8 text-[11px]"
      : size === "lg"
        ? "h-12 w-12 text-sm"
        : size === "xl"
          ? "h-16 w-16 text-lg"
          : "h-10 w-10 text-xs";

  if (avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt={name}
        className={`${dims} shrink-0 rounded-2xl object-cover shadow-sm ${
          ring ? "ring-2 ring-white ring-offset-1 ring-offset-[#E0F2FE]" : ""
        }`}
      />
    );
  }

  return (
    <span
      className={`${dims} inline-flex shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${pickGradient(name)} font-extrabold text-white shadow-sm ${
        ring ? "ring-2 ring-white ring-offset-1 ring-offset-[#E0F2FE]" : ""
      }`}
    >
      {getInitials(name)}
    </span>
  );
}

async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please upload a JPG, PNG, or WebP image.");
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error("Image must be under 6 MB.");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(img.width || maxSide, img.height || maxSide));
        const w = Math.max(48, Math.round((img.width || maxSide) * scale));
        const h = Math.max(48, Math.round((img.height || maxSide) * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result || ""));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL("image/jpeg", 0.86);
        resolve(out);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export function ClientPhotoPicker({
  value,
  onChange,
  nameForPreview = "Client",
}: {
  value?: string;
  onChange: (nextUrl: string) => void;
  nameForPreview?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function handleFile(file: File | null) {
    if (!file) return;
    setErr("");
    setBusy(true);
    try {
      const dataUrl = await compressAvatarFile(file);
      onChange(dataUrl);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E0F2FE] bg-gradient-to-r from-[#F0F9FF] via-[#F8FAFC] to-[#EEF2FF] p-3">
      <ClientAvatar name={nameForPreview || "Client"} avatarUrl={value} size="xl" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F172A]">
          <Camera className="h-3.5 w-3.5 text-[#0284C7]" />
          Client Photo / Avatar
        </p>
        <p className="text-[11px] text-[#64748B]">
          Upload client portrait (JPG, PNG, WebP). Auto-optimized for fast CRM loading.
        </p>
        {err ? <p className="text-[11px] font-bold text-rose-600">{err}</p> : null}
        <div className="flex flex-wrap gap-2 pt-0.5">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-[#1E293B]">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {value ? "Change Photo" : "Upload Photo"}
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                e.target.value = "";
                void handleFile(f);
              }}
            />
          </label>
          {value ? (
            <button
              type="button"
              onClick={() => onChange("")}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" /> Remove
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
