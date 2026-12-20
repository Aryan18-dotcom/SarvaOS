"use client";

import { useEffect, useMemo, useState } from "react";
import type { AppSession, OfflineLeaseClaims } from "../lib/types";
import { checkClockTamper } from "../lib/clockGuard";

const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000;

type CountdownTone = "green" | "yellow" | "red";

function decodeClaims(payload: string): OfflineLeaseClaims | null {
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    return JSON.parse(atob(padded)) as OfflineLeaseClaims;
  } catch {
    return null;
  }
}

function formatDuration(diffMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(diffMs / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m left`;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s left`;
}

function getOnlineSyncState(claims: OfflineLeaseClaims | null, now: number) {
  const sessionEndMs = claims?.sessionExpiresAt
    ? new Date(claims.sessionExpiresAt).getTime()
    : NaN;

  if (!Number.isNaN(sessionEndMs)) {
    const sessionRemaining = sessionEndMs - now;
    if (sessionRemaining <= 0) {
      return {
        tone: "red" as CountdownTone,
        short: "Session expired",
        label: "Login session expired — sign in again",
        title: `14-day master session expired on ${new Date(sessionEndMs).toLocaleString("en-IN")}. Please sign in again.`,
      };
    }
    if (sessionRemaining <= 24 * 60 * 60 * 1000) {
      const left = formatDuration(sessionRemaining);
      return {
        tone: "yellow" as CountdownTone,
        short: `Re-login: ${left}`,
        label: `Session ends in ${left}`,
        title: `Your 14-day login session expires on ${new Date(sessionEndMs).toLocaleString("en-IN")}.`,
      };
    }
  }

  const issuedMs = claims?.issuedAt ? new Date(claims.issuedAt).getTime() : NaN;
  const leaseExpiryText = claims?.leaseExpiresAt
    ? new Date(claims.leaseExpiresAt).toLocaleString("en-IN")
    : "unknown";
  const sessionExpiryText = !Number.isNaN(sessionEndMs)
    ? new Date(sessionEndMs).toLocaleString("en-IN")
    : "unknown";

  if (Number.isNaN(issuedMs)) {
    return {
      tone: "green" as CountdownTone,
      short: "Online · Auto-sync",
      label: "Online · Auto-sync active (every 5m)",
      title: `Connected to cloud.\nOffline lease expires: ${leaseExpiryText}\nLogin session expires: ${sessionExpiryText}`,
    };
  }

  const diffMs = issuedMs + AUTO_SYNC_INTERVAL_MS - now;
  if (diffMs <= 0) {
    return {
      tone: "green" as CountdownTone,
      short: "Rotating token…",
      label: "Online · Rotating session…",
      title: `Refreshing access & refresh tokens now.\nOffline lease expires: ${leaseExpiryText}\nLogin session expires: ${sessionExpiryText}`,
    };
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const timeText = `${minutes}m ${String(seconds).padStart(2, "0")}s`;

  return {
    tone: "green" as CountdownTone,
    short: `Next sync: ${timeText}`,
    label: `Auto-sync`,
    title: `Online mode: token rotation & 7-day lease renewal runs every 5 minutes.\nOffline lease expires: ${leaseExpiryText}\nFull login session expires: ${sessionExpiryText}`,
  };
}

function getOfflineLeaseState(claims: OfflineLeaseClaims | null, now: number) {
  if (!claims) {
    return {
      tone: "red" as CountdownTone,
      short: "Offline · Unknown",
      label: "Offline lease unknown — reconnect",
      title: "Unable to read offline lease. Connect to the internet to sign in.",
    };
  }

  const { tampered } = checkClockTamper(now);
  if (tampered) {
    return {
      tone: "red" as CountdownTone,
      short: "Clock mismatch",
      label: "System clock changed — reconnect to verify",
      title:
        "Windows system clock appears to be set backwards. Reconnect to the internet to re-verify your lease.",
    };
  }

  const leaseEnd = new Date(claims.leaseExpiresAt).getTime();
  const graceEnd = new Date(claims.graceExpiresAt).getTime();
  const sessionEnd = claims.sessionExpiresAt
    ? new Date(claims.sessionExpiresAt).getTime()
    : Infinity;

  if (now >= sessionEnd) {
    return {
      tone: "red" as CountdownTone,
      short: "Session expired",
      label: "Login session expired — reconnect & sign in",
      title: `14-day master session expired on ${new Date(sessionEnd).toLocaleString("en-IN")}. Reconnect and sign in again.`,
    };
  }

  const effectiveLeaseEnd = Math.min(leaseEnd, sessionEnd);
  const effectiveGraceEnd = Math.min(graceEnd, sessionEnd);
  const target = now <= effectiveLeaseEnd ? effectiveLeaseEnd : effectiveGraceEnd;
  const diffMs = target - now;

  if (diffMs <= 0) {
    return {
      tone: "red" as CountdownTone,
      short: "Lease expired",
      label: "Offline lease expired — reconnect",
      title: `Offline access ended on ${new Date(effectiveGraceEnd).toLocaleString("en-IN")}. Reconnect to sign in again.`,
    };
  }

  const isGrace = now > effectiveLeaseEnd;
  const timeText = formatDuration(diffMs);

  let tone: CountdownTone = "green";
  if (isGrace || diffMs <= 24 * 60 * 60 * 1000) tone = "red";
  else if (diffMs <= 2 * 24 * 60 * 60 * 1000) tone = "yellow";

  return {
    tone,
    short: isGrace ? `Grace: ${timeText}` : `Offline: ${timeText}`,
    label: isGrace
      ? `Grace period: ${timeText} — reconnect soon`
      : `Offline lease: ${timeText}`,
    title: isGrace
      ? `Grace period ends on ${new Date(effectiveGraceEnd).toLocaleString("en-IN")}.`
      : `No internet detected. You can keep using POS offline until ${new Date(effectiveLeaseEnd).toLocaleString("en-IN")}.`,
  };
}

export function LeaseCountdown({
  session,
  isOnline,
  compact = false,
}: {
  session: AppSession;
  isOnline: boolean;
  compact?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());

  const claims = useMemo(
    () => decodeClaims(session.offlineLease.payload),
    [session.offlineLease.payload]
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const showOnlineTimer = isOnline && !session.offlineMode;
  const { tone, label, short, title } = showOnlineTimer
    ? getOnlineSyncState(claims, now)
    : getOfflineLeaseState(claims, now);

  const colors: Record<
    CountdownTone,
    { bg: string; text: string; dot: string; border: string }
  > = {
    green: { bg: "#ecfdf3", text: "#027a48", dot: "#12b76a", border: "#abefc6" },
    yellow: { bg: "#fffaeb", text: "#b54708", dot: "#f79009", border: "#fedf89" },
    red: { bg: "#fef3f2", text: "#b42318", dot: "#f04438", border: "#fecdca" },
  };

  const c = colors[tone];

  return (
    <span
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "8px",
        padding: compact ? "4px 10px" : "6px 12px",
        borderRadius: "999px",
        fontSize: compact ? "12px" : "13px",
        fontWeight: 600,
        backgroundColor: c.bg,
        color: c.text,
        border: `1px solid ${c.border}`,
        whiteSpace: "nowrap",
      }}
    >
      <span
        style={{
          width: "8px",
          height: "8px",
          borderRadius: "50%",
          backgroundColor: c.dot,
        }}
      />
      {compact ? short : label}
    </span>
  );
}