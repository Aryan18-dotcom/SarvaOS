"use client";

import { useEffect, useRef } from "react";
import { localDb } from "../lib/localDb";

const SYNC_APP_URL =
  process.env.NEXT_PUBLIC_SYNC_APP_URL ??
  "http://localhost:4300/api/v1/pos/sync-app";

const BUFFER_LIMIT = 20;      // Flush immediately once 20 pending items accumulate
const DEBOUNCE_MS = 15_000;   // Or flush 15s after the last change if 1..19 items pending
const CHECK_INTERVAL_MS = 15_000;

export function SyncAgent() {
  const syncingRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;

    async function getPendingEvents() {
      return localDb.syncQueue.where("status").equals("PENDING").toArray();
    }

    async function flushPending(reason: string) {
      if (!active || syncingRef.current || !navigator.onLine) return;

      const pending = await getPendingEvents();
      // Delta-only: zero requests when nothing new is waiting
      if (pending.length === 0) return;

      syncingRef.current = true;
      try {
        // Group only changed/new LocalDB data by entity + include cursor info
        const payload = {
          reason,
          syncedAt: new Date().toISOString(),
          pendingCount: pending.length,
          events: pending.map((e) => ({
            eventId: e.eventId,
            entity: e.entity,
            action: e.action,
            createdAt: e.createdAt,
            data: e.payload,
          })),
        };

        const res = await fetch(SYNC_APP_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const body = await res.json().catch(() => ({}));
        const acceptedIds: string[] =
          body?.data?.acceptedEventIds ?? pending.map((p) => p.eventId);

        const now = new Date().toISOString();
        await localDb.transaction(
          "rw",
          localDb.syncQueue,
          localDb.orders,
          async () => {
            for (const id of acceptedIds) {
              const ev = await localDb.syncQueue.get(id);
              if (ev) {
                await localDb.syncQueue.put({
                  ...ev,
                  status: "SYNCED",
                  updatedAt: now,
                });
                const orderId = (ev.payload as { id?: string } | undefined)?.id;
                if (ev.entity === "ORDER" && orderId) {
                  const order = await localDb.orders.get(orderId);
                  if (order) {
                    await localDb.orders.put({
                      ...order,
                      syncStatus: "SYNCED",
                    });
                  }
                }
              }
            }
          }
        );
      } catch (err) {
        // Keep events PENDING so they retry on the next online/debounce cycle
        console.warn("[SyncAgent] sync-app retry queued:", err);
      } finally {
        syncingRef.current = false;
      }
    }

    async function evaluateQueue() {
      if (!active || !navigator.onLine) return;
      const pendingCount = await localDb.syncQueue
        .where("status")
        .equals("PENDING")
        .count();

      if (pendingCount === 0) return;

      // Strategy 3: Buffer full -> flush immediately
      if (pendingCount >= BUFFER_LIMIT) {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        void flushPending("buffer_full");
        return;
      }

      // Strategy 2 + Debounce: wait 15s for more writes before sending delta
      if (!debounceTimerRef.current) {
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          void flushPending("debounce_delta");
        }, DEBOUNCE_MS);
      }
    }

    const onOnline = () => void flushPending("reconnected");
    window.addEventListener("online", onOnline);

    // Lightweight local-only IndexedDB check (no network call unless pending > 0)
    const timer = window.setInterval(() => {
      void evaluateQueue();
    }, CHECK_INTERVAL_MS);

    void evaluateQueue();

    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
      window.clearInterval(timer);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  return null;
}