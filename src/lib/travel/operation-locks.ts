import crypto from "node:crypto";
import { TravelOperationLock } from "@/models/travel";

/**
 * Small database-backed lock used to serialize short critical sections
 * (membership uniqueness, group capacity) across concurrent requests.
 * Locks carry an expiry so a crashed request can never block forever.
 */
export async function acquireOperationLock(
  key: string,
  opts: { ttlMs?: number; waitMs?: number; meta?: Record<string, unknown> } = {},
): Promise<{ owner: string; key: string } | null> {
  const owner = crypto.randomUUID();
  const ttlMs = opts.ttlMs ?? 45_000;
  const deadline = Date.now() + (opts.waitMs ?? 2000);
  for (;;) {
    const now = new Date();
    try {
      await TravelOperationLock.findOneAndUpdate(
        { _id: key, $or: [{ owner }, { expiresAt: { $lt: now } }] },
        { $set: { owner, expiresAt: new Date(now.getTime() + ttlMs), meta: opts.meta || {} } },
        { upsert: true, new: true },
      );
      return { owner, key };
    } catch (err) {
      const code = (err as { code?: number })?.code;
      if (code !== 11000) throw err;
      if (Date.now() >= deadline) return null;
      await new Promise((resolve) => setTimeout(resolve, 30 + Math.random() * 40));
    }
  }
}

export async function releaseOperationLock(lock: { owner: string; key: string } | null): Promise<void> {
  if (!lock) return;
  try {
    await TravelOperationLock.deleteOne({ _id: lock.key, owner: lock.owner });
  } catch {
    /* lock will expire on its own */
  }
}
