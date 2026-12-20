"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";

type AddonItem = {
  featureKey: string;
  price: number;
};

type SubscriptionItem = {
  _id: string;
  status: string;
  planCode?: string;
  planId?: {
    name?: string;
    code?: string;
    maxBranches?: number;
    limits?: { branches?: number; users?: number };
  };
  basePrice?: number;
  addonTotal?: number;
  totalPrice?: number;
  pricePaiseSnapshot?: number;
  branchLimitSnapshot?: number;
  baseFeatures?: string[];
  addonFeatures?: AddonItem[];
  effectiveFeatures?: string[];
};

function getMonthlyTotal(s: SubscriptionItem): number {
  if (typeof s.totalPrice === "number") return s.totalPrice;
  if (typeof s.basePrice === "number") {
    return s.basePrice + (s.addonTotal ?? 0);
  }
  if (typeof s.pricePaiseSnapshot === "number") {
    return s.pricePaiseSnapshot / 100;
  }
  return 0;
}

export default function OwnerSubscription() {
  const router = useRouter();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [data, setData] = useState<{ subscriptions?: SubscriptionItem[] } | null>(
    null
  );
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      let token = sessionStorage.getItem("sarva_owner_access") || "";
      if (!token) {
        const clerk = await getToken();
        const session: any = await api(
          "/auth/owner/exchange",
          { method: "POST", body: JSON.stringify({}) },
          clerk || undefined
        );
        token = session.accessToken;
        sessionStorage.setItem("sarva_owner_access", token);
      }

      const overview = await api<{ subscriptions?: SubscriptionItem[] }>(
        "/owner/overview",
        {},
        token
      );
      setData(overview);
    } catch (e) {
      const msg = (e as Error).message;
      if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
        sessionStorage.removeItem("sarva_owner_access");
        router.replace("/owner/login");
        return;
      }
      setError(msg);
    }
  }, [getToken, router]);

  useEffect(() => {
    if (!isLoaded) return;

    if (!isSignedIn) {
      sessionStorage.removeItem("sarva_owner_access");
      router.replace("/owner/login");
      return;
    }

    load();
  }, [isLoaded, isSignedIn, router, load]);

  // Keep subscription view in sync with live SSE updates from PortalShell
  useEffect(() => {
    const onLiveUpdate = () => {
      load();
    };
    window.addEventListener("sarva:owner-data-updated", onLiveUpdate);
    return () => {
      window.removeEventListener("sarva:owner-data-updated", onLiveUpdate);
    };
  }, [load]);

  if (!isLoaded || !isSignedIn) {
    return <div style={{ padding: 40 }}>Loading...</div>;
  }

  const activeSubscriptions = (data?.subscriptions || []).filter(
    (s) => s.status === "ACTIVE"
  );

  return (
    <PortalShell type="owner">
      <div className="topbar">
        <div>
          <div className="eyebrow">PLAN &amp; ENTITLEMENTS</div>
          <h1 className="page-title">Subscription overview</h1>
        </div>
      </div>

      {error && <div className="notice">{error}</div>}

      <div className="grid-2">
        {activeSubscriptions.map((s) => {
          const total = getMonthlyTotal(s);
          const addons = s.addonFeatures || [];
          const baseFeatures = s.baseFeatures || [];
          const branchLimit =
            s.branchLimitSnapshot ??
            s.planId?.maxBranches ??
            s.planId?.limits?.branches ??
            "—";

          return (
            <div className="panel" key={s._id}>
              <div className="between">
                <h3 style={{ margin: 0 }}>
                  {s.planId?.name || s.planCode || "Plan"}
                </h3>
                <span className="pill">{s.status}</span>
              </div>

              <div className="stat-value">
                ₹{total.toLocaleString("en-IN")}
                <span style={{ fontSize: 12, fontWeight: 500 }}> / month</span>
              </div>

              {typeof s.basePrice === "number" && (
                <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  Base: ₹{s.basePrice.toLocaleString("en-IN")} + Add-ons: ₹
                  {(s.addonTotal ?? 0).toLocaleString("en-IN")}
                </p>
              )}

              <p className="muted" style={{ fontSize: 12 }}>
                Branch limit: {branchLimit}
              </p>

              {baseFeatures.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div
                    className="muted"
                    style={{ fontSize: 11, marginBottom: 6 }}
                  >
                    INCLUDED FEATURES
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {baseFeatures.map((f) => (
                      <span key={f} className="pill">
                        {f}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {addons.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div
                    className="muted"
                    style={{ fontSize: 11, marginBottom: 6 }}
                  >
                    PAID ADD-ONS
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {addons.map((a) => (
                      <span key={a.featureKey} className="pill warn">
                        {a.featureKey} (+₹{a.price})
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="notice" style={{ marginTop: 14 }}>
                Feature access is controlled by the assigned plan and
                server-side entitlements. Contact Sarva support to request an
                upgrade or add-on.
              </div>
            </div>
          );
        })}

        {!activeSubscriptions.length && (
          <div className="panel">
            <h3>No active subscription yet</h3>
            <p className="muted" style={{ fontSize: 13 }}>
              Your plan details will appear after an administrator approves your
              restaurant application.
            </p>
          </div>
        )}
      </div>
    </PortalShell>
  );
}