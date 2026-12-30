"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import PortalShell from "@/components/PortalShell";

type Restaurant = { _id: string; name: string };
type Branch = { _id: string; name: string; code?: string; restaurantId: string };
type Category = {
  _id: string;
  name: string;
  description?: string;
  restaurantId: { _id: string; name: string } | string;
};
type FoodType = "VEG" | "NON_VEG" | "EGG" | "VEGAN";
type VariantDraft = { name: string; servingInfo: string; price: string };
type ModifierGroupDraft = {
  name: string;
  selectionType: "SINGLE" | "MULTI";
  options: { name: string; price: string }[];
};
type MenuItemResponse = { _id: string; name: string };
type OverviewResponse = { restaurants: Restaurant[]; branches?: Branch[] };

function getToken(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return sessionStorage.getItem("sarva_owner_access") || undefined;
}

const FOOD_TYPES: { key: FoodType; label: string; dot: string }[] = [
  { key: "VEG", label: "Veg", dot: "#12b76a" },
  { key: "NON_VEG", label: "Non-Veg", dot: "#f04438" },
  { key: "EGG", label: "Egg", dot: "#f79009" },
  { key: "VEGAN", label: "Vegan", dot: "#0e9384" },
];

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 9,
  border: "1px solid #d0d5dd",
  fontSize: 13.5,
  color: "#101828",
  background: "#fff",
  outline: "none",
  boxSizing: "border-box",
};

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 12.5,
  fontWeight: 600,
  color: "#344054",
  marginBottom: 6,
};

export default function CreateMenuPage() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  const [restaurantId, setRestaurantId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryDesc, setNewCategoryDesc] = useState("");

  const [itemName, setItemName] = useState("");
  const [itemPrice, setItemPrice] = useState("");
  const [servingInfo, setServingInfo] = useState("");
  const [itemFoodType, setItemFoodType] = useState<FoodType>("VEG");
  const [itemTax, setItemTax] = useState("5");
  const [itemDesc, setItemDesc] = useState("");

  const [variants, setVariants] = useState<VariantDraft[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroupDraft[]>(
    []
  );

  const [busyCategory, setBusyCategory] = useState(false);
  const [busyItem, setBusyItem] = useState(false);
  const [message, setMessage] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  async function loadRestaurants() {
    const overview = await api<OverviewResponse>(
      "/owner/overview",
      { method: "GET" },
      getToken()
    );
    const list = overview.restaurants || [];
    const branchList = overview.branches || [];
    setRestaurants(list);
    setBranches(branchList);
    if (!restaurantId && list.length > 0) {
      const firstId = list[0]._id;
      setRestaurantId(firstId);
      setSelectedBranchIds(
        branchList.filter((b) => b.restaurantId === firstId).map((b) => b._id)
      );
    }
  }

  async function loadCategories(selectedRestroId: string) {
    if (!selectedRestroId) return;
    const catList = await api<Category[]>(
      `/owner/menu/categories?restaurantId=${selectedRestroId}`,
      { method: "GET" },
      getToken()
    );
    setCategories(catList || []);
  }

  useEffect(() => {
    void loadRestaurants().catch((e) =>
      setMessage({ type: "err", text: e.message })
    );
  }, []);

  useEffect(() => {
    if (restaurantId) {
      void loadCategories(restaurantId).catch((e) =>
        setMessage({ type: "err", text: e.message })
      );
      const restroBranches = branches.filter(
        (b) => b.restaurantId === restaurantId
      );
      setSelectedBranchIds(restroBranches.map((b) => b._id));
    }
  }, [restaurantId, branches]);

  const restaurantBranches = branches.filter(
    (b) => b.restaurantId === restaurantId
  );

  function toggleBranchSelection(branchId: string) {
    setSelectedBranchIds((prev) =>
      prev.includes(branchId)
        ? prev.filter((id) => id !== branchId)
        : [...prev, branchId]
    );
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!restaurantId || !newCategoryName.trim()) return;
    setBusyCategory(true);
    setMessage(null);
    try {
      const created = await api<Category>(
        "/owner/menu/categories",
        {
          method: "POST",
          body: JSON.stringify({
            restaurantId,
            name: newCategoryName.trim(),
            description: newCategoryDesc.trim(),
          }),
        },
        getToken()
      );
      setNewCategoryName("");
      setNewCategoryDesc("");
      await loadCategories(restaurantId);
      setCategoryId(created._id);
      setMessage({
        type: "ok",
        text: `Category "${created.name}" created and selected.`,
      });
    } catch (err: any) {
      setMessage({ type: "err", text: err?.message || "Failed to create category." });
    } finally {
      setBusyCategory(false);
    }
  }

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    if (!restaurantId || !categoryId || !itemName.trim() || !itemPrice) return;
    setBusyItem(true);
    setMessage(null);
    try {
      const created = await api<MenuItemResponse>(
        "/owner/menu/items",
        {
          method: "POST",
          body: JSON.stringify({
            restaurantId,
            categoryId,
            branchIds:
              selectedBranchIds.length > 0 ? selectedBranchIds : undefined,
            name: itemName.trim(),
            price: Number(itemPrice),
            servingInfo: servingInfo.trim(),
            variants: variants
              .filter((v) => v.name.trim())
              .map((v, idx) => ({
                name: v.name.trim(),
                servingInfo: v.servingInfo.trim(),
                price: Number(v.price) || 0,
                isDefault: idx === 0,
              })),
            modifierGroups: modifierGroups
              .filter((g) => g.name.trim())
              .map((g) => ({
                name: g.name.trim(),
                selectionType: g.selectionType,
                required: false,
                minSelect: 0,
                maxSelect: 0,
                options: g.options
                  .filter((o) => o.name.trim())
                  .map((o) => ({
                    name: o.name.trim(),
                    price: Number(o.price) || 0,
                  })),
              })),
            foodType: itemFoodType,
            taxPercent: Number(itemTax),
            description: itemDesc.trim(),
          }),
        },
        getToken()
      );

      setItemName("");
      setItemPrice("");
      setServingInfo("");
      setItemDesc("");
      setVariants([]);
      setModifierGroups([]);

      setMessage({
        type: "ok",
        text: `Item "${created.name}" created and synced to selected branches.`,
      });
    } catch (err: any) {
      setMessage({ type: "err", text: err?.message || "Failed to create item." });
    } finally {
      setBusyItem(false);
    }
  }

  return (
    <PortalShell type="owner">
      <main
        style={{
          maxWidth: 1180,
          margin: "0 auto",
          padding: "28px 24px 56px",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        {/* Top Header */}
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 16,
            flexWrap: "wrap",
            marginBottom: 24,
          }}
        >
          <div>
            <Link
              href="/owner/menu"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 13,
                fontWeight: 600,
                color: "#027a48",
                textDecoration: "none",
                marginBottom: 8,
              }}
            >
              ← Back to Menu
            </Link>
            <h1 style={{ fontSize: 28, fontWeight: 700, margin: "0 0 6px" }}>
              Create Menu
            </h1>
            <p style={{ color: "#475467", fontSize: 14, margin: 0 }}>
              Add categories and master items with sizes, add-ons, and dips.
              Selected branches receive a copy where managers can toggle availability.
            </p>
          </div>

          <div style={{ minWidth: 260 }}>
            <label style={labelStyle}>Restaurant</label>
            <select
              value={restaurantId}
              onChange={(e) => {
                setRestaurantId(e.target.value);
                setCategoryId("");
              }}
              style={inputStyle}
            >
              <option value="">-- Choose a restaurant --</option>
              {restaurants.map((r) => (
                <option key={r._id} value={r._id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        </header>

        {/* Feedback Banner */}
        {message && (
          <div
            style={{
              marginBottom: 22,
              padding: "12px 16px",
              borderRadius: 10,
              fontSize: 14,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              backgroundColor: message.type === "ok" ? "#ecfdf3" : "#fef3f2",
              border: `1px solid ${message.type === "ok" ? "#abefc6" : "#fecdca"}`,
              color: message.type === "ok" ? "#027a48" : "#b42318",
            }}
          >
            <span>{message.text}</span>
            <button
              type="button"
              onClick={() => setMessage(null)}
              style={{
                background: "none",
                border: "none",
                color: "inherit",
                cursor: "pointer",
                fontWeight: 700,
              }}
            >
              ✕
            </button>
          </div>
        )}

        {/* Two-column Builder */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(290px, 0.85fr) minmax(360px, 1.45fr)",
            gap: 24,
            alignItems: "start",
          }}
        >
          {/* Left Column: Categories */}
          <section
            style={{
              padding: 22,
              borderRadius: 16,
              border: "1px solid #eaecf0",
              background: "#fff",
              boxShadow: "0 1px 3px rgba(16, 24, 40, 0.04)",
            }}
          >
            <div style={{ marginBottom: 16 }}>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: "#027a48",
                }}
              >
                Step 1
              </span>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: "4px 0 0" }}>
                Categories
              </h2>
            </div>

            <form
              onSubmit={handleCreateCategory}
              style={{ display: "grid", gap: 12, marginBottom: 20 }}
            >
              <div>
                <label style={labelStyle}>Category Name</label>
                <input
                  placeholder="e.g., Pizzas, Starters, Beverages"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  required
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Description (optional)</label>
                <input
                  placeholder="Short note shown in POS"
                  value={newCategoryDesc}
                  onChange={(e) => setNewCategoryDesc(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <button
                type="submit"
                disabled={busyCategory || !restaurantId}
                style={{
                  padding: "10px 16px",
                  borderRadius: 9,
                  border: "none",
                  background: "#0f3d2e",
                  color: "#fff",
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: busyCategory || !restaurantId ? "not-allowed" : "pointer",
                  opacity: busyCategory || !restaurantId ? 0.65 : 1,
                }}
              >
                {busyCategory ? "Creating…" : "+ Add Category"}
              </button>
            </form>

            {/* Existing Categories Chips */}
            <div
              style={{
                borderTop: "1px solid #eaecf0",
                paddingTop: 16,
              }}
            >
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: "#475467",
                  marginBottom: 10,
                }}
              >
                Existing Categories ({categories.length})
              </div>
              {categories.length === 0 ? (
                <p style={{ fontSize: 13, color: "#667085", margin: 0 }}>
                  No categories yet. Create your first one above.
                </p>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {categories.map((c) => {
                    const active = categoryId === c._id;
                    return (
                      <button
                        key={c._id}
                        type="button"
                        onClick={() => setCategoryId(c._id)}
                        style={{
                          padding: "6px 12px",
                          borderRadius: 999,
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          border: active
                            ? "1px solid #027a48"
                            : "1px solid #d0d5dd",
                          background: active ? "#ecfdf3" : "#f9fafb",
                          color: active ? "#027a48" : "#344054",
                        }}
                      >
                        {c.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Right Column: Menu Item Builder */}
          <form
            onSubmit={handleCreateItem}
            style={{
              padding: 24,
              borderRadius: 16,
              border: "1px solid #eaecf0",
              background: "#fff",
              boxShadow: "0 1px 3px rgba(16, 24, 40, 0.04)",
              display: "grid",
              gap: 18,
            }}
          >
            <div>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: "#027a48",
                }}
              >
                Step 2
              </span>
              <h2 style={{ fontSize: 18, fontWeight: 700, margin: "4px 0 0" }}>
                Add Menu Item
              </h2>
            </div>

            {/* Target Branches */}
            {restaurantBranches.length > 0 && (
              <div>
                <label style={labelStyle}>Publish to Branches</label>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {restaurantBranches.map((b) => {
                    const checked = selectedBranchIds.includes(b._id);
                    return (
                      <label
                        key={b._id}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          padding: "6px 12px",
                          borderRadius: 999,
                          fontSize: 12.5,
                          fontWeight: 600,
                          cursor: "pointer",
                          border: checked
                            ? "1px solid #027a48"
                            : "1px solid #d0d5dd",
                          background: checked ? "#ecfdf3" : "#f9fafb",
                          color: checked ? "#027a48" : "#344054",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleBranchSelection(b._id)}
                        />
                        {b.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Category + Name */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1.2fr",
                gap: 12,
              }}
            >
              <div>
                <label style={labelStyle}>Category *</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  required
                  style={inputStyle}
                >
                  <option value="">-- Select category --</option>
                  {categories.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>Item Name *</label>
                <input
                  placeholder="e.g., Farmhouse Pizza"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  required
                  style={inputStyle}
                />
              </div>
            </div>

            {/* Price + Tax + Serving */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr 1fr",
                gap: 12,
              }}
            >
              <div>
                <label style={labelStyle}>Base Price (₹) *</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="299"
                  value={itemPrice}
                  onChange={(e) => setItemPrice(e.target.value)}
                  required
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Tax (%)</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  placeholder="5"
                  value={itemTax}
                  onChange={(e) => setItemTax(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>Serving Info</label>
                <input
                  placeholder="e.g., Serves 1–2"
                  value={servingInfo}
                  onChange={(e) => setServingInfo(e.target.value)}
                  style={inputStyle}
                />
              </div>
            </div>

            {/* Food Type Segmented Toggle */}
            <div>
              <label style={labelStyle}>Food Type</label>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {FOOD_TYPES.map((ft) => {
                  const selected = itemFoodType === ft.key;
                  return (
                    <button
                      key={ft.key}
                      type="button"
                      onClick={() => setItemFoodType(ft.key)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 7,
                        padding: "8px 14px",
                        borderRadius: 9,
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: "pointer",
                        border: selected
                          ? `1.5px solid ${ft.dot}`
                          : "1px solid #d0d5dd",
                        background: selected ? "#f9fafb" : "#fff",
                        color: "#101828",
                      }}
                    >
                      <span
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: "50%",
                          background: ft.dot,
                        }}
                      />
                      {ft.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Description */}
            <div>
              <label style={labelStyle}>Description (optional)</label>
              <textarea
                rows={2}
                placeholder="Ingredients, taste notes, or allergens…"
                value={itemDesc}
                onChange={(e) => setItemDesc(e.target.value)}
                style={{ ...inputStyle, resize: "vertical" }}
              />
            </div>

            {/* Sizes / Variants */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: "#f9fafb",
                border: "1px solid #eaecf0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: variants.length ? 12 : 0,
                }}
              >
                <div>
                  <strong style={{ fontSize: 13.5, color: "#101828" }}>
                    Sizes / Servings
                  </strong>
                  <div style={{ fontSize: 11.5, color: "#667085" }}>
                    Optional — e.g., Regular, Medium, Large
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setVariants([
                      ...variants,
                      { name: "", servingInfo: "", price: "" },
                    ])
                  }
                  style={{
                    padding: "6px 12px",
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 600,
                    color: "#027a48",
                    background: "#ecfdf3",
                    border: "1px solid #abefc6",
                    cursor: "pointer",
                  }}
                >
                  + Add Size
                </button>
              </div>
              {variants.map((v, i) => (
                <div
                  key={i}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 100px auto",
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  <input
                    placeholder="Size (e.g., Medium)"
                    value={v.name}
                    onChange={(e) => {
                      const next = [...variants];
                      next[i].name = e.target.value;
                      setVariants(next);
                    }}
                    style={{ ...inputStyle, padding: "8px 10px", fontSize: 12.5 }}
                  />
                  <input
                    placeholder="8 inch / Serves 2"
                    value={v.servingInfo}
                    onChange={(e) => {
                      const next = [...variants];
                      next[i].servingInfo = e.target.value;
                      setVariants(next);
                    }}
                    style={{ ...inputStyle, padding: "8px 10px", fontSize: 12.5 }}
                  />
                  <input
                    type="number"
                    min="0"
                    placeholder="₹ Price"
                    value={v.price}
                    onChange={(e) => {
                      const next = [...variants];
                      next[i].price = e.target.value;
                      setVariants(next);
                    }}
                    style={{ ...inputStyle, padding: "8px 10px", fontSize: 12.5 }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setVariants(variants.filter((_, idx) => idx !== i))
                    }
                    style={{
                      border: "none",
                      background: "none",
                      color: "#b42318",
                      fontSize: 14,
                      cursor: "pointer",
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>

            {/* Add-ons / Toppings / Dips */}
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: "#f9fafb",
                border: "1px solid #eaecf0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: modifierGroups.length ? 12 : 0,
                }}
              >
                <div>
                  <strong style={{ fontSize: 13.5, color: "#101828" }}>
                    Add-ons, Toppings &amp; Dips
                  </strong>
                  <div style={{ fontSize: 11.5, color: "#667085" }}>
                    Optional — e.g., Extra Cheese, Paprika, Liquid Cheese
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setModifierGroups([
                      ...modifierGroups,
                      {
                        name: "",
                        selectionType: "MULTI",
                        options: [{ name: "", price: "" }],
                      },
                    ])
                  }
                  style={{
                    padding: "6px 12px",
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 600,
                    color: "#027a48",
                    background: "#ecfdf3",
                    border: "1px solid #abefc6",
                    cursor: "pointer",
                  }}
                >
                  + Add Group
                </button>
              </div>
              {modifierGroups.map((g, gi) => (
                <div
                  key={gi}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: "1px solid #e4e7ec",
                    background: "#fff",
                    marginBottom: 10,
                  }}
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 125px auto",
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <input
                      placeholder="Group (e.g., Add-ons, Dips)"
                      value={g.name}
                      onChange={(e) => {
                        const next = [...modifierGroups];
                        next[gi].name = e.target.value;
                        setModifierGroups(next);
                      }}
                      style={{ ...inputStyle, padding: "8px 10px", fontSize: 12.5 }}
                    />
                    <select
                      value={g.selectionType}
                      onChange={(e) => {
                        const next = [...modifierGroups];
                        next[gi].selectionType = e.target.value as
                          | "SINGLE"
                          | "MULTI";
                        setModifierGroups(next);
                      }}
                      style={{ ...inputStyle, padding: "8px 10px", fontSize: 12.5 }}
                    >
                      <option value="MULTI">Multi select</option>
                      <option value="SINGLE">Single select</option>
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        setModifierGroups(
                          modifierGroups.filter((_, idx) => idx !== gi)
                        )
                      }
                      style={{
                        border: "none",
                        background: "none",
                        color: "#b42318",
                        fontSize: 14,
                        cursor: "pointer",
                      }}
                    >
                      ✕
                    </button>
                  </div>
                  {g.options.map((opt, oi) => (
                    <div
                      key={oi}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 100px auto",
                        gap: 8,
                        marginBottom: 6,
                      }}
                    >
                      <input
                        placeholder="Option (e.g., Extra Cheese, Liquid Cheese)"
                        value={opt.name}
                        onChange={(e) => {
                          const next = [...modifierGroups];
                          next[gi].options[oi].name = e.target.value;
                          setModifierGroups(next);
                        }}
                        style={{ ...inputStyle, padding: "7px 10px", fontSize: 12.5 }}
                      />
                      <input
                        type="number"
                        min="0"
                        placeholder="+ ₹"
                        value={opt.price}
                        onChange={(e) => {
                          const next = [...modifierGroups];
                          next[gi].options[oi].price = e.target.value;
                          setModifierGroups(next);
                        }}
                        style={{ ...inputStyle, padding: "7px 10px", fontSize: 12.5 }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...modifierGroups];
                          next[gi].options = next[gi].options.filter(
                            (_, idx) => idx !== oi
                          );
                          setModifierGroups(next);
                        }}
                        style={{
                          border: "none",
                          background: "none",
                          color: "#667085",
                          cursor: "pointer",
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...modifierGroups];
                      next[gi].options.push({ name: "", price: "" });
                      setModifierGroups(next);
                    }}
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      color: "#027a48",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      padding: "2px 0 0",
                    }}
                  >
                    + Add Option
                  </button>
                </div>
              ))}
            </div>

            {/* Submit Actions */}
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 10,
                paddingTop: 6,
                borderTop: "1px solid #eaecf0",
              }}
            >
              <Link
                href="/owner/menu"
                style={{
                  padding: "11px 18px",
                  borderRadius: 9,
                  border: "1px solid #d0d5dd",
                  color: "#344054",
                  fontSize: 14,
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                View Menu
              </Link>
              <button
                type="submit"
                disabled={busyItem || !restaurantId || !categoryId}
                style={{
                  padding: "11px 22px",
                  borderRadius: 9,
                  border: "none",
                  background: "#027a48",
                  color: "#fff",
                  fontSize: 14,
                  fontWeight: 600,
                  cursor:
                    busyItem || !restaurantId || !categoryId
                      ? "not-allowed"
                      : "pointer",
                  opacity: busyItem || !restaurantId || !categoryId ? 0.65 : 1,
                }}
              >
                {busyItem ? "Saving…" : "+ Add Item to Selected Branches"}
              </button>
            </div>
          </form>
        </div>
      </main>
    </PortalShell>
  );
}