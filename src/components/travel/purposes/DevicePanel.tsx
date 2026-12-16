"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Cpu, Info, Loader2, Lock, PlugZap, Save, Server, ShieldCheck } from "lucide-react";

type ZkStatus = {
  configured: boolean;
  enabled: boolean;
  host: string;
  port: number;
  deviceId: string;
  hasCommKey: boolean;
  lastSyncAt: string | null;
  lastStatus: string;
  lastProbeAt: string | null;
  lastProbeOk: boolean;
  lastProbeMessage: string;
  lastProbeLatencyMs: number | null;
  hardwareSyncState: string;
  protocolNotes: string;
};

type DeviceLog = {
  id: string;
  action: string;
  summary: string;
  actorName: string;
  meta: Record<string, unknown>;
  createdAt: string | null;
};

function fmt(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function connectionState(z: ZkStatus | null): { label: string; tone: string; description: string } {
  if (!z) return { label: "Unknown", tone: "bg-slate-100 text-slate-700", description: "Status could not be loaded." };
  if (!z.host) {
    return {
      label: "Configuration Required",
      tone: "bg-amber-100 text-amber-800",
      description: "Enter and save the device IP/host and port before running a connectivity check.",
    };
  }
  if (!z.lastProbeAt) {
    return {
      label: "Pending Hardware Verification",
      tone: "bg-sky-100 text-sky-800",
      description: z.lastProbeMessage || "Configuration saved, but no real connection test has been run yet. Saving configuration never marks the device connected.",
    };
  }
  if (z.lastProbeOk) {
    return {
      label: "TCP Reachable — Verification Pending",
      tone: "bg-teal-100 text-teal-800",
      description: "A TCP socket reached the device. ZKTeco protocol/authentication and attendance synchronization have not been verified, so this is not shown as Connected.",
    };
  }
  const msg = z.lastProbeMessage || "";
  const isTimeout = /timed out|timeout/i.test(msg);
  return {
    label: isTimeout ? "Unreachable (Timeout)" : "Unreachable",
    tone: "bg-rose-100 text-rose-800",
    description: isTimeout
      ? "No TCP response within the timeout. The ERP is hosted on Vercel and cannot reach a private office LAN address directly; an office-side connector or vendor push bridge is required."
      : msg || "TCP connection failed. Check the saved host/port and the server/network path.",
  };
}

export default function DevicePanel({ canZkteco }: { canZkteco: boolean }) {
  const [status, setStatus] = useState<ZkStatus | null>(null);
  const [logs, setLogs] = useState<DeviceLog[]>([]);
  const [form, setForm] = useState({ host: "", port: "4370", deviceId: "", commKey: "", enabled: false });
  const [loading, setLoading] = useState(canZkteco);
  const [busy, setBusy] = useState<"" | "save" | "test">("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [probeInfo, setProbeInfo] = useState<{ reachable: boolean; latencyMs: number | null; message: string } | null>(null);

  const applyStatus = useCallback((z: ZkStatus, nextLogs?: DeviceLog[]) => {
    setStatus(z);
    setForm((prev) => ({ host: z.host || "", port: String(z.port || 4370), deviceId: z.deviceId || "", commKey: prev.commKey ? prev.commKey : "", enabled: Boolean(z.enabled) }));
    if (nextLogs) setLogs(nextLogs);
  }, []);

  const load = useCallback(async () => {
    if (!canZkteco) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/travel/purposes/device", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "error");
      applyStatus(json.data as ZkStatus, (json.logs || []) as DeviceLog[]);
      setError("");
    } catch (err) {
      setError(err instanceof Error && err.message === "forbidden" ? "Administrator permission is required to manage the device integration." : "Could not load ZKTeco device configuration.");
    } finally {
      setLoading(false);
    }
  }, [canZkteco, applyStatus]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function save() {
    setBusy("save");
    setError("");
    setMessage("");
    setProbeInfo(null);
    try {
      const res = await fetch("/api/travel/purposes/device", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, port: Number(form.port), commKey: form.commKey || undefined }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Save failed");
      applyStatus(json.data as ZkStatus, (json.logs || []) as DeviceLog[]);
      setForm((prev) => ({ ...prev, commKey: "" }));
      setMessage("Device configuration saved. Saving configuration does not verify connectivity — run Test Connection for real evidence.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy("");
    }
  }

  async function test() {
    setBusy("test");
    setError("");
    setMessage("");
    setProbeInfo(null);
    try {
      const res = await fetch("/api/travel/purposes/device/test", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || "Test failed");
      applyStatus(json.data as ZkStatus);
      setProbeInfo(json.probe as { reachable: boolean; latencyMs: number | null; message: string });
      setMessage(json.probe?.reachable ? "TCP socket reachable. ZKTeco protocol handshake and attendance synchronization are still pending hardware verification." : `Connection test failed: ${json.probe?.message || "device unreachable"}`);
      const refreshed = await fetch("/api/travel/purposes/device", { cache: "no-store" });
      const rj = await refreshed.json();
      if (refreshed.ok) {
        applyStatus(rj.data as ZkStatus, (rj.logs || []) as DeviceLog[]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Test failed");
    } finally {
      setBusy("");
    }
  }

  const state = connectionState(status);

  return (
    <div className="space-y-4">
      {message ? <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">{message}</div> : null}
      {error ? <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"><AlertTriangle className="h-4 w-4" /> {error}</div> : null}

      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-[#0F172A]"><Cpu className="h-5 w-5 text-[#0284C7]" /> ZKTeco Device Integration Adapter</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#64748B]">
              {status?.protocolNotes || "Adapter diagnostics for ZKTeco TCP/4370 configuration. Isolated from HR & Payroll; no attendance import or payroll processing is performed here."}
            </p>
          </div>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${state.tone}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current" /> {state.label}
          </span>
        </div>

        {!canZkteco ? (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-3 text-xs font-semibold text-[#475569]">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#64748B]" />
            <div>
              <p className="text-[#0F172A]">Administrator permission required</p>
              <p className="mt-0.5 font-medium leading-relaxed">Device configuration and connectivity testing are restricted to the administrator role. The ERP will not report hardware health for users who cannot verify it.</p>
            </div>
          </div>
        ) : loading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-[#475569]"><Loader2 className="h-4 w-4 animate-spin" /> Loading device configuration…</div>
        ) : (
          <>
            <div className="mt-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs text-[#475569]">
              <span className="font-bold text-[#0F172A]">Connection status:</span> {state.description}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-bold text-[#334155]">
                Device IP / Host
                <input className="gp-input mt-1 font-mono" value={form.host} onChange={(e) => setForm((prev) => ({ ...prev, host: e.target.value }))} placeholder="192.168.1.201" />
              </label>
              <label className="text-xs font-bold text-[#334155]">
                TCP Port
                <input type="number" min={1} max={65535} className="gp-input mt-1 font-mono" value={form.port} onChange={(e) => setForm((prev) => ({ ...prev, port: e.target.value }))} />
              </label>
              <label className="text-xs font-bold text-[#334155]">
                Device ID
                <input className="gp-input mt-1 font-mono" value={form.deviceId} onChange={(e) => setForm((prev) => ({ ...prev, deviceId: e.target.value }))} placeholder="ZK-01" />
              </label>
              <label className="text-xs font-bold text-[#334155]">
                Comm Key / Password {status?.hasCommKey ? <span className="font-normal text-[#047857]">(saved)</span> : null}
                <input type="password" autoComplete="new-password" className="gp-input mt-1 font-mono" value={form.commKey} onChange={(e) => setForm((prev) => ({ ...prev, commKey: e.target.value }))} placeholder={status?.hasCommKey ? "Leave blank to keep saved key" : "Optional"} />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#334155]">
                <input type="checkbox" className="h-4 w-4 accent-[#0EA5E9]" checked={form.enabled} onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))} />
                Adapter enabled
              </label>
              <button type="button" disabled={busy !== ""} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2 text-xs font-semibold text-[#334155] disabled:opacity-50">
                {busy === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save Configuration
              </button>
              <button type="button" disabled={busy !== "" || !status?.host} onClick={() => void test()} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B1120] to-[#12325B] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45">
                {busy === "test" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />} Test Connection
              </button>
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-[#64748B]">Last TCP probe</p><p className="mt-0.5 text-xs font-semibold text-[#0F172A]">{fmt(status?.lastProbeAt)}</p></div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-[#64748B]">Last probe result</p><p className="mt-0.5 text-xs font-semibold text-[#0F172A]">{status?.lastProbeAt ? (status.lastProbeOk ? "TCP reachable" : "Unreachable") : "Not tested"}{status?.lastProbeLatencyMs != null ? ` · ${status.lastProbeLatencyMs} ms` : ""}</p></div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-[#64748B]">Last synchronization</p><p className="mt-0.5 text-xs font-semibold text-[#0F172A]">Not available — no SDK sync configured</p></div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2"><p className="text-[0.62rem] font-bold uppercase tracking-wide text-[#64748B]">Synchronization pending</p><p className="mt-0.5 text-xs font-semibold text-[#0F172A]">True — hardware verification required</p></div>
            </div>
            {probeInfo ? (
              <div className="mt-2 rounded-xl border border-[#BAE6FD] bg-[#F0F9FF] px-3 py-2 text-xs font-medium text-[#0C4A6E]">
                Probe result: {probeInfo.message}{probeInfo.latencyMs != null ? ` (${probeInfo.latencyMs} ms)` : ""}
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F172A]"><Info className="h-4 w-4 text-[#0284C7]" /> Integration Setup Instructions</h3>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-[#475569]">
            <li>Enter the device IP/host, TCP port (4370 for ZKTeco), Device ID and Comm Key if the device requires one; save the configuration.</li>
            <li>This ERP runs on Vercel. A public cloud function cannot reach a private office address such as <span className="font-mono">192.168.1.201</span> directly; a TCP test from the cloud will time out by design.</li>
            <li>Use an approved secure bridge: an office-side connector that pushes data to this ERP, the device vendor&apos;s push/webhook protocol, or an approved VPN/tunnel. Do not expose the attendance port to the public internet.</li>
            <li>TCP reachability is only network evidence. ZKTeco protocol authentication and attendance synchronization are not implemented in this adapter; live punch sync requires further hardware/SDK integration and explicit approval.</li>
            <li>This panel is isolated from HR &amp; Payroll. No employee, attendance, overtime, leave or payroll record is modified here.</li>
          </ol>
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[0.68rem] text-amber-900">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Device credentials are write-only: the saved Comm Key is never returned to the browser, and audits never record it.
          </div>
        </div>

        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
          <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F172A]"><Server className="h-4 w-4 text-[#0284C7]" /> Connection &amp; Configuration Log ({canZkteco ? logs.length : 0})</h3>
          {!canZkteco ? (
            <p className="mt-2 text-xs text-[#64748B]">Connection logs are visible to administrators with device-management permission.</p>
          ) : logs.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-5 text-center text-xs text-[#64748B]">No device configuration or connection-test records yet. Logs appear here only after real actions.</p>
          ) : (
            <div className="mt-2 max-h-[320px] space-y-2 overflow-y-auto">
              {logs.map((log) => (
                <div key={log.id} className="rounded-xl border border-[#F1F5F9] bg-[#F8FAFC] px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[0.6rem] font-bold ${log.action === "device_connection_tested" ? "bg-sky-100 text-sky-800" : "bg-slate-200 text-slate-700"}`}>
                      {log.action === "device_connection_tested" ? "Connection Test" : "Configuration Saved"}
                    </span>
                    <span className="text-[0.64rem] text-[#64748B]">{fmt(log.createdAt)}</span>
                  </div>
                  <p className="mt-1 font-semibold text-[#334155]">{log.summary}</p>
                  <p className="mt-0.5 text-[0.64rem] text-[#64748B]">by {log.actorName || "system"}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
