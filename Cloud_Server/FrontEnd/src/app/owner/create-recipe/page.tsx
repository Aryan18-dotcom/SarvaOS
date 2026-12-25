"use client";

import { useEffect, useState, useMemo, FormEvent } from "react";
import Link from "next/link";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";
import { getToken } from "@clerk/nextjs";

interface BranchOption {
  _id: string;
  name: string;
  code?: string;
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
  ingredients?: {
    inventoryItemId: string;
    name?: string;
    quantity: number;
    unit: string;
  }[];
}

interface IngredientRow {
  inventoryItemId: string;
  name?: string;
  quantity: number;
  unit: string;
}

interface RecipePrepRow {
  prepItemId: string;
  name?: string;
  quantity: number;
  unit: string;
}

interface RecipeRow {
  _id: string;
  menuItemId: { _id: string; name: string; price?: number } | string;
  menuItemName?: string;
  variantName?: string;
  branchId?: { _id: string; name: string } | string;
  ingredients: IngredientRow[];
  prepItems?: RecipePrepRow[];
  estimatedCost?: number;
  updatedAt?: string;
}

const UNIT_FAMILIES: Record<string, string[]> = {
  WEIGHT: ["gm", "kg"], // smallest first
  VOLUME: ["ml", "ltr"], // smallest first
  COUNT: ["pcs", "packet", "cube", "bottle", "box"],
};

function getAllowedUnits(baseUnit?: string): string[] {
  const u = (baseUnit || "").toLowerCase();
  if (["pcs", "packet", "cube", "bottle", "box"].includes(u)) {
    return [u];
  }
  for (const family of Object.values(UNIT_FAMILIES)) {
    if (family.includes(u)) return family;
  }
  return baseUnit ? [baseUnit] : ["pcs"];
}

function getSmallestUnit(baseUnit?: string): string {
  const allowed = getAllowedUnits(baseUnit);
  return allowed[0] || baseUnit || "pcs";
}

export default function RecipesListPage() {
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [prepItems, setPrepItems] = useState<PrepItemOption[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryOption[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [selectedBranch, setSelectedBranch] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Edit Modal state
  const [editingRecipe, setEditingRecipe] = useState<RecipeRow | null>(null);
  const [editVariant, setEditVariant] = useState("");
  const [editIngredients, setEditIngredients] = useState<IngredientRow[]>([]);
  const [editPrepItems, setEditPrepItems] = useState<RecipePrepRow[]>([]);
  const [editSearch, setEditSearch] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);

  // Delete Modal state
  const [deletingRecipe, setDeletingRecipe] = useState<RecipeRow | null>(null);
  const [deletingPrep, setDeletingPrep] = useState<PrepItemOption | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = async (branchId: string) => {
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
    setError("");
    try {
      const qs = branchId && branchId !== "all" ? `?branchId=${branchId}` : "";
      const [recRes, prepRes, invRes, overviewRes]: any[] = await Promise.all([
        api(`/owner/recipes${qs}`, {}, token).catch(() => []),
        api(`/owner/prep-items${qs}`, {}, token).catch(() => []),
        api(`/owner/inventory${qs}`, {}, token).catch(() => []),
        api(`/owner/overview`, {}, token).catch(() => null),
      ]);

      setRecipes(Array.isArray(recRes) ? recRes : recRes?.data || []);
      setPrepItems(Array.isArray(prepRes) ? prepRes : prepRes?.data || []);
      setInventoryItems(Array.isArray(invRes) ? invRes : invRes?.data || []);

      if (overviewRes?.data?.branches) {
        setBranches(overviewRes.data.branches);
      } else if (overviewRes?.branches) {
        setBranches(overviewRes.branches);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load recipes.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(selectedBranch);
  }, [selectedBranch]);

  useEffect(() => {
    if (!editingRecipe && !deletingRecipe && !deletingPrep) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editingRecipe && !saving) closeEditModal();
        if (deletingRecipe && !deleting) setDeletingRecipe(null);
        if (deletingPrep && !deleting) setDeletingPrep(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingRecipe, saving, deletingRecipe, deletingPrep, deleting]);

  const getInventoryBaseUnit = (inventoryItemId: string, fallbackUnit: string) => {
    const match = inventoryItems.find(
      (inv) => String(inv._id) === String(inventoryItemId)
    );
    return match?.unit || fallbackUnit;
  };

  const getPrepBaseUnit = (prepItemId: string, fallbackUnit: string) => {
    const match = prepItems.find((p) => String(p._id) === String(prepItemId));
    return match?.yieldUnit || fallbackUnit;
  };

  const getMenuName = (r: RecipeRow) => {
    if (r.menuItemName) return r.menuItemName;
    if (typeof r.menuItemId === "object" && r.menuItemId?.name) {
      return r.menuItemId.name;
    }
    return "Menu Item";
  };

  const getBranchName = (r: { branchId?: { _id: string; name: string } | string }) => {
    if (typeof r.branchId === "object" && r.branchId?.name) {
      return r.branchId.name;
    }
    const found = branches.find((b) => String(b._id) === String(r.branchId));
    return found?.name || "All / Default";
  };

  const getRecipeBranchId = (r: RecipeRow) => {
    if (typeof r.branchId === "object" && r.branchId?._id) return r.branchId._id;
    return String(r.branchId || "");
  };

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter((r) => {
      const mName = getMenuName(r).toLowerCase();
      const vName = (r.variantName || "").toLowerCase();
      const ingMatch = (r.ingredients || []).some((ing) =>
        (ing.name || "").toLowerCase().includes(q)
      );
      const prepMatch = (r.prepItems || []).some((p) =>
        (p.name || "").toLowerCase().includes(q)
      );
      return mName.includes(q) || vName.includes(q) || ingMatch || prepMatch;
    });
  }, [recipes, search]);

  const totalIngredientsCount = useMemo(
    () =>
      recipes.reduce(
        (sum, r) =>
          sum +
          (Array.isArray(r.ingredients) ? r.ingredients.length : 0) +
          (Array.isArray(r.prepItems) ? r.prepItems.length : 0),
        0
      ),
    [recipes]
  );

  // Branch-scoped options for the Edit modal's "Add ingredient / sauce" picker
  const editBranchInventory = useMemo(() => {
    if (!editingRecipe) return [];
    const targetBranch = getRecipeBranchId(editingRecipe);
    const q = editSearch.trim().toLowerCase();
    return inventoryItems.filter((inv) => {
      const invBranch =
        typeof inv.branchId === "object" ? inv.branchId?._id : inv.branchId;
      const inBranch = !targetBranch || String(invBranch) === String(targetBranch);
      if (!inBranch) return false;
      const alreadyAdded = editIngredients.some(
        (row) => String(row.inventoryItemId) === String(inv._id)
      );
      if (alreadyAdded) return false;
      return !q || inv.name.toLowerCase().includes(q);
    });
  }, [editingRecipe, inventoryItems, editIngredients, editSearch]);

  const editBranchPrepItems = useMemo(() => {
    if (!editingRecipe) return [];
    const targetBranch = getRecipeBranchId(editingRecipe);
    const q = editSearch.trim().toLowerCase();
    return prepItems.filter((p) => {
      const inBranch = !targetBranch || String(p.branchId) === String(targetBranch);
      if (!inBranch) return false;
      const alreadyAdded = editPrepItems.some(
        (row) => String(row.prepItemId) === String(p._id)
      );
      if (alreadyAdded) return false;
      return !q || p.name.toLowerCase().includes(q);
    });
  }, [editingRecipe, prepItems, editPrepItems, editSearch]);

  const openEditModal = (recipe: RecipeRow) => {
    setEditingRecipe(recipe);
    setEditVariant(recipe.variantName || "");
    setEditIngredients(
      (recipe.ingredients || []).map((ing) => ({
        inventoryItemId: String(ing.inventoryItemId),
        name: ing.name,
        quantity: ing.quantity,
        unit: ing.unit,
      }))
    );
    setEditPrepItems(
      (recipe.prepItems || []).map((p) => ({
        prepItemId: String(p.prepItemId),
        name: p.name,
        quantity: p.quantity,
        unit: p.unit,
      }))
    );
    setEditSearch("");
    setEditError("");
  };

  const closeEditModal = () => {
    if (saving) return;
    setEditingRecipe(null);
    setEditError("");
  };

  const addInventoryToEdit = (inv: InventoryOption) => {
    setEditIngredients((prev) => [
      ...prev,
      {
        inventoryItemId: inv._id,
        name: inv.name,
        quantity: 0,
        unit: getSmallestUnit(inv.unit),
      },
    ]);
  };

  const addPrepToEdit = (p: PrepItemOption) => {
    setEditPrepItems((prev) => [
      ...prev,
      {
        prepItemId: p._id,
        name: p.name,
        quantity: 0,
        unit: getSmallestUnit(p.yieldUnit),
      },
    ]);
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingRecipe) return;

    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) {
      setEditError("Session expired. Please refresh the page.");
      return;
    }

    if (editIngredients.length === 0 && editPrepItems.length === 0) {
      setEditError("Keep at least one raw ingredient or in-house prep item.");
      return;
    }

    const validIng = editIngredients.every(
      (ing) => Number.isFinite(Number(ing.quantity)) && Number(ing.quantity) > 0
    );
    const validPrep = editPrepItems.every(
      (p) => Number.isFinite(Number(p.quantity)) && Number(p.quantity) > 0
    );
    if (!validIng || !validPrep) {
      setEditError("Every item must have a quantity greater than 0.");
      return;
    }

    setSaving(true);
    setEditError("");
    try {
      const res: any = await api(
        `/owner/recipes/${editingRecipe._id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            variantName: editVariant.trim(),
            ingredients: editIngredients.map((ing) => ({
              ...ing,
              quantity: Number(ing.quantity),
            })),
            prepItems: editPrepItems.map((p) => ({
              ...p,
              quantity: Number(p.quantity),
            })),
          }),
        },
        token
      );
      const updated = res?.data || res;
      setRecipes((prev) =>
        prev.map((row) =>
          row._id === editingRecipe._id
            ? {
                ...row,
                variantName: updated?.variantName ?? editVariant.trim(),
                ingredients: updated?.ingredients ?? editIngredients,
                prepItems: updated?.prepItems ?? editPrepItems,
                estimatedCost: updated?.estimatedCost ?? row.estimatedCost,
              }
            : row
        )
      );
      setEditingRecipe(null);
    } catch (err: any) {
      setEditError(err?.message || "Failed to update recipe.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deletingRecipe) return;
    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;

    setDeleting(true);
    setError("");
    try {
      await api(
        `/owner/recipes/${deletingRecipe._id}`,
        { method: "DELETE" },
        token
      );
      setRecipes((prev) => prev.filter((row) => row._id !== deletingRecipe._id));
      setDeletingRecipe(null);
    } catch (err: any) {
      setError(err?.message || "Failed to delete recipe.");
      setDeletingRecipe(null);
    } finally {
      setDeleting(false);
    }
  };

  const confirmDeletePrep = async () => {
    if (!deletingPrep) return;
    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;

    setDeleting(true);
    setError("");
    try {
      await api(
        `/owner/prep-items/${deletingPrep._id}`,
        { method: "DELETE" },
        token
      );
      setPrepItems((prev) => prev.filter((p) => p._id !== deletingPrep._id));
      setDeletingPrep(null);
    } catch (err: any) {
      setError(err?.message || "Failed to delete in-house item.");
      setDeletingPrep(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <PortalShell type="owner">
      <div className="topbar">
        <div>
          <div className="eyebrow">OWNER WORKSPACE</div>
          <h1 className="page-title">Recipes & In-House Prep</h1>
        </div>
        <Link
          href="/owner/create-recipe/recipe"
          className="btn primary"
          style={{ textDecoration: "none" }}
        >
          + Create Recipe
        </Link>
      </div>

      {/* KPI Summary */}
      <div
        className="grid-2"
        style={{
          gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
          gap: 16,
          marginBottom: 16,
        }}
      >
        <div className="panel">
          <div className="eyebrow">TOTAL RECIPES</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
            {recipes.length}
          </div>
        </div>
        <div className="panel">
          <div className="eyebrow">IN-HOUSE PREP ITEMS</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
            {prepItems.length}
          </div>
        </div>
        <div className="panel">
          <div className="eyebrow">MAPPED ITEMS</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
            {totalIngredientsCount}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div
        className="panel"
        style={{
          marginBottom: 16,
          display: "flex",
          gap: 12,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <select
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
          className="input"
          style={{ minWidth: 200 }}
        >
          <option value="all">All Branches</option>
          {branches.map((b) => (
            <option key={b._id} value={b._id}>
              {b.name} {b.code ? `(${b.code})` : ""}
            </option>
          ))}
        </select>

        <input
          type="text"
          placeholder="Search menu item, variant, ingredient, or sauce…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input"
          style={{ flex: 1, minWidth: 220 }}
        />
      </div>

      {error && (
        <div
          className="panel"
          style={{
            marginBottom: 16,
            borderColor: "#fecaca",
            background: "#fef2f2",
            color: "#b91c1c",
            padding: 12,
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}

      {/* Menu Recipes Table */}
      <div className="panel" style={{ padding: 0, overflowX: "auto", marginBottom: 20 }}>
        <div style={{ padding: "14px 16px", borderBottom: "1px solid #edf0ed" }}>
          <div className="eyebrow">MENU ITEM RECIPES</div>
        </div>
        {loading ? (
          <p className="muted" style={{ padding: 20, margin: 0 }}>
            Loading recipes…
          </p>
        ) : filteredRecipes.length === 0 ? (
          <p className="muted" style={{ padding: 20, margin: 0 }}>
            No recipes found. Click <b>+ Create Recipe</b> to map menu items to
            your inventory.
          </p>
        ) : (
          <table
            style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
          >
            <thead>
              <tr style={{ borderBottom: "1px solid #edf0ed", textAlign: "left" }}>
                <th style={{ padding: "12px 16px" }}>Menu Item</th>
                <th style={{ padding: "12px 16px" }}>Branch</th>
                <th style={{ padding: "12px 16px" }}>Ingredients & In-House Prep</th>
                <th style={{ padding: "12px 16px" }}>Est. COGS</th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecipes.map((recipe) => (
                <tr key={recipe._id} style={{ borderTop: "1px solid #edf0ed" }}>
                  <td style={{ padding: "14px 16px" }}>
                    <div style={{ fontWeight: 700 }}>{getMenuName(recipe)}</div>
                    {recipe.variantName && (
                      <div className="muted" style={{ fontSize: 12 }}>
                        Variant: {recipe.variantName}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: "14px 16px" }} className="muted">
                    {getBranchName(recipe)}
                  </td>
                  <td style={{ padding: "14px 16px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {(recipe.prepItems || []).map((p, idx) => (
                        <span
                          key={`prep-${p.prepItemId}-${idx}`}
                          style={{
                            display: "inline-block",
                            padding: "3px 10px",
                            borderRadius: 999,
                            background: "#e0f2fe",
                            color: "#0369a1",
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          {p.name || "Prep"}: {p.quantity} {p.unit}
                        </span>
                      ))}
                      {(recipe.ingredients || []).map((ing, idx) => (
                        <span
                          key={`ing-${ing.inventoryItemId}-${idx}`}
                          style={{
                            display: "inline-block",
                            padding: "3px 10px",
                            borderRadius: 999,
                            background: "#f3f5f4",
                            color: "#334155",
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          {ing.name || "Item"}: {ing.quantity} {ing.unit}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ padding: "14px 16px", fontWeight: 600 }}>
                    ₹{Number(recipe.estimatedCost || 0).toFixed(2)}
                  </td>
                  <td
                    style={{
                      padding: "14px 16px",
                      textAlign: "right",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <div
                      style={{
                        display: "inline-flex",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => openEditModal(recipe)}
                        style={{
                          padding: "6px 14px",
                          fontSize: 12,
                          fontWeight: 600,
                          borderRadius: 8,
                          border: "1px solid #d5dcd8",
                          background: "#ffffff",
                          color: "#1e3a2f",
                          cursor: "pointer",
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingRecipe(recipe)}
                        style={{
                          padding: "6px 14px",
                          fontSize: 12,
                          fontWeight: 600,
                          borderRadius: 8,
                          border: "1px solid #fecaca",
                          background: "#fef2f2",
                          color: "#b91c1c",
                          cursor: "pointer",
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* In-House Prep Items Table */}
      <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
        <div
          style={{
            padding: "14px 16px",
            borderBottom: "1px solid #edf0ed",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div className="eyebrow">IN-HOUSE SAUCES / PREP ITEMS</div>
          <Link
            href="/owner/create-recipe/recipe"
            style={{ fontSize: 12, fontWeight: 600, color: "#1e3a2f", textDecoration: "none" }}
          >
            + Add In-House Item
          </Link>
        </div>
        {prepItems.length === 0 ? (
          <p className="muted" style={{ padding: 20, margin: 0 }}>
            No in-house prep items yet. Create sauces or mixes (e.g., Pizza Sauce)
            from <b>+ Create Recipe</b>.
          </p>
        ) : (
          <table
            style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
          >
            <thead>
              <tr style={{ borderBottom: "1px solid #edf0ed", textAlign: "left" }}>
                <th style={{ padding: "12px 16px" }}>Name</th>
                <th style={{ padding: "12px 16px" }}>Batch Yield</th>
                <th style={{ padding: "12px 16px" }}>Raw Ingredients</th>
                <th style={{ padding: "12px 16px" }}>Batch Cost</th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {prepItems.map((p) => (
                <tr key={p._id} style={{ borderTop: "1px solid #edf0ed" }}>
                  <td style={{ padding: "14px 16px", fontWeight: 700 }}>{p.name}</td>
                  <td style={{ padding: "14px 16px" }} className="muted">
                    {p.yieldQty} {p.yieldUnit}
                  </td>
                  <td style={{ padding: "14px 16px" }}>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {(p.ingredients || []).map((ing, idx) => (
                        <span
                          key={`${ing.inventoryItemId}-${idx}`}
                          style={{
                            display: "inline-block",
                            padding: "3px 10px",
                            borderRadius: 999,
                            background: "#f3f5f4",
                            color: "#334155",
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          {ing.name || "Item"}: {ing.quantity} {ing.unit}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ padding: "14px 16px", fontWeight: 600 }}>
                    ₹{Number(p.estimatedBatchCost || 0).toFixed(2)}
                  </td>
                  <td style={{ padding: "14px 16px", textAlign: "right" }}>
                    <button
                      type="button"
                      onClick={() => setDeletingPrep(p)}
                      style={{
                        padding: "6px 14px",
                        fontSize: 12,
                        fontWeight: 600,
                        borderRadius: 8,
                        border: "1px solid #fecaca",
                        background: "#fef2f2",
                        color: "#b91c1c",
                        cursor: "pointer",
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Edit Recipe Modal */}
      {editingRecipe && (
        <div
          onClick={closeEditModal}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            backgroundColor: "rgba(15, 23, 42, 0.35)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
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
              maxWidth: 640,
              maxHeight: "88vh",
              overflowY: "auto",
              background: "#ffffff",
              borderRadius: 16,
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.18)",
              border: "1px solid #edf0ed",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "18px 22px",
                borderBottom: "1px solid #edf0ed",
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: "0.06em",
                    color: "#64748b",
                  }}
                >
                  EDIT RECIPE
                </div>
                <h2 style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 800 }}>
                  {getMenuName(editingRecipe)}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                disabled={saving}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                  background: "#f8fafc",
                  color: "#475569",
                  fontSize: 18,
                  cursor: "pointer",
                }}
              >
                ×
              </button>
            </div>

            <form
              onSubmit={saveEdit}
              style={{ padding: 22, display: "grid", gap: 18 }}
            >
              {editError && (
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
                  {editError}
                </div>
              )}

              <div>
                <label
                  style={{
                    display: "block",
                    fontSize: 12,
                    fontWeight: 600,
                    color: "#475569",
                    marginBottom: 6,
                  }}
                >
                  Variant Name (optional)
                </label>
                <input
                  type="text"
                  className="input"
                  value={editVariant}
                  onChange={(e) => setEditVariant(e.target.value)}
                  placeholder="e.g. Medium, Large"
                  style={{ width: "100%" }}
                />
              </div>

              {/* Current In-House Prep Items */}
              {editPrepItems.length > 0 && (
                <div style={{ display: "grid", gap: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "#0369a1" }}>
                    In-House Prep Items ({editPrepItems.length})
                  </div>
                  {editPrepItems.map((p, idx) => (
                    <div
                      key={`${p.prepItemId}-${idx}`}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1.6fr 1fr 1fr auto",
                        gap: 8,
                        alignItems: "center",
                        padding: 8,
                        borderRadius: 8,
                        background: "#f0f9ff",
                        border: "1px solid #bae6fd",
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 600, color: "#0369a1" }}>
                        {p.name || "In-House Item"}
                      </div>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        className="input"
                        value={p.quantity || ""}
                        placeholder="Qty"
                        onChange={(e) =>
                          setEditPrepItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, quantity: Number(e.target.value) }
                                : row
                            )
                          )
                        }
                        style={{ width: "100%" }}
                      />
                      <select
                        className="input"
                        value={p.unit}
                        onChange={(e) =>
                          setEditPrepItems((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, unit: e.target.value } : row
                            )
                          )
                        }
                        style={{ width: "100%" }}
                      >
                        {Array.from(
                          new Set([
                            ...getAllowedUnits(
                              getPrepBaseUnit(p.prepItemId, p.unit)
                            ),
                            p.unit,
                          ])
                        ).map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setEditPrepItems((prev) => prev.filter((_, i) => i !== idx))
                        }
                        style={{
                          padding: "6px 10px",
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
                  ))}
                </div>
              )}

              {/* Current Raw Ingredients */}
              <div style={{ display: "grid", gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#475569" }}>
                  Raw Ingredients ({editIngredients.length})
                </div>
                {editIngredients.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                    No raw ingredients yet. Use the search box below to add some.
                  </p>
                ) : (
                  editIngredients.map((ing, idx) => (
                    <div
                      key={`${ing.inventoryItemId}-${idx}`}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1.6fr 1fr 1fr auto",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        {ing.name || "Ingredient"}
                      </div>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        className="input"
                        value={ing.quantity || ""}
                        placeholder="Qty"
                        onChange={(e) =>
                          setEditIngredients((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, quantity: Number(e.target.value) }
                                : row
                            )
                          )
                        }
                        style={{ width: "100%" }}
                      />
                      <select
                        className="input"
                        value={ing.unit}
                        onChange={(e) =>
                          setEditIngredients((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, unit: e.target.value } : row
                            )
                          )
                        }
                        style={{ width: "100%" }}
                      >
                        {Array.from(
                          new Set([
                            ...getAllowedUnits(
                              getInventoryBaseUnit(ing.inventoryItemId, ing.unit)
                            ),
                            ing.unit,
                          ])
                        ).map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setEditIngredients((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        style={{
                          padding: "6px 10px",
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

              {/* Quick Add Ingredients / In-House Sauces Picker */}
              <div
                style={{
                  borderTop: "1px solid #edf0ed",
                  paddingTop: 14,
                  display: "grid",
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, color: "#1e3a2f" }}>
                  + Add Ingredient or In-House Sauce
                </div>
                <input
                  type="text"
                  className="input"
                  placeholder="Search raw inventory or in-house sauce to add…"
                  value={editSearch}
                  onChange={(e) => setEditSearch(e.target.value)}
                  style={{ width: "100%" }}
                />
                <div
                  style={{
                    maxHeight: 160,
                    overflowY: "auto",
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                  }}
                >
                  {editBranchPrepItems.map((p) => (
                    <button
                      key={`add-prep-${p._id}`}
                      type="button"
                      onClick={() => addPrepToEdit(p)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 999,
                        border: "1px solid #7dd3fc",
                        background: "#e0f2fe",
                        color: "#0369a1",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      + {p.name} (In-House)
                    </button>
                  ))}
                  {editBranchInventory.map((inv) => (
                    <button
                      key={`add-inv-${inv._id}`}
                      type="button"
                      onClick={() => addInventoryToEdit(inv)}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 999,
                        border: "1px solid #d5dcd8",
                        background: "#f8fafc",
                        color: "#334155",
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      + {inv.name} ({inv.quantity} {inv.unit})
                    </button>
                  ))}
                  {editBranchPrepItems.length === 0 &&
                    editBranchInventory.length === 0 && (
                      <span className="muted" style={{ fontSize: 12 }}>
                        No more matching items to add.
                      </span>
                    )}
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 10,
                  marginTop: 6,
                  paddingTop: 14,
                  borderTop: "1px solid #edf0ed",
                }}
              >
                <button
                  type="button"
                  onClick={closeEditModal}
                  disabled={saving}
                  style={{
                    padding: "9px 18px",
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: "1px solid #d5dcd8",
                    background: "#ffffff",
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="btn primary"
                  disabled={saving}
                  style={{
                    padding: "9px 20px",
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                  }}
                >
                  {saving ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Recipe Confirmation Modal */}
      {deletingRecipe && (
        <div
          onClick={() => !deleting && setDeletingRecipe(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            backgroundColor: "rgba(15, 23, 42, 0.35)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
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
              maxWidth: 420,
              background: "#ffffff",
              borderRadius: 16,
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.18)",
              border: "1px solid #edf0ed",
              overflow: "hidden",
            }}
          >
            <div style={{ padding: 22 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  color: "#b91c1c",
                }}
              >
                CONFIRM DELETE
              </div>
              <h2 style={{ margin: "2px 0 12px", fontSize: 18, fontWeight: 800 }}>
                Delete Recipe
              </h2>
              <p style={{ margin: 0, fontSize: 14, color: "#334155", lineHeight: 1.55 }}>
                Are you sure you want to delete the recipe for{" "}
                <strong style={{ color: "#0f172a" }}>
                  {getMenuName(deletingRecipe)}
                </strong>
                {deletingRecipe.variantName
                  ? ` (${deletingRecipe.variantName})`
                  : ""}
                ? This action cannot be undone.
              </p>

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 10,
                  marginTop: 22,
                  paddingTop: 14,
                  borderTop: "1px solid #edf0ed",
                }}
              >
                <button
                  type="button"
                  onClick={() => setDeletingRecipe(null)}
                  disabled={deleting}
                  style={{
                    padding: "9px 18px",
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: "1px solid #d5dcd8",
                    background: "#ffffff",
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDelete}
                  disabled={deleting}
                  style={{
                    padding: "9px 20px",
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: "1px solid #dc2626",
                    background: "#dc2626",
                    color: "#ffffff",
                    cursor: deleting ? "not-allowed" : "pointer",
                    opacity: deleting ? 0.7 : 1,
                  }}
                >
                  {deleting ? "Deleting…" : "Delete Recipe"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete In-House Prep Item Modal */}
      {deletingPrep && (
        <div
          onClick={() => !deleting && setDeletingPrep(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            backgroundColor: "rgba(15, 23, 42, 0.35)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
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
              maxWidth: 420,
              background: "#ffffff",
              borderRadius: 16,
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.18)",
              border: "1px solid #edf0ed",
              overflow: "hidden",
            }}
          >
            <div style={{ padding: 22 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  color: "#b91c1c",
                }}
              >
                CONFIRM DELETE
              </div>
              <h2 style={{ margin: "2px 0 12px", fontSize: 18, fontWeight: 800 }}>
                Delete In-House Item
              </h2>
              <p style={{ margin: 0, fontSize: 14, color: "#334155", lineHeight: 1.55 }}>
                Delete <strong style={{ color: "#0f172a" }}>{deletingPrep.name}</strong>?
                Make sure no menu recipes still reference it.
              </p>
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 10,
                  marginTop: 22,
                  paddingTop: 14,
                  borderTop: "1px solid #edf0ed",
                }}
              >
                <button
                  type="button"
                  onClick={() => setDeletingPrep(null)}
                  disabled={deleting}
                  style={{
                    padding: "9px 18px",
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: "1px solid #d5dcd8",
                    background: "#ffffff",
                    color: "#334155",
                    cursor: "pointer",
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDeletePrep}
                  disabled={deleting}
                  style={{
                    padding: "9px 20px",
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                    border: "1px solid #dc2626",
                    background: "#dc2626",
                    color: "#ffffff",
                    cursor: deleting ? "not-allowed" : "pointer",
                    opacity: deleting ? 0.7 : 1,
                  }}
                >
                  {deleting ? "Deleting…" : "Delete Item"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PortalShell>
  );
}