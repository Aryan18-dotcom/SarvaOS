"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { computeEffectiveFeatures, type FeatureKey } from "@/lib/features";

const ACCESS_TOKEN_KEY = "sarva_owner_access";
const FEATURES_CACHE_KEY = "sarva_owner_features";

function readCachedFeatures(): string[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(FEATURES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export default function FeatureGuard({
  featureKey,
  title,
  children,
}: {
  featureKey: FeatureKey;
  title: string;
  children: React.ReactNode;
}) {
  const [status, setStatus] = useState<"loading" | "allowed" | "locked">(() => {
    const cached = readCachedFeatures();
    if (!cached) return "loading";
    return cached.includes(featureKey) ? "allowed" : "loading";
  });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const applyFeatures = (features: string[]) => {
      if (cancelled) return;
      try {
        sessionStorage.setItem(FEATURES_CACHE_KEY, JSON.stringify(features));
      } catch {
        // ignore storage errors
      }
      setStatus(features.includes(featureKey) ? "allowed" : "locked");
    };

    // 1. Immediately apply cached features if present
    const cached = readCachedFeatures();
    if (cached && cached.includes(featureKey)) {
      setStatus("allowed");
    }

    // 2. Listen for live updates dispatched by PortalShell (after exchange / overview / SSE)
    const onFeaturesUpdated = (e: Event) => {
      const next = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(next)) {
        applyFeatures(next);
      }
    };
    window.addEventListener("sarva:features-updated", onFeaturesUpdated);

    // 3. Verify against /owner/overview once token exists (poll briefly if PortalShell is still exchanging)
    const checkWithToken = () => {
      const token = sessionStorage.getItem(ACCESS_TOKEN_KEY);
      if (!token) return false;
      api<{ subscriptions?: any[] }>("/owner/overview", {}, token)
        .then((res) => {
          const features = computeEffectiveFeatures(res?.subscriptions || []);
          applyFeatures(features);
        })
        .catch(() => {
          if (!cancelled && !cached?.includes(featureKey)) {
            setStatus("locked");
          }
        });
      return true;
    };

    if (!checkWithToken()) {
      timer = setInterval(() => {
        if (checkWithToken() && timer) {
          clearInterval(timer);
          timer = null;
        }
      }, 250);
    }

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener("sarva:features-updated", onFeaturesUpdated);
    };
  }, [featureKey]);

  if (status === "loading") {
    return <div className="panel">Checking plan access...</div>;
  }

  if (status === "locked") {
    return (
      <div className="panel" style={{ maxWidth: 520, padding: 28 }}>
        <div className="eyebrow">FEATURE LOCKED</div>
        <h2 style={{ marginTop: 6 }}>{title}</h2>
        <p className="muted" style={{ fontSize: 13, lineHeight: 1.6 }}>
          Your current subscription plan does not include access to{" "}
          <b>{title}</b>. Upgrade your plan or request this feature as a paid
          add-on to unlock it.
        </p>
        <Link href="/owner/subscription" className="btn">
          View Subscription &amp; Add-ons
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}