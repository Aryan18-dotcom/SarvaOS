import type { OfflineLeaseClaims } from "./types";

function decodeBase64Url(input: string): Uint8Array {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const base64 = pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\\n|\s/g, "");
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  return bytes.buffer;
}

export async function verifyOfflineLease(
  lease: { payload: string; signature: string; algorithm: "Ed25519" },
  expectedDeviceId: string,
  publicKeyPem: string
): Promise<OfflineLeaseClaims> {
  if (lease.algorithm !== "Ed25519") {
    throw new Error("Unsupported offline lease algorithm");
  }

  let valid = false;

  if (typeof window !== "undefined" && window.sarvaDesktop?.verifyLease) {
    valid = await window.sarvaDesktop.verifyLease({
      payload: lease.payload,
      signature: lease.signature,
      publicKeyPem,
    });
  } else {
    try {
      const key = await crypto.subtle.importKey(
        "spki",
        pemToArrayBuffer(publicKeyPem.replace(/\\n/g, "\n")),
        { name: "Ed25519" },
        false,
        ["verify"]
      );
      valid = await crypto.subtle.verify(
        { name: "Ed25519" },
        key,
        decodeBase64Url(lease.signature) as BufferSource,
        new TextEncoder().encode(lease.payload) as BufferSource
      );
    } catch {
      throw new Error(
        "Offline lease verification requires Electron IPC. Restart the Electron app (npm run electron:dev) after updating preload.cjs and main.cjs."
      );
    }
  }

  if (!valid) {
    throw new Error("Offline lease signature is invalid");
  }

  const payload = JSON.parse(
    new TextDecoder().decode(decodeBase64Url(lease.payload))
  ) as OfflineLeaseClaims;

  if (payload.deviceId !== expectedDeviceId) {
    throw new Error("Offline lease belongs to another device");
  }
  if (!Array.isArray(payload.effectiveFeatures)) {
    throw new Error("Offline lease feature list is invalid");
  }

  return payload;
}

export function getLeaseState(claims: OfflineLeaseClaims, now = Date.now()) {
  const leaseEnd = new Date(claims.leaseExpiresAt).getTime();
  const graceEnd = new Date(claims.graceExpiresAt).getTime();
  if (now <= leaseEnd) return "VALID" as const;
  if (now <= graceEnd) return "GRACE" as const;
  return "EXPIRED" as const;
}