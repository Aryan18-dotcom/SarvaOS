"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  CircleDollarSign,
  Eye,
  Loader2,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  Utensils,
  X,
} from "lucide-react";
import {
  ensureDefaultSeed,
  enqueueSyncEvent,
  localDb,
  nextTokenNumber,
  type LocalBranchSettings,
  type LocalCustomer,
  type LocalInventoryItem,
  type LocalItemVariant,
  type LocalModifierGroup,
  type LocalModifierOption,
  type LocalOrder,
  type LocalPrepItem,
  type LocalProduct,
} from "../lib/localDb";
import { matchesMenuQuery } from "../lib/menuSearch";
import {
  buildCounterBillBytes,
  buildCounterBillHtml,
  buildKitchenKotBytes,
  buildKitchenKotHtml,
  formatTokenNumber,
} from "../lib/escpos";
import {
  getPendingSyncCount,
  getTrustedNowMs,
  scheduleBackgroundSync,
} from "../lib/sync";
import type { AppSession } from "../lib/types";

const money = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

type SelectedModifier = {
  groupName: string;
  optionName: string;
  price: number;
};

type CartItem = LocalProduct & {
  cartKey: string;
  baseName: string;
  quantity: number;
  specialNote: string;
  selectedVariant?: LocalItemVariant;
  selectedModifiers: SelectedModifier[];
};

const foodDotColor: Record<string, string> = {
  VEG: "#16a34a",
  NON_VEG: "#dc2626",
  EGG: "#d97706",
  VEGAN: "#0d9488",
};

function hasCustomization(product: LocalProduct): boolean {
  const hasVariants = Array.isArray(product.variants) && product.variants.length > 0;
  const hasModifiers =
    Array.isArray(product.modifierGroups) &&
    product.modifierGroups.some((g) => Array.isArray(g.options) && g.options.length > 0);
  return hasVariants || hasModifiers;
}

function getDisplayName(
  baseName: string,
  variant?: LocalItemVariant,
  modifiers: SelectedModifier[] = []
): string {
  const parts: string[] = [];
  if (variant?.name) parts.push(variant.name);
  if (modifiers.length > 0) {
    parts.push(...modifiers.map((m) => m.optionName));
  }
  return parts.length > 0 ? `${baseName} (${parts.join(", ")})` : baseName;
}

function buildCartKey(
  productId: string,
  variant?: LocalItemVariant,
  modifiers: SelectedModifier[] = []
): string {
  const vKey = variant ? variant._id || variant.name : "base";
  const mKey = modifiers
    .map((m) => `${m.groupName}:${m.optionName}`)
    .sort()
    .join("|");
  return `${productId}::${vKey}::${mKey}`;
}

/**
 * Offline-first local inventory & prep-item deduction.
 * Looks up Recipe + PrepItems in Dexie, converts units (gm<->kg, ml<->ltr),
 * decrements localDb.inventory and localDb.prepItems directly, and returns
 * updated rows + atomic negative deltas for idempotent Cloud sync.
 */
async function deductLocalInventoryForOrder(
  branchId: string,
  orderItems: LocalOrder["items"]
): Promise<{
  updatedInventory: LocalInventoryItem[];
  updatedPreps: LocalPrepItem[];
  invDeltas: Map<string, number>;
  prepDeltas: Map<string, number>;
}> {
  const UNIT_FACTOR: Record<string, { family: string; factor: number }> = {
    gm: { family: "WEIGHT", factor: 1 },
    kg: { family: "WEIGHT", factor: 1000 },
    ml: { family: "VOLUME", factor: 1 },
    ltr: { family: "VOLUME", factor: 1000 },
  };

  const convert = (qty: number, from: string, to: string) => {
    const f = from.toLowerCase();
    const t = to.toLowerCase();
    if (f === t) return qty;
    const fm = UNIT_FACTOR[f];
    const tm = UNIT_FACTOR[t];
    if (!fm || !tm || fm.family !== tm.family) return qty;
    return (qty * fm.factor) / tm.factor;
  };

  const [recipes, preps, inventory] = await Promise.all([
    localDb.recipes.where("branchId").equals(branchId).toArray(),
    localDb.prepItems.where("branchId").equals(branchId).toArray(),
    localDb.inventory.where("branchId").equals(branchId).toArray(),
  ]);

  const invById = new Map<string, LocalInventoryItem>();
  for (const inv of inventory) {
    if (inv._id) invById.set(String(inv._id), inv);
    invById.set(String(inv.id), inv);
  }
  const prepById = new Map(preps.map((p) => [String(p.id), p]));

  const updatedInvIds = new Set<string>();
  const updatedPrepIds = new Set<string>();
  const invDeltas = new Map<string, number>();
  const prepDeltas = new Map<string, number>();
  const now = new Date(getTrustedNowMs()).toISOString();

  const applyRawDeduction = (invId: string, qty: number, unit: string) => {
    const inv = invById.get(String(invId));
    if (!inv) return;
    const deduct = convert(qty, unit || inv.unit, inv.unit);
    inv.quantity = Math.max(
      0,
      Math.round((Number(inv.quantity) - deduct) * 10000) / 10000
    );
    inv.updatedAt = now;
    inv.syncStatus = "PENDING";
    updatedInvIds.add(inv.id);
    invDeltas.set(inv.id, (invDeltas.get(inv.id) ?? 0) - deduct);
  };

  for (const line of orderItems) {
    const orderQty = Number(line.quantity) || 1;
    const variant = String(line.variantName || "").trim();

    // 1. Exact variant match first, then fallback to base recipe
    let recipe = recipes.find(
      (r) => r.menuItemId === line.productId && (r.variantName || "") === variant
    );
    if (!recipe && variant) {
      recipe = recipes.find(
        (r) => r.menuItemId === line.productId && !(r.variantName || "")
      );
    }
    if (!recipe) continue;

    // 2. Direct raw ingredients
    for (const ing of recipe.ingredients || []) {
      applyRawDeduction(
        ing.inventoryItemId,
        Number(ing.quantity) * orderQty,
        ing.unit
      );
    }

    // 3. In-house prep items: deduct tracked prep stock directly
    for (const p of recipe.prepItems || []) {
      const prep = prepById.get(String(p.prepItemId));
      if (!prep) continue;
      const usedPrepQty = convert(
        Number(p.quantity) * orderQty,
        p.unit || prep.yieldUnit,
        prep.yieldUnit
      );
      prep.quantity = Math.max(
        0,
        Math.round(
          (Number(prep.quantity ?? prep.yieldQty ?? 0) - usedPrepQty) * 10000
        ) / 10000
      );
      prep.updatedAt = now;
      prep.syncStatus = "PENDING";
      updatedPrepIds.add(prep.id);
      prepDeltas.set(prep.id, (prepDeltas.get(prep.id) ?? 0) - usedPrepQty);
    }
  }

  const updatedInventory = inventory.filter((i) => updatedInvIds.has(i.id));
  const updatedPreps = preps.filter((p) => updatedPrepIds.has(p.id));

  if (updatedInventory.length > 0) {
    await localDb.inventory.bulkPut(updatedInventory);
  }
  if (updatedPreps.length > 0) {
    await localDb.prepItems.bulkPut(updatedPreps);
  }

  return { updatedInventory, updatedPreps, invDeltas, prepDeltas };
}

type Props = {
  session: AppSession;
  onSyncFeatures?: () => Promise<{ ok: boolean; message: string }>;
  editingOrder?: LocalOrder | null;
  onClearEditing?: () => void;
};

export function PosScreen({ session, editingOrder, onClearEditing }: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  const loadedEditIdRef = useRef<string | null>(null);
  const [deviceId, setDeviceId] = useState("");
  const [products, setProducts] = useState<LocalProduct[]>([]);
  const [branch, setBranch] = useState<LocalBranchSettings | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [settledOrder, setSettledOrder] = useState<LocalOrder | null>(null);
  const [showBill, setShowBill] = useState(false);
  const [showKot, setShowKot] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [customerInfo, setCustomerInfo] = useState<LocalCustomer | null>(null);
  const [discountPercent, setDiscountPercent] = useState(0);
  const [notes, setNotes] = useState("");
  const [search, setSearch] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [printingTarget, setPrintingTarget] = useState<"" | "bill" | "kot" | "both">("");
  const [pendingSync, setPendingSync] = useState(0);

  // Customization modal state
  const [customizingProduct, setCustomizingProduct] = useState<LocalProduct | null>(null);
  const [draftVariant, setDraftVariant] = useState<LocalItemVariant | undefined>(undefined);
  const [draftModifiers, setDraftModifiers] = useState<Record<string, LocalModifierOption[]>>({});
  const [draftNote, setDraftNote] = useState("");
  const [customError, setCustomError] = useState("");

  useEffect(() => {
    window.sarvaDesktop?.getDeviceId?.().then(setDeviceId).catch(() => {});
  }, []);

  const loadLocal = useCallback(async () => {
    await ensureDefaultSeed(session.branch.name || "SarvaOS Counter");
    const [items, settings, pending] = await Promise.all([
      localDb.products.filter((p) => p.available).toArray(),
      localDb.settings.get("branch-default"),
      getPendingSyncCount(),
    ]);
    setProducts(items);
    if (settings) setBranch(settings);
    setPendingSync(pending);
  }, [session.branch.name]);

  useEffect(() => {
    loadLocal().catch((e) => setStatus(e.message));
  }, [loadLocal]);

  // Refresh menu live from Dexie whenever background sync/pull updates products
  useEffect(() => {
    const onMenuSynced = () => {
      loadLocal().catch((e) => setStatus(e.message));
    };
    window.addEventListener("sarva:menu-synced", onMenuSynced);
    return () => window.removeEventListener("sarva:menu-synced", onMenuSynced);
  }, [loadLocal]);

  // Pre-fill cart when redirected from OrdersPage -> Edit Order
  useEffect(() => {
    if (!editingOrder) {
      loadedEditIdRef.current = null;
      return;
    }
    if (products.length === 0 || loadedEditIdRef.current === editingOrder.id) {
      return;
    }
    loadedEditIdRef.current = editingOrder.id;

    setSettledOrder(null);
    setCustomerName(editingOrder.customerName || "");
    setCustomerPhone(editingOrder.customerPhone || "");
    setWhatsappOptIn(Boolean(editingOrder.whatsappOptIn));
    setDiscountPercent(editingOrder.discountPercent || 0);
    setNotes(editingOrder.notes || "");
    setCart(
      editingOrder.items.map((item, idx) => {
        const match = products.find((p) => p.id === item.productId);
        return {
          ...(match ?? {
            id: item.productId,
            name: item.name,
            categoryName: "Menu",
            price: item.unitPrice,
            available: true,
            updatedAt: editingOrder.updatedAt,
          }),
          cartKey: `${item.productId}::edit-${idx}`,
          baseName: item.name,
          name: item.name,
          price: item.unitPrice,
          quantity: item.quantity,
          specialNote: item.specialNote || "",
          selectedVariant: item.variantName
            ? { name: item.variantName, price: item.unitPrice }
            : undefined,
          selectedModifiers: [],
        };
      })
    );
    setStatus(
      `Editing Token #${formatTokenNumber(
        editingOrder.tokenNumber
      )} — saving will issue a revised bill and archive the old order as DISCARDED.`
    );
  }, [editingOrder, products]);

  const subtotal = useMemo(
    () =>
      Math.round(
        cart.reduce((sum, entry) => sum + entry.price * entry.quantity, 0) * 100
      ) / 100,
    [cart]
  );

  const maxSafeDiscountPercent = cart.length
    ? Math.min(...cart.map((item) => item.maxDiscountPercent ?? 0))
    : 0;
  const appliedDiscountPercent = Math.min(discountPercent, maxSafeDiscountPercent);
  const discountAmount = Math.round(subtotal * appliedDiscountPercent) / 100;
  const grandTotal = Math.round((subtotal - discountAmount) * 100) / 100;

  // Live preview order built strictly from the current cart
  const liveOrder = useMemo<LocalOrder | null>(() => {
    if (cart.length === 0) return null;
    const now = new Date(getTrustedNowMs()).toISOString();
    return {
      id: "draft-preview",
      tokenNumber: editingOrder?.tokenNumber ?? 0,
      branchId: session.branch.id,
      customerName: customerName.trim() || "Walk-in",
      customerPhone: customerPhone.replace(/\D/g, ""),
      whatsappOptIn,
      items: cart.map((c) => ({
        productId: c.id,
        name: c.name,
        variantName: c.selectedVariant?.name || "",
        quantity: c.quantity,
        unitPrice: c.price,
        total: Math.round(c.price * c.quantity * 100) / 100,
        specialNote: c.specialNote,
      })),
      subtotal,
      discountPercent: appliedDiscountPercent,
      discountAmount,
      taxAmount: 0,
      grandTotal,
      paymentMode: "CASH",
      notes: notes.trim(),
      replacesOrderId: editingOrder?.id,
      status: "SETTLED",
      syncStatus: "PENDING",
      createdAt: now,
      updatedAt: now,
    };
  }, [
    cart,
    editingOrder,
    session.branch.id,
    customerName,
    customerPhone,
    whatsappOptIn,
    subtotal,
    appliedDiscountPercent,
    discountAmount,
    grandTotal,
    notes,
  ]);

  const activeModalOrder = settledOrder ?? liveOrder;
  const isPreview = !settledOrder && Boolean(liveOrder);

  const alertEmptyOrder = useCallback(() => {
    setStatus("Please add items to the order first.");
    window.alert("Please add items to the order first.");
  }, []);

  const resetOrderState = useCallback(() => {
    setShowBill(false);
    setShowKot(false);
    setSettledOrder(null);
    setCart([]);
    setCustomerName("");
    setCustomerPhone("");
    setWhatsappOptIn(false);
    setCustomerInfo(null);
    setDiscountPercent(0);
    setNotes("");
    setQrDataUrl("");
    setSearch("");
    setStatus("");
    onClearEditing?.();
  }, [onClearEditing]);

  // Offline customer lookup from Dexie
  useEffect(() => {
    const phone = customerPhone.replace(/\D/g, "");
    if (!/^\d{10}$/.test(phone)) {
      setCustomerInfo(null);
      return;
    }
    localDb.customers.get(phone).then((found) => {
      if (found) {
        setCustomerInfo(found);
        setWhatsappOptIn(found.whatsappOptIn);
        if (!customerName) setCustomerName(found.name);
        setDiscountPercent(found.suggestedDiscountPercent || 0);
      } else {
        setCustomerInfo(null);
      }
    });
  }, [customerPhone, customerName]);

  // Offline UPI QR generation
  useEffect(() => {
    if (!activeModalOrder || !branch?.upiId || activeModalOrder.grandTotal <= 0) {
      setQrDataUrl("");
      return;
    }
    const tn =
      activeModalOrder.tokenNumber > 0
        ? `Order_${formatTokenNumber(activeModalOrder.tokenNumber)}`
        : "Order_Draft";
    const uri = `upi://pay?pa=${encodeURIComponent(
      branch.upiId
    )}&pn=${encodeURIComponent(
      branch.upiPayerName || branch.name
    )}&am=${activeModalOrder.grandTotal.toFixed(2)}&cu=${
      branch.upiCurrency || "INR"
    }&tn=${tn}`;
    let active = true;
    QRCode.toDataURL(uri, { width: 220, margin: 1 })
      .then((url) => active && setQrDataUrl(url))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [activeModalOrder, branch]);

  const commitToCart = useCallback(
    (
      product: LocalProduct,
      variant?: LocalItemVariant,
      selectedModifiers: SelectedModifier[] = [],
      specialNote = ""
    ) => {
      setSettledOrder(null);

      const basePrice = variant ? Number(variant.price) || 0 : Number(product.price) || 0;
      const modifiersTotal = selectedModifiers.reduce(
        (sum, m) => sum + (Number(m.price) || 0),
        0
      );
      const unitPrice = Math.round((basePrice + modifiersTotal) * 100) / 100;
      const displayName = getDisplayName(product.name, variant, selectedModifiers);
      const cartKey = buildCartKey(product.id, variant, selectedModifiers);

      setCart((current) => {
        const found = current.find((entry) => entry.cartKey === cartKey);
        if (found) {
          return current.map((entry) =>
            entry.cartKey === cartKey
              ? {
                  ...entry,
                  quantity: entry.quantity + 1,
                  specialNote: specialNote || entry.specialNote,
                }
              : entry
          );
        }
        return [
          ...current,
          {
            ...product,
            cartKey,
            baseName: product.name,
            name: displayName,
            price: unitPrice,
            quantity: 1,
            specialNote,
            selectedVariant: variant,
            selectedModifiers,
          },
        ];
      });
    },
    []
  );

  const openCustomizer = useCallback((product: LocalProduct) => {
    const defaultVariant =
      product.variants?.find((v) => v.isDefault) ?? product.variants?.[0];

    const initialModifiers: Record<string, LocalModifierOption[]> = {};
    for (const group of product.modifierGroups ?? []) {
      const defaults = (group.options ?? []).filter((o) => o.isDefault);
      if (defaults.length > 0) {
        initialModifiers[group.name] =
          group.selectionType === "SINGLE" ? [defaults[0]] : defaults;
      } else {
        initialModifiers[group.name] = [];
      }
    }

    setDraftVariant(defaultVariant);
    setDraftModifiers(initialModifiers);
    setDraftNote("");
    setCustomError("");
    setCustomizingProduct(product);
  }, []);

  const addProduct = useCallback(
    (product: LocalProduct) => {
      if (hasCustomization(product)) {
        openCustomizer(product);
        return;
      }
      commitToCart(product);
    },
    [commitToCart, openCustomizer]
  );

  const toggleModifierOption = (
    group: LocalModifierGroup,
    option: LocalModifierOption
  ) => {
    setCustomError("");
    setDraftModifiers((prev) => {
      const current = prev[group.name] ?? [];
      const optKey = option._id || option.name;
      const exists = current.some((o) => (o._id || o.name) === optKey);

      if (group.selectionType === "SINGLE") {
        if (exists && !group.required && (group.minSelect ?? 0) === 0) {
          return { ...prev, [group.name]: [] };
        }
        return { ...prev, [group.name]: [option] };
      }

      if (exists) {
        return {
          ...prev,
          [group.name]: current.filter((o) => (o._id || o.name) !== optKey),
        };
      }
      if (group.maxSelect && group.maxSelect > 0 && current.length >= group.maxSelect) {
        setCustomError(`Select at most ${group.maxSelect} option(s) for ${group.name}.`);
        return prev;
      }
      return { ...prev, [group.name]: [...current, option] };
    });
  };

  const confirmCustomization = () => {
    if (!customizingProduct) return;

    for (const group of customizingProduct.modifierGroups ?? []) {
      const picked = draftModifiers[group.name] ?? [];
      const minRequired = group.required
        ? Math.max(1, group.minSelect ?? 1)
        : group.minSelect ?? 0;

      if (picked.length < minRequired) {
        setCustomError(
          `Please select at least ${minRequired} option(s) for "${group.name}".`
        );
        return;
      }
      if (group.maxSelect && group.maxSelect > 0 && picked.length > group.maxSelect) {
        setCustomError(
          `Please select at most ${group.maxSelect} option(s) for "${group.name}".`
        );
        return;
      }
    }

    const flatModifiers: SelectedModifier[] = [];
    for (const group of customizingProduct.modifierGroups ?? []) {
      for (const opt of draftModifiers[group.name] ?? []) {
        flatModifiers.push({
          groupName: group.name,
          optionName: opt.name,
          price: Number(opt.price) || 0,
        });
      }
    }

    commitToCart(customizingProduct, draftVariant, flatModifiers, draftNote.trim());
    setCustomizingProduct(null);
  };

  const draftUnitPrice = useMemo(() => {
    if (!customizingProduct) return 0;
    const base = draftVariant
      ? Number(draftVariant.price) || 0
      : Number(customizingProduct.price) || 0;
    const modSum = Object.values(draftModifiers)
      .flat()
      .reduce((sum, o) => sum + (Number(o.price) || 0), 0);
    return Math.round((base + modSum) * 100) / 100;
  }, [customizingProduct, draftVariant, draftModifiers]);

  const changeQuantity = useCallback((cartKey: string, delta: number) => {
    setCart((current) =>
      current
        .map((item) =>
          item.cartKey === cartKey
            ? { ...item, quantity: Math.max(0, item.quantity + delta) }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  }, []);

  const cancelEditing = useCallback(() => {
    resetOrderState();
    setStatus("Order edit cancelled.");
  }, [resetOrderState]);

  const sendToPrinter = useCallback(
    async (target: "bill" | "kot", order: LocalOrder) => {
      if (!branch) return;
      const allPrinters = await localDb.printers
        .filter((p) => p.enabled)
        .toArray();
      const fn = target === "bill" ? "Counter" : "KOT";
      let targets = allPrinters.filter((p) => p.function === fn);
      if (target === "kot" && targets.length === 0) {
        targets = allPrinters.filter((p) => p.function === "Kitchen");
      }
      if (!targets.length) {
        throw new Error(`No ${fn} printer configured. Open Settings -> Printers.`);
      }

      let billQrUrl: string | undefined;
      if (
        target === "bill" &&
        order.paymentMode === "UPI" &&
        branch.upiId &&
        order.grandTotal > 0
      ) {
        const tn =
          order.tokenNumber > 0
            ? `Order_${formatTokenNumber(order.tokenNumber)}`
            : "Order_Draft";
        const uri = `upi://pay?pa=${encodeURIComponent(
          branch.upiId
        )}&pn=${encodeURIComponent(
          branch.upiPayerName || branch.name
        )}&am=${order.grandTotal.toFixed(2)}&cu=${
          branch.upiCurrency || "INR"
        }&tn=${tn}`;
        try {
          billQrUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
        } catch {
          billQrUrl = undefined;
        }
      }

      const desktop = window.sarvaDesktop as any;
      for (const p of targets) {
        if (p.connectionType === "wifi" && p.host && desktop?.printRawWifi) {
          const bytes =
            target === "bill"
              ? buildCounterBillBytes(
                  branch,
                  order,
                  p.paperWidth === 58 ? 32 : 42
                )
              : buildKitchenKotBytes(
                  branch,
                  order,
                  p.paperWidth === 58 ? 32 : 42
                );
          await desktop.printRawWifi({
            host: p.host,
            port: p.port || 9100,
            bytes,
          });
        } else if (desktop?.printOsSilent) {
          const html =
            target === "bill"
              ? buildCounterBillHtml(branch, order, p.paperWidth, billQrUrl)
              : buildKitchenKotHtml(branch, order, p.paperWidth);
          await desktop.printOsSilent({ deviceName: p.queueName, html });
        }
      }
    },
    [branch]
  );

  const printOrder = useCallback(
    async (target: "bill" | "kot" | "both", orderToPrint?: LocalOrder) => {
      const order = orderToPrint ?? activeModalOrder;
      if (!order) {
        alertEmptyOrder();
        return;
      }
      if (!branch || printingTarget) return;
      setPrintingTarget(target);
      try {
        if (target === "both") {
          await sendToPrinter("bill", order);
          await sendToPrinter("kot", order);
        } else {
          await sendToPrinter(target, order);
        }
        const label =
          order.tokenNumber > 0
            ? `token #${formatTokenNumber(order.tokenNumber)}`
            : "draft preview";
        const targetLabel =
          target === "both" ? "Bill & KOT" : target === "bill" ? "Bill" : "KOT";
        setStatus(`${targetLabel} sent for ${label}.`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : "Print failed");
      } finally {
        setPrintingTarget("");
      }
    },
    [activeModalOrder, branch, printingTarget, sendToPrinter, alertEmptyOrder]
  );

  const settle = useCallback(
    async (paymentMode: "CASH" | "UPI") => {
      if (!cart.length) {
        alertEmptyOrder();
        return;
      }
      if (busy) return;
      setBusy(true);
      setStatus("");
      try {
        const tokenNumber = await nextTokenNumber();
        const now = new Date(getTrustedNowMs()).toISOString();
        const phone = customerPhone.replace(/\D/g, "");
        const order: LocalOrder = {
          id: `ord-${crypto.randomUUID()}`,
          tokenNumber,
          branchId: session.branch.id,
          customerName: customerName.trim() || "Walk-in",
          customerPhone: phone,
          whatsappOptIn,
          items: cart.map((c) => ({
            productId: c.id,
            name: c.name,
            variantName: c.selectedVariant?.name || "",
            quantity: c.quantity,
            unitPrice: c.price,
            total: Math.round(c.price * c.quantity * 100) / 100,
            specialNote: c.specialNote,
          })),
          subtotal,
          discountPercent: appliedDiscountPercent,
          discountAmount,
          taxAmount: 0,
          grandTotal,
          paymentMode,
          notes: notes.trim(),
          replacesOrderId: editingOrder?.id,
          status: "SETTLED",
          syncStatus: "PENDING",
          createdAt: now,
          updatedAt: now,
        };

        await localDb.orders.put(order);
        await enqueueSyncEvent("ORDER", "UPSERT", order);

        // Offline-first inventory & prep-item deduction: emit atomic negative deltas
        // so concurrent Owner Portal restocks and offline POS deductions never overwrite.
        const { updatedInventory, updatedPreps, invDeltas, prepDeltas } =
          await deductLocalInventoryForOrder(session.branch.id, order.items);
        for (const inv of updatedInventory) {
          await enqueueSyncEvent("INVENTORY", "UPSERT", {
            ...inv,
            delta: Math.round((invDeltas.get(inv.id) ?? 0) * 10000) / 10000,
          });
        }
        for (const p of updatedPreps) {
          await enqueueSyncEvent("PREP", "UPSERT", {
            ...p,
            delta: Math.round((prepDeltas.get(p.id) ?? 0) * 10000) / 10000,
          });
        }

        // Archive old order as DISCARDED for GST & audit trail
        if (editingOrder) {
          const discardedOld: LocalOrder = {
            ...editingOrder,
            status: "DISCARDED",
            isHidden: true,
            replacedByOrderId: order.id,
            discardedAt: now,
            syncStatus: "PENDING",
            updatedAt: now,
          };
          await localDb.orders.put(discardedOld);
          await enqueueSyncEvent("ORDER", "UPSERT", discardedOld);
          onClearEditing?.();
        }

        if (/^\d{10}$/.test(phone)) {
          const prev = await localDb.customers.get(phone);
          const visits = editingOrder
            ? prev?.visitCount ?? 1
            : (prev?.visitCount ?? 0) + 1;
          const totalSpent = editingOrder
            ? Math.max(0, (prev?.totalSpent ?? 0) - editingOrder.grandTotal) +
              grandTotal
            : (prev?.totalSpent ?? 0) + grandTotal;
          await localDb.customers.put({
            phone,
            name: customerName.trim() || prev?.name || "Customer",
            whatsappOptIn,
            visitCount: visits,
            totalSpent,
            averageOrderCost: Math.round((totalSpent / visits) * 100) / 100,
            suggestedDiscountPercent: visits >= 5 ? 10 : visits >= 3 ? 5 : 0,
            lastVisitAt: now,
          });
        }

        setSettledOrder(order);
        setShowKot(false);
        setShowBill(true);
        setPendingSync(await getPendingSyncCount());
        const stockUpdateParts: string[] = [];
        if (updatedInventory.length > 0) {
          stockUpdateParts.push(`${updatedInventory.length} raw item(s)`);
        }
        if (updatedPreps.length > 0) {
          stockUpdateParts.push(`${updatedPreps.length} prep item(s)`);
        }
        setStatus(
          editingOrder
            ? `Revised order #${formatTokenNumber(
                tokenNumber
              )} saved. Old order #${formatTokenNumber(
                editingOrder.tokenNumber
              )} archived as DISCARDED.`
            : `Order #${formatTokenNumber(tokenNumber)} saved locally${
                stockUpdateParts.length > 0
                  ? ` · updated ${stockUpdateParts.join(" & ")}`
                  : ""
              }.`
        );

        scheduleBackgroundSync(() => ({
          accessToken: session.accessToken,
          deviceId,
          branchId: session.branch.id,
        }));
      } catch (e) {
        setStatus(e instanceof Error ? e.message : "Unable to save order");
      } finally {
        setBusy(false);
      }
    },
    [
      cart,
      busy,
      customerPhone,
      customerName,
      whatsappOptIn,
      subtotal,
      appliedDiscountPercent,
      discountAmount,
      grandTotal,
      notes,
      session.branch.id,
      session.accessToken,
      deviceId,
      editingOrder,
      onClearEditing,
      alertEmptyOrder,
    ]
  );

  const handleViewBill = useCallback(() => {
    if (!activeModalOrder) {
      alertEmptyOrder();
      return;
    }
    setShowBill(true);
  }, [activeModalOrder, alertEmptyOrder]);

  const handleViewKot = useCallback(() => {
    if (!activeModalOrder) {
      alertEmptyOrder();
      return;
    }
    setShowKot(true);
  }, [activeModalOrder, alertEmptyOrder]);

  const visibleProducts = useMemo(
    () => products.filter((p) => matchesMenuQuery(p, search)),
    [products, search]
  );

  const productSections = useMemo(() => {
    const sections: Record<string, Record<string, LocalProduct[]>> = {};
    for (const product of visibleProducts) {
      const section =
        product.parentCategoryName || product.categoryName || "Menu";
      const sub = product.parentCategoryName ? product.categoryName : "";
      if (!sections[section]) sections[section] = {};
      if (!sections[section][sub]) sections[section][sub] = [];
      sections[section][sub].push(product);
    }
    return sections;
  }, [visibleProducts]);

  // Fast counter keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isTyping =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

      if (e.key === "Escape") {
        if (customizingProduct) {
          setCustomizingProduct(null);
          return;
        }
        if (showBill && settledOrder) {
          resetOrderState();
          return;
        }
        setShowBill(false);
        setShowKot(false);
        if (search) setSearch("");
        return;
      }
      if (customizingProduct) return;

      if (e.key === "F2" || (e.key === "/" && !isTyping)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.key === "F4") {
        e.preventDefault();
        void printOrder("kot");
        return;
      }
      if (e.key === "F8") {
        e.preventDefault();
        void settle("CASH");
        return;
      }
      if (e.key === "F9") {
        e.preventDefault();
        void settle("UPI");
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        void printOrder("bill");
        return;
      }
      if (!isTyping && cart.length > 0) {
        const last = cart[cart.length - 1];
        if (e.key === "+" || e.key === "=") {
          e.preventDefault();
          changeQuantity(last.cartKey, 1);
        } else if (e.key === "-") {
          e.preventDefault();
          changeQuantity(last.cartKey, -1);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    search,
    showBill,
    settledOrder,
    cart,
    settle,
    printOrder,
    changeQuantity,
    customizingProduct,
    resetOrderState,
  ]);

  return (
    <div className="pos-layout">
      <section className="pos-menu-col">
        <div className="pos-header">
          <div>
            <p className="muted-note" style={{ margin: 0 }}>
              Offline-first billing ·{" "}
              {pendingSync > 0 ? `${pendingSync} pending sync` : "All synced"}
            </p>
            <h2>Start an order</h2>
          </div>
          <label className="pos-search-box">
            <Search size={18} style={{ opacity: 0.45, flexShrink: 0 }} />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  visibleProducts.length > 0 &&
                  search.trim()
                ) {
                  e.preventDefault();
                  addProduct(visibleProducts[0]);
                  setSearch("");
                }
              }}
              placeholder="Search menu or code (e.g. PBM) [F2]"
            />
          </label>
        </div>

        <div>
          {products.length === 0 ? (
            <div
              style={{
                background: "#f2f1ed",
                padding: 32,
                borderRadius: 12,
                textAlign: "center",
                fontSize: 14,
                opacity: 0.75,
              }}
            >
              No menu items synced yet. Connect to the internet to pull your branch menu.
            </div>
          ) : (
            Object.entries(productSections).map(([sectionName, subsections]) => (
              <section key={sectionName}>
                <h3 className="pos-section-title">{sectionName}</h3>
                <div>
                  {Object.entries(subsections).map(([sub, items]) => (
                    <div key={sub || sectionName}>
                      {sub && <h4 className="pos-sub-title">{sub}</h4>}
                      <div className="pos-card-grid">
                        {items.map((product) => {
                          const customizable = hasCustomization(product);
                          const dotColor = product.foodType
                            ? foodDotColor[product.foodType] ?? "#16a34a"
                            : undefined;
                          const startingPrice =
                            product.variants && product.variants.length > 0
                              ? Math.min(...product.variants.map((v) => Number(v.price) || 0))
                              : product.price;

                          return (
                            <button
                              key={product.id}
                              type="button"
                              onClick={() => addProduct(product)}
                              className="pos-item-card"
                            >
                              <div className="pos-card-top">
                                <span
                                  className="pos-icon-badge"
                                  style={{ position: "relative" }}
                                >
                                  <Utensils size={18} />
                                  {dotColor && (
                                    <span
                                      title={product.foodType}
                                      style={{
                                        position: "absolute",
                                        top: -2,
                                        right: -2,
                                        width: 8,
                                        height: 8,
                                        borderRadius: "50%",
                                        background: dotColor,
                                        border: "1.5px solid #fff",
                                      }}
                                    />
                                  )}
                                </span>
                                {product.shortCode && (
                                  <span className="pos-code-pill">
                                    {product.shortCode}
                                  </span>
                                )}
                              </div>
                              <span className="pos-item-name">{product.name}</span>
                              {product.servingInfo && (
                                <span
                                  style={{
                                    fontSize: 11,
                                    opacity: 0.6,
                                    display: "block",
                                  }}
                                >
                                  {product.servingInfo}
                                </span>
                              )}
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  width: "100%",
                                  gap: 6,
                                }}
                              >
                                <span className="pos-item-price">
                                  {customizable && product.variants?.length
                                    ? `From ${money(startingPrice)}`
                                    : money(product.price)}
                                </span>
                                {customizable && (
                                  <span
                                    style={{
                                      fontSize: 10,
                                      fontWeight: 700,
                                      padding: "2px 6px",
                                      borderRadius: 999,
                                      background: "rgba(21,128,61,0.1)",
                                      color: "#15803d",
                                    }}
                                  >
                                    Add-ons
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </section>

      <aside className="pos-cart-rail">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <span className="eyebrow">
              {editingOrder
                ? `Editing Token #${formatTokenNumber(editingOrder.tokenNumber)}`
                : "Current order"}
            </span>
            <h2 style={{ margin: "2px 0 0", fontSize: 20 }}>
              {editingOrder ? "Revised Checkout" : "Checkout"}
            </h2>
          </div>
          {editingOrder ? (
            <button
              type="button"
              onClick={cancelEditing}
              className="btn-secondary"
              style={{ padding: "6px 10px", fontSize: 12 }}
            >
              Cancel Edit
            </button>
          ) : (
            cart.length > 0 && (
              <button
                type="button"
                onClick={resetOrderState}
                aria-label="Clear order"
                className="btn-secondary"
                style={{ padding: "6px 8px" }}
              >
                <X size={16} />
              </button>
            )
          )}
        </div>

        <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
          <label style={{ fontSize: 11, fontWeight: 700, opacity: 0.7 }}>
            CUSTOMER NAME (OPTIONAL)
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Walk-in"
            />
          </label>
          <label style={{ fontSize: 11, fontWeight: 700, opacity: 0.7 }}>
            MOBILE NUMBER (OPTIONAL)
            <input
              inputMode="numeric"
              maxLength={10}
              value={customerPhone}
              onChange={(e) =>
                setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
              }
              placeholder="10-digit mobile"
            />
          </label>
          {customerInfo && (
            <div
              style={{
                background: "#f2f1ed",
                padding: "8px 10px",
                borderRadius: 8,
                fontSize: 12,
              }}
            >
              <strong>
                {customerInfo.visitCount} visit
                {customerInfo.visitCount === 1 ? "" : "s"} · Avg{" "}
                {money(customerInfo.averageOrderCost)}
              </strong>
            </div>
          )}
          <label style={{ fontSize: 11, fontWeight: 700, opacity: 0.7 }}>
            ORDER NOTE
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Note for entire order..."
            />
          </label>
        </div>

        <div style={{ display: "grid", gap: 12, marginTop: 16 }}>
          {cart.length === 0 ? (
            <div
              style={{
                background: "#f2f1ed",
                padding: 20,
                borderRadius: 12,
                textAlign: "center",
                fontSize: 13,
                opacity: 0.7,
              }}
            >
              Tap a menu item or press <b>F2</b> and type a code like <b>PBM</b>.
            </div>
          ) : (
            cart.map((item) => (
              <div
                key={item.cartKey}
                style={{
                  borderBottom: "1px solid rgba(0,0,0,0.08)",
                  paddingBottom: 10,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 8,
                  }}
                >
                  <div>
                    <p style={{ margin: 0, fontWeight: 600, fontSize: 14 }}>
                      {item.baseName}
                    </p>
                    {item.selectedVariant && (
                      <p style={{ margin: "2px 0 0", fontSize: 11, opacity: 0.75 }}>
                        Size: <b>{item.selectedVariant.name}</b>
                        {item.selectedVariant.servingInfo
                          ? ` (${item.selectedVariant.servingInfo})`
                          : ""}
                      </p>
                    )}
                    {item.selectedModifiers.length > 0 && (
                      <p style={{ margin: "2px 0 0", fontSize: 11, opacity: 0.75 }}>
                        Add-ons:{" "}
                        {item.selectedModifiers
                          .map((m) =>
                            m.price > 0
                              ? `${m.optionName} (+${money(m.price)})`
                              : m.optionName
                          )
                          .join(", ")}
                      </p>
                    )}
                    <p style={{ margin: "2px 0 0", fontSize: 12, opacity: 0.6 }}>
                      {money(item.price)} each
                    </p>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => changeQuantity(item.cartKey, -1)}
                      className="btn-secondary"
                      style={{ padding: "4px 6px" }}
                    >
                      <Minus size={14} />
                    </button>
                    <span
                      style={{
                        minWidth: 20,
                        textAlign: "center",
                        fontWeight: 700,
                        fontSize: 14,
                      }}
                    >
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => changeQuantity(item.cartKey, 1)}
                      className="btn-secondary"
                      style={{ padding: "4px 6px" }}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                </div>
                <input
                  value={item.specialNote}
                  onChange={(e) =>
                    setCart((cur) =>
                      cur.map((c) =>
                        c.cartKey === item.cartKey
                          ? { ...c, specialNote: e.target.value }
                          : c
                      )
                    )
                  }
                  placeholder="Special note (e.g. less spicy, Jain)"
                  style={{ marginTop: 6, fontSize: 12 }}
                />
              </div>
            ))
          )}
        </div>

        <div
          style={{
            borderTop: "1px solid rgba(0,0,0,0.1)",
            marginTop: 16,
            paddingTop: 12,
            fontSize: 14,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              opacity: 0.7,
            }}
          >
            <span>Subtotal</span>
            <span>{money(subtotal)}</span>
          </div>
          {discountAmount > 0 && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                color: "#15803d",
                marginTop: 4,
              }}
            >
              <span>Discount ({appliedDiscountPercent}%)</span>
              <span>−{money(discountAmount)}</span>
            </div>
          )}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontWeight: 700,
              fontSize: 18,
              marginTop: 8,
            }}
          >
            <span>Total due</span>
            <span>{money(grandTotal)}</span>
          </div>
        </div>

        <div className="pos-btn-row">
          <button
            type="button"
            disabled={busy}
            onClick={() => settle("CASH")}
            className="btn-secondary"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "11px 12px",
              fontWeight: 700,
            }}
          >
            <CircleDollarSign size={16} />{" "}
            {editingOrder ? "Save Cash [F8]" : "Cash [F8]"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => settle("UPI")}
            className="btn-primary"
            style={{ padding: "11px 12px", fontWeight: 700 }}
          >
            {editingOrder ? "Save UPI [F9]" : "Settle UPI [F9]"}
          </button>
        </div>

        <div className="pos-btn-row" style={{ marginTop: 8 }}>
          <button
            type="button"
            onClick={handleViewBill}
            className="btn-secondary"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              fontSize: 12,
            }}
          >
            <Receipt size={14} /> View bill
          </button>
          <button
            type="button"
            onClick={handleViewKot}
            className="btn-secondary"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              fontSize: 12,
            }}
          >
            <Eye size={14} /> View KOT
          </button>
          <button
            type="button"
            disabled={Boolean(printingTarget)}
            onClick={() => printOrder("bill")}
            className="btn-secondary"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              fontSize: 12,
            }}
          >
            {printingTarget === "bill" ? (
              <Loader2 size={14} />
            ) : (
              <Printer size={14} />
            )}
            Print bill [Ctrl+P]
          </button>
          <button
            type="button"
            disabled={Boolean(printingTarget)}
            onClick={() => printOrder("kot")}
            className="btn-secondary"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              fontSize: 12,
            }}
          >
            {printingTarget === "kot" ? (
              <Loader2 size={14} />
            ) : (
              <Printer size={14} />
            )}
            Print KOT [F4]
          </button>
        </div>

        {status && (
          <p
            role="status"
            style={{
              marginTop: 12,
              background: "#f2f1ed",
              padding: 10,
              borderRadius: 8,
              fontSize: 12,
            }}
          >
            {status}
          </p>
        )}
      </aside>

      {/* Variant & Add-on Customization Modal */}
      {customizingProduct && (
        <div
          className="update-backdrop"
          onMouseDown={(e) =>
            e.target === e.currentTarget && setCustomizingProduct(null)
          }
        >
          <section
            className="update-modal"
            style={{
              textAlign: "left",
              maxWidth: 460,
              maxHeight: "85vh",
              overflowY: "auto",
            }}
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
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {customizingProduct.foodType && (
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: "50%",
                        background:
                          foodDotColor[customizingProduct.foodType] ?? "#16a34a",
                        display: "inline-block",
                      }}
                    />
                  )}
                  <span className="eyebrow">Customize Item</span>
                </div>
                <h2 style={{ margin: "4px 0 0", fontSize: 20 }}>
                  {customizingProduct.name}
                </h2>
                {customizingProduct.description && (
                  <p style={{ margin: "4px 0 0", fontSize: 12, opacity: 0.7 }}>
                    {customizingProduct.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCustomizingProduct(null)}
                className="btn-secondary"
                style={{ padding: "4px 8px" }}
                aria-label="Close customization"
              >
                <X size={16} />
              </button>
            </div>

            {customizingProduct.variants && customizingProduct.variants.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <p
                  style={{
                    margin: "0 0 8px",
                    fontSize: 12,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    opacity: 0.7,
                  }}
                >
                  Select Variant / Size (Required)
                </p>
                <div style={{ display: "grid", gap: 8 }}>
                  {customizingProduct.variants.map((v) => {
                    const selected =
                      (draftVariant?._id || draftVariant?.name) === (v._id || v.name);
                    return (
                      <button
                        key={v._id || v.name}
                        type="button"
                        onClick={() => setDraftVariant(v)}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "10px 12px",
                          borderRadius: 10,
                          border: selected
                            ? "1.5px solid #111827"
                            : "1px solid rgba(0,0,0,0.12)",
                          background: selected ? "#f2f1ed" : "#fff",
                          cursor: "pointer",
                          fontSize: 13,
                        }}
                      >
                        <div style={{ textAlign: "left" }}>
                          <span style={{ fontWeight: 600 }}>{v.name}</span>
                          {v.servingInfo && (
                            <span
                              style={{
                                display: "block",
                                fontSize: 11,
                                opacity: 0.65,
                              }}
                            >
                              {v.servingInfo}
                            </span>
                          )}
                        </div>
                        <span style={{ fontWeight: 700 }}>{money(v.price)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {customizingProduct.modifierGroups?.map((group) => {
              if (!group.options?.length) return null;
              const picked = draftModifiers[group.name] ?? [];
              const ruleText = group.required
                ? `Required · ${
                    group.selectionType === "SINGLE"
                      ? "Pick 1"
                      : group.maxSelect
                      ? `Pick ${group.minSelect || 1}–${group.maxSelect}`
                      : `Pick at least ${group.minSelect || 1}`
                  }`
                : group.selectionType === "SINGLE"
                ? "Optional · Pick 1"
                : group.maxSelect
                ? `Optional · Up to ${group.maxSelect}`
                : "Optional · Multi-select";

              return (
                <div key={group._id || group.name} style={{ marginTop: 16 }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "baseline",
                      marginBottom: 8,
                    }}
                  >
                    <p
                      style={{
                        margin: 0,
                        fontSize: 12,
                        fontWeight: 700,
                        textTransform: "uppercase",
                        opacity: 0.75,
                      }}
                    >
                      {group.name}
                    </p>
                    <span style={{ fontSize: 11, opacity: 0.6 }}>{ruleText}</span>
                  </div>
                  <div style={{ display: "grid", gap: 6 }}>
                    {group.options.map((opt) => {
                      const optKey = opt._id || opt.name;
                      const isSelected = picked.some(
                        (p) => (p._id || p.name) === optKey
                      );
                      return (
                        <button
                          key={optKey}
                          type="button"
                          onClick={() => toggleModifierOption(group, opt)}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "9px 12px",
                            borderRadius: 10,
                            border: isSelected
                              ? "1.5px solid #15803d"
                              : "1px solid rgba(0,0,0,0.12)",
                            background: isSelected ? "#f0fdf4" : "#fff",
                            cursor: "pointer",
                            fontSize: 13,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span
                              style={{
                                width: 14,
                                height: 14,
                                borderRadius:
                                  group.selectionType === "SINGLE" ? "50%" : 4,
                                border: isSelected
                                  ? "5px solid #15803d"
                                  : "1.5px solid #9ca3af",
                                background: "#fff",
                                flexShrink: 0,
                              }}
                            />
                            <span>{opt.name}</span>
                          </div>
                          <span style={{ fontWeight: 600, fontSize: 12 }}>
                            {opt.price > 0 ? `+${money(opt.price)}` : "Free"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div style={{ marginTop: 16 }}>
              <label style={{ fontSize: 11, fontWeight: 700, opacity: 0.7 }}>
                SPECIAL NOTE (OPTIONAL)
                <input
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder="e.g. less spicy, Jain, no onion"
                />
              </label>
            </div>

            {customError && (
              <p
                style={{
                  marginTop: 12,
                  color: "#b91c1c",
                  background: "#fef2f2",
                  padding: "8px 10px",
                  borderRadius: 8,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {customError}
              </p>
            )}

            <div className="pos-btn-row" style={{ marginTop: 18 }}>
              <button
                type="button"
                onClick={() => setCustomizingProduct(null)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmCustomization}
                className="btn-primary"
                style={{ fontWeight: 700 }}
              >
                Add to Order · {money(draftUnitPrice)}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Bill Preview Modal */}
      {showBill && activeModalOrder && (
        <div
          className="update-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              if (settledOrder) {
                resetOrderState();
              } else {
                setShowBill(false);
              }
            }
          }}
        >
          <section className="update-modal" style={{ textAlign: "left" }}>
            <div style={{ textAlign: "center" }}>
              <h2 style={{ margin: 0 }}>{branch?.name || "Restaurant"}</h2>
              <span className="eyebrow">
                {activeModalOrder.tokenNumber > 0
                  ? `Token #${formatTokenNumber(activeModalOrder.tokenNumber)}`
                  : "LIVE ORDER"}
                {isPreview ? " · DRAFT PREVIEW" : ` · ${activeModalOrder.paymentMode}`}
                {activeModalOrder.replacesOrderId ? " · REVISED" : ""}
              </span>
            </div>
            <div
              style={{
                margin: "16px 0",
                borderTop: "1px dashed rgba(0,0,0,0.2)",
                borderBottom: "1px dashed rgba(0,0,0,0.2)",
                padding: "10px 0",
              }}
            >
              {activeModalOrder.items.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "4px 0",
                    fontSize: 14,
                  }}
                >
                  <span>
                    {item.quantity} × {item.name}
                  </span>
                  <span>{money(item.total)}</span>
                </div>
              ))}
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontWeight: 700,
                fontSize: 18,
              }}
            >
              <span>Total</span>
              <span>{money(activeModalOrder.grandTotal)}</span>
            </div>
            {qrDataUrl && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  background: "#f2f1ed",
                  padding: 10,
                  borderRadius: 10,
                  marginTop: 14,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt="UPI QR"
                  style={{
                    width: 92,
                    height: 92,
                    background: "#fff",
                    padding: 4,
                    borderRadius: 6,
                  }}
                />
                <div style={{ fontSize: 12 }}>
                  <span className="eyebrow">Scan to pay</span>
                  <p style={{ margin: "4px 0 0", fontWeight: 700, fontSize: 15 }}>
                    {money(activeModalOrder.grandTotal)}
                  </p>
                </div>
              </div>
            )}
            <div className="pos-btn-row" style={{ marginTop: 16 }}>
              <button
                type="button"
                onClick={() => {
                  if (settledOrder) {
                    resetOrderState();
                  } else {
                    setShowBill(false);
                  }
                }}
                className="btn-secondary"
              >
                Close
              </button>
              <button
                type="button"
                disabled={Boolean(printingTarget)}
                onClick={() => printOrder(settledOrder ? "both" : "bill", activeModalOrder)}
                className="btn-primary"
                style={{ fontWeight: 700 }}
              >
                {printingTarget === "both"
                  ? "Printing…"
                  : settledOrder
                  ? "Print Bill & KOT"
                  : "Print bill"}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* KOT Preview Modal */}
      {showKot && activeModalOrder && (
        <div
          className="update-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && setShowKot(false)}
        >
          <section className="update-modal" style={{ textAlign: "left" }}>
            <h2 style={{ textAlign: "center", margin: "0 0 12px" }}>
              KOT ·{" "}
              {activeModalOrder.tokenNumber > 0
                ? `Token #${formatTokenNumber(activeModalOrder.tokenNumber)}`
                : "DRAFT PREVIEW"}
            </h2>
            <div
              style={{
                borderTop: "1px dashed rgba(0,0,0,0.2)",
                borderBottom: "1px dashed rgba(0,0,0,0.2)",
                padding: "10px 0",
              }}
            >
              {activeModalOrder.items.map((item, idx) => (
                <div key={idx} style={{ padding: "6px 0" }}>
                  <p style={{ margin: 0, fontWeight: 700 }}>
                    {item.quantity} × {item.name}
                  </p>
                  {item.specialNote && (
                    <p
                      style={{
                        margin: "2px 0 0",
                        fontSize: 12,
                        color: "#92400e",
                      }}
                    >
                      Note: {item.specialNote}
                    </p>
                  )}
                </div>
              ))}
            </div>
            <div className="pos-btn-row" style={{ marginTop: 16 }}>
              <button
                type="button"
                onClick={() => setShowKot(false)}
                className="btn-secondary"
              >
                Close
              </button>
              <button
                type="button"
                disabled={Boolean(printingTarget)}
                onClick={() => printOrder("kot", activeModalOrder)}
                className="btn-primary"
              >
                Print KOT
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}