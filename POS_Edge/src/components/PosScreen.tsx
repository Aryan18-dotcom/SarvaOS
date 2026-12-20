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
  type LocalOrder,
  type LocalProduct,
} from "../lib/localDb";
import { matchesMenuQuery } from "../lib/menuSearch";
import {
  buildCounterBillBytes,
  buildKitchenKotBytes,
  formatTokenNumber,
} from "../lib/escpos";
import { getPendingSyncCount, scheduleBackgroundSync } from "../lib/syncEngine";
import type { AppSession } from "../lib/types";

const money = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

type CartItem = LocalProduct & { quantity: number; specialNote: string };

type Props = {
  session: AppSession;
  onSyncFeatures?: () => Promise<{ ok: boolean; message: string }>;
  editingOrder?: LocalOrder | null;
  onClearEditing?: () => void;
};

export function PosScreen({ session, editingOrder, onClearEditing }: Props) {
  const searchRef = useRef<HTMLInputElement>(null);
  const [deviceId, setDeviceId] = useState("");
  const [products, setProducts] = useState<LocalProduct[]>([]);
  const [branch, setBranch] = useState<LocalBranchSettings | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [lastOrder, setLastOrder] = useState<LocalOrder | null>(null);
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
  const [printingTarget, setPrintingTarget] = useState("");
  const [pendingSync, setPendingSync] = useState(0);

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

  // Pre-fill cart when redirected from OrdersPage -> Edit Order
  useEffect(() => {
    if (!editingOrder || products.length === 0) return;
    setCustomerName(editingOrder.customerName || "");
    setCustomerPhone(editingOrder.customerPhone || "");
    setWhatsappOptIn(Boolean(editingOrder.whatsappOptIn));
    setDiscountPercent(editingOrder.discountPercent || 0);
    setNotes(editingOrder.notes || "");
    setCart(
      editingOrder.items.map((item) => {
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
          quantity: item.quantity,
          specialNote: item.specialNote || "",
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
    if (!lastOrder || !branch?.upiId || lastOrder.grandTotal <= 0) {
      setQrDataUrl("");
      return;
    }
    const uri = `upi://pay?pa=${encodeURIComponent(
      branch.upiId
    )}&pn=${encodeURIComponent(
      branch.upiPayerName || branch.name
    )}&am=${lastOrder.grandTotal.toFixed(2)}&cu=${
      branch.upiCurrency || "INR"
    }&tn=Order_${formatTokenNumber(lastOrder.tokenNumber)}`;
    let active = true;
    QRCode.toDataURL(uri, { width: 220, margin: 1 })
      .then((url) => active && setQrDataUrl(url))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [lastOrder, branch]);

  const addProduct = useCallback((product: LocalProduct) => {
    setCart((current) => {
      const found = current.find((entry) => entry.id === product.id);
      if (found) {
        return current.map((entry) =>
          entry.id === product.id
            ? { ...entry, quantity: entry.quantity + 1 }
            : entry
        );
      }
      return [...current, { ...product, quantity: 1, specialNote: "" }];
    });
  }, []);

  const changeQuantity = useCallback((productId: string, delta: number) => {
    setCart((current) =>
      current
        .map((item) =>
          item.id === productId
            ? { ...item, quantity: Math.max(0, item.quantity + delta) }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  }, []);

  const cancelEditing = useCallback(() => {
    setCart([]);
    setCustomerName("");
    setCustomerPhone("");
    setWhatsappOptIn(false);
    setCustomerInfo(null);
    setNotes("");
    setDiscountPercent(0);
    setStatus("Order edit cancelled.");
    onClearEditing?.();
  }, [onClearEditing]);

  const printOrder = useCallback(
    async (target: "bill" | "kot", orderToPrint?: LocalOrder) => {
      const order = orderToPrint ?? lastOrder;
      if (!order || !branch || printingTarget) return;
      setPrintingTarget(target);
      try {
        const allPrinters = await localDb.printers
          .filter((p) => p.enabled)
          .toArray();
        const fn = target === "bill" ? "Counter" : "KOT";
        let targets = allPrinters.filter((p) => p.function === fn);
        if (target === "kot" && targets.length === 0) {
          targets = allPrinters.filter((p) => p.function === "Kitchen");
        }
        if (!targets.length) {
          setStatus(`No ${fn} printer configured. Open Settings -> Printers.`);
          return;
        }

        const bytes =
          target === "bill"
            ? buildCounterBillBytes(
                branch,
                order,
                targets[0].paperWidth === 58 ? 32 : 42
              )
            : buildKitchenKotBytes(
                branch,
                order,
                targets[0].paperWidth === 58 ? 32 : 42
              );

        const desktop = window.sarvaDesktop as any;
        for (const p of targets) {
          if (p.connectionType === "wifi" && p.host && desktop?.printRawWifi) {
            await desktop.printRawWifi({
              host: p.host,
              port: p.port || 9100,
              bytes,
            });
          } else if (desktop?.printOsSilent) {
            const html = `<pre style="font-family:monospace;font-size:12px;">${new TextDecoder().decode(
              new Uint8Array(bytes)
            )}</pre>`;
            await desktop.printOsSilent({ deviceName: p.queueName, html });
          }
        }
        setStatus(
          `${
            target === "bill" ? "Bill" : "KOT"
          } sent for token #${formatTokenNumber(order.tokenNumber)}.`
        );
      } catch (e) {
        setStatus(e instanceof Error ? e.message : "Print failed");
      } finally {
        setPrintingTarget("");
      }
    },
    [lastOrder, branch, printingTarget]
  );

  const settle = useCallback(
    async (paymentMode: "CASH" | "UPI") => {
      if (!cart.length || busy) return;
      setBusy(true);
      setStatus("");
      try {
        const tokenNumber = await nextTokenNumber();
        const now = new Date().toISOString();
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

        setLastOrder(order);
        setShowBill(true);
        setCart([]);
        setCustomerName("");
        setCustomerPhone("");
        setWhatsappOptIn(false);
        setCustomerInfo(null);
        setNotes("");
        setDiscountPercent(0);
        setPendingSync(await getPendingSyncCount());
        setStatus(
          editingOrder
            ? `Revised order #${formatTokenNumber(
                tokenNumber
              )} saved. Old order #${formatTokenNumber(
                editingOrder.tokenNumber
              )} archived as DISCARDED.`
            : `Order #${formatTokenNumber(tokenNumber)} saved locally.`
        );

        if (branch?.autoPrintBill) void printOrder("bill", order);
        if (branch?.autoPrintKOT) void printOrder("kot", order);

        // Trigger dirty-flag background sync (only sends if online & queue non-empty)
        scheduleBackgroundSync(() => ({
          accessToken: session.accessToken,
          deviceId,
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
      branch,
      printOrder,
      editingOrder,
      onClearEditing,
    ]
  );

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
        setShowBill(false);
        setShowKot(false);
        if (search) setSearch("");
        return;
      }
      if (e.key === "F2" || (e.key === "/" && !isTyping)) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.key === "F4") {
        e.preventDefault();
        if (lastOrder) void printOrder("kot");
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
        if (lastOrder) void printOrder("bill");
        return;
      }
      if (!isTyping && cart.length > 0) {
        const last = cart[cart.length - 1];
        if (e.key === "+" || e.key === "=") {
          e.preventDefault();
          changeQuantity(last.id, 1);
        } else if (e.key === "-") {
          e.preventDefault();
          changeQuantity(last.id, -1);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [search, lastOrder, cart, settle, printOrder, changeQuantity]);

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
          {Object.entries(productSections).map(([sectionName, subsections]) => (
            <section key={sectionName}>
              <h3 className="pos-section-title">{sectionName}</h3>
              <div>
                {Object.entries(subsections).map(([sub, items]) => (
                  <div key={sub || sectionName}>
                    {sub && <h4 className="pos-sub-title">{sub}</h4>}
                    <div className="pos-card-grid">
                      {items.map((product) => (
                        <button
                          key={product.id}
                          type="button"
                          onClick={() => addProduct(product)}
                          className="pos-item-card"
                        >
                          <div className="pos-card-top">
                            <span className="pos-icon-badge">
                              <Utensils size={18} />
                            </span>
                            {product.shortCode && (
                              <span className="pos-code-pill">
                                {product.shortCode}
                              </span>
                            )}
                          </div>
                          <span className="pos-item-name">{product.name}</span>
                          <span className="pos-item-price">
                            {money(product.price)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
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
                onClick={() => setCart([])}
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
                key={item.id}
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
                      {item.name}
                    </p>
                    <p style={{ margin: "2px 0 0", fontSize: 12, opacity: 0.6 }}>
                      {money(item.price)} each
                    </p>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => changeQuantity(item.id, -1)}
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
                      onClick={() => changeQuantity(item.id, 1)}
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
                        c.id === item.id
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
            disabled={!cart.length || busy}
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
            disabled={!cart.length || busy}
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
            disabled={!lastOrder}
            onClick={() => setShowBill(true)}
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
            disabled={!lastOrder}
            onClick={() => setShowKot(true)}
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
            disabled={!lastOrder || Boolean(printingTarget)}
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
            disabled={!lastOrder || Boolean(printingTarget)}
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

      {showBill && lastOrder && (
        <div
          className="update-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && setShowBill(false)}
        >
          <section className="update-modal" style={{ textAlign: "left" }}>
            <div style={{ textAlign: "center" }}>
              <h2 style={{ margin: 0 }}>{branch?.name || "Restaurant"}</h2>
              <span className="eyebrow">
                Token #{formatTokenNumber(lastOrder.tokenNumber)}
                {lastOrder.replacesOrderId ? " · REVISED" : ""}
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
              {lastOrder.items.map((item, idx) => (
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
              <span>{money(lastOrder.grandTotal)}</span>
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
                    {money(lastOrder.grandTotal)}
                  </p>
                </div>
              </div>
            )}
            <div className="pos-btn-row" style={{ marginTop: 16 }}>
              <button
                type="button"
                onClick={() => setShowBill(false)}
                className="btn-secondary"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => printOrder("bill")}
                className="btn-primary"
              >
                Print bill
              </button>
            </div>
          </section>
        </div>
      )}

      {showKot && lastOrder && (
        <div
          className="update-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && setShowKot(false)}
        >
          <section className="update-modal" style={{ textAlign: "left" }}>
            <h2 style={{ textAlign: "center", margin: "0 0 12px" }}>
              KOT · Token #{formatTokenNumber(lastOrder.tokenNumber)}
            </h2>
            <div
              style={{
                borderTop: "1px dashed rgba(0,0,0,0.2)",
                borderBottom: "1px dashed rgba(0,0,0,0.2)",
                padding: "10px 0",
              }}
            >
              {lastOrder.items.map((item, idx) => (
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
                onClick={() => printOrder("kot")}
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