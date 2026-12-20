"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";

type FeatureItem = {
  _id: string;
  key: string;
  name: string;
  description?: string;
  defaultAddonPrice: number;
  isActive: boolean;
};

type AddonPricing = {
  featureKey: string;
  price: number;
};

type PlanItem = {
  _id: string;
  code: string;
  name: string;
  basePrice: number;
  billingCycle: "MONTHLY" | "QUARTERLY" | "YEARLY";
  maxBranches: number;
  maxUsers: number;
  features: string[] | Record<string, boolean>;
  addonPricing: AddonPricing[];
  isActive: boolean;
};

function extractFeatureList(features?: string[] | Record<string, boolean>): string[] {
  if (!features) return [];
  if (Array.isArray(features)) return features;
  return Object.entries(features)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([key]) => key);
}

export default function AdminSubscriptionsPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"plans" | "features">("plans");
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [features, setFeatures] = useState<FeatureItem[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Feature modal state
  const [featureModalOpen, setFeatureModalOpen] = useState(false);
  const [editingFeature, setEditingFeature] = useState<FeatureItem | null>(null);
  const [fKey, setFKey] = useState("");
  const [fName, setFName] = useState("");
  const [fDesc, setFDesc] = useState("");
  const [fPrice, setFPrice] = useState("0");
  const [fActive, setFActive] = useState(true);

  // Plan modal state
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<PlanItem | null>(null);
  const [pCode, setPCode] = useState("");
  const [pName, setPName] = useState("");
  const [pBasePrice, setPBasePrice] = useState("0");
  const [pCycle, setPCycle] = useState<"MONTHLY" | "QUARTERLY" | "YEARLY">("MONTHLY");
  const [pMaxBranches, setPMaxBranches] = useState("1");
  const [pMaxUsers, setPMaxUsers] = useState("5");
  const [pFeatures, setPFeatures] = useState<string[]>([]);
  const [pAddons, setPAddons] = useState<Record<string, number>>({});
  const [pActive, setPActive] = useState(true);

  async function load() {
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    const [pRes, fRes] = await Promise.allSettled([
      api<PlanItem[]>("/admin/plans", {}, t),
      api<FeatureItem[]>("/admin/features", {}, t),
    ]);

    const errs: string[] = [];

    if (pRes.status === "fulfilled") {
      setPlans(Array.isArray(pRes.value) ? pRes.value : []);
    } else {
      const msg = pRes.reason?.message || "failed";
      if (/invalid or expired|unauthorized|jwt expired/i.test(msg)) {
        sessionStorage.removeItem("sarva_admin_access");
        router.replace("/admin/login");
        return;
      }
      errs.push(`Plans: ${msg}`);
    }

    if (fRes.status === "fulfilled") {
      setFeatures(Array.isArray(fRes.value) ? fRes.value : []);
    } else {
      errs.push(`Features: ${fRes.reason?.message || "failed"}`);
    }

    setError(errs.join(" | "));
  }

  useEffect(() => {
    if (!sessionStorage.getItem("sarva_admin_access")) {
      router.replace("/admin/login");
      return;
    }
    load();
  }, [router]);

  // ── Feature modal helpers ──
  function openAddFeature() {
    setEditingFeature(null);
    setFKey("");
    setFName("");
    setFDesc("");
    setFPrice("0");
    setFActive(true);
    setFeatureModalOpen(true);
  }

  function openEditFeature(f: FeatureItem) {
    setEditingFeature(f);
    setFKey(f.key);
    setFName(f.name);
    setFDesc(f.description || "");
    setFPrice(String(f.defaultAddonPrice ?? 0));
    setFActive(f.isActive);
    setFeatureModalOpen(true);
  }

  async function saveFeature(e: React.FormEvent) {
    e.preventDefault();
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    setBusy(true);
    setError("");
    try {
      const payload = {
        key: fKey.trim(),
        name: fName.trim(),
        description: fDesc.trim(),
        defaultAddonPrice: Math.max(0, Number(fPrice) || 0),
        isActive: fActive,
      };
      if (editingFeature) {
        await api(`/admin/features/${editingFeature._id}`, { method: "PATCH", body: JSON.stringify(payload) }, t);
      } else {
        await api("/admin/features", { method: "POST", body: JSON.stringify(payload) }, t);
      }
      setFeatureModalOpen(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteFeature(f: FeatureItem) {
    if (!confirm(`Delete feature "${f.name}" (${f.key})? It will be removed from all plans.`)) return;
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    setBusy(true);
    setError("");
    try {
      await api(`/admin/features/${f._id}`, { method: "DELETE" }, t);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // ── Plan modal helpers ──
  function openAddPlan() {
    setEditingPlan(null);
    setPCode("");
    setPName("");
    setPBasePrice("0");
    setPCycle("MONTHLY");
    setPMaxBranches("1");
    setPMaxUsers("5");
    setPFeatures([]);
    setPAddons({});
    setPActive(true);
    setPlanModalOpen(true);
  }

  function openEditPlan(p: PlanItem) {
    setEditingPlan(p);
    setPCode(p.code);
    setPName(p.name);
    setPBasePrice(String(p.basePrice ?? 0));
    setPCycle(p.billingCycle || "MONTHLY");
    setPMaxBranches(String(p.maxBranches ?? 1));
    setPMaxUsers(String(p.maxUsers ?? 5));
    setPFeatures(extractFeatureList(p.features));
    const addonMap: Record<string, number> = {};
    (p.addonPricing || []).forEach((a) => {
      addonMap[a.featureKey] = a.price;
    });
    setPAddons(addonMap);
    setPActive(p.isActive);
    setPlanModalOpen(true);
  }

  function toggleBaseFeature(key: string) {
    setPFeatures((prev) => {
      if (prev.includes(key)) {
        return prev.filter((k) => k !== key);
      }
      // If moved to base, remove from optional add-ons
      setPAddons((old) => {
        const copy = { ...old };
        delete copy[key];
        return copy;
      });
      return [...prev, key];
    });
  }

  function togglePlanAddon(key: string, defaultPrice: number) {
    setPAddons((prev) => {
      if (key in prev) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: defaultPrice };
    });
  }

  async function savePlan(e: React.FormEvent) {
    e.preventDefault();
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    setBusy(true);
    setError("");
    try {
      const payload = {
        code: pCode.trim().toUpperCase(),
        name: pName.trim(),
        basePrice: Math.max(0, Number(pBasePrice) || 0),
        billingCycle: pCycle,
        maxBranches: Math.max(1, Number(pMaxBranches) || 1),
        maxUsers: Math.max(1, Number(pMaxUsers) || 1),
        features: pFeatures,
        addonPricing: Object.entries(pAddons).map(([featureKey, price]) => ({
          featureKey,
          price: Math.max(0, Number(price) || 0),
        })),
        isActive: pActive,
      };
      if (editingPlan) {
        await api(`/admin/plans/${editingPlan._id}`, { method: "PATCH", body: JSON.stringify(payload) }, t);
      } else {
        await api("/admin/plans", { method: "POST", body: JSON.stringify(payload) }, t);
      }
      setPlanModalOpen(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePlan(p: PlanItem) {
    if (!confirm(`Delete plan "${p.name}" (${p.code})?`)) return;
    const t = sessionStorage.getItem("sarva_admin_access") || "";
    setBusy(true);
    setError("");
    try {
      await api(`/admin/plans/${p._id}`, { method: "DELETE" }, t);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalShell type="admin">
      <div className="topbar">
        <div>
          <div className="eyebrow">CATALOG &amp; PRICING</div>
          <h1 className="page-title">Subscriptions &amp; Features</h1>
        </div>
        <div className="row">
          <button
            className={`btn ${tab === "plans" ? "" : "secondary"}`}
            onClick={() => setTab("plans")}
          >
            Plans ({plans.length})
          </button>
          <button
            className={`btn ${tab === "features" ? "" : "secondary"}`}
            onClick={() => setTab("features")}
          >
            Features ({features.length})
          </button>
        </div>
      </div>

      {error && <div className="notice" style={{ marginBottom: 16 }}>{error}</div>}

      {/* PLANS TAB */}
      {tab === "plans" && (
        <div className="panel table-wrap">
          <div className="between" style={{ marginBottom: 14 }}>
            <h3 style={{ margin: 0 }}>Subscription Plans</h3>
            <button className="btn" onClick={openAddPlan}>
              + Add Plan
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Plan</th>
                <th>Base Price</th>
                <th>Limits</th>
                <th>Included Features</th>
                <th>Add-ons</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => (
                <tr key={p._id}>
                  <td>
                    <b>{p.name}</b>
                    <div className="muted" style={{ fontSize: 11 }}>{p.code}</div>
                  </td>
                  <td>
                    <b>₹{(p.basePrice ?? 0).toLocaleString("en-IN")}</b>
                    <div className="muted" style={{ fontSize: 11 }}>{p.billingCycle}</div>
                  </td>
                  <td>
                    {p.maxBranches} branch(es) · {p.maxUsers} user(s)
                  </td>
                  <td>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                      {extractFeatureList(p.features).map((fk) => (
                        <span key={fk} className="pill">{fk}</span>
                      ))}
                    </div>
                  </td>
                  <td>{p.addonPricing?.length ?? 0} option(s)</td>
                  <td>
                    <span className={`pill ${p.isActive ? "" : "danger"}`}>
                      {p.isActive ? "ACTIVE" : "INACTIVE"}
                    </span>
                  </td>
                  <td>
                    <div className="row">
                      <button className="btn secondary" onClick={() => openEditPlan(p)}>
                        Edit
                      </button>
                      <button className="btn danger" onClick={() => handleDeletePlan(p)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!plans.length && (
            <p className="muted" style={{ padding: 14, fontSize: 13 }}>
              No subscription plans yet. Click &ldquo;+ Add Plan&rdquo; to create one.
            </p>
          )}
        </div>
      )}

      {/* FEATURES TAB */}
      {tab === "features" && (
        <div className="panel table-wrap">
          <div className="between" style={{ marginBottom: 14 }}>
            <h3 style={{ margin: 0 }}>Feature Catalog</h3>
            <button className="btn" onClick={openAddFeature}>
              + Add Feature
            </button>
          </div>
          <table>
            <thead>
              <tr>
                <th>Feature Key</th>
                <th>Name</th>
                <th>Default Add-on Price</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {features.map((f) => (
                <tr key={f._id}>
                  <td style={{ fontFamily: "monospace", fontWeight: 600 }}>{f.key}</td>
                  <td>
                    <b>{f.name}</b>
                    {f.description && (
                      <div className="muted" style={{ fontSize: 11 }}>{f.description}</div>
                    )}
                  </td>
                  <td>₹{(f.defaultAddonPrice ?? 0).toLocaleString("en-IN")}/mo</td>
                  <td>
                    <span className={`pill ${f.isActive ? "" : "danger"}`}>
                      {f.isActive ? "ACTIVE" : "INACTIVE"}
                    </span>
                  </td>
                  <td>
                    <div className="row">
                      <button className="btn secondary" onClick={() => openEditFeature(f)}>
                        Edit
                      </button>
                      <button className="btn danger" onClick={() => handleDeleteFeature(f)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!features.length && (
            <p className="muted" style={{ padding: 14, fontSize: 13 }}>
              No features added yet. Click &ldquo;+ Add Feature&rdquo; to create one.
            </p>
          )}
        </div>
      )}

      {/* FEATURE MODAL */}
      {featureModalOpen && (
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
          }}
          onClick={() => !busy && setFeatureModalOpen(false)}
        >
          <form
            className="panel"
            style={{ width: "100%", maxWidth: 480 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={saveFeature}
          >
            <h3 style={{ marginTop: 0 }}>
              {editingFeature ? "Edit Feature" : "Add Feature"}
            </h3>

            <div className="field">
              <label>Feature key (e.g. inventory, advancedReports)</label>
              <input
                className="input"
                value={fKey}
                onChange={(e) => setFKey(e.target.value)}
                disabled={Boolean(editingFeature)}
                required
                placeholder="inventory"
              />
            </div>

            <div className="field">
              <label>Display name</label>
              <input
                className="input"
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                required
                placeholder="Inventory Management"
              />
            </div>

            <div className="field">
              <label>Description</label>
              <textarea
                className="input"
                rows={2}
                value={fDesc}
                onChange={(e) => setFDesc(e.target.value)}
                placeholder="Optional short description"
              />
            </div>

            <div className="field">
              <label>Default add-on price (₹/month)</label>
              <input
                className="input"
                type="number"
                min={0}
                value={fPrice}
                onChange={(e) => setFPrice(e.target.value)}
              />
            </div>

            <label className="row" style={{ fontSize: 13, marginBottom: 16 }}>
              <input
                type="checkbox"
                checked={fActive}
                onChange={(e) => setFActive(e.target.checked)}
              />
              Active
            </label>

            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn secondary"
                onClick={() => setFeatureModalOpen(false)}
                disabled={busy}
              >
                Cancel
              </button>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? "Saving..." : "Save Feature"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PLAN MODAL */}
      {planModalOpen && (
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
          }}
          onClick={() => !busy && setPlanModalOpen(false)}
        >
          <form
            className="panel"
            style={{ width: "100%", maxWidth: 680, maxHeight: "90vh", overflowY: "auto" }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={savePlan}
          >
            <h3 style={{ marginTop: 0 }}>
              {editingPlan ? "Edit Subscription Plan" : "Add Subscription Plan"}
            </h3>

            <div className="grid-2">
              <div className="field">
                <label>Plan code (e.g. STARTER)</label>
                <input
                  className="input"
                  value={pCode}
                  onChange={(e) => setPCode(e.target.value.toUpperCase())}
                  disabled={Boolean(editingPlan)}
                  required
                  placeholder="STARTER"
                />
              </div>
              <div className="field">
                <label>Plan name</label>
                <input
                  className="input"
                  value={pName}
                  onChange={(e) => setPName(e.target.value)}
                  required
                  placeholder="Starter Plan"
                />
              </div>
              <div className="field">
                <label>Base price (₹)</label>
                <input
                  className="input"
                  type="number"
                  min={0}
                  value={pBasePrice}
                  onChange={(e) => setPBasePrice(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Billing cycle</label>
                <select
                  className="input"
                  value={pCycle}
                  onChange={(e) => setPCycle(e.target.value as any)}
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="QUARTERLY">Quarterly</option>
                  <option value="YEARLY">Yearly</option>
                </select>
              </div>
              <div className="field">
                <label>Max branches</label>
                <input
                  className="input"
                  type="number"
                  min={1}
                  value={pMaxBranches}
                  onChange={(e) => setPMaxBranches(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Max users</label>
                <input
                  className="input"
                  type="number"
                  min={1}
                  value={pMaxUsers}
                  onChange={(e) => setPMaxUsers(e.target.value)}
                />
              </div>
            </div>

            <div style={{ margin: "12px 0" }}>
              <label style={{ fontSize: 12, fontWeight: 700, display: "block", marginBottom: 8 }}>
                Base Included Features &amp; Optional Add-on Pricing
              </label>
              <div style={{ display: "grid", gap: 8 }}>
                {features.map((f) => {
                  const isBase = pFeatures.includes(f.key);
                  const isAddon = f.key in pAddons;

                  return (
                    <div
                      key={f.key}
                      className="between"
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: 10,
                        padding: "8px 12px",
                        fontSize: 13,
                      }}
                    >
                      <div>
                        <b>{f.name}</b>{" "}
                        <span className="muted" style={{ fontFamily: "monospace", fontSize: 11 }}>
                          ({f.key})
                        </span>
                      </div>

                      <div className="row">
                        <label className="row" style={{ fontSize: 12, gap: 5 }}>
                          <input
                            type="checkbox"
                            checked={isBase}
                            onChange={() => toggleBaseFeature(f.key)}
                          />
                          Base
                        </label>

                        {!isBase && (
                          <>
                            <label className="row" style={{ fontSize: 12, gap: 5 }}>
                              <input
                                type="checkbox"
                                checked={isAddon}
                                onChange={() => togglePlanAddon(f.key, f.defaultAddonPrice)}
                              />
                              Add-on
                            </label>
                            {isAddon && (
                              <input
                                className="input"
                                type="number"
                                min={0}
                                style={{ width: 80, padding: "4px 6px", fontSize: 12 }}
                                value={pAddons[f.key]}
                                onChange={(e) =>
                                  setPAddons((prev) => ({
                                    ...prev,
                                    [f.key]: Math.max(0, Number(e.target.value) || 0),
                                  }))
                                }
                              />
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
                {!features.length && (
                  <p className="muted" style={{ fontSize: 12 }}>
                    Add features in the Features tab first to assign them here.
                  </p>
                )}
              </div>
            </div>

            <label className="row" style={{ fontSize: 13, marginBottom: 16 }}>
              <input
                type="checkbox"
                checked={pActive}
                onChange={(e) => setPActive(e.target.checked)}
              />
              Plan is active
            </label>

            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn secondary"
                onClick={() => setPlanModalOpen(false)}
                disabled={busy}
              >
                Cancel
              </button>
              <button type="submit" className="btn" disabled={busy}>
                {busy ? "Saving..." : "Save Plan"}
              </button>
            </div>
          </form>
        </div>
      )}
    </PortalShell>
  );
}