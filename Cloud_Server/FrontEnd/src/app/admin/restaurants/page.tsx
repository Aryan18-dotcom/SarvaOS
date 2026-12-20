"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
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
  pricePaise?: number;
  billingCycle?: string;
  maxBranches?: number;
  features?: string[] | Record<string, boolean>;
  addonPricing?: AddonPricing[];
};

type OwnerDetails = {
  _id: string;
  name?: string;
  email?: string;
  phone?: string;
  status?: string;
  createdAt?: string;
};

type BranchUser = {
  _id: string;
  name?: string;
  loginId?: string;
  email?: string;
  phone?: string;
  role: string;
  status: string;
  mustChangePassword?: boolean;
  createdAt?: string;
};

type BranchDetails = {
  _id: string;
  name: string;
  code: string;
  status: string;
  createdAt?: string;
  users: BranchUser[];
};

type SubscriptionDetails = {
  _id: string;
  planCode?: string;
  planId?: {
    _id?: string;
    name?: string;
    code?: string;
    basePrice?: number;
    pricePaise?: number;
    billingCycle?: string;
    maxBranches?: number;
  };
  status: string;
  basePrice?: number;
  baseFeatures?: string[];
  addonFeatures?: AddonPricing[];
  effectiveFeatures?: string[];
  addonTotal?: number;
  totalPrice?: number;
  startDate?: string;
  endDate?: string;
};

type Restaurant = {
  _id: string;
  name: string;
  slug?: string;
  businessType?: string;
  applicationId?: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
  ownerId?: string | OwnerDetails;
  owner?: OwnerDetails | null;
  subscription?: SubscriptionDetails | null;
  branches?: BranchDetails[];
  branchCount?: number;
  staffCount?: number;
};

const DEFAULT_FEATURES: string[] = [
  "pos",
  "kds",
  "inventory",
  "advancedReports",
  "multiBranch",
  "purchaseManagement",
];

function extractFeatureList(plan?: Plan): string[] {
  if (!plan?.features) return [];
  if (Array.isArray(plan.features)) return plan.features;
  return Object.entries(plan.features)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([key]) => key);
}

function getPlanPrice(plan?: Plan): number {
  if (typeof plan?.basePrice === "number") return plan.basePrice;
  if (typeof plan?.price === "number") return plan.price;
  if (typeof plan?.pricePaise === "number") return plan.pricePaise / 100;
  return 0;
}

export default function Restaurants() {
  const router = useRouter();
  const [items, setItems] = useState<Restaurant[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  // Full details preview modal state
  const [previewRestro, setPreviewRestro] = useState<Restaurant | null>(null);

  // Plan & Add-on editor modal state
  const [selectedRestro, setSelectedRestro] = useState<Restaurant | null>(null);
  const [selectedPlanCode, setSelectedPlanCode] = useState("");
  const [selectedAddons, setSelectedAddons] = useState<Record<string, number>>({});

  async function load() {
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    const [restroRes, plansRes] = await Promise.allSettled([
      api<Restaurant[]>("/admin/restaurants", {}, t),
      api<Plan[]>("/admin/plans", {}, t),
    ]);

    const errors: string[] = [];

    if (restroRes.status === "fulfilled") {
      setItems(restroRes.value);
    } else {
      const msg = restroRes.reason?.message || "failed";
      if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
        sessionStorage.removeItem("sarva_admin_access");
        router.replace("/admin/login");
        return;
      }
      errors.push(`Restaurants: ${msg}`);
    }

    if (plansRes.status === "fulfilled") {
      setPlans(plansRes.value);
    } else {
      errors.push(`Plans: ${plansRes.reason?.message || "failed"}`);
    }

    setError(errors.join(" | "));
  }

  useEffect(() => {
    if (!sessionStorage.getItem("sarva_admin_access")) {
      router.replace("/admin/login");
      return;
    }
    load();
  }, [router]);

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

  function openPlanModal(restro: Restaurant) {
    setError("");
    setPreviewRestro(null);
    const currentCode =
      restro.subscription?.planCode ||
      restro.subscription?.planId?.code ||
      plans.find((p) => p.code === "STARTER")?.code ||
      plans[0]?.code ||
      "";
    setSelectedRestro(restro);
    setSelectedPlanCode(currentCode);

    const existingAddons: Record<string, number> = {};
    (restro.subscription?.addonFeatures || []).forEach((a) => {
      existingAddons[a.featureKey] = a.price;
    });
    setSelectedAddons(existingAddons);
  }

  function closePlanModal() {
    if (busy) return;
    setSelectedRestro(null);
    setSelectedPlanCode("");
    setSelectedAddons({});
  }

  function handlePlanChange(code: string) {
    setSelectedPlanCode(code);
    const nextPlan = plans.find((p) => p.code === code);
    const nextBase = new Set(extractFeatureList(nextPlan));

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

  async function savePlan() {
    if (!selectedRestro || !selectedPlanCode) return;
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    setBusy(selectedRestro._id);
    setError("");

    const addonFeatures = Object.entries(selectedAddons).map(
      ([featureKey, price]) => ({
        featureKey,
        price,
      })
    );

    try {
      await api(
        `/admin/restaurants/${selectedRestro._id}/subscription`,
        {
          method: "POST",
          body: JSON.stringify({
            planCode: selectedPlanCode,
            addonFeatures,
          }),
        },
        t
      );
      closePlanModal();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function toggle(x: Restaurant) {
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    const status = x.status === "FROZEN" ? "ACTIVE" : "FROZEN";
    setBusy(x._id);
    setError("");
    try {
      await api(
        `/admin/restaurants/${x._id}/status`,
        {
          method: "PATCH",
          body: JSON.stringify({ status }),
        },
        t
      );
      setPreviewRestro((prev) =>
        prev && prev._id === x._id ? { ...prev, status } : prev
      );
      await load();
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
          <div className="eyebrow">CUSTOMER ACCOUNTS</div>
          <h1 className="page-title">Restaurants</h1>
        </div>
        <span className="pill">{items.length} total</span>
      </div>

      {error && <div className="notice">{error}</div>}

      <div className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Restaurant</th>
              <th>Owner</th>
              <th>Plan</th>
              <th>Branches / Staff</th>
              <th>Monthly Total</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((x) => {
              const ownerLabel = x.owner?.name || x.owner?.email || "—";
              const planLabel =
                x.subscription?.planId?.name ||
                x.subscription?.planCode ||
                "Unassigned";
              const monthlyTotal = x.subscription?.totalPrice;
              const branchCount = x.branchCount ?? x.branches?.length ?? 0;
              const staffCount = x.staffCount ?? 0;

              return (
                <tr
                  key={x._id}
                  onClick={() => setPreviewRestro(x)}
                  style={{ cursor: "pointer" }}
                  title="Click to view full details"
                >
                  <td>
                    <b>{x.name}</b>
                    <div className="muted">{x.slug}</div>
                  </td>
                  <td>
                    <div>{ownerLabel}</div>
                    {x.owner?.phone && (
                      <div className="muted" style={{ fontSize: 12 }}>
                        {x.owner.phone}
                      </div>
                    )}
                  </td>
                  <td>
                    {planLabel}
                    {(x.subscription?.addonFeatures?.length ?? 0) > 0 && (
                      <div className="muted" style={{ fontSize: 12 }}>
                        +{x.subscription?.addonFeatures?.length} add-on(s)
                      </div>
                    )}
                  </td>
                  <td>
                    <span style={{ fontSize: 13 }}>
                      {branchCount} branch{branchCount === 1 ? "" : "es"} ·{" "}
                      {staffCount} user{staffCount === 1 ? "" : "s"}
                    </span>
                  </td>
                  <td>
                    {typeof monthlyTotal === "number"
                      ? `₹${monthlyTotal.toLocaleString("en-IN")}`
                      : "—"}
                  </td>
                  <td>
                    <span
                      className={`pill ${x.status === "FROZEN" ? "danger" : ""}`}
                    >
                      {x.status}
                    </span>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="row">
                      <button
                        className="btn secondary"
                        disabled={busy === x._id}
                        onClick={() => openPlanModal(x)}
                      >
                        Plan &amp; add-ons
                      </button>
                      <button
                        className="btn secondary"
                        disabled={busy === x._id}
                        onClick={() => toggle(x)}
                      >
                        {x.status === "FROZEN" ? "Unfreeze" : "Freeze"}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {!items.length && (
          <p className="muted" style={{ padding: 18, fontSize: 13 }}>
            No restaurants have been approved yet.
          </p>
        )}
      </div>

      {/* Full Details Preview Modal */}
      {previewRestro && (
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
          onClick={() => setPreviewRestro(null)}
        >
          <div
            className="panel"
            style={{
              width: "100%",
              maxWidth: 840,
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
                <div className="eyebrow">RESTAURANT PROFILE</div>
                <h2 style={{ margin: "4px 0 0" }}>{previewRestro.name}</h2>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  Slug: {previewRestro.slug || "—"}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  className={`pill ${
                    previewRestro.status === "FROZEN" ? "danger" : ""
                  }`}
                >
                  {previewRestro.status}
                </span>
                <button className="btn" onClick={() => setPreviewRestro(null)}>
                  Close
                </button>
              </div>
            </div>

            {/* Restaurant & Owner Details */}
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
                    <span className="muted">ID: </span>
                    <span style={{ fontFamily: "monospace", fontSize: 12 }}>
                      {previewRestro._id}
                    </span>
                  </div>
                  <div>
                    <span className="muted">Business Type: </span>
                    {previewRestro.businessType || "—"}
                  </div>
                  <div>
                    <span className="muted">Application ID: </span>
                    <span style={{ fontFamily: "monospace", fontSize: 12 }}>
                      {previewRestro.applicationId || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="muted">Created: </span>
                    {previewRestro.createdAt
                      ? new Date(previewRestro.createdAt).toLocaleString()
                      : "—"}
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
                {previewRestro.owner ? (
                  <div style={{ display: "grid", gap: 6, fontSize: 13 }}>
                    <div>
                      <span className="muted">Name: </span>
                      <b>{previewRestro.owner.name || "—"}</b>
                    </div>
                    <div>
                      <span className="muted">Email: </span>
                      {previewRestro.owner.email || "—"}
                    </div>
                    <div>
                      <span className="muted">Phone: </span>
                      {previewRestro.owner.phone || "—"}
                    </div>
                    <div>
                      <span className="muted">Account Status: </span>
                      {previewRestro.owner.status || "—"}
                    </div>
                  </div>
                ) : (
                  <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                    No owner linked.
                  </p>
                )}
              </div>
            </div>

            {/* Subscription Details */}
            <div
              style={{
                border: "1px solid rgba(128,128,128,0.2)",
                borderRadius: 12,
                padding: 16,
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <h3 style={{ margin: 0, fontSize: 14 }}>
                  Subscription Details
                </h3>
                {previewRestro.subscription && (
                  <span className="pill">
                    {previewRestro.subscription.status}
                  </span>
                )}
              </div>

              {previewRestro.subscription ? (
                <>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(150px, 1fr))",
                      gap: 12,
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <div className="muted" style={{ fontSize: 11 }}>
                        PLAN
                      </div>
                      <b>
                        {previewRestro.subscription.planId?.name ||
                          previewRestro.subscription.planCode ||
                          "—"}
                      </b>
                    </div>
                    <div>
                      <div className="muted" style={{ fontSize: 11 }}>
                        BASE PRICE
                      </div>
                      <b>
                        ₹
                        {(
                          previewRestro.subscription.basePrice ?? 0
                        ).toLocaleString("en-IN")}
                      </b>
                    </div>
                    <div>
                      <div className="muted" style={{ fontSize: 11 }}>
                        ADD-ONS TOTAL
                      </div>
                      <b>
                        ₹
                        {(
                          previewRestro.subscription.addonTotal ?? 0
                        ).toLocaleString("en-IN")}
                      </b>
                    </div>
                    <div>
                      <div className="muted" style={{ fontSize: 11 }}>
                        TOTAL / MONTH
                      </div>
                      <b>
                        ₹
                        {(
                          previewRestro.subscription.totalPrice ?? 0
                        ).toLocaleString("en-IN")}
                      </b>
                    </div>
                  </div>

                  {/* Base Features */}
                  <div>
                    <div
                      className="muted"
                      style={{ fontSize: 12, marginBottom: 6 }}
                    >
                      Base Plan Features (
                      {previewRestro.subscription.baseFeatures?.length ?? 0})
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {(previewRestro.subscription.baseFeatures || []).length >
                      0 ? (
                        previewRestro.subscription.baseFeatures!.map((f) => (
                          <span key={f} className="pill">
                            {f}
                          </span>
                        ))
                      ) : (
                        <span className="muted" style={{ fontSize: 12 }}>
                          None listed
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Add-on Features */}
                  <div>
                    <div
                      className="muted"
                      style={{ fontSize: 12, marginBottom: 6 }}
                    >
                      Paid Add-ons (
                      {previewRestro.subscription.addonFeatures?.length ?? 0})
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {(previewRestro.subscription.addonFeatures || []).length >
                      0 ? (
                        previewRestro.subscription.addonFeatures!.map((a) => (
                          <span key={a.featureKey} className="pill warn">
                            {a.featureKey} (+₹{a.price})
                          </span>
                        ))
                      ) : (
                        <span className="muted" style={{ fontSize: 12 }}>
                          No add-ons
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="muted" style={{ fontSize: 12 }}>
                    Started:{" "}
                    {previewRestro.subscription.startDate
                      ? new Date(
                          previewRestro.subscription.startDate
                        ).toLocaleString()
                      : "—"}
                  </div>
                </>
              ) : (
                <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                  No active subscription assigned to this restaurant.
                </p>
              )}
            </div>

            {/* Branches & Staff Users Section */}
            <div
              style={{
                border: "1px solid rgba(128,128,128,0.2)",
                borderRadius: 12,
                padding: 16,
                display: "flex",
                flexDirection: "column",
                gap: 14,
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <h3 style={{ margin: 0, fontSize: 14 }}>
                  Branches &amp; Staff Users
                </h3>
                <span className="muted" style={{ fontSize: 12 }}>
                  {previewRestro.branches?.length ?? 0} branch(es) ·{" "}
                  {previewRestro.staffCount ?? 0} user(s)
                </span>
              </div>

              {(previewRestro.branches || []).length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {previewRestro.branches!.map((branch) => (
                    <div
                      key={branch._id}
                      style={{
                        border: "1px solid rgba(128,128,128,0.18)",
                        borderRadius: 10,
                        padding: 12,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          marginBottom: 10,
                        }}
                      >
                        <div>
                          <b style={{ fontSize: 13 }}>{branch.name}</b>{" "}
                          <span
                            className="muted"
                            style={{ fontFamily: "monospace", fontSize: 12 }}
                          >
                            ({branch.code})
                          </span>
                        </div>
                        <span className="pill">{branch.status}</span>
                      </div>

                      {branch.users.length > 0 ? (
                        <div className="table-wrap">
                          <table style={{ fontSize: 12 }}>
                            <thead>
                              <tr>
                                <th>Name</th>
                                <th>Role</th>
                                <th>Login ID</th>
                                <th>Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {branch.users.map((u) => (
                                <tr key={u._id}>
                                  <td>
                                    <b>{u.name || "—"}</b>
                                    {u.mustChangePassword && (
                                      <div
                                        className="muted"
                                        style={{ fontSize: 10 }}
                                      >
                                        Temp password pending change
                                      </div>
                                    )}
                                  </td>
                                  <td>
                                    <span className="pill warn">
                                      {u.role.replace(/_/g, " ")}
                                    </span>
                                  </td>
                                  <td style={{ fontFamily: "monospace" }}>
                                    {u.loginId || "—"}
                                  </td>
                                  <td>
                                    <span
                                      className={`pill ${
                                        u.status === "FROZEN" ? "danger" : ""
                                      }`}
                                    >
                                      {u.status}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p
                          className="muted"
                          style={{ fontSize: 12, margin: 0 }}
                        >
                          No staff users assigned to this branch yet.
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                  No branches found for this restaurant.
                </p>
              )}
            </div>

            {/* Footer Actions */}
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
              }}
            >
              <button
                className="btn secondary"
                disabled={busy === previewRestro._id}
                onClick={() => toggle(previewRestro)}
              >
                {previewRestro.status === "FROZEN" ? "Unfreeze" : "Freeze"}
              </button>
              <button
                className="btn"
                onClick={() => openPlanModal(previewRestro)}
              >
                Edit Plan &amp; Add-ons
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manage Plan & Add-ons Modal */}
      {selectedRestro && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1001,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(10, 14, 20, 0.55)",
            backdropFilter: "blur(10px)",
            WebkitBackdropFilter: "blur(10px)",
          }}
          onClick={closePlanModal}
        >
          <div
            className="panel"
            style={{
              width: "100%",
              maxWidth: 740,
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
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
              }}
            >
              <div>
                <div className="eyebrow">MANAGE SUBSCRIPTION</div>
                <h2 style={{ margin: "4px 0 0" }}>{selectedRestro.name}</h2>
              </div>
              <button
                className="btn"
                onClick={closePlanModal}
                disabled={busy === selectedRestro._id}
              >
                Close
              </button>
            </div>

            {/* Plan selection */}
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
                          {plan.code} · ₹
                          {getPlanPrice(plan).toLocaleString("en-IN")}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Features & paid add-ons */}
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
                          style={{
                            width: 84,
                            padding: "4px 6px",
                            fontSize: 12,
                          }}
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

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 12,
              }}
            >
              <div style={{ fontSize: 13 }}>
                <span className="muted">
                  Base: ₹{getPlanPrice(selectedPlan).toLocaleString("en-IN")} +
                  Add-ons: ₹{addonTotal.toLocaleString("en-IN")} ={" "}
                </span>
                <b>Total: ₹{totalPrice.toLocaleString("en-IN")}/mo</b>
              </div>

              <div style={{ display: "flex", gap: 10 }}>
                <button
                  className="btn"
                  onClick={closePlanModal}
                  disabled={busy === selectedRestro._id}
                >
                  Cancel
                </button>
                <button
                  className="btn"
                  onClick={savePlan}
                  disabled={busy === selectedRestro._id || !selectedPlanCode}
                >
                  {busy === selectedRestro._id ? "Saving..." : "Save Plan"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}