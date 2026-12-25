import type { AppSession } from "./types";

const CLOUD = process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4300/api/v1/pos";

export async function cloudGet(path: string, accessToken: string) {
  const response = await fetch(`${CLOUD}${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store"
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message ?? `Request failed (${response.status})`);
  return body.data;
}

export function hasFeature(session: AppSession, key: string) {
  return session.subscription.effectiveFeatures.includes(key);
}
