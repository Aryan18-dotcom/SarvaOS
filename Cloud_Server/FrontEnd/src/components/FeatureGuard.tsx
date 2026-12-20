"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { computeEffectiveFeatures, type FeatureKey } from "@/lib/features";

export default function FeatureGuard({
  featureKey,
  title,
  children,
}: {
  featureKey: FeatureKey;
  title: string;
  children: React.ReactNode;
}) {
  const [status, setStatus] = useState<"loading" | "allowed" | "locked">(
    "loading"
  );

  useEffect(() => {
    const token = sessionStorage.getItem("sarva_owner_access");
    if (!token) {
      setStatus("locked");
      return;
    }

    api<{ subscriptions?: any[] }>("/owner/overview", {}, token)
      .then((res) => {
        const features = computeEffectiveFeatures(res?.subscriptions || []);
        setStatus(features.includes(featureKey) ? "allowed" : "locked");
      })
      .catch(() => setStatus("locked"));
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