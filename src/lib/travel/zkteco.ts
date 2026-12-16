/**
 * ZKTeco Biometric Attendance Integration Adapter (Isolated from Protected HR & Payroll).
 *
 * Inspecting the existing repository confirmed there is no existing ZKTeco SDK, IP/port,
 * or device credentials configured. Therefore this adapter implements a clean configuration
 * and connectivity interface while marking live hardware synchronization as pending until
 * actual device credentials and LAN/cloud reachability are verified on-site.
 */
import net from "node:net";
import { TravelSettings } from "@/models/travel";

export type ZkTecoStatus = {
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
  hardwareSyncState: "pending_hardware_verification" | "reachable_protocol_ready";
  protocolNotes: string;
};

export async function getZkTecoStatus(): Promise<ZkTecoStatus> {
  const settings = await TravelSettings.findOne({ key: "default" }).lean() as {
    zktecoHost?: string;
    zktecoPort?: number;
    zktecoDeviceId?: string;
    zktecoCommKey?: string;
    zktecoEnabled?: boolean;
    zktecoLastSyncAt?: Date;
    zktecoLastStatus?: string;
    zktecoLastProbeAt?: Date;
    zktecoLastProbeOk?: boolean;
    zktecoLastProbeMessage?: string;
    zktecoLastProbeLatencyMs?: number;
  } | null;

  const host = String(settings?.zktecoHost || process.env.ZKTECO_HOST || "").trim();
  const port = Number(settings?.zktecoPort || process.env.ZKTECO_PORT || 4370);
  const deviceId = String(settings?.zktecoDeviceId || process.env.ZKTECO_DEVICE_ID || "").trim();
  const hasCommKey = Boolean(settings?.zktecoCommKey || process.env.ZKTECO_COMM_KEY);

  return {
    configured: Boolean(host),
    enabled: Boolean(settings?.zktecoEnabled),
    host,
    port,
    deviceId,
    hasCommKey,
    lastSyncAt: settings?.zktecoLastSyncAt ? new Date(settings.zktecoLastSyncAt).toISOString() : null,
    lastStatus: settings?.zktecoLastStatus || "not_configured",
    // Evidence from the latest TCP probe; never treated as a successful device sync.
    lastProbeAt: settings?.zktecoLastProbeAt ? new Date(settings.zktecoLastProbeAt).toISOString() : null,
    lastProbeOk: Boolean(settings?.zktecoLastProbeOk),
    lastProbeMessage: String(settings?.zktecoLastProbeMessage || ""),
    lastProbeLatencyMs:
      settings?.zktecoLastProbeLatencyMs !== undefined && settings?.zktecoLastProbeLatencyMs !== null
        ? Number(settings.zktecoLastProbeLatencyMs)
        : null,
    hardwareSyncState: "pending_hardware_verification",
    protocolNotes:
      "Adapter prepared for ZKTeco TCP/4370 or Push SDK webhook. Live punch synchronization remains pending until physical ZKTeco device IP/credentials are verified.",
  };
}

export async function probeZkTecoTcp(host: string, port: number): Promise<{
  reachable: boolean;
  latencyMs: number | null;
  message: string;
}> {
  if (!host) {
    return { reachable: false, latencyMs: null, message: "ZKTeco host/IP is not configured." };
  }
  const started = Date.now();
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (reachable: boolean, message: string) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        reachable,
        latencyMs: reachable ? Date.now() - started : null,
        message,
      });
    };
    socket.setTimeout(2500);
    socket.on("connect", () => finish(true, "TCP socket reachable; ZKTeco protocol handshake pending hardware verification."));
    socket.on("timeout", () => finish(false, "Connection timed out after 2500ms (device unreachable from server)."));
    socket.on("error", (err) => finish(false, `Socket error: ${err.message}`));
    socket.connect(port, host);
  });
}
