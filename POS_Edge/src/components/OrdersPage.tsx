"use client";

import { useCallback, useEffect, useState } from "react";
import { Edit3, Eye, Search, Trash2, X } from "lucide-react";
import {
  enqueueSyncEvent,
  localDb,
  type LocalOrder,
} from "../lib/localDb";
import { formatTokenNumber } from "../lib/escpos";
import { scheduleBackgroundSync } from "../lib/sync";
import type { AppSession } from "../lib/types";

const money = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

type Props = {
  session: AppSession;
  onEditOrder: (order: LocalOrder) => void;
};

export function OrdersPage({ session, onEditOrder }: Props) {
  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [selected, setSelected] = useState<LocalOrder | null>(null);
  const [search, setSearch] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    window.sarvaDesktop?.getDeviceId?.().then(setDeviceId).catch(() => {});
  }, []);

  const loadOrders = useCallback(async () => {
    const all = await localDb.orders.orderBy("createdAt").reverse().toArray();
    // Hide soft-deleted (CANCELLED / isHidden) and DISCARDED orders from user view.
    // All records stay permanently stored in IndexedDB & Cloud_Server for GST/audit compliance.
    const visible = all.filter(
      (o) => !o.isHidden && o.status === "SETTLED"
    );
    setOrders(visible);
  }, []);

  useEffect(() => {
    loadOrders().catch((err) => setStatusMsg(err.message));
  }, [loadOrders]);

  const filtered = orders.filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      formatTokenNumber(o.tokenNumber).toLowerCase().includes(q) ||
      (o.customerName || "").toLowerCase().includes(q) ||
      (o.customerPhone || "").toLowerCase().includes(q) ||
      o.paymentMode.toLowerCase().includes(q)
    );
  });

  async function handleSoftDelete(order: LocalOrder) {
    if (deleting) return;
    const confirmed = window.confirm(
      `Remove order #${formatTokenNumber(order.tokenNumber)} from active records?\n\nNote: For GST and security compliance, the order data remains safely archived in the backend.`
    );
    if (!confirmed) return;

    setDeleting(true);
    try {
      const now = new Date().toISOString();
      const updated: LocalOrder = {
        ...order,
        status: "CANCELLED",
        isHidden: true,
        deletedAt: now,
        deletedReason: "Removed by operator",
        syncStatus: "PENDING",
        updatedAt: now,
      };
      // Soft-delete only: never call localDb.orders.delete()
      await localDb.orders.put(updated);
      await enqueueSyncEvent("ORDER", "UPSERT", updated);

      scheduleBackgroundSync(() => ({
        accessToken: session.accessToken,
        deviceId,
      }));

      setSelected(null);
      setStatusMsg(
        `Order #${formatTokenNumber(order.tokenNumber)} removed from view and archived for compliance.`
      );
      await loadOrders();
    } catch (err) {
      setStatusMsg(
        err instanceof Error ? err.message : "Could not archive order."
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="page-stack">
      <div className="page-panel">
        <div className="pos-header" style={{ marginBottom: 16 }}>
          <div>
            <span className="eyebrow">ORDER HISTORY</span>
            <h2 style={{ margin: "2px 0 0", fontSize: 22 }}>Orders</h2>
            <p className="muted-note" style={{ margin: "4px 0 0" }}>
              {filtered.length} active order{filtered.length === 1 ? "" : "s"}
            </p>
          </div>
          <label className="pos-search-box">
            <Search size={16} style={{ opacity: 0.45, flexShrink: 0 }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search token, customer, phone..."
            />
          </label>
        </div>

        {statusMsg && (
          <p
            role="status"
            style={{
              marginBottom: 12,
              background: "#f2f1ed",
              padding: "8px 12px",
              borderRadius: 8,
              fontSize: 12,
            }}
          >
            {statusMsg}
          </p>
        )}

        {filtered.length === 0 ? (
          <div
            style={{
              padding: 36,
              textAlign: "center",
              background: "#f7f6f2",
              borderRadius: 12,
              fontSize: 14,
              opacity: 0.65,
            }}
          >
            No active orders found.
          </div>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {filtered.map((order) => (
              <button
                key={order.id}
                type="button"
                onClick={() => setSelected(order)}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  width: "100%",
                  textAlign: "left",
                  padding: "14px 16px",
                  background: "#fff",
                  border: "1px solid rgba(0,0,0,0.1)",
                  borderRadius: 12,
                  cursor: "pointer",
                }}
              >
                <div>
                  <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>
                    Token #{formatTokenNumber(order.tokenNumber)}{" "}
                    <span
                      style={{
                        marginLeft: 6,
                        padding: "2px 7px",
                        borderRadius: 6,
                        background: "#e7f2eb",
                        color: "#1c4435",
                        fontSize: 11,
                        fontWeight: 700,
                      }}
                    >
                      {order.paymentMode}
                    </span>
                    {order.replacesOrderId && (
                      <span
                        style={{
                          marginLeft: 6,
                          padding: "2px 7px",
                          borderRadius: 6,
                          background: "#fef3c7",
                          color: "#92400e",
                          fontSize: 10,
                          fontWeight: 700,
                        }}
                      >
                        REVISED
                      </span>
                    )}
                  </p>
                  <p
                    style={{
                      margin: "4px 0 0",
                      fontSize: 12,
                      color: "rgba(0,0,0,0.55)",
                    }}
                  >
                    {order.customerName || "Walk-in"}
                    {order.customerPhone ? ` · ${order.customerPhone}` : ""} ·{" "}
                    {order.items.length} item
                    {order.items.length === 1 ? "" : "s"} ·{" "}
                    {new Date(order.createdAt).toLocaleString("en-IN")}
                  </p>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ fontWeight: 700, fontSize: 16 }}>
                    {money(order.grandTotal)}
                  </span>
                  <Eye size={16} style={{ opacity: 0.45 }} />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Preview Card Modal */}
      {selected && (
        <div
          className="update-backdrop"
          onMouseDown={(e) => e.target === e.currentTarget && setSelected(null)}
        >
          <section className="update-modal" style={{ textAlign: "left" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <div>
                <span className="eyebrow">ORDER PREVIEW</span>
                <h2 style={{ margin: "2px 0 0" }}>
                  Token #{formatTokenNumber(selected.tokenNumber)}
                </h2>
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: 12,
                    color: "rgba(0,0,0,0.55)",
                  }}
                >
                  {new Date(selected.createdAt).toLocaleString("en-IN")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="btn-secondary"
                style={{ padding: "6px 8px" }}
                aria-label="Close preview"
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                marginTop: 12,
                padding: "10px 12px",
                background: "#f2f1ed",
                borderRadius: 8,
                fontSize: 13,
              }}
            >
              <div>
                <strong>Customer:</strong> {selected.customerName || "Walk-in"}
                {selected.customerPhone ? ` · ${selected.customerPhone}` : ""}
              </div>
              <div style={{ marginTop: 2 }}>
                <strong>Payment:</strong> {selected.paymentMode}
                {selected.syncStatus === "PENDING" ? " · Pending sync" : " · Synced"}
              </div>
              {selected.notes && (
                <div style={{ marginTop: 4 }}>
                  <strong>Order note:</strong> {selected.notes}
                </div>
              )}
            </div>

            <div
              style={{
                margin: "14px 0",
                borderTop: "1px dashed rgba(0,0,0,0.2)",
                borderBottom: "1px dashed rgba(0,0,0,0.2)",
                padding: "10px 0",
                maxHeight: 220,
                overflowY: "auto",
              }}
            >
              {selected.items.map((item, idx) => (
                <div
                  key={`${item.productId}-${idx}`}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "5px 0",
                    fontSize: 14,
                  }}
                >
                  <div>
                    <span style={{ fontWeight: 600 }}>
                      {item.quantity} × {item.name}
                    </span>
                    {item.specialNote && (
                      <div style={{ fontSize: 12, color: "#92400e" }}>
                        Note: {item.specialNote}
                      </div>
                    )}
                  </div>
                  <span style={{ fontWeight: 600 }}>{money(item.total)}</span>
                </div>
              ))}
            </div>

            <div style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Subtotal</span>
                <span>{money(selected.subtotal)}</span>
              </div>
              {selected.discountAmount > 0 && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    color: "#15803d",
                  }}
                >
                  <span>Discount ({selected.discountPercent}%)</span>
                  <span>−{money(selected.discountAmount)}</span>
                </div>
              )}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontWeight: 700,
                  fontSize: 18,
                  marginTop: 6,
                }}
              >
                <span>Total</span>
                <span>{money(selected.grandTotal)}</span>
              </div>
            </div>

            <div className="pos-btn-row" style={{ marginTop: 18 }}>
              <button
                type="button"
                onClick={() => {
                  const orderToEdit = selected;
                  setSelected(null);
                  onEditOrder(orderToEdit);
                }}
                className="btn-primary"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "10px 12px",
                  fontWeight: 700,
                }}
              >
                <Edit3 size={15} /> Edit Order
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => handleSoftDelete(selected)}
                className="btn-secondary"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "10px 12px",
                  color: "#b91c1c",
                  borderColor: "#fecaca",
                  fontWeight: 700,
                }}
              >
                <Trash2 size={15} /> {deleting ? "Archiving…" : "Delete Order"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}