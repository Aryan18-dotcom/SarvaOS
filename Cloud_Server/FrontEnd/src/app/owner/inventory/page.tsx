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

interface InventoryRow {
  _id: string;
  localId: string;
  branchId: { _id: string; name: string; code?: string } | string;
  name: string;
  quantity: number;
  unit: string;
  unitFamily?: "WEIGHT" | "VOLUME" | "COUNT";
  lowStockThreshold?: number;
  costPerUnit?: number;
  updatedAt?: string;
}

interface PrepItemRow {
  _id: string;
  branchId: { _id: string; name: string; code?: string } | string;
  name: string;
  quantity?: number;
  lowStockThreshold?: number;
  yieldQty: number;
  yieldUnit: string;
  estimatedBatchCost?: number;
  ingredients?: {
    inventoryItemId: string;
    name?: string;
    quantity: number;
    unit: string;
  }[];
  updatedAt?: string;
}

const COMMON_UNITS = [
  { value: "kg", label: "Kilogram (kg)" },
  { value: "gm", label: "Gram (gm)" },
  { value: "ltr", label: "Liter (ltr)" },
  { value: "ml", label: "Milliliter (ml)" },
  { value: "pcs", label: "Pieces (pcs)" },
  { value: "packet", label: "Packet" },
  { value: "cube", label: "Cube" },
  { value: "bottle", label: "Bottle" },
  { value: "box", label: "Box" },
];

export default function InventoryPage() {
  const [items, setItems] = useState<InventoryRow[]>([]);
  const [prepItems, setPrepItems] = useState<PrepItemRow[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [selectedBranch, setSelectedBranch] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Modal Edit state (Raw Inventory)
  const [editingItem, setEditingItem] = useState<InventoryRow | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    quantity: "",
    unit: "pcs",
    lowStockThreshold: "5",
    costPerUnit: "0",
  });
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);

  // Modal Edit state (In-House Prep Item)
  const [editingPrep, setEditingPrep] = useState<PrepItemRow | null>(null);
  const [editPrepForm, setEditPrepForm] = useState({
    name: "",
    quantity: "",
    lowStockThreshold: "100",
    yieldQty: "",
    yieldUnit: "ml",
  });
  const [editPrepError, setEditPrepError] = useState("");
  const [savingPrep, setSavingPrep] = useState(false);

  // Modal Delete state
  const [deletingItem, setDeletingItem] = useState<InventoryRow | null>(null);
  const [deletingPrep, setDeletingPrep] = useState<PrepItemRow | null>(null);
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
      const [invRes, prepRes, overviewRes]: any[] = await Promise.all([
        api(`/owner/inventory${qs}`, {}, token),
        api(`/owner/prep-items${qs}`, {}, token).catch(() => []),
        api(`/owner/overview`, {}, token).catch(() => null),
      ]);

      setItems(Array.isArray(invRes) ? invRes : invRes?.data || []);
      setPrepItems(Array.isArray(prepRes) ? prepRes : prepRes?.data || []);

      if (overviewRes?.data?.branches) {
        setBranches(overviewRes.data.branches);
      } else if (overviewRes?.branches) {
        setBranches(overviewRes.branches);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load inventory.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(selectedBranch);
  }, [selectedBranch]);

  // Close active modal on Escape key
  useEffect(() => {
    if (!editingItem && !editingPrep && !deletingItem && !deletingPrep) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editingItem && !saving) closeEditModal();
        if (editingPrep && !savingPrep) closeEditPrepModal();
        if (deletingItem && !deleting) closeDeleteModal();
        if (deletingPrep && !deleting) setDeletingPrep(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingItem, saving, editingPrep, savingPrep, deletingItem, deletingPrep, deleting]);

  const getBranchName = (branchRef: { _id: string; name: string } | string) => {
    if (typeof branchRef === "object" && branchRef?.name) {
      return branchRef.name;
    }
    const found = branches.find((b) => String(b._id) === String(branchRef));
    return found?.name || "Branch";
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const branchName = getBranchName(item.branchId);
      return (
        item.name.toLowerCase().includes(q) ||
        item.unit.toLowerCase().includes(q) ||
        branchName.toLowerCase().includes(q)
      );
    });
  }, [items, search, branches]);

  const filteredPrepItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return prepItems;
    return prepItems.filter((p) => {
      const branchName = getBranchName(p.branchId);
      const ingMatch = (p.ingredients || []).some((ing) =>
        (ing.name || "").toLowerCase().includes(q)
      );
      return (
        p.name.toLowerCase().includes(q) ||
        p.yieldUnit.toLowerCase().includes(q) ||
        branchName.toLowerCase().includes(q) ||
        ingMatch
      );
    });
  }, [prepItems, search, branches]);

  const lowStockCount = useMemo(() => {
    const rawLow = items.filter(
      (i) => Number(i.quantity) <= Number(i.lowStockThreshold ?? 5)
    ).length;
    const prepLow = prepItems.filter(
      (p) => Number(p.quantity ?? 0) <= Number(p.lowStockThreshold ?? 100)
    ).length;
    return rawLow + prepLow;
  }, [items, prepItems]);

  const openEditModal = (item: InventoryRow) => {
    setEditingItem(item);
    setEditForm({
      name: item.name,
      quantity: String(item.quantity),
      unit: item.unit || "pcs",
      lowStockThreshold: String(item.lowStockThreshold ?? 5),
      costPerUnit: String(item.costPerUnit ?? 0),
    });
    setEditError("");
  };

  const closeEditModal = () => {
    if (saving) return;
    setEditingItem(null);
    setEditError("");
  };

  const openEditPrepModal = (p: PrepItemRow) => {
    setEditingPrep(p);
    setEditPrepForm({
      name: p.name,
      quantity: String(p.quantity ?? p.yieldQty ?? 0),
      lowStockThreshold: String(p.lowStockThreshold ?? 100),
      yieldQty: String(p.yieldQty ?? 1000),
      yieldUnit: p.yieldUnit || "ml",
    });
    setEditPrepError("");
  };

  const closeEditPrepModal = () => {
    if (savingPrep) return;
    setEditingPrep(null);
    setEditPrepError("");
  };

  const openDeleteModal = (item: InventoryRow) => {
    setDeletingItem(item);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeletingItem(null);
  };

  const saveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;

    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) {
      setEditError("Session expired. Please refresh the page.");
      return;
    }

    const qty = Number(editForm.quantity);
    const threshold = Number(editForm.lowStockThreshold);
    const cost = Number(editForm.costPerUnit);

    if (!editForm.name.trim()) {
      setEditError("Item name is required.");
      return;
    }
    if (!Number.isFinite(qty) || qty < 0) {
      setEditError("Enter a valid non-negative quantity.");
      return;
    }
    if (!Number.isFinite(threshold) || threshold < 0) {
      setEditError("Low stock threshold must be 0 or greater.");
      return;
    }
    if (!Number.isFinite(cost) || cost < 0) {
      setEditError("Cost per unit must be 0 or greater.");
      return;
    }

    setSaving(true);
    setEditError("");
    try {
      const res: any = await api(
        `/owner/inventory/${editingItem._id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: editForm.name.trim(),
            quantity: qty,
            unit: editForm.unit.trim() || "pcs",
            lowStockThreshold: threshold,
            costPerUnit: cost,
          }),
        },
        token
      );
      const updated = res?.data || res;
      setItems((prev) =>
        prev.map((row) =>
          row._id === editingItem._id
            ? {
                ...row,
                name: updated?.name ?? editForm.name.trim(),
                quantity: updated?.quantity ?? qty,
                unit: updated?.unit ?? editForm.unit.trim(),
                unitFamily: updated?.unitFamily ?? row.unitFamily,
                lowStockThreshold: updated?.lowStockThreshold ?? threshold,
                costPerUnit: updated?.costPerUnit ?? cost,
              }
            : row
        )
      );
      setEditingItem(null);
    } catch (err: any) {
      setEditError(err?.message || "Failed to update inventory item.");
    } finally {
      setSaving(false);
    }
  };

  const saveEditPrep = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPrep) return;

    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) {
      setEditPrepError("Session expired. Please refresh the page.");
      return;
    }

    const qty = Number(editPrepForm.quantity);
    const threshold = Number(editPrepForm.lowStockThreshold);
    const yQty = Number(editPrepForm.yieldQty);

    if (!editPrepForm.name.trim()) {
      setEditPrepError("Item name is required.");
      return;
    }
    if (!Number.isFinite(qty) || qty < 0) {
      setEditPrepError("Enter a valid non-negative stock quantity.");
      return;
    }
    if (!Number.isFinite(threshold) || threshold < 0) {
      setEditPrepError("Low stock threshold must be 0 or greater.");
      return;
    }
    if (!Number.isFinite(yQty) || yQty <= 0) {
      setEditPrepError("Batch yield must be greater than 0.");
      return;
    }

    setSavingPrep(true);
    setEditPrepError("");
    try {
      const res: any = await api(
        `/owner/prep-items/${editingPrep._id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: editPrepForm.name.trim(),
            quantity: qty,
            lowStockThreshold: threshold,
            yieldQty: yQty,
            yieldUnit: editPrepForm.yieldUnit.trim() || "ml",
          }),
        },
        token
      );
      const updated = res?.data || res;
      setPrepItems((prev) =>
        prev.map((row) =>
          row._id === editingPrep._id
            ? {
                ...row,
                name: updated?.name ?? editPrepForm.name.trim(),
                quantity: updated?.quantity ?? qty,
                lowStockThreshold: updated?.lowStockThreshold ?? threshold,
                yieldQty: updated?.yieldQty ?? yQty,
                yieldUnit: updated?.yieldUnit ?? editPrepForm.yieldUnit.trim(),
              }
            : row
        )
      );
      setEditingPrep(null);
    } catch (err: any) {
      setEditPrepError(err?.message || "Failed to update in-house item.");
    } finally {
      setSavingPrep(false);
    }
  };

  const confirmDelete = async () => {
    if (!deletingItem) return;
    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;

    setDeleting(true);
    setError("");
    try {
      await api(
        `/owner/inventory/${deletingItem._id}`,
        { method: "DELETE" },
        token
      );
      setItems((prev) => prev.filter((row) => row._id !== deletingItem._id));
      setDeletingItem(null);
    } catch (err: any) {
      setError(err?.message || "Failed to delete inventory item.");
      setDeletingItem(null);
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
          <h1 className="page-title">Inventory</h1>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link
            href="/owner/create-recipe/recipe"
            className="btn"
            style={{
              textDecoration: "none",
              border: "1px solid #d5dcd8",
              background: "#fff",
              color: "#1e3a2f",
            }}
          >
            + In-House Prep
          </Link>
          <Link
            href="/owner/inventory/create"
            className="btn primary"
            style={{ textDecoration: "none" }}
          >
            + Add Inventory
          </Link>
        </div>
      </div>

      {/* KPI Summary */}
      <div
        className="grid-2"
        style={{
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 16,
          marginBottom: 16,
        }}
      >
        <div className="panel">
          <div className="eyebrow">RAW INVENTORY</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
            {items.length}
          </div>
        </div>
        <div className="panel">
          <div className="eyebrow">IN-HOUSE PREP ITEMS</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
            {prepItems.length}
          </div>
        </div>
        <div className="panel">
          <div className="eyebrow">BRANCHES COVERED</div>
          <div style={{ fontSize: 24, fontWeight: 800, marginTop: 6 }}>
            {selectedBranch === "all" ? branches.length || "All" : "1"}
          </div>
        </div>
        <div className="panel">
          <div className="eyebrow">LOW STOCK ALERTS</div>
          <div
            style={{
              fontSize: 24,
              fontWeight: 800,
              marginTop: 6,
              color: lowStockCount > 0 ? "#b91c1c" : "inherit",
            }}
          >
            {lowStockCount}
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
          placeholder="Search raw item, in-house sauce, unit, or branch…"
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

      {/* Raw Inventory Table */}
      <div
        className="panel"
        style={{ padding: 0, overflowX: "auto", marginBottom: 20 }}
      >
        <div style={{ padding: "14px 16px", borderBottom: "1px solid #edf0ed" }}>
          <div className="eyebrow">RAW INVENTORY</div>
        </div>
        {loading ? (
          <p className="muted" style={{ padding: 20, margin: 0 }}>
            Loading inventory…
          </p>
        ) : filteredItems.length === 0 ? (
          <p className="muted" style={{ padding: 20, margin: 0 }}>
            No raw inventory records found. Click <b>+ Add Inventory</b> to
            create one.
          </p>
        ) : (
          <table
            style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
          >
            <thead>
              <tr
                style={{ borderBottom: "1px solid #edf0ed", textAlign: "left" }}
              >
                <th style={{ padding: "12px 16px" }}>Item Name</th>
                <th style={{ padding: "12px 16px" }}>Branch</th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>
                  Quantity
                </th>
                <th style={{ padding: "12px 16px" }}>Unit</th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>
                  Cost / Unit
                </th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item) => {
                const branchName = getBranchName(item.branchId);
                const isLowStock =
                  Number(item.quantity) <= Number(item.lowStockThreshold ?? 5);

                return (
                  <tr
                    key={item._id}
                    style={{ borderTop: "1px solid #edf0ed" }}
                  >
                    <td style={{ padding: "14px 16px", fontWeight: 600 }}>
                      {item.name}
                    </td>
                    <td style={{ padding: "14px 16px" }} className="muted">
                      {branchName}
                    </td>
                    <td
                      style={{
                        padding: "14px 16px",
                        textAlign: "right",
                        fontWeight: 700,
                        color: isLowStock ? "#b91c1c" : "inherit",
                      }}
                    >
                      {item.quantity}
                    </td>
                    <td style={{ padding: "14px 16px" }}>
                      <span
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
                        {item.unit}
                      </span>
                    </td>
                    <td
                      style={{
                        padding: "14px 16px",
                        textAlign: "right",
                        fontWeight: 600,
                        color: "#334155",
                      }}
                    >
                      ₹{(Number(item.costPerUnit) || 0).toFixed(2)}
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
                          onClick={() => openEditModal(item)}
                          style={{
                            padding: "6px 14px",
                            fontSize: 12,
                            fontWeight: 600,
                            borderRadius: 8,
                            border: "1px solid #d5dcd8",
                            background: "#ffffff",
                            color: "#1e3a2f",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => openDeleteModal(item)}
                          style={{
                            padding: "6px 14px",
                            fontSize: 12,
                            fontWeight: 600,
                            borderRadius: 8,
                            border: "1px solid #fecaca",
                            background: "#fef2f2",
                            color: "#b91c1c",
                            cursor: "pointer",
                            transition: "all 0.15s ease",
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* In-House Prep Items / Sauces Table */}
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
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: "#1e3a2f",
              textDecoration: "none",
            }}
          >
            + Add In-House Item
          </Link>
        </div>
        {loading ? (
          <p className="muted" style={{ padding: 20, margin: 0 }}>
            Loading in-house prep items…
          </p>
        ) : filteredPrepItems.length === 0 ? (
          <p className="muted" style={{ padding: 20, margin: 0 }}>
            No in-house prep items found. Create sauces or mixes (e.g., House
            Tomato Pizza Sauce) from <b>+ In-House Prep</b>.
          </p>
        ) : (
          <table
            style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
          >
            <thead>
              <tr
                style={{ borderBottom: "1px solid #edf0ed", textAlign: "left" }}
              >
                <th style={{ padding: "12px 16px" }}>Name</th>
                <th style={{ padding: "12px 16px" }}>Branch</th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>
                  Stock Qty
                </th>
                <th style={{ padding: "12px 16px" }}>Batch Yield</th>
                <th style={{ padding: "12px 16px" }}>Raw Ingredients</th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>
                  Batch Cost
                </th>
                <th style={{ padding: "12px 16px", textAlign: "right" }}>
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredPrepItems.map((p) => {
                const stockQty = Number(p.quantity ?? 0);
                const threshold = Number(p.lowStockThreshold ?? 100);
                const isLowPrep = stockQty <= threshold;

                return (
                  <tr key={p._id} style={{ borderTop: "1px solid #edf0ed" }}>
                    <td style={{ padding: "14px 16px", fontWeight: 600 }}>
                      {p.name}
                      <span
                        style={{
                          marginLeft: 8,
                          fontSize: 10,
                          fontWeight: 700,
                          padding: "2px 7px",
                          borderRadius: 999,
                          background: "#e0f2fe",
                          color: "#0369a1",
                        }}
                      >
                        IN-HOUSE
                      </span>
                    </td>
                    <td style={{ padding: "14px 16px" }} className="muted">
                      {getBranchName(p.branchId)}
                    </td>
                    <td
                      style={{
                        padding: "14px 16px",
                        textAlign: "right",
                        fontWeight: 700,
                        color: isLowPrep ? "#b91c1c" : "inherit",
                      }}
                    >
                      {stockQty} {p.yieldUnit}
                    </td>
                    <td style={{ padding: "14px 16px" }}>
                      <span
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
                        {p.yieldQty} {p.yieldUnit}
                      </span>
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
                    <td
                      style={{
                        padding: "14px 16px",
                        textAlign: "right",
                        fontWeight: 600,
                        color: "#334155",
                      }}
                    >
                      ₹{(Number(p.estimatedBatchCost) || 0).toFixed(2)}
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
                          onClick={() => openEditPrepModal(p)}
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
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Edit Raw Inventory Modal */}
      {editingItem && (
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
              maxWidth: 480,
              background: "#ffffff",
              borderRadius: 16,
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.18)",
              border: "1px solid #edf0ed",
              overflow: "hidden",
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
                  EDIT INVENTORY ITEM
                </div>
                <h2 style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 800 }}>
                  {editingItem.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                disabled={saving}
                aria-label="Close"
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                  background: "#f8fafc",
                  color: "#475569",
                  fontSize: 18,
                  lineHeight: 1,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                ×
              </button>
            </div>

            <form
              onSubmit={saveEdit}
              style={{ padding: 22, display: "grid", gap: 16 }}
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
                  Branch
                </label>
                <input
                  type="text"
                  className="input"
                  value={getBranchName(editingItem.branchId)}
                  disabled
                  style={{
                    width: "100%",
                    background: "#f8fafc",
                    color: "#64748b",
                  }}
                />
              </div>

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
                  Item Name *
                </label>
                <input
                  type="text"
                  className="input"
                  value={editForm.name}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, name: e.target.value }))
                  }
                  required
                  style={{ width: "100%" }}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                }}
              >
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
                    Quantity *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="input"
                    value={editForm.quantity}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, quantity: e.target.value }))
                    }
                    required
                    style={{ width: "100%" }}
                  />
                </div>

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
                    Unit *
                  </label>
                  <select
                    className="input"
                    value={editForm.unit}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, unit: e.target.value }))
                    }
                    required
                    style={{ width: "100%" }}
                  >
                    {COMMON_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                }}
              >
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
                    Low Stock Alert At
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="input"
                    value={editForm.lowStockThreshold}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        lowStockThreshold: e.target.value,
                      }))
                    }
                    style={{ width: "100%" }}
                  />
                </div>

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
                    Cost per {editForm.unit} (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="input"
                    value={editForm.costPerUnit}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        costPerUnit: e.target.value,
                      }))
                    }
                    style={{ width: "100%" }}
                  />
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

      {/* Edit In-House Prep Item Modal */}
      {editingPrep && (
        <div
          onClick={closeEditPrepModal}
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
              maxWidth: 480,
              background: "#ffffff",
              borderRadius: 16,
              boxShadow: "0 20px 50px rgba(15, 23, 42, 0.18)",
              border: "1px solid #edf0ed",
              overflow: "hidden",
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
                    color: "#0369a1",
                  }}
                >
                  EDIT IN-HOUSE ITEM
                </div>
                <h2 style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 800 }}>
                  {editingPrep.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeEditPrepModal}
                disabled={savingPrep}
                aria-label="Close"
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                  background: "#f8fafc",
                  color: "#475569",
                  fontSize: 18,
                  lineHeight: 1,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                ×
              </button>
            </div>

            <form
              onSubmit={saveEditPrep}
              style={{ padding: 22, display: "grid", gap: 16 }}
            >
              {editPrepError && (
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
                  {editPrepError}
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
                  Item Name *
                </label>
                <input
                  type="text"
                  className="input"
                  value={editPrepForm.name}
                  onChange={(e) =>
                    setEditPrepForm((f) => ({ ...f, name: e.target.value }))
                  }
                  required
                  style={{ width: "100%" }}
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                }}
              >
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
                    Current Stock ({editPrepForm.yieldUnit}) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="input"
                    value={editPrepForm.quantity}
                    onChange={(e) =>
                      setEditPrepForm((f) => ({ ...f, quantity: e.target.value }))
                    }
                    required
                    style={{ width: "100%" }}
                  />
                </div>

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
                    Low Stock Alert At
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="input"
                    value={editPrepForm.lowStockThreshold}
                    onChange={(e) =>
                      setEditPrepForm((f) => ({
                        ...f,
                        lowStockThreshold: e.target.value,
                      }))
                    }
                    style={{ width: "100%" }}
                  />
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                }}
              >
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
                    Batch Yield Qty *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    className="input"
                    value={editPrepForm.yieldQty}
                    onChange={(e) =>
                      setEditPrepForm((f) => ({ ...f, yieldQty: e.target.value }))
                    }
                    required
                    style={{ width: "100%" }}
                  />
                </div>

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
                    Unit *
                  </label>
                  <select
                    className="input"
                    value={editPrepForm.yieldUnit}
                    onChange={(e) =>
                      setEditPrepForm((f) => ({ ...f, yieldUnit: e.target.value }))
                    }
                    style={{ width: "100%" }}
                  >
                    <option value="ml">ml</option>
                    <option value="gm">gm</option>
                    <option value="pcs">pcs</option>
                  </select>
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
                  onClick={closeEditPrepModal}
                  disabled={savingPrep}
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
                  disabled={savingPrep}
                  style={{
                    padding: "9px 20px",
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 8,
                  }}
                >
                  {savingPrep ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (Raw Inventory) */}
      {deletingItem && (
        <div
          onClick={closeDeleteModal}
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
                    color: "#b91c1c",
                  }}
                >
                  CONFIRM DELETE
                </div>
                <h2 style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 800 }}>
                  Delete Inventory Item
                </h2>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={deleting}
                aria-label="Close"
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                  background: "#f8fafc",
                  color: "#475569",
                  fontSize: 18,
                  lineHeight: 1,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: 22 }}>
              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  color: "#334155",
                  lineHeight: 1.55,
                }}
              >
                Are you sure you want to delete{" "}
                <strong style={{ color: "#0f172a" }}>{deletingItem.name}</strong>{" "}
                ({deletingItem.quantity} {deletingItem.unit}) from{" "}
                <strong>{getBranchName(deletingItem.branchId)}</strong>? This
                action cannot be undone.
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
                  onClick={closeDeleteModal}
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
                  {deleting ? "Deleting…" : "Delete Item"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (In-House Prep Item) */}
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
              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  color: "#334155",
                  lineHeight: 1.55,
                }}
              >
                Delete{" "}
                <strong style={{ color: "#0f172a" }}>{deletingPrep.name}</strong>{" "}
                from <strong>{getBranchName(deletingPrep.branchId)}</strong>?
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