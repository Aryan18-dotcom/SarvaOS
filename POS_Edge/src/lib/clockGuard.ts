const LAST_SEEN_KEY = "sarvaos.clock.lastSeenAt";
const SKEW_TOLERANCE_MS = 2 * 60 * 1000; // allow 2 min for normal NTP adjustments

export function checkClockTamper(now = Date.now()): {
  tampered: boolean;
  lastSeenAt: number;
} {
  if (typeof window === "undefined") {
    return { tampered: false, lastSeenAt: now };
  }

  const raw = window.localStorage.getItem(LAST_SEEN_KEY);
  const lastSeenAt = raw ? Number(raw) : now;

  if (Number.isFinite(lastSeenAt) && now + SKEW_TOLERANCE_MS < lastSeenAt) {
    return { tampered: true, lastSeenAt };
  }

  if (!Number.isFinite(lastSeenAt) || now > lastSeenAt) {
    window.localStorage.setItem(LAST_SEEN_KEY, String(now));
  }

  return { tampered: false, lastSeenAt: Math.max(now, lastSeenAt) };
}

export function resetClockGuard(now = Date.now()) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LAST_SEEN_KEY, String(now));
}