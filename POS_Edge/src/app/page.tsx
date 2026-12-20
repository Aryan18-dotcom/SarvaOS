"use client";

import { useEffect, useState } from "react";
import FeatureShell from "../components/FeatureShell";
import {
  buildSession,
  cloudLogin,
  cloudRefresh,
  restoreOfflineSession,
} from "../lib/session";
import type { AppSession, OfflineLeaseClaims } from "../lib/types";
import { syncLocalData } from "../lib/sync";
import { checkClockTamper, resetClockGuard } from "../lib/clockGuard";

const DATA_SYNC_INTERVAL_MS = 5 * 1000;
const TOKEN_ROTATE_INTERVAL_MS = 5 * 60 * 1000;

function decodeClaims(payload: string): OfflineLeaseClaims | null {
  try {
    const normalized = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    return JSON.parse(atob(padded)) as OfflineLeaseClaims;
  } catch {
    return null;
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
            setError(
              offlineError instanceof Error
                ? offlineError.message
                : "Offline session unavailable. Connect to the internet to sign in."
            );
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
        await syncLocalData(updated.accessToken, deviceId, updated.branch.id);
      } catch (syncErr) {
        const msg = syncErr instanceof Error ? syncErr.message : "";
        if (!msg.toLowerCase().includes("not configured")) {
          syncNote = ` (Data sync pending: ${msg})`;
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

  // LOOP 1 (Every 5 seconds): Sync local Dexie data <-> Cloud_Server & track connectivity
  useEffect(() => {
    if (!session || !window.sarvaDesktop) return;

    let cancelled = false;
    let running = false;

    const runDataSync = async () => {
      if (cancelled || running) return;
      if (!navigator.onLine) {
        setIsCloudOnline(false);
        return;
      }
      running = true;
      try {
        const deviceId = await window.sarvaDesktop!.getDeviceId();
        await syncLocalData(session.accessToken, deviceId, session.branch.id);
        resetClockGuard();
        if (!cancelled) setIsCloudOnline(true);
      } catch {
        if (!cancelled) setIsCloudOnline(false);
      } finally {
        running = false;
      }
    };

    const onOffline = () => setIsCloudOnline(false);

    runDataSync();
    const timer = window.setInterval(runDataSync, DATA_SYNC_INTERVAL_MS);
    window.addEventListener("online", runDataSync);
    window.addEventListener("offline", onOffline);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("online", runDataSync);
      window.removeEventListener("offline", onOffline);
    };
  }, [session?.branch.id, session?.accessToken]);

  // LOOP 2 (Every 5 minutes anchored to claims.issuedAt): Rotate tokens & renew 7d lease
  useEffect(() => {
    if (!session || !window.sarvaDesktop) return;

    let cancelled = false;
    let timeoutId: number | null = null;

    const scheduleTokenRotation = () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);

      const claims = decodeClaims(session.offlineLease.payload);
      const now = Date.now();
      const { tampered } = checkClockTamper(now);

      const sessionEnd = claims?.sessionExpiresAt
        ? new Date(claims.sessionExpiresAt).getTime()
        : Infinity;
      const graceEnd = claims?.graceExpiresAt
        ? new Date(claims.graceExpiresAt).getTime()
        : Infinity;

      // Soft warning banner inside final 24h or on clock rollback
      const hardLimit = isCloudOnline
        ? sessionEnd
        : Math.min(sessionEnd, graceEnd);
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

      // Hard stop: 14-day root session expired -> force logout
      if (now >= sessionEnd) {
        void logout();
        return;
      }

      // Hard stop while offline: 7-day lease + grace expired -> force logout
      if (!isCloudOnline && now >= graceEnd) {
        void logout();
        return;
      }

      const issuedMs = claims?.issuedAt
        ? new Date(claims.issuedAt).getTime()
        : now;
      const delay = Math.max(1000, issuedMs + TOKEN_ROTATE_INTERVAL_MS - now);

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
    setSession(null);
  }

  if (booting) {
    return (
      <main className="loading-screen">
        <div className="brand-symbol">S</div>
        <p>Preparing your workspace…</p>
      </main>
    );
  }

  if (session) {
    return (
      <>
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
      </>
    );
  }

  return (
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
  );
}