import type { AppSession, SessionPayload } from "./types";
import { getLeaseState, verifyOfflineLease } from "./lease";

const CLOUD = process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos";
const PUBLIC_KEY = process.env.NEXT_PUBLIC_OFFLINE_LEASE_PUBLIC_KEY ?? "";
const CACHE_KEY = "sarvaos.offline-session.v1";

type CachedSession = Omit<SessionPayload, "accessToken" | "refreshToken" | "refreshExpiresAt">;

export async function cloudLogin(loginId: string, password: string, deviceId: string): Promise<SessionPayload> {
  const response = await fetch(`${CLOUD}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ loginId, password, deviceId })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.success) throw new Error(body.message ?? `Login failed (${response.status})`);
  return body.data as SessionPayload;
}

export async function cloudRefresh(refreshToken: string, deviceId: string): Promise<SessionPayload> {
  const response = await fetch(`${CLOUD}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken, deviceId })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.success) throw new Error(body.message ?? `Refresh failed (${response.status})`);
  return body.data as SessionPayload;
}

function cacheSession(payload: SessionPayload) {
  if (typeof window === "undefined") return;
  const cached: CachedSession = {
    offlineLease: payload.offlineLease,
    user: payload.user,
    restaurant: payload.restaurant,
    branch: payload.branch,
    subscription: payload.subscription
  };
  localStorage.setItem(CACHE_KEY, JSON.stringify(cached));
}

async function makeSession(
  cached: CachedSession,
  deviceId: string,
  accessToken: string,
  offlineMode: boolean
): Promise<AppSession> {
  if (!PUBLIC_KEY) {
    throw new Error(
      "NEXT_PUBLIC_OFFLINE_LEASE_PUBLIC_KEY is not configured for this build."
    );
  }
  const claims = await verifyOfflineLease(cached.offlineLease, deviceId, PUBLIC_KEY);
  const leaseState = getLeaseState(claims);
  if (Date.now() > new Date(claims.sessionExpiresAt).getTime()) {
    throw new Error("The 14-day cloud session has expired. Connect to the internet and sign in again.");
  }
  if (leaseState === "EXPIRED") throw new Error("Offline lease and grace period have expired. Connect to the internet to sign in again.");
  return {
    accessToken,
    refreshExpiresAt: "",
    offlineLease: cached.offlineLease,
    user: cached.user,
    restaurant: cached.restaurant,
    branch: cached.branch,
    subscription: { ...cached.subscription, effectiveFeatures: claims.effectiveFeatures },
    offlineMode,
    leaseState
  };
}

export async function buildSession(payload: SessionPayload, deviceId: string): Promise<AppSession> {
  const cached: CachedSession = {
    offlineLease: payload.offlineLease,
    user: payload.user,
    restaurant: payload.restaurant,
    branch: payload.branch,
    subscription: payload.subscription
  };
  cacheSession(payload);
  return makeSession(cached, deviceId, payload.accessToken, false);
}

export async function restoreOfflineSession(deviceId: string): Promise<AppSession> {
  if (typeof window === "undefined") throw new Error("Offline session unavailable");
  const raw = localStorage.getItem(CACHE_KEY);
  if (!raw) throw new Error("No saved offline lease. Connect to the internet to sign in.");
  const cached = JSON.parse(raw) as CachedSession;
  return makeSession(cached, deviceId, "", true);
}
