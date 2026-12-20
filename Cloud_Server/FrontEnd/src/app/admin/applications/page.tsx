"use client";

import { useEffect, useMemo, useState } from "react";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";

type AddonPricing = {
  featureKey: string;
  price: number;
};

type Plan = {
  _id?: string;
  code: string;
  name?: string;
  basePrice?: number;
  price?: number;
  billingCycle?: string;
  features?: string[] | Record<string, boolean>;
  addonPricing?: AddonPricing[];
};

type Application = {
  _id: string;
  restaurantName: string;
  businessType?: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone?: string;
  requestedBranches?: number;
  createdAt: string;
  [key: string]: any;
};

const DEFAULT_FEATURES: string[] = [
  "posBilling",
  "qrOrdering",
  "kotKds",
  "inventoryManagement",
  "staffRoles",
  "multiBranch",
  "advancedReports",
  "purchaseManagement",
  "crmLoyalty",
];

function extractFeatureList(plan?: Plan): string[] {
  if (!plan?.features) return [];
  if (Array.isArray(plan.features)) return plan.features;
  return Object.entries(plan.features)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([key]) => key);
}

function getPlanPrice(plan?: Plan): number {
  return plan?.basePrice ?? plan?.price ?? 0;
}

export default function Applications() {
  const [items, setItems] = useState<Application[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [liveStatus, setLiveStatus] = useState<"connecting" | "live" | "offline">("connecting");

  // Approval modal state
  const [selectedApp, setSelectedApp] = useState<Application | null>(null);
  const [selectedPlanCode, setSelectedPlanCode] = useState<string>("");
  // Map of featureKey -> custom/resolved monthly add-on price
  const [selectedAddons, setSelectedAddons] = useState<Record<string, number>>({});

  async function load() {
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    const [appsRes, plansRes] = await Promise.allSettled([
      api<Application[]>("/admin/applications?status=PENDING", {}, t),
      api<Plan[]>("/admin/plans", {}, t),
    ]);

    const errors: string[] = [];

    if (appsRes.status === "fulfilled") {
      setItems(appsRes.value);
    } else {
      errors.push(`Applications: ${appsRes.reason?.message || "failed"}`);
    }

    if (plansRes.status === "fulfilled") {
      setPlans(plansRes.value);
    } else {
      errors.push(`Plans: ${plansRes.reason?.message || "failed"}`);
    }

    setError(errors.join(" | "));
  }

  useEffect(() => {
    const token = sessionStorage.getItem("sarva_admin_access");
    if (!token) {
      location.href = "/admin/login";
      return;
    }

    // Load initial data once
    load();

    // Connect to SSE stream for real-time updates (zero polling)
    const apiBase =
      process.env.NEXT_PUBLIC_API_URL || "http://localhost:4300/api/v1";
    const stream = new EventSource(
      `${apiBase}/admin/applications/stream?token=${encodeURIComponent(token)}`
    );

    stream.addEventListener("connected", () => {
      setLiveStatus("live");
    });

    stream.addEventListener("application:created", (e) => {
      try {
        const newApp: Application = JSON.parse((e as MessageEvent).data);
        setItems((prev) =>
          prev.some((x) => x._id === newApp._id) ? prev : [newApp, ...prev]
        );
      } catch {
        // Ignore malformed event payload
      }
    });

    stream.addEventListener("application:reviewed", (e) => {
      try {
        const { _id } = JSON.parse((e as MessageEvent).data);
        setItems((prev) => prev.filter((x) => x._id !== _id));
        setSelectedApp((curr) => (curr?._id === _id ? null : curr));
      } catch {
        // Ignore malformed event payload
      }
    });

    stream.onerror = () => {
      setLiveStatus("offline");
    };

    return () => {
      stream.close();
    };
  }, []);

  const selectedPlan = useMemo(
    () => plans.find((p) => p.code === selectedPlanCode),
    [plans, selectedPlanCode]
  );

  const baseFeatures = useMemo(
    () => extractFeatureList(selectedPlan),
    [selectedPlan]
  );

  const addonPricingMap = useMemo(() => {
    const map = new Map<string, number>();
    (selectedPlan?.addonPricing || []).forEach((item) => {
      map.set(item.featureKey, item.price);
    });
    return map;
  }, [selectedPlan]);

  // Union of all features across all plans (or fallback)
  const allFeatures = useMemo(() => {
    const set = new Set<string>();
    plans.forEach((p) => {
      if (Array.isArray(p.features)) {
        p.features.forEach((f) => set.add(f));
      } else if (p.features && typeof p.features === "object") {
        Object.keys(p.features).forEach((f) => set.add(f));
      }
      (p.addonPricing || []).forEach((a) => set.add(a.featureKey));
    });
    return set.size > 0 ? Array.from(set) : DEFAULT_FEATURES;
  }, [plans]);

  const addonTotal = useMemo(
    () =>
      Object.values(selectedAddons).reduce(
        (sum, price) => sum + (Number.isFinite(price) ? price : 0),
        0
      ),
    [selectedAddons]
  );

  const totalPrice = getPlanPrice(selectedPlan) + addonTotal;

  function openApproveModal(app: Application) {
    setError("");
    const defaultPlan = plans.find((p) => p.code === "STARTER") || plans[0];
    setSelectedApp(app);
    setSelectedPlanCode(defaultPlan?.code || "");
    setSelectedAddons({});
  }

  function closeApproveModal() {
    if (busy) return;
    setSelectedApp(null);
    setSelectedPlanCode("");
    setSelectedAddons({});
  }

  function handlePlanChange(code: string) {
    setSelectedPlanCode(code);
    const nextPlan = plans.find((p) => p.code === code);
    const nextBase = new Set(extractFeatureList(nextPlan));

    // Remove any selected add-ons that are already included in the new plan
    setSelectedAddons((prev) => {
      const updated: Record<string, number> = {};
      Object.entries(prev).forEach(([key, price]) => {
        if (!nextBase.has(key)) updated[key] = price;
      });
      return updated;
    });
  }

  function toggleAddon(featureKey: string) {
    if (baseFeatures.includes(featureKey)) return;
    setSelectedAddons((prev) => {
      if (featureKey in prev) {
        const copy = { ...prev };
        delete copy[featureKey];
        return copy;
      }
      return {
        ...prev,
        [featureKey]: addonPricingMap.get(featureKey) ?? 0,
      };
    });
  }

  function updateAddonPrice(featureKey: string, value: string) {
    const parsed = Math.max(0, Number(value) || 0);
    setSelectedAddons((prev) => ({
      ...prev,
      [featureKey]: parsed,
    }));
  }

  async function submitApproval() {
    if (!selectedApp || !selectedPlanCode) return;
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    const approvedId = selectedApp._id;
    setBusy(approvedId);
    setError("");

    const addonFeatures = Object.entries(selectedAddons).map(
      ([featureKey, price]) => ({
        featureKey,
        price,
      })
    );

    try {
      await api(
        `/admin/applications/${approvedId}/review`,
        {
          method: "POST",
          body: JSON.stringify({
            decision: "APPROVE",
            planCode: selectedPlanCode,
            addonFeatures,
          }),
        },
        t
      );
      closeApproveModal();
      // Remove immediately in case SSE event hasn't arrived yet
      setItems((prev) => prev.filter((x) => x._id !== approvedId));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function rejectApplication(id: string) {
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    setBusy(id);
    setError("");
    try {
      await api(
        `/admin/applications/${id}/review`,
        {
          method: "POST",
          body: JSON.stringify({ decision: "REJECT" }),
        },
        t
      );
      // Remove immediately in case SSE event hasn't arrived yet
      setItems((prev) => prev.filter((x) => x._id !== id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <PortalShell type="admin">
      <div className="topbar">
        <div>
          <div className="eyebrow">ONBOARDING</div>
          <h1 className="page-title">Restaurant applications</h1>
        </div>
        <div className="row">
          <span
            className={`pill ${
              liveStatus === "live"
                ? ""
                : liveStatus === "offline"
                ? "danger"
                : "warn"
            }`}
          >
            {liveStatus === "live"
              ? "LIVE"
              : liveStatus === "offline"
              ? "RECONNECTING"
              : "CONNECTING"}
          </span>
          <span className="pill warn">{items.length} pending</span>
        </div>
      </div>

      {error && <div className="notice">{error}</div>}

      <div className="panel">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Restaurant</th>
                <th>Owner</th>
                <th>Contact</th>
                <th>Branches</th>
                <th>Submitted</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((x) => (
                <tr key={x._id}>
                  <td>
                    <b>{x.restaurantName}</b>
                    <div className="muted">{x.businessType}</div>
                  </td>
                  <td>{x.ownerName}</td>
                  <td>
                    {x.ownerEmail}
                    <div className="muted">{x.ownerPhone}</div>
                  </td>
                  <td>{x.requestedBranches}</td>
                  <td>{new Date(x.createdAt).toLocaleDateString()}</td>
                  <td>
                    <div className="row">
                      <button
                        className="btn"
                        disabled={busy === x._id}
                        onClick={() => openApproveModal(x)}
                      >
                        Approve
                      </button>
                      <button
                        className="btn danger"
                        disabled={busy === x._id}
                        onClick={() => rejectApplication(x._id)}
                      >
                        Reject
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {!items.length && (
            <p className="muted" style={{ padding: 18, fontSize: 13 }}>
              No pending applications.
            </p>
          )}
        </div>
      </div>

      {selectedApp && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(10, 14, 20, 0.55)",
            backdropFilter: "blur(10px)",
            WebkitBackdropFilter: "blur(10px)",
          }}
          onClick={closeApproveModal}
        >
          <div
            className="panel"
            style={{
              width: "100%",
              maxWidth: 780,
              maxHeight: "90vh",
              overflowY: "auto",
              padding: 24,
              borderRadius: 16,
              display: "flex",
              flexDirection: "column",
              gap: 20,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
              }}
            >
              <div>
                <div className="eyebrow">APPROVE APPLICATION</div>
                <h2 style={{ margin: "4px 0 0" }}>
                  {selectedApp.restaurantName}
                </h2>
              </div>
              <button
                className="btn"
                onClick={closeApproveModal}
                disabled={busy === selectedApp._id}
              >
                Close
              </button>
            </div>

            {/* Restaurant Details & Owner Details */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: 16,
              }}
            >
              <div
                style={{
                  border: "1px solid rgba(128,128,128,0.2)",
                  borderRadius: 12,
                  padding: 16,
                }}
              >
                <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>
                  Restaurant Details
                </h3>
                <div style={{ display: "grid", gap: 6, fontSize: 13 }}>
                  <div>
                    <span className="muted">Name: </span>
                    <b>{selectedApp.restaurantName}</b>
                  </div>
                  <div>
                    <span className="muted">Business Type: </span>
                    {selectedApp.businessType || "—"}
                  </div>
                  <div>
                    <span className="muted">Requested Branches: </span>
                    {selectedApp.requestedBranches ?? 1}
                  </div>
                  <div>
                    <span className="muted">Submitted: </span>
                    {new Date(selectedApp.createdAt).toLocaleString()}
                  </div>
                </div>
              </div>

              <div
                style={{
                  border: "1px solid rgba(128,128,128,0.2)",
                  borderRadius: 12,
                  padding: 16,
                }}
              >
                <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>
                  Owner Details
                </h3>
                <div style={{ display: "grid", gap: 6, fontSize: 13 }}>
                  <div>
                    <span className="muted">Name: </span>
                    <b>{selectedApp.ownerName}</b>
                  </div>
                  <div>
                    <span className="muted">Email: </span>
                    {selectedApp.ownerEmail}
                  </div>
                  <div>
                    <span className="muted">Phone: </span>
                    {selectedApp.ownerPhone || "—"}
                  </div>
                </div>
              </div>
            </div>

            {/* Subscription Plan Section */}
            <div
              style={{
                border: "1px solid rgba(128,128,128,0.2)",
                borderRadius: 12,
                padding: 16,
              }}
            >
              <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>
                Subscription Plan
              </h3>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                  gap: 10,
                }}
              >
                {plans.map((plan) => {
                  const active = selectedPlanCode === plan.code;
                  return (
                    <label
                      key={plan.code}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: 12,
                        borderRadius: 10,
                        cursor: "pointer",
                        border: active
                          ? "2px solid currentColor"
                          : "1px solid rgba(128,128,128,0.25)",
                      }}
                    >
                      <input
                        type="radio"
                        name="planCode"
                        value={plan.code}
                        checked={active}
                        onChange={() => handlePlanChange(plan.code)}
                      />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>
                          {plan.name || plan.code}
                        </div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {plan.code} · ₹{getPlanPrice(plan)}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Features & Add-ons Section */}
            <div
              style={{
                border: "1px solid rgba(128,128,128,0.2)",
                borderRadius: 12,
                padding: 16,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 10,
                }}
              >
                <h3 style={{ margin: 0, fontSize: 14 }}>
                  Features &amp; Paid Add-ons
                </h3>
                <span className="muted" style={{ fontSize: 12 }}>
                  {baseFeatures.length} included ·{" "}
                  {Object.keys(selectedAddons).length} add-on(s)
                </span>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                  gap: 10,
                }}
              >
                {allFeatures.map((feature) => {
                  const isIncluded = baseFeatures.includes(feature);
                  const isAddonSelected = feature in selectedAddons;

                  return (
                    <div
                      key={feature}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "8px 10px",
                        borderRadius: 8,
                        border: "1px solid rgba(128,128,128,0.2)",
                        fontSize: 13,
                      }}
                    >
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          cursor: isIncluded ? "default" : "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isIncluded || isAddonSelected}
                          disabled={isIncluded}
                          onChange={() => toggleAddon(feature)}
                        />
                        <span>{feature}</span>
                      </label>

                      {isIncluded ? (
                        <span className="muted" style={{ fontSize: 11 }}>
                          Included
                        </span>
                      ) : isAddonSelected ? (
                        <input
                          type="number"
                          min={0}
                          className="input"
                          style={{ width: 84, padding: "4px 6px", fontSize: 12 }}
                          value={selectedAddons[feature]}
                          onChange={(e) =>
                            updateAddonPrice(feature, e.target.value)
                          }
                          placeholder="₹"
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer Summary & Actions */}
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 12,
                paddingTop: 4,
              }}
            >
              <div style={{ fontSize: 13 }}>
                <span className="muted">
                  Base: ₹{getPlanPrice(selectedPlan)} + Add-ons: ₹{addonTotal} ={" "}
                </span>
                <b>Total: ₹{totalPrice}</b>
              </div>

              <div style={{ display: "flex", gap: 10 }}>
                <button
                  className="btn"
                  onClick={closeApproveModal}
                  disabled={busy === selectedApp._id}
                >
                  Cancel
                </button>
                <button
                  className="btn"
                  onClick={submitApproval}
                  disabled={busy === selectedApp._id || !selectedPlanCode}
                >
                  {busy === selectedApp._id
                    ? "Approving..."
                    : "Confirm & Approve"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}