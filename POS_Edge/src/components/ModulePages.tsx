"use client";

import { useCallback, useEffect, useState } from "react";
import {
  enqueueSyncEvent,
  localDb,
  nextTokenNumber,
  type LocalInventoryItem,
  type LocalOrder,
} from "../lib/localDb";
import { flushSyncQueueNow, saveInventoryOffline } from "../lib/sync";
import { formatTokenNumber } from "../lib/escpos";
import type { AppSession } from "../lib/types";

type Props = { session: AppSession };

const money = (amount: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount);

export function PosPage({ session }: Props) {
  const [orders, setOrders] = useState<LocalOrder[]>([]);
  const [itemName, setItemName] = useState("");
  const [price, setPrice] = useState("150");
  const [qty, setQty] = useState("1");
  const [syncMsg, setSyncMsg] = useState("");

  const load = useCallback(async () => {
    const list = await localDb.orders
      .where("branchId")
      .equals(session.branch.id)
      .reverse()
      .sortBy("updatedAt");
    // Only show active, non-hidden orders
    setOrders(list.filter((o) => !o.isHidden && o.status === "SETTLED"));
  }, [session.branch.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function addOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!itemName.trim()) return;
    const unitPrice = Math.max(0, Number(price || 0));
    const quantity = Math.max(1, Number(qty || 1));
    const total = Math.round(unitPrice * quantity * 100) / 100;
    const now = new Date().toISOString();
    const tokenNumber = await nextTokenNumber();

    const order: LocalOrder = {
      id: `ord-${crypto.randomUUID()}`,
      tokenNumber,
      branchId: session.branch.id,
      customerName: "Walk-in",
      customerPhone: "",
      whatsappOptIn: false,
      items: [
        {
          productId: `prod-${Date.now()}`,
          name: itemName.trim(),
          quantity,
          unitPrice,
          total,
          specialNote: "",
        },
      ],
      subtotal: total,
      discountPercent: 0,
      discountAmount: 0,
      taxAmount: 0,
      grandTotal: total,
      paymentMode: "CASH",
      notes: "",
      status: "SETTLED",
      syncStatus: "PENDING",
      createdAt: now,
      updatedAt: now,
    };

    await localDb.orders.put(order);
    await enqueueSyncEvent("ORDER", "UPSERT", order);
    setItemName("");
    setQty("1");
    await load();
  }

  async function softCancel(order: LocalOrder) {
    const now = new Date().toISOString();
    const updated: LocalOrder = {
      ...order,
      status: "CANCELLED",
      isHidden: true,
      deletedAt: now,
      deletedReason: "Cancelled from Quick Order",
      syncStatus: "PENDING",
      updatedAt: now,
    };
    await localDb.orders.put(updated);
    await enqueueSyncEvent("ORDER", "UPSERT", updated);
    await load();
  }

  async function triggerSync() {
    if (!session.accessToken || !window.sarvaDesktop) {
      setSyncMsg("Connect to cloud to sync pending orders.");
      return;
    }
    try {
      const deviceId = await window.sarvaDesktop.getDeviceId();
      await flushSyncQueueNow({
        accessToken: session.accessToken,
        deviceId,
        branchId: session.branch.id,
      });
      setSyncMsg("Synced with cloud.");
      await load();
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : "Sync failed.");
    }
  }

  return (
    <div className="page-stack">
      <div className="page-panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">LOCAL-FIRST BILLING</span>
            <h3>Quick Order Entry</h3>
          </div>
          <button className="btn-secondary" type="button" onClick={triggerSync}>
            Sync Now
          </button>
        </div>
        {syncMsg && <p className="muted-note">{syncMsg}</p>}
        <form className="inline-form" onSubmit={addOrder}>
          <input
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="Item name (e.g. Paneer Tikka)"
            required
          />
          <input
            type="number"
            min="0"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="Price (₹)"
          />
          <input
            type="number"
            min="1"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            placeholder="Qty"
          />
          <button className="btn-primary" type="submit">
            Place Order
          </button>
        </form>
      </div>

      <div className="page-panel">
        <div className="panel-head">
          <h3>Active & Recent Orders ({orders.length})</h3>
        </div>
        {orders.length === 0 ? (
          <p className="muted-note">
            No local orders yet. Orders placed here are stored in Dexie and
            queued for cloud sync.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Items</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Sync</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td>
                      <code>#{formatTokenNumber(ord.tokenNumber)}</code>
                    </td>
                    <td>
                      {ord.items
                        .map((i) => `${i.name} ×${i.quantity}`)
                        .join(", ")}
                    </td>
                    <td>{money(ord.grandTotal)}</td>
                    <td>
                      <span className="badge">{ord.status}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${ord.syncStatus === "SYNCED"
                            ? "badge-ok"
                            : "badge-warn"
                          }`}
                      >
                        {ord.syncStatus}
                      </span>
                    </td>
                    <td className="action-cell">
                      <button
                        className="btn-link"
                        type="button"
                        onClick={() => softCancel(ord)}
                      >
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function InventoryPage({ session }: Props) {
  const [items, setItems] = useState<LocalInventoryItem[]>([]);
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("10");
  const [unit, setUnit] = useState("kg");

  const load = useCallback(async () => {
    const list = await localDb.inventory
      .where("branchId")
      .equals(session.branch.id)
      .sortBy("name");
    setItems(list);
  }, [session.branch.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function addItem(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await saveInventoryOffline({
      id: `inv-${crypto.randomUUID()}`,
      branchId: session.branch.id,
      name: name.trim(),
      quantity: Number(quantity || 0),
      unit: unit.trim() || "pcs",
      updatedAt: new Date().toISOString(),
      syncStatus: "PENDING",
    });
    setName("");
    setQuantity("10");
    await load();
  }

  return (
    <div className="page-stack">
      <div className="page-panel">
        <h3>Add / Update Stock Item</h3>
        <form className="inline-form" onSubmit={addItem}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ingredient name"
            required
          />
          <input
            type="number"
            step="0.01"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            placeholder="Qty"
          />
          <input
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="Unit (kg, L, pcs)"
          />
          <button className="btn-primary" type="submit">
            Save Stock
          </button>
        </form>
      </div>
      <div className="page-panel">
        <h3>Local Stock ({items.length})</h3>
        {items.length === 0 ? (
          <p className="muted-note">No stock items cached yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Quantity</th>
                  <th>Unit</th>
                  <th>Sync</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>{item.quantity}</td>
                    <td>{item.unit}</td>
                    <td>
                      <span
                        className={`badge ${item.syncStatus === "SYNCED"
                            ? "badge-ok"
                            : "badge-warn"
                          }`}
                      >
                        {item.syncStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function ReportsPage({ session }: Props) {
  const [summary, setSummary] = useState({
    count: 0,
    totalSales: 0,
    pending: 0,
  });

  useEffect(() => {
    (async () => {
      const list = await localDb.orders
        .where("branchId")
        .equals(session.branch.id)
        .toArray();
      const active = list.filter((o) => !o.isHidden && o.status === "SETTLED");
      setSummary({
        count: active.length,
        totalSales: active.reduce((sum, o) => sum + Number(o.grandTotal || 0), 0),
        pending: list.filter((o) => o.syncStatus === "PENDING").length,
      });
    })();
  }, [session.branch.id]);

  return (
    <div className="stats-grid">
      <div className="stat-card">
        <span className="eyebrow">ACTIVE ORDERS</span>
        <strong>{summary.count}</strong>
      </div>
      <div className="stat-card">
        <span className="eyebrow">GROSS SALES</span>
        <strong>{money(summary.totalSales)}</strong>
      </div>
      <div className="stat-card">
        <span className="eyebrow">PENDING SYNC</span>
        <strong>{summary.pending}</strong>
      </div>
    </div>
  );
}

export function PlaceholderModulePage({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="page-panel">
      <span className="eyebrow">ENABLED MODULE</span>
      <h3 style={{ marginTop: 8 }}>{title}</h3>
      <p className="muted-note">{description}</p>
    </div>
  );
}