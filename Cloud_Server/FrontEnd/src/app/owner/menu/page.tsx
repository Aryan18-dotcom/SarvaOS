"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import PortalShell from "@/components/PortalShell";

type Restaurant = { _id: string; name: string };
type BranchAvail = {
  menuId: string;
  branchId: string;
  branchName: string;
  branchCode: string;
  isAvailable: boolean;
};
type VariantRow = {
  name: string;
  servingInfo?: string;
  price: number;
  isDefault?: boolean;
};
type ModifierGroupRow = {
  name: string;
  selectionType: "SINGLE" | "MULTI";
  options: { name: string; price: number }[];
};
type MenuItemRow = {
  _id: string;
  name: string;
  price: number;
  servingInfo?: string;
  variants?: VariantRow[];
  modifierGroups?: ModifierGroupRow[];
  foodType: "VEG" | "NON_VEG" | "EGG" | "VEGAN";
  taxPercent: number;
  description?: string;
  createdAt: string;
  createdBy?: { name?: string; email?: string };
  restaurantId?: { _id: string; name: string };
  categoryId?: { _id: string; name: string };
  branchAvailability: BranchAvail[];
};

type OverviewResponse = {
  restaurants: Restaurant[];
};

function getToken(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return sessionStorage.getItem("sarva_owner_access") || undefined;
}

export default function MenuPage() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [items, setItems] = useState<MenuItemRow[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedNote, setCopiedNote] = useState<string | null>(null);

  async function loadRestaurants() {
    const overview = await api<OverviewResponse>(
      "/owner/overview",
      { method: "GET" },
      getToken()
    );
    const list = overview.restaurants || [];
    setRestaurants(list);
    if (!restaurantId && list.length > 0) {
      setRestaurantId(list[0]._id);
    }
  }

  async function loadMenu(selectedRestroId: string) {
    if (!selectedRestroId) return;
    setLoading(true);
    setError(null);
    try {
      const menuList = await api<MenuItemRow[]>(
        `/owner/menu?restaurantId=${selectedRestroId}`,
        { method: "GET" },
        getToken()
      );
      setItems(menuList || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load menu.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRestaurants().catch((e) =>
      setError(e?.message || "Failed to load restaurants.")
    );
  }, []);

  useEffect(() => {
    if (restaurantId) {
      void loadMenu(restaurantId);
    }
  }, [restaurantId]);

  async function copyQrLink() {
    if (!restaurantId || typeof window === "undefined") return;
    const url = `${window.location.origin}/menu?restaurantId=${encodeURIComponent(
      restaurantId
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedNote(`Copied: ${url}`);
    } catch {
      setCopiedNote(url);
    }
  }

  return (
    <PortalShell type="owner">
      <main
        style={{
          maxWidth: 1180,
          margin: "0 auto",
          padding: "32px 24px",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <header
          style={{
            marginBottom: 24,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 16,
            flexWrap: "wrap",
          }}
        >
          <div>
            <p
              style={{
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: "#027a48",
                textTransform: "uppercase",
                margin: 0,
              }}
            >
              Owner Portal · Centralized Menu
            </p>
            <h1 style={{ fontSize: 28, fontWeight: 700, margin: "6px 0" }}>
              Menu
            </h1>
            <p style={{ color: "#475467", fontSize: 14, margin: 0 }}>
              View all centralized menu items and branch availability across
              your restaurants.
            </p>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {restaurantId && (
              <button
                type="button"
                onClick={copyQrLink}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "10px 14px",
                  borderRadius: 8,
                  border: "1px solid #d0d5dd",
                  background: "#fff",
                  color: "#344054",
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                Copy QR Menu Link
              </button>
            )}
            <Link
              href="/owner/menu/create"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "10px 18px",
                borderRadius: 8,
                background: "#0f3d2e",
                color: "#fff",
                fontSize: 14,
                fontWeight: 600,
                textDecoration: "none",
                whiteSpace: "nowrap",
              }}
            >
              + Create Menu
            </Link>
          </div>
        </header>

        {copiedNote && (
          <div
            style={{
              marginBottom: 16,
              padding: "10px 14px",
              borderRadius: 10,
              fontSize: 13,
              backgroundColor: "#ecfdf3",
              border: "1px solid #abefc6",
              color: "#027a48",
            }}
          >
            {copiedNote}
          </div>
        )}

        {error && (
          <div
            style={{
              marginBottom: 20,
              padding: "12px 16px",
              borderRadius: 10,
              fontSize: 14,
              backgroundColor: "#fef3f2",
              border: "1px solid #fecdca",
              color: "#b42318",
            }}
          >
            {error}
          </div>
        )}

        {/* Restaurant Selector */}
        <section style={{ marginBottom: 24 }}>
          <label
            style={{
              display: "block",
              fontSize: 13,
              fontWeight: 600,
              marginBottom: 6,
            }}
          >
            Select Restaurant
          </label>
          <select
            value={restaurantId}
            onChange={(e) => setRestaurantId(e.target.value)}
            style={{
              padding: "10px 12px",
              borderRadius: 8,
              border: "1px solid #d0d5dd",
              minWidth: 280,
            }}
          >
            <option value="">-- Choose a restaurant --</option>
            {restaurants.map((r) => (
              <option key={r._id} value={r._id}>
                {r.name}
              </option>
            ))}
          </select>
        </section>

        {/* Centralized Menu Table */}
        <section
          style={{
            borderRadius: 14,
            border: "1px solid #eaecf0",
            background: "#fff",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: "16px 20px",
              borderBottom: "1px solid #eaecf0",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>
              Centralized Menu ({items.length} items)
            </h2>
            {loading && (
              <span style={{ fontSize: 12, color: "#667085" }}>Loading…</span>
            )}
          </div>

          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: 13,
              }}
            >
              <thead style={{ background: "#f9fafb", textAlign: "left" }}>
                <tr>
                  <th style={{ padding: "12px 16px" }}>Restaurant</th>
                  <th style={{ padding: "12px 16px" }}>Category</th>
                  <th style={{ padding: "12px 16px" }}>
                    Item &amp; Customizations
                  </th>
                  <th style={{ padding: "12px 16px" }}>Base Price</th>
                  <th style={{ padding: "12px 16px" }}>Branch Availability</th>
                  <th style={{ padding: "12px 16px" }}>Created By / At</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item._id} style={{ borderTop: "1px solid #eaecf0" }}>
                    <td style={{ padding: "12px 16px", fontWeight: 500 }}>
                      {item.restaurantId?.name || "—"}
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      {item.categoryId?.name || "—"}
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      <strong>{item.name}</strong>{" "}
                      <span style={{ fontSize: 11, color: "#667085" }}>
                        ({item.foodType})
                      </span>
                      {item.servingInfo && (
                        <div style={{ fontSize: 11, color: "#475467" }}>
                          {item.servingInfo}
                        </div>
                      )}
                      {item.variants && item.variants.length > 0 && (
                        <div
                          style={{
                            fontSize: 11,
                            color: "#344054",
                            marginTop: 4,
                          }}
                        >
                          <strong>Sizes:</strong>{" "}
                          {item.variants
                            .map((v) => `${v.name} (₹${v.price})`)
                            .join(", ")}
                        </div>
                      )}
                      {item.modifierGroups &&
                        item.modifierGroups.length > 0 && (
                          <div
                            style={{
                              fontSize: 11,
                              color: "#475467",
                              marginTop: 2,
                            }}
                          >
                            {item.modifierGroups.map((g, gi) => (
                              <div key={gi}>
                                <strong>{g.name}:</strong>{" "}
                                {g.options
                                  .map((o) => `${o.name} (+₹${o.price})`)
                                  .join(", ")}
                              </div>
                            ))}
                          </div>
                        )}
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      ₹{item.price.toFixed(2)}
                    </td>
                    <td style={{ padding: "12px 16px" }}>
                      <div
                        style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
                      >
                        {item.branchAvailability.length === 0 ? (
                          <span style={{ color: "#667085" }}>
                            No branches yet
                          </span>
                        ) : (
                          item.branchAvailability.map((b) => (
                            <span
                              key={b.menuId}
                              style={{
                                padding: "2px 8px",
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 600,
                                background: b.isAvailable
                                  ? "#ecfdf3"
                                  : "#fef3f2",
                                color: b.isAvailable ? "#027a48" : "#b42318",
                              }}
                            >
                              {b.branchName}: {b.isAvailable ? "ON" : "OFF"}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                    <td style={{ padding: "12px 16px", color: "#475467" }}>
                      {item.createdBy?.name || item.createdBy?.email || "Owner"}
                      <br />
                      <small>
                        {new Date(item.createdAt).toLocaleString("en-IN")}
                      </small>
                    </td>
                  </tr>
                ))}
                {!loading && items.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      style={{
                        padding: 24,
                        textAlign: "center",
                        color: "#667085",
                      }}
                    >
                      No menu items created yet for this restaurant. Click{" "}
                      <Link
                        href="/owner/menu/create"
                        style={{ color: "#027a48", fontWeight: 600 }}
                      >
                        Create Menu
                      </Link>{" "}
                      to add your first item.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </PortalShell>
  );
}