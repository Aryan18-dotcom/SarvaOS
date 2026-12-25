"use client";

import { useEffect, useState, useMemo, FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";
import { getToken } from "@clerk/nextjs";

interface BranchOption {
  _id: string;
  name: string;
  code?: string;
}

interface MenuItemOption {
  _id: string;
  name: string;
  price?: number;
  variants?: { name: string; price: number }[];
}

interface InventoryOption {
  _id: string;
  name: string;
  quantity: number;
  unit: string;
  branchId: { _id: string; name: string } | string;
}

interface PrepItemOption {
  _id: string;
  name: string;
  yieldQty: number;
  yieldUnit: string;
  estimatedBatchCost?: number;
  branchId: string;
}

interface SelectedIngredient {
  id: string; // inventoryItemId or prepItemId
  type: "INVENTORY" | "PREP";
  name: string;
  stockLabel: string;
  quantity: string;
  unit: string;
  allowedUnits: string[];
}

const UNIT_FAMILIES: Record<string, string[]> = {
  WEIGHT: ["gm", "kg"], // smallest first!
  VOLUME: ["ml", "ltr"], // smallest first!
  COUNT: ["pcs", "packet", "cube", "bottle", "box"],
};

function getAllowedUnits(unit?: string): string[] {
  const u = (unit || "").toLowerCase();
  for (const family of Object.values(UNIT_FAMILIES)) {
    if (family.includes(u)) return family;
  }
  return unit ? [unit] : ["pcs"];
}

function getSmallestUnit(unit?: string): string {
  const allowed = getAllowedUnits(unit);
  return allowed[0] || unit || "pcs";
}

export default function CreateRecipeFormPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"MENU" | "PREP">("MENU");

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemOption[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryOption[]>([]);
  const [prepItems, setPrepItems] = useState<PrepItemOption[]>([]);

  const [branchId, setBranchId] = useState("");
  const [menuItemId, setMenuItemId] = useState("");
  const [variantName, setVariantName] = useState("");

  // In-house prep fields
  const [prepName, setPrepName] = useState("");
  const [yieldQty, setYieldQty] = useState("1000");
  const [yieldUnit, setYieldUnit] = useState("ml");

  const [selectedRows, setSelectedRows] = useState<SelectedIngredient[]>([]);

  // Searchable Multi-Select Modal
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const init = async () => {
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

      setLoading(true);
      try {
        const [overviewRes, menuRes, invRes, prepRes]: any[] = await Promise.all([
          api("/owner/overview", {}, token).catch(() => null),
          api("/owner/menu", {}, token).catch(() => []),
          api("/owner/inventory", {}, token).catch(() => []),
          api("/owner/prep-items", {}, token).catch(() => []),
        ]);

        const branchList: BranchOption[] =
          overviewRes?.data?.branches || overviewRes?.branches || [];
        setBranches(branchList);
        if (branchList.length > 0) setBranchId(branchList[0]._id);

        setMenuItems(Array.isArray(menuRes) ? menuRes : menuRes?.data || []);
        setInventoryItems(Array.isArray(invRes) ? invRes : invRes?.data || []);
        setPrepItems(Array.isArray(prepRes) ? prepRes : prepRes?.data || []);
      } catch (err: any) {
        setError(err?.message || "Failed to load data.");
      } finally {
        setLoading(false);
      }
    };
    init();
  }, []);

  const selectedMenuItem = useMemo(
    () => menuItems.find((m) => m._id === menuItemId) || null,
    [menuItems, menuItemId]
  );

  const branchInventory = useMemo(() => {
    if (!branchId) return inventoryItems;
    return inventoryItems.filter((item) => {
      const id = typeof item.branchId === "object" ? item.branchId?._id : item.branchId;
      return String(id) === String(branchId);
    });
  }, [inventoryItems, branchId]);

  const branchPrepItems = useMemo(() => {
    if (!branchId) return prepItems;
    return prepItems.filter((p) => String(p.branchId) === String(branchId));
  }, [prepItems, branchId]);

  const togglePick = (item: SelectedIngredient) => {
    setSelectedRows((prev) => {
      const exists = prev.some((r) => r.id === item.id && r.type === item.type);
      if (exists) return prev.filter((r) => !(r.id === item.id && r.type === item.type));
      return [...prev, item];
    });
  };

  const isPicked = (id: string, type: "INVENTORY" | "PREP") =>
    selectedRows.some((r) => r.id === id && r.type === type);

  const pickerInventoryList = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return branchInventory;
    return branchInventory.filter((i) => i.name.toLowerCase().includes(q));
  }, [branchInventory, pickerSearch]);

  const pickerPrepList = useMemo(() => {
    if (mode === "PREP") return []; // raw ingredients only inside in-house sauces
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return branchPrepItems;
    return branchPrepItems.filter((p) => p.name.toLowerCase().includes(q));
  }, [branchPrepItems, pickerSearch, mode]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return setError("Session expired. Please refresh.");
    if (!branchId) return setError("Please select a branch.");
    if (selectedRows.length === 0) return setError("Select at least one ingredient.");

    const invalidQty = selectedRows.some(
      (r) => !Number.isFinite(Number(r.quantity)) || Number(r.quantity) <= 0
    );
    if (invalidQty) return setError("Enter a valid quantity > 0 for every selected item.");

    setSubmitting(true);
    try {
      const rawIngredients = selectedRows
        .filter((r) => r.type === "INVENTORY")
        .map((r) => ({
          inventoryItemId: r.id,
          name: r.name,
          quantity: Number(r.quantity),
          unit: r.unit,
        }));

      if (mode === "PREP") {
        if (!prepName.trim()) {
          setSubmitting(false);
          return setError("Enter a name for the in-house sauce/item.");
        }
        const res: any = await api(
          "/owner/prep-items",
          {
            method: "POST",
            body: JSON.stringify({
              branchId,
              name: prepName.trim(),
              yieldQty: Number(yieldQty) || 1000,
              yieldUnit,
              ingredients: rawIngredients,
            }),
          },
          token
        );
        const created = res?.data || res;
        if (created?._id) setPrepItems((prev) => [...prev, created]);
        setPrepName("");
        setSelectedRows([]);
        setMode("MENU");
      } else {
        if (!menuItemId) {
          setSubmitting(false);
          return setError("Please select a menu item.");
        }
        const usedPrepItems = selectedRows
          .filter((r) => r.type === "PREP")
          .map((r) => ({
            prepItemId: r.id,
            name: r.name,
            quantity: Number(r.quantity),
            unit: r.unit,
          }));

        await api(
          "/owner/recipes",
          {
            method: "POST",
            body: JSON.stringify({
              branchId,
              menuItemId,
              menuItemName: selectedMenuItem?.name || "",
              variantName: variantName.trim(),
              ingredients: rawIngredients,
              prepItems: usedPrepItems,
            }),
          },
          token
        );
        router.push("/owner/create-recipe");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to save.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PortalShell type="owner">
      <div className="topbar">
        <div>
          <div className="eyebrow">
            <Link href="/owner/create-recipe" style={{ textDecoration: "none" }}>
              ← CREATE RECIPE
            </Link>
          </div>
          <h1 className="page-title">
            {mode === "MENU" ? "New Menu Recipe" : "New In-House Prep / Sauce"}
          </h1>
        </div>
      </div>

      {/* Mode Switcher */}
      <div style={{ display: "inline-flex", gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          onClick={() => {
            setMode("MENU");
            setSelectedRows([]);
          }}
          style={{
            padding: "8px 16px",
            borderRadius: 999,
            border: "1px solid #d5dcd8",
            background: mode === "MENU" ? "#1e3a2f" : "#fff",
            color: mode === "MENU" ? "#fff" : "#334155",
            fontWeight: 600,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          Menu Item Recipe
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("PREP");
            setSelectedRows([]);
          }}
          style={{
            padding: "8px 16px",
            borderRadius: 999,
            border: "1px solid #d5dcd8",
            background: mode === "PREP" ? "#1e3a2f" : "#fff",
            color: mode === "PREP" ? "#fff" : "#334155",
            fontWeight: 600,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          + In-House Sauce / Prep
        </button>
      </div>

      <div className="panel" style={{ maxWidth: 800 }}>
        {loading ? (
          <p className="muted" style={{ margin: 0 }}>
            Loading menu and inventory…
          </p>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "grid", gap: 18 }}>
            {error && (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: 8,
                  border: "1px solid #fecaca",
                  background: "#fef2f2",
                  color: "#b91c1c",
                  fontSize: 13,
                }}
              >
                {error}
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
              <div>
                <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Branch *
                </label>
                <select
                  className="input"
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setSelectedRows([]);
                  }}
                  style={{ width: "100%" }}
                >
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name} {b.code ? `(${b.code})` : ""}
                    </option>
                  ))}
                </select>
              </div>

              {mode === "MENU" ? (
                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    Menu Item *
                  </label>
                  <select
                    className="input"
                    value={menuItemId}
                    onChange={(e) => {
                      setMenuItemId(e.target.value);
                      setVariantName("");
                    }}
                    required
                    style={{ width: "100%" }}
                  >
                    <option value="">— Select menu item —</option>
                    {menuItems.map((m) => (
                      <option key={m._id} value={m._id}>
                        {m.name} {m.price !== undefined ? `(₹${m.price})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    In-House Item Name *
                  </label>
                  <input
                    className="input"
                    placeholder="e.g. Pizza Sauce, Tomato Puree"
                    value={prepName}
                    onChange={(e) => setPrepName(e.target.value)}
                    required
                    style={{ width: "100%" }}
                  />
                </div>
              )}
            </div>

            {mode === "MENU" && selectedMenuItem?.variants && selectedMenuItem.variants.length > 0 && (
              <div>
                <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Variant / Size (optional)
                </label>
                <select
                  className="input"
                  value={variantName}
                  onChange={(e) => setVariantName(e.target.value)}
                  style={{ width: "100%" }}
                >
                  <option value="">All / Base item</option>
                  {selectedMenuItem.variants.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} (₹{v.price})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {mode === "PREP" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    Batch Yield Quantity *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    className="input"
                    value={yieldQty}
                    onChange={(e) => setYieldQty(e.target.value)}
                    style={{ width: "100%" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    Yield Unit *
                  </label>
                  <select
                    className="input"
                    value={yieldUnit}
                    onChange={(e) => setYieldUnit(e.target.value)}
                    style={{ width: "100%" }}
                  >
                    <option value="ml">ml</option>
                    <option value="gm">gm</option>
                    <option value="pcs">pcs</option>
                  </select>
                </div>
              </div>
            )}

            {/* Selected Ingredients Header + Multi-Select Trigger */}
            <div style={{ display: "grid", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <label style={{ fontSize: 13, fontWeight: 700 }}>
                  Selected Ingredients ({selectedRows.length}) *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPickerSearch("");
                    setPickerOpen(true);
                  }}
                  style={{
                    padding: "7px 14px",
                    fontSize: 12,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: "1px solid #1e3a2f",
                    background: "#f3f6f4",
                    color: "#1e3a2f",
                    cursor: "pointer",
                  }}
                >
                  + Search & Pick Multiple
                </button>
              </div>

              {selectedRows.length === 0 ? (
                <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                  Click <b>+ Search & Pick Multiple</b> to quickly select multiple ingredients or in-house sauces.
                </p>
              ) : (
                selectedRows.map((row) => (
                  <div
                    key={`${row.type}-${row.id}`}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "2fr 1fr 1fr auto",
                      gap: 10,
                      alignItems: "center",
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "1px solid #edf0ed",
                      background: row.type === "PREP" ? "#f8fafc" : "#fff",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        {row.name}{" "}
                        {row.type === "PREP" && (
                          <span
                            style={{
                              fontSize: 10,
                              padding: "2px 6px",
                              borderRadius: 999,
                              background: "#e0f2fe",
                              color: "#0369a1",
                              marginLeft: 6,
                            }}
                          >
                            IN-HOUSE
                          </span>
                        )}
                      </div>
                      <div className="muted" style={{ fontSize: 11 }}>
                        {row.stockLabel}
                      </div>
                    </div>

                    <input
                      type="number"
                      min="0.01"
                      step="any"
                      className="input"
                      placeholder="Qty"
                      value={row.quantity}
                      onChange={(e) =>
                        setSelectedRows((prev) =>
                          prev.map((r) =>
                            r.id === row.id && r.type === row.type
                              ? { ...r, quantity: e.target.value }
                              : r
                          )
                        )
                      }
                      required
                      style={{ width: "100%" }}
                    />

                    <select
                      className="input"
                      value={row.unit}
                      onChange={(e) =>
                        setSelectedRows((prev) =>
                          prev.map((r) =>
                            r.id === row.id && r.type === row.type
                              ? { ...r, unit: e.target.value }
                              : r
                          )
                        )
                      }
                      style={{ width: "100%" }}
                    >
                      {row.allowedUnits.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => togglePick(row)}
                      style={{
                        padding: "7px 11px",
                        borderRadius: 8,
                        border: "1px solid #fecaca",
                        background: "#fef2f2",
                        color: "#b91c1c",
                        cursor: "pointer",
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
                paddingTop: 14,
                borderTop: "1px solid #edf0ed",
              }}
            >
              <Link
                href="/owner/create-recipe"
                style={{
                  padding: "9px 18px",
                  fontSize: 13,
                  fontWeight: 600,
                  borderRadius: 8,
                  border: "1px solid #d5dcd8",
                  background: "#fff",
                  color: "#334155",
                  textDecoration: "none",
                }}
              >
                Cancel
              </Link>
              <button type="submit" className="btn primary" disabled={submitting}>
                {submitting
                  ? "Saving…"
                  : mode === "PREP"
                  ? "Save In-House Item"
                  : "Save Recipe"}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Searchable Multi-Select Ingredient Picker Modal */}
      {pickerOpen && (
        <div
          onClick={() => setPickerOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            backgroundColor: "rgba(15, 23, 42, 0.35)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 520,
              maxHeight: "80vh",
              display: "flex",
              flexDirection: "column",
              background: "#fff",
              borderRadius: 16,
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.18)",
              overflow: "hidden",
            }}
          >
            <div style={{ padding: "16px 20px", borderBottom: "1px solid #edf0ed" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
                  Select Ingredients
                </h2>
                <button
                  type="button"
                  onClick={() => setPickerOpen(false)}
                  style={{ border: "none", background: "transparent", fontSize: 20, cursor: "pointer" }}
                >
                  ×
                </button>
              </div>
              <input
                type="text"
                autoFocus
                className="input"
                placeholder="Search cheese, sauce, flour…"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                style={{ width: "100%", marginTop: 12 }}
              />
            </div>

            <div style={{ overflowY: "auto", padding: 14, display: "grid", gap: 8 }}>
              {pickerPrepList.length > 0 && (
                <>
                  <div className="eyebrow" style={{ marginTop: 4 }}>
                    IN-HOUSE SAUCES / PREP
                  </div>
                  {pickerPrepList.map((p) => {
                    const checked = isPicked(p._id, "PREP");
                    const smallest = getSmallestUnit(p.yieldUnit);
                    return (
                      <label
                        key={p._id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          padding: "10px 12px",
                          borderRadius: 10,
                          border: `1px solid ${checked ? "#0369a1" : "#edf0ed"}`,
                          background: checked ? "#f0f9ff" : "#fff",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            togglePick({
                              id: p._id,
                              type: "PREP",
                              name: p.name,
                              stockLabel: `Batch yield: ${p.yieldQty} ${p.yieldUnit}`,
                              quantity: "",
                              unit: smallest,
                              allowedUnits: getAllowedUnits(p.yieldUnit),
                            })
                          }
                        />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
                          <div className="muted" style={{ fontSize: 11 }}>
                            In-house • Default unit: {smallest}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </>
              )}

              <div className="eyebrow" style={{ marginTop: 6 }}>
                RAW INVENTORY
              </div>
              {pickerInventoryList.map((inv) => {
                const checked = isPicked(inv._id, "INVENTORY");
                const smallest = getSmallestUnit(inv.unit);
                return (
                  <label
                    key={inv._id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: `1px solid ${checked ? "#1e3a2f" : "#edf0ed"}`,
                      background: checked ? "#f3f6f4" : "#fff",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        togglePick({
                          id: inv._id,
                          type: "INVENTORY",
                          name: inv.name,
                          stockLabel: `Stock: ${inv.quantity} ${inv.unit}`,
                          quantity: "",
                          unit: smallest,
                          allowedUnits: getAllowedUnits(inv.unit),
                        })
                      }
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{inv.name}</div>
                      <div className="muted" style={{ fontSize: 11 }}>
                        Stock: {inv.quantity} {inv.unit} • Default unit: {smallest}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div
              style={{
                padding: "12px 20px",
                borderTop: "1px solid #edf0ed",
                display: "flex",
                justifyContent: "flex-end",
              }}
            >
              <button
                type="button"
                className="btn primary"
                onClick={() => setPickerOpen(false)}
              >
                Done ({selectedRows.length} selected)
              </button>
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}