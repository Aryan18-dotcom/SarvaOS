"use client";

import { useEffect, useState, FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PortalShell from "@/components/PortalShell";
import { api } from "@/lib/api";

interface BranchOption {
  _id: string;
  name: string;
  code?: string;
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

export default function CreateInventoryPage() {
  const router = useRouter();
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [branchId, setBranchId] = useState("");
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("0");
  const [unit, setUnit] = useState("kg");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [costPerUnit, setCostPerUnit] = useState("0");
  const [loadingBranches, setLoadingBranches] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) return;
    setLoadingBranches(true);
    api("/owner/overview", {}, token)
      .then((res: any) => {
        const list: BranchOption[] = res?.data?.branches || res?.branches || [];
        setBranches(list);
        if (list.length > 0) {
          setBranchId(list[0]._id);
        }
      })
      .catch(() => setError("Failed to load branches."))
      .finally(() => setLoadingBranches(false));
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");

    const token = sessionStorage.getItem("sarva_owner_access") || "";
    if (!token) {
      setError("You are not logged in.");
      return;
    }

    if (!branchId) {
      setError("Please select a branch.");
      return;
    }

    if (!name.trim()) {
      setError("Please enter an item name.");
      return;
    }

    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty < 0) {
      setError("Quantity must be a valid non-negative number.");
      return;
    }

    setSubmitting(true);
    try {
      await api(
        "/owner/inventory",
        {
          method: "POST",
          body: JSON.stringify({
            branchId,
            name: name.trim(),
            quantity: qty,
            unit,
            lowStockThreshold: Number(lowStockThreshold) || 0,
            costPerUnit: Number(costPerUnit) || 0,
          }),
        },
        token
      );
      router.push("/owner/inventory");
    } catch (err: any) {
      setError(err?.message || "Failed to create inventory item.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PortalShell type="owner">
      <div className="topbar">
        <div>
          <div className="eyebrow">
            <Link href="/owner/inventory" style={{ textDecoration: "none" }}>
              ← INVENTORY
            </Link>
          </div>
          <h1 className="page-title">Add Inventory Item</h1>
        </div>
      </div>

      <div className="panel" style={{ maxWidth: 600 }}>
        {error && (
          <div
            style={{
              marginBottom: 16,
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

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 16 }}>
          <div>
            <label
              style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}
            >
              Branch *
            </label>
            {loadingBranches ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                Loading branches…
              </p>
            ) : (
              <select
                className="input"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                required
                style={{ width: "100%" }}
              >
                <option value="">— Select branch —</option>
                {branches.map((b) => (
                  <option key={b._id} value={b._id}>
                    {b.name} {b.code ? `(${b.code})` : ""}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label
              style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}
            >
              Item Name *
            </label>
            <input
              type="text"
              className="input"
              placeholder="e.g., Amul Cheese Cubes, Red Chilli Powder, Maggi"
              value={name}
              onChange={(e) => setName(e.target.value)}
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
                style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}
              >
                Opening Quantity *
              </label>
              <input
                type="number"
                min="0"
                step="any"
                className="input"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
                style={{ width: "100%" }}
              />
            </div>

            <div>
              <label
                style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}
              >
                Unit *
              </label>
              <select
                className="input"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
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
                style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}
              >
                Low Stock Alert At
              </label>
              <input
                type="number"
                min="0"
                step="any"
                className="input"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>

            <div>
              <label
                style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}
              >
                Cost per {unit} (₹)
              </label>
              <input
                type="number"
                min="0"
                step="any"
                className="input"
                placeholder="e.g., 120"
                value={costPerUnit}
                onChange={(e) => setCostPerUnit(e.target.value)}
                style={{ width: "100%" }}
              />
            </div>
          </div>

          <div
            style={{
              display: "flex",
              gap: 10,
              justifyContent: "flex-end",
              marginTop: 8,
            }}
          >
            <Link
              href="/owner/inventory"
              className="btn"
              style={{ textDecoration: "none" }}
            >
              Cancel
            </Link>
            <button
              type="submit"
              className="btn primary"
              disabled={submitting || loadingBranches}
            >
              {submitting ? "Saving…" : "Save Inventory Item"}
            </button>
          </div>
        </form>
      </div>
    </PortalShell>
  );
}