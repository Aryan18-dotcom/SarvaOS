"use client";

import { useEffect, useRef, useState } from "react";
import { flushSyncQueueNow, getPendingSyncCount } from "../lib/sync";
import type { AppSession } from "../lib/types";

type Props = {
  session: AppSession;
  onOnlineChange?: (online: boolean) => void;
  onNeedsLeaseRefresh?: () => Promise<void> | void;
};

const BUFFER_LIMIT = 20;
const DEBOUNCE_MS = 15_000;
const CHECK_INTERVAL_MS = 15_000;

export function SyncAgent({
  session,
  onOnlineChange,
  onNeedsLeaseRefresh,
}: Props) {
  const [deviceId, setDeviceId] = useState("");
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    window.sarvaDesktop?.getDeviceId?.().then(setDeviceId).catch(() => {});
  }, []);

  useEffect(() => {
    if (!session.accessToken) return;
    let active = true;

    async function flush() {
      if (!active || !navigator.onLine) {
        onOnlineChange?.(false);
        return;
      }
      const res = await flushSyncQueueNow({
        accessToken: session.accessToken,
        deviceId,
        branchId: session.branch.id,
        entitlementsVersion: (session.subscription as any)?.entitlementsVersion ?? 0,
        onNeedsLeaseRefresh,
      });
      if (!active) return;
      if (res.error) onOnlineChange?.(false);
      else if (!res.idle) onOnlineChange?.(true);
    }

    async function evaluateQueue() {
      if (!active || !navigator.onLine) return;
      const pendingCount = await getPendingSyncCount();
      if (pendingCount === 0) return;

      if (pendingCount >= BUFFER_LIMIT) {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        void flush();
        return;
      }

      if (!debounceTimerRef.current) {
        debounceTimerRef.current = setTimeout(() => {
          debounceTimerRef.current = null;
          void flush();
        }, DEBOUNCE_MS);
      }
    }

    const onOnline = () => void flush();
    const onOffline = () => onOnlineChange?.(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    const timer = window.setInterval(() => void evaluateQueue(), CHECK_INTERVAL_MS);
    void evaluateQueue();

    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(timer);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [
    session.accessToken,
    session.branch.id,
    session.subscription,
    deviceId,
    onOnlineChange,
    onNeedsLeaseRefresh,
  ]);

  return null;
}