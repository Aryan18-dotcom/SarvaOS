import { localDb } from "./localDb";

const CLOUD =
  process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos";

let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let backoffMs = 5_000;

export async function getPendingSyncCount(): Promise<number> {
  return localDb.syncQueue.where("status").equals("PENDING").count();
}

export async function flushSyncQueueNow(params: {
  accessToken?: string;
  deviceId?: string;
  entitlementsVersion?: number;
  onNeedsLeaseRefresh?: () => Promise<void>;
}) {
  if (flushing) return { synced: 0, skipped: true };
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { synced: 0, offline: true };
  }

  const pending = await localDb.syncQueue
    .where("status")
    .equals("PENDING")
    .toArray();

  // Zero idle calls: do not hit Cloud_Server when there is nothing to sync
  if (pending.length === 0) {
    return { synced: 0, idle: true };
  }

  if (!params.accessToken || !params.deviceId) {
    return { synced: 0, skipped: true };
  }

  flushing = true;
  try {
    const res = await fetch(`${CLOUD}/sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.accessToken}`,
        "x-entitlements-version": String(params.entitlementsVersion ?? 0),
      },
      body: JSON.stringify({
        deviceId: params.deviceId,
        events: pending.map((e) => ({
          eventId: e.eventId,
          type: `${e.entity}_${e.action}`,
          occurredAt: e.createdAt,
          payload: e.payload,
        })),
      }),
    });

    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.success) {
      throw new Error(body?.message || `Sync failed (${res.status})`);
    }

    const acceptedIds: string[] =
      body?.data?.acceptedEventIds ?? pending.map((p) => p.eventId);
    const now = new Date().toISOString();

    await localDb.transaction("rw", localDb.syncQueue, localDb.orders, async () => {
      for (const id of acceptedIds) {
        const ev = await localDb.syncQueue.get(id);
        if (ev) {
          await localDb.syncQueue.put({
            ...ev,
            status: "SYNCED",
            updatedAt: now,
          });
          if (ev.entity === "ORDER" && (ev.payload as any)?.id) {
            const order = await localDb.orders.get((ev.payload as any).id);
            if (order) {
              await localDb.orders.put({ ...order, syncStatus: "SYNCED" });
            }
          }
        }
      }
    });

    backoffMs = 5_000;

    if (body?.data?.needsLeaseRefresh && params.onNeedsLeaseRefresh) {
      await params.onNeedsLeaseRefresh();
    }

    return { synced: acceptedIds.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    const now = new Date().toISOString();
    await localDb.transaction("rw", localDb.syncQueue, async () => {
      for (const ev of pending) {
        await localDb.syncQueue.put({
          ...ev,
          attempts: ev.attempts + 1,
          lastError: msg,
          updatedAt: now,
        });
      }
    });
    backoffMs = Math.min(backoffMs * 2, 5 * 60_000);
    return { synced: 0, error: msg };
  } finally {
    flushing = false;
  }
}

export function scheduleBackgroundSync(
  getContext: () => {
    accessToken?: string;
    deviceId?: string;
    entitlementsVersion?: number;
    onNeedsLeaseRefresh?: () => Promise<void>;
  },
  delayMs = 3_000
) {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushSyncQueueNow(getContext()).catch(() => {});
  }, delayMs);
}