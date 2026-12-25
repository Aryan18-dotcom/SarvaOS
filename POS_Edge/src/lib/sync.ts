import type {
  LocalOrder,
  LocalInventoryItem,
  LocalProduct,
  LocalRecipe,
  LocalPrepItem,
} from "./localDb";
import {
  localDb,
  syncBranchMenuToLocal,
  syncBranchInventoryToLocal,
  syncBranchRecipesToLocal,
  syncBranchPrepItemsToLocal,
} from "./localDb";

const CLOUD =
  process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos";
const API_ROOT = CLOUD.replace(/\/pos\/?$/, "");

export const HEALTH_URL = `${API_ROOT}/health`;
export const SYNC_PUSH_URL = `${CLOUD}/sync/push`;
export const SYNC_PULL_URL = `${CLOUD}/sync/pull`;

const LAST_PULLED_KEY_PREFIX = "sarvaos.sync.lastPulledAt.";
const CLOCK_OFFSET_KEY = "sarvaos.sync.clockOffsetMs";
const LAST_SERVER_TIME_KEY = "sarvaos.sync.lastServerTimeMs";
const PULL_MIN_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes for background pulls
const MAX_ATTEMPTS = 5;
const BACKOFF_STEPS_MS = [15_000, 30_000, 60_000, 120_000, 300_000];

let flushing = false;
let nextAllowedPushAt = 0;
let consecutiveFailures = 0;
let pullInFlight: Promise<{
  ok: boolean;
  count: number;
  inventoryCount?: number;
  recipeCount?: number;
  prepCount?: number;
  needsLeaseRefresh?: boolean;
}> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Record server clock offset whenever Cloud responds with serverTime. */
export function recordServerTime(serverTimeIso: string) {
  if (typeof window === "undefined") return;
  const serverMs = new Date(serverTimeIso).getTime();
  if (Number.isNaN(serverMs)) return;
  const offsetMs = serverMs - Date.now();
  window.localStorage.setItem(CLOCK_OFFSET_KEY, String(offsetMs));
  const prevServerMs = Number(
    window.localStorage.getItem(LAST_SERVER_TIME_KEY) || 0
  );
  if (serverMs > prevServerMs) {
    window.localStorage.setItem(LAST_SERVER_TIME_KEY, String(serverMs));
  }
}

/** Server-anchored timestamp immune to minor PC clock drift. */
export function getTrustedNowMs(): number {
  if (typeof window === "undefined") return Date.now();
  const offsetMs = Number(window.localStorage.getItem(CLOCK_OFFSET_KEY) || 0);
  return Date.now() + offsetMs;
}

/** Returns true if the local PC clock jumped backward past the last verified server time. */
export function isClockTampered(): boolean {
  if (typeof window === "undefined") return false;
  const lastServerMs = Number(
    window.localStorage.getItem(LAST_SERVER_TIME_KEY) || 0
  );
  if (!lastServerMs) return false;
  return getTrustedNowMs() + 5 * 60 * 1000 < lastServerMs; // 5-minute tolerance
}

export async function saveOrderOffline(order: LocalOrder) {
  await localDb.transaction("rw", localDb.orders, async () => {
    await localDb.orders.put({ ...order, syncStatus: "PENDING" });
  });
}

export async function saveInventoryOffline(item: LocalInventoryItem) {
  await localDb.transaction("rw", localDb.inventory, async () => {
    await localDb.inventory.put({ ...item, syncStatus: "PENDING" });
  });
}

export async function getPendingSyncCount(): Promise<number> {
  return localDb.syncQueue.where("status").equals("PENDING").count();
}

function getLastPulledAt(branchId: string): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(`${LAST_PULLED_KEY_PREFIX}${branchId}`);
}

function setLastPulledAt(branchId: string, isoTimestamp: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    `${LAST_PULLED_KEY_PREFIX}${branchId}`,
    isoTimestamp
  );
}

/**
 * Lightweight connectivity check hitting DB-free GET /health.
 */
export async function checkCloudHealth(timeoutMs = 2500): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(HEALTH_URL, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pulls branch menu, inventory, recipes, prepItems & payment UPI details from Cloud
 * using `?since=<lastPulledAt>` cursor and saves them atomically to Dexie.
 * Background pulls are throttled to once every 2 minutes unless `forceFull: true`.
 */
export async function pullBranchMenu(params: {
  accessToken: string;
  branchId: string;
  entitlementsVersion?: number;
  forceFull?: boolean;
}): Promise<{
  ok: boolean;
  count: number;
  inventoryCount?: number;
  recipeCount?: number;
  prepCount?: number;
  needsLeaseRefresh?: boolean;
}> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { ok: false, count: 0 };
  }
  if (!params.accessToken) return { ok: false, count: 0 };
  if (pullInFlight) return pullInFlight;

  const since = params.forceFull ? null : getLastPulledAt(params.branchId);
  if (!params.forceFull && since) {
    const elapsed = Date.now() - new Date(since).getTime();
    if (elapsed >= 0 && elapsed < PULL_MIN_INTERVAL_MS) {
      return {
        ok: true,
        count: 0,
        inventoryCount: 0,
        recipeCount: 0,
        prepCount: 0,
      };
    }
  }

  pullInFlight = (async () => {
    try {
      const query = new URLSearchParams({ branchId: params.branchId });
      if (since) query.set("since", since);

      const res = await fetch(`${SYNC_PULL_URL}?${query.toString()}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          "x-entitlements-version": String(params.entitlementsVersion ?? 0),
        },
        cache: "no-store",
      });

      if (res.status === 304) {
        return {
          ok: true,
          count: 0,
          inventoryCount: 0,
          recipeCount: 0,
          prepCount: 0,
        };
      }

      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.success) {
        return { ok: false, count: 0 };
      }

      let shouldNotify = false;

      // Sync restaurant UPI ID & payer name into local branch settings
      if (body.data?.payment && typeof body.data.payment.upiId === "string") {
        const existing = await localDb.settings.get("branch-default");
        const nextUpiId = body.data.payment.upiId.trim();
        const nextPayerName = String(body.data.payment.upiPayerName || "").trim();

        if (existing) {
          if (
            existing.upiId !== nextUpiId ||
            existing.upiPayerName !== (nextPayerName || existing.name)
          ) {
            await localDb.settings.put({
              ...existing,
              upiId: nextUpiId,
              upiPayerName: nextPayerName || existing.name,
            });
            shouldNotify = true;
          }
        }
      }

      const menuItems = Array.isArray(body.data?.menu)
        ? (body.data.menu as LocalProduct[])
        : [];
      if (menuItems.length > 0) {
        await syncBranchMenuToLocal(menuItems);
        shouldNotify = true;
      }

      const inventoryItems = Array.isArray(body.data?.inventory)
        ? (body.data.inventory as LocalInventoryItem[])
        : [];
      if (inventoryItems.length > 0) {
        await syncBranchInventoryToLocal(inventoryItems);
        shouldNotify = true;
      }

      const prepItems = Array.isArray(body.data?.prepItems)
        ? (body.data.prepItems as LocalPrepItem[])
        : [];
      if (prepItems.length > 0 || params.forceFull) {
        await syncBranchPrepItemsToLocal(prepItems);
        shouldNotify = true;
      }

      const recipes = Array.isArray(body.data?.recipes)
        ? (body.data.recipes as LocalRecipe[])
        : [];
      if (recipes.length > 0 || params.forceFull) {
        await syncBranchRecipesToLocal(recipes);
        shouldNotify = true;
      }

      if (shouldNotify && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("sarva:menu-synced"));
      }

      const serverTime =
        typeof body.data?.serverTime === "string"
          ? body.data.serverTime
          : new Date().toISOString();
      recordServerTime(serverTime);
      setLastPulledAt(params.branchId, serverTime);

      return {
        ok: true,
        count: menuItems.length,
        inventoryCount: inventoryItems.length,
        recipeCount: recipes.length,
        prepCount: prepItems.length,
        needsLeaseRefresh: Boolean(body.data?.needsLeaseRefresh),
      };
    } catch {
      return { ok: false, count: 0 };
    } finally {
      pullInFlight = null;
    }
  })();

  return pullInFlight;
}

/**
 * Full manual sync triggered by "Sync Features & Menu".
 * Always forces a full pull (ignores ?since= cursor and throttle).
 */
export async function syncAllFromCloud(params: {
  accessToken: string;
  branchId: string;
  entitlementsVersion?: number;
  onNeedsLeaseRefresh?: () => Promise<void> | void;
}): Promise<{
  ok: boolean;
  count: number;
  inventoryCount?: number;
  recipeCount?: number;
  prepCount?: number;
  upiSynced?: boolean;
  needsLeaseRefresh?: boolean;
}> {
  const res = await pullBranchMenu({
    accessToken: params.accessToken,
    branchId: params.branchId,
    entitlementsVersion: params.entitlementsVersion,
    forceFull: true,
  });

  if (res.needsLeaseRefresh && params.onNeedsLeaseRefresh) {
    await params.onNeedsLeaseRefresh();
  }

  return res;
}

/**
 * Delta-only sync: reads PENDING items from localDb.syncQueue with
 * retry cap (MAX_ATTEMPTS = 5) and exponential backoff on failures.
 */
export async function flushSyncQueueNow(params: {
  accessToken?: string;
  deviceId?: string;
  branchId?: string;
  entitlementsVersion?: number;
  onNeedsLeaseRefresh?: () => Promise<void> | void;
}): Promise<{
  synced: number;
  pulled?: number;
  skipped?: boolean;
  idle?: boolean;
  offline?: boolean;
  error?: string;
}> {
  if (flushing) return { synced: 0, skipped: true };
  if (Date.now() < nextAllowedPushAt) return { synced: 0, skipped: true };
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { synced: 0, offline: true };
  }

  const pending = await localDb.syncQueue
    .where("status")
    .equals("PENDING")
    .toArray();

  if (pending.length === 0) {
    return { synced: 0, idle: true };
  }

  if (!params.accessToken || !params.deviceId) {
    return { synced: 0, skipped: true };
  }

  flushing = true;
  try {
    const res = await fetch(SYNC_PUSH_URL, {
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

    if (typeof body?.data?.serverTime === "string") {
      recordServerTime(body.data.serverTime);
    }

    consecutiveFailures = 0;
    nextAllowedPushAt = 0;

    const acceptedIds: string[] =
      body?.data?.acceptedEventIds ?? pending.map((p) => p.eventId);
    const now = new Date().toISOString();

    await localDb.transaction(
      "rw",
      localDb.syncQueue,
      localDb.orders,
      localDb.inventory,
      localDb.prepItems,
      async () => {
        for (const id of acceptedIds) {
          const ev = await localDb.syncQueue.get(id);
          if (!ev) continue;
          await localDb.syncQueue.put({ ...ev, status: "SYNCED", updatedAt: now });

          const payloadId = (ev.payload as { id?: string } | undefined)?.id;
          if (ev.entity === "ORDER" && payloadId) {
            const order = await localDb.orders.get(payloadId);
            if (order && order.syncStatus !== "SYNCED") {
              await localDb.orders.put({ ...order, syncStatus: "SYNCED" });
            }
          } else if (ev.entity === "INVENTORY" && payloadId) {
            const inv = await localDb.inventory.get(payloadId);
            if (inv && inv.syncStatus !== "SYNCED") {
              await localDb.inventory.put({ ...inv, syncStatus: "SYNCED" });
            }
          } else if (ev.entity === "PREP" && payloadId) {
            const prep = await localDb.prepItems.get(payloadId);
            if (prep && prep.syncStatus !== "SYNCED") {
              await localDb.prepItems.put({ ...prep, syncStatus: "SYNCED" });
            }
          }
        }
      }
    );

    let pulled = 0;
    let needsLeaseRefresh = Boolean(body?.data?.needsLeaseRefresh);

    if (params.branchId) {
      const pullRes = await pullBranchMenu({
        accessToken: params.accessToken,
        branchId: params.branchId,
        entitlementsVersion: params.entitlementsVersion,
      });
      pulled = pullRes.count;
      if (pullRes.needsLeaseRefresh) needsLeaseRefresh = true;
    }

    if (needsLeaseRefresh && params.onNeedsLeaseRefresh) {
      await params.onNeedsLeaseRefresh();
    }

    return { synced: acceptedIds.length, pulled };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    const now = new Date().toISOString();

    const backoffMs =
      BACKOFF_STEPS_MS[Math.min(consecutiveFailures, BACKOFF_STEPS_MS.length - 1)];
    consecutiveFailures++;
    nextAllowedPushAt = Date.now() + backoffMs;

    await localDb.transaction("rw", localDb.syncQueue, async () => {
      for (const ev of pending) {
        const nextAttempts = ev.attempts + 1;
        await localDb.syncQueue.put({
          ...ev,
          attempts: nextAttempts,
          status: nextAttempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
          lastError: msg,
          updatedAt: now,
        });
      }
    });
    return { synced: 0, error: msg };
  } finally {
    flushing = false;
  }
}

export function scheduleBackgroundSync(
  getContext: () => {
    accessToken?: string;
    deviceId?: string;
    branchId?: string;
    entitlementsVersion?: number;
    onNeedsLeaseRefresh?: () => Promise<void> | void;
  },
  delayMs = 3_000
) {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushSyncQueueNow(getContext()).catch(() => {});
  }, delayMs);
}