"use client";

import { useCallback, useEffect, useState } from "react";
import FeatureShell from "../components/FeatureShell";
import {
  buildSession,
  cloudLogin,
  cloudRefresh,
  restoreOfflineSession,
} from "../lib/session";
import type { AppSession, OfflineLeaseClaims } from "../lib/types";
import { checkCloudHealth, pullBranchMenu } from "../lib/sync";
import { checkClockTamper, resetClockGuard } from "../lib/clockGuard";

const HEALTH_CHECK_INTERVAL_MS = 15 * 1000;
const TOKEN_ROTATE_INTERVAL_MS = 5 * 60 * 1000;
const TOKEN_ROTATE_JITTER_MS = 20 * 1000; // spreads 50+ restaurants smoothly

type LowStockAlertItem = {
  id: string;
  kind: "RAW" | "PREP";
  name: string;
  quantity: number;
  unit: string;
  lowStockThreshold: number;
};

const SAMPLE_LOW_STOCK_TRIAL: LowStockAlertItem[] = [
  {
    id: "trial-raw-paneer",
    kind: "RAW",
    name: "Paneer",
    quantity: 1.2,
    unit: "kg",
    lowStockThreshold: 5,
  },
  {
    id: "trial-prep-sauce",
    kind: "PREP",
    name: "Pizza Sauce Batch",
    quantity: 80,
    unit: "ml",
    lowStockThreshold: 100,
  },
];

function decodeClaims(payload: string): OfflineLeaseClaims | null {
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    return JSON.parse(atob(padded)) as OfflineLeaseClaims;
  } catch {
    return null;
  }
}

async function triggerSystemLowStockNotification(items: LowStockAlertItem[]) {
  if (!items.length || typeof window === "undefined") return;

  const title =
    items.length === 1
      ? `Low Stock Alert: ${items[0].name}`
      : `Low Stock Alert (${items.length} items)`;

  const body = items
    .slice(0, 4)
    .map(
      (a) =>
        `${a.name}: ${a.quantity} ${a.unit} left (limit: ${a.lowStockThreshold} ${a.unit})`
    )
    .join("\n");

  const desktop = window.sarvaDesktop as
    | { showNotification?: (p: { title: string; body: string }) => Promise<boolean> }
    | undefined;

  if (desktop?.showNotification) {
    try {
      await desktop.showNotification({ title, body });
      return;
    } catch {
      // Fallback to Web Notification API
    }
  }

  if ("Notification" in window) {
    if (Notification.permission === "default") {
      await Notification.requestPermission().catch(() => {});
    }
    if (Notification.permission === "granted") {
      new Notification(title, { body, silent: false });
    }
  }
}

export default function Home() {
  const [session, setSession] = useState<AppSession | null>(null);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [booting, setBooting] = useState(true);
  const [isCloudOnline, setIsCloudOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [expiryBanner, setExpiryBanner] = useState<string | null>(null);
  const [sessionExpiredWarning, setSessionExpiredWarning] = useState<{
    reason: string;
    seconds: number;
  } | null>(null);
  const [lowStockAlerts, setLowStockAlerts] = useState<LowStockAlertItem[]>([]);

  const dismissAlert = useCallback((key: string) => {
    setLowStockAlerts((prev) => prev.filter((a) => `${a.kind}:${a.id}` !== key));
  }, []);

  const triggerTrialLowStockAlert = useCallback(() => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("sarva:low-stock-alert", {
        detail: { items: SAMPLE_LOW_STOCK_TRIAL },
      })
    );
  }, []);

  useEffect(() => {
    if (!session) return;
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        void Notification.requestPermission().catch(() => {});
      }
    }

    const onLowStock = (event: Event) => {
      const detail = (event as CustomEvent<{ items?: LowStockAlertItem[] }>).detail;
      const incoming = Array.isArray(detail?.items) ? detail.items : [];
      if (!incoming.length) return;

      setLowStockAlerts((prev) => {
        const map = new Map<string, LowStockAlertItem>();
        for (const item of prev) map.set(`${item.kind}:${item.id}`, item);
        for (const item of incoming) map.set(`${item.kind}:${item.id}`, item);
        return Array.from(map.values());
      });

      void triggerSystemLowStockNotification(incoming);
    };

    window.addEventListener("sarva:low-stock-alert", onLowStock);
    return () => window.removeEventListener("sarva:low-stock-alert", onLowStock);
  }, [session]);

  useEffect(() => {
    if (!sessionExpiredWarning) return;
    if (sessionExpiredWarning.seconds <= 0) {
      window.location.reload();
      return;
    }

    const timer = window.setTimeout(() => {
      setSessionExpiredWarning((current) =>
        current ? { ...current, seconds: current.seconds - 1 } : null
      );
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [sessionExpiredWarning]);

  async function expireSession(reason: string) {
    if (window.sarvaDesktop) {
      await window.sarvaDesktop.clearRefreshToken().catch(() => {});
    }
    localStorage.removeItem("sarvaos.offline-session.v1");
    setExpiryBanner(null);
    setSessionExpiredWarning((current) => current ?? { reason, seconds: 5 });
  }

  const sessionExpiredOverlay = sessionExpiredWarning ? (
    <div className="session-expired-backdrop" role="alertdialog" aria-modal="true">
      <div className="session-expired-card">
        <div className="session-expired-icon">!</div>
        <div>
          <div className="session-expired-eyebrow">SESSION EXPIRED</div>
          <h2>Your POS session has ended</h2>
        </div>
        <p>{sessionExpiredWarning.reason}</p>
        <p className="session-expired-reload">
          Redirecting to login in <strong>{sessionExpiredWarning.seconds}s</strong>
        </p>
      </div>
    </div>
  ) : null;

  const lowStockToast =
    session && lowStockAlerts.length > 0 ? (
      <div
        role="alert"
        aria-live="assertive"
        style={{
          position: "fixed",
          right: 20,
          bottom: 20,
          zIndex: 1200,
          width: "min(390px, calc(100vw - 32px))",
          background: "#fff5f3",
          border: "1px solid #f0b4a8",
          borderRadius: 14,
          padding: 16,
          boxShadow: "0 18px 42px rgba(16, 36, 29, 0.22)",
          display: "grid",
          gap: 10,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span className="eyebrow" style={{ color: "#b42318" }}>
            LOW INVENTORY ALERT
          </span>
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: "4px 9px", fontSize: 11 }}
            onClick={() => setLowStockAlerts([])}
          >
            Clear all
          </button>
        </div>

        <div style={{ display: "grid", gap: 6, maxHeight: 220, overflowY: "auto" }}>
          {lowStockAlerts.map((item) => {
            const key = `${item.kind}:${item.id}`;
            return (
              <div
                key={key}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  padding: "8px 10px",
                  borderRadius: 9,
                  background: "#ffffff",
                  border: "1px solid #f3d4cc",
                  fontSize: 12,
                }}
              >
                <div>
                  <strong style={{ color: "#14221d" }}>{item.name}</strong>{" "}
                  <span style={{ color: "#617069" }}>({item.kind})</span>
                  <div style={{ color: "#b42318", fontWeight: 600, marginTop: 2 }}>
                    {item.quantity} {item.unit} left · limit {item.lowStockThreshold} {item.unit}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => dismissAlert(key)}
                >
                  Dismiss
                </button>
              </div>
            );
          })}
        </div>
      </div>
    ) : null;

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!window.sarvaDesktop) return;
        const refreshToken = await window.sarvaDesktop.getRefreshToken();
        if (!refreshToken) return;
        const deviceId = await window.sarvaDesktop.getDeviceId();
        const refreshed = await cloudRefresh(refreshToken, deviceId);
        const built = await buildSession(refreshed, deviceId);
        await window.sarvaDesktop.setRefreshToken(refreshed.refreshToken);
        resetClockGuard();
        if (active) {
          setSession(built);
          setIsCloudOnline(true);
        }
      } catch {
        try {
          if (window.sarvaDesktop) {
            const deviceId = await window.sarvaDesktop.getDeviceId();
            const offline = await restoreOfflineSession(deviceId);
            if (active) {
              setSession(offline);
              setIsCloudOnline(false);
            }
          } else if (active) {
            setError(
              "Browser mode cannot restore an offline desktop session. Open SarvaOS using Electron."
            );
          }
        } catch (offlineError) {
          if (active) {
            const message =
              offlineError instanceof Error
                ? offlineError.message
                : "Offline session unavailable.";
            if (/expired/i.test(message)) {
              void expireSession(message);
            } else {
              setError(message);
            }
          }
        }
      } finally {
        if (active) setBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  async function syncFeaturesNow(): Promise<{ ok: boolean; message: string }> {
    if (!window.sarvaDesktop) {
      return { ok: false, message: "Sync requires the Electron desktop app." };
    }
    if (!navigator.onLine) {
      setIsCloudOnline(false);
      return {
        ok: false,
        message: "No internet connection. Connect to Wi-Fi and try again.",
      };
    }
    try {
      const refreshToken = await window.sarvaDesktop.getRefreshToken();
      if (!refreshToken) {
        return { ok: false, message: "No active cloud session found." };
      }
      const deviceId = await window.sarvaDesktop.getDeviceId();
      const refreshed = await cloudRefresh(refreshToken, deviceId);
      const updated = await buildSession(refreshed, deviceId);
      await window.sarvaDesktop.setRefreshToken(refreshed.refreshToken);
      resetClockGuard();
      setSession(updated);
      setIsCloudOnline(true);

      let syncNote = "";
      try {
        await pullBranchMenu({
          accessToken: updated.accessToken,
          branchId: updated.branch.id,
          entitlementsVersion: (updated.subscription as any)?.entitlementsVersion ?? 0,
        });
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : "";
        if (!msg.toLowerCase().includes("not configured")) {
          syncNote = ` (Menu pull pending: ${msg})`;
        }
      }

      return {
        ok: true,
        message: `Synced! Active features: ${updated.subscription.effectiveFeatures.join(", ") || "None"}${syncNote}`,
      };
    } catch (err) {
      setIsCloudOnline(false);
      return {
        ok: false,
        message: err instanceof Error ? err.message : "Failed to sync plan.",
      };
    }
  }

  // LOOP 1 (Every 15 seconds): Lightweight GET /health heartbeat for Cloud status badge
  useEffect(() => {
    if (!session || !window.sarvaDesktop) return;

    let cancelled = false;
    let running = false;

    const runHealthCheck = async () => {
      if (cancelled || running) return;
      if (!navigator.onLine) {
        setIsCloudOnline(false);
        return;
      }
      running = true;
      try {
        const ok = await checkCloudHealth();
        if (cancelled) return;
        setIsCloudOnline(ok);
        if (ok) {
          resetClockGuard();
          setSession((prev) =>
            prev && prev.offlineMode ? { ...prev, offlineMode: false } : prev
          );
        }
      } catch {
        if (!cancelled) setIsCloudOnline(false);
      } finally {
        running = false;
      }
    };

    const onOffline = () => setIsCloudOnline(false);

    void runHealthCheck();
    const timer = window.setInterval(runHealthCheck, HEALTH_CHECK_INTERVAL_MS);
    window.addEventListener("online", runHealthCheck);
    window.addEventListener("offline", onOffline);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("online", runHealthCheck);
      window.removeEventListener("offline", onOffline);
    };
  }, [session?.branch.id]);

  // LOOP 2 (Every 5 minutes + random jitter anchored to claims.issuedAt)
  useEffect(() => {
    if (!session || !window.sarvaDesktop) return;

    let cancelled = false;
    let timeoutId: number | null = null;
    let hardStopTimeoutId: number | null = null;

    const scheduleTokenRotation = () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      if (hardStopTimeoutId !== null) window.clearTimeout(hardStopTimeoutId);

      const claims = decodeClaims(session.offlineLease.payload);
      const now = Date.now();
      const { tampered } = checkClockTamper(now);

      const sessionEnd = claims?.sessionExpiresAt
        ? new Date(claims.sessionExpiresAt).getTime()
        : Infinity;
      const graceEnd = claims?.graceExpiresAt
        ? new Date(claims.graceExpiresAt).getTime()
        : Infinity;

      const hardLimit = isCloudOnline ? sessionEnd : Math.min(sessionEnd, graceEnd);
      const remaining = hardLimit - now;

      if (tampered && !isCloudOnline) {
        setExpiryBanner(
          "System clock changed while offline. Please reconnect to the internet to verify your session."
        );
      } else if (remaining > 0 && remaining <= 24 * 60 * 60 * 1000) {
        const hrs = Math.max(1, Math.ceil(remaining / (60 * 60 * 1000)));
        setExpiryBanner(
          isCloudOnline
            ? `Your 14-day login session ends in ~${hrs}h. Plan a quick re-login between shifts.`
            : `Offline access ends in ~${hrs}h. Reconnect to the internet to avoid interruption.`
        );
      } else {
        setExpiryBanner(null);
      }

      if (now >= sessionEnd) {
        void expireSession("Your login session has expired.");
        return;
      }

      if (!isCloudOnline && now >= graceEnd) {
        void expireSession("Your offline lease and grace period have expired.");
        return;
      }

      const expirationDelay = Math.max(1, hardLimit - now);
      hardStopTimeoutId = window.setTimeout(() => {
        if (cancelled) return;
        void expireSession(
          isCloudOnline
            ? "Your login session has expired."
            : "Your offline lease and grace period have expired."
        );
      }, expirationDelay);

      const issuedMs = claims?.issuedAt ? new Date(claims.issuedAt).getTime() : now;
      const jitter = Math.floor(Math.random() * TOKEN_ROTATE_JITTER_MS);
      const delay = Math.max(1000, issuedMs + TOKEN_ROTATE_INTERVAL_MS - now + jitter);

      timeoutId = window.setTimeout(async () => {
        if (cancelled || !navigator.onLine) return;
        await syncFeaturesNow();
      }, delay);
    };

    scheduleTokenRotation();
    window.addEventListener("online", scheduleTokenRotation);

    return () => {
      cancelled = true;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      if (hardStopTimeoutId !== null) window.clearTimeout(hardStopTimeoutId);
      window.removeEventListener("online", scheduleTokenRotation);
    };
  }, [session?.branch.id, session?.offlineLease.payload, isCloudOnline]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const deviceId = window.sarvaDesktop
        ? await window.sarvaDesktop.getDeviceId()
        : `browser-${crypto.randomUUID()}`;
      const payload = await cloudLogin(loginId, password, deviceId);
      const built = await buildSession(payload, deviceId);
      if (window.sarvaDesktop) {
        await window.sarvaDesktop.setRefreshToken(payload.refreshToken);
      }
      resetClockGuard();
      setSession(built);
      setIsCloudOnline(true);
      setPassword("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to sign in");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    if (window.sarvaDesktop) await window.sarvaDesktop.clearRefreshToken();
    localStorage.removeItem("sarvaos.offline-session.v1");
    setExpiryBanner(null);
    setLowStockAlerts([]);
    setSession(null);
  }

  if (booting) {
    return (
      <>
        <main className="loading-screen">
          <div className="brand-symbol">S</div>
          <p>Preparing your workspace…</p>
        </main>
        {sessionExpiredOverlay}
      </>
    );
  }

  if (session) {
    return (
      <>
        {sessionExpiredOverlay}
        {expiryBanner && (
          <div
            style={{
              padding: "10px 16px",
              backgroundColor: "#fffaeb",
              borderBottom: "1px solid #fedf89",
              color: "#b54708",
              fontSize: "13px",
              fontWeight: 500,
              textAlign: "center",
            }}
          >
            {expiryBanner}
          </div>
        )}
        <FeatureShell
          session={session}
          isOnline={isCloudOnline}
          onLogout={logout}
          onSyncFeatures={syncFeaturesNow}
        />
        <button
          type="button"
          className="btn-secondary"
          onClick={triggerTrialLowStockAlert}
          style={{
            position: "fixed",
            left: 20,
            bottom: 20,
            zIndex: 1150,
            fontSize: 11,
            fontWeight: 700,
            padding: "7px 12px",
            boxShadow: "0 6px 18px rgba(16, 36, 29, 0.14)",
          }}
        >
          Test Alert
        </button>
        {lowStockToast}
      </>
    );
  }

  return (
    <>
      {sessionExpiredOverlay}
      <main className="login-layout">
        <section className="login-story">
          <div className="brand">
            <span className="brand-symbol">S</span>
            <span>
              SarvaOS<small>RESTAURANT OPERATING SYSTEM</small>
            </span>
          </div>
          <div className="story-content">
            <span className="eyebrow">THE OPERATING SYSTEM FOR HOSPITALITY</span>
            <h1>
              Run your floor.
              <br />
              <em>Own your flow.</em>
            </h1>
            <p>
              One calm workspace for service, inventory and the everyday rhythm of
              your restaurant.
            </p>
          </div>
          <div className="story-footer">
            <span>LOCAL-FIRST OPERATIONS</span>
            <span>BUILT FOR THE REAL WORLD</span>
          </div>
        </section>
        <section className="login-panel">
          <div className="login-box">
            <span className="eyebrow">WELCOME BACK</span>
            <h2>Sign in to SarvaOS</h2>
            <p className="subtext">
              Use your cloud owner credentials to unlock this branch workspace.
            </p>
            <form onSubmit={submit}>
              <label>
                Login ID
                <input
                  autoComplete="username"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  placeholder="Enter your login ID"
                  required
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                />
              </label>
              {error && <div className="form-error">{error}</div>}
              <button className="primary-button" disabled={busy}>
                {busy ? "Signing in…" : "Sign in securely"}
                <span>↗</span>
              </button>
            </form>
            <div className="login-note">
              <span className="lock-mark">◈</span>
              <span>
                Internet is required to sign in. Once a valid offline lease is
                issued, daily POS operations continue locally.
              </span>
            </div>
          </div>
          <div className="panel-foot">
            SARVAOS EDGE <span>PHASE 02 · DESKTOP WORKSPACE</span>
          </div>
        </section>
      </main>
    </>
  );
}