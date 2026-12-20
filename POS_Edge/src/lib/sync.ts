import type { LocalOrder, LocalInventoryItem } from "./localDb";
import { localDb } from "./localDb";

const CLOUD = process.env.NEXT_PUBLIC_CLOUD_API_URL ?? "http://localhost:4000/api/v1/pos";

export async function saveOrderOffline(order: LocalOrder) {
  await localDb.transaction("rw", localDb.orders, async () => {
    await localDb.orders.put({ ...order, syncStatus: "PENDING" });
  });
}

export async function saveInventoryOffline(item: LocalInventoryItem) {
  await localDb.transaction("rw", localDb.inventory, async () => {
    await localDb.inventory.put({ ...item, syncStatus: "PENDING" });
  });
}

export async function pendingOrders(branchId: string) {
  return localDb.orders.where({ branchId, syncStatus: "PENDING" }).toArray();
}

export async function syncLocalData(accessToken: string, deviceId: string, branchId: string, entitlementsVersion?: number) {
  const orders = await pendingOrders(branchId);
  const inventory = await localDb.inventory.where({ branchId, syncStatus: "PENDING" }).toArray();

  const events = [
    ...orders.map((order) => ({
      eventId: order.id,
      type: "POS_ORDER_UPSERT",
      occurredAt: order.updatedAt,
      payload: order
    })),
    ...inventory.map((item) => ({
      eventId: `inventory:${item.id}`,
      type: "INVENTORY_ITEM_UPSERT",
      occurredAt: item.updatedAt,
      payload: item
    }))
  ];

  if (events.length) {
    const response = await fetch(`${CLOUD}/sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
        "x-entitlements-version": String(entitlementsVersion ?? 0),
      },
      body: JSON.stringify({ deviceId, events }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.success) throw new Error(body.message ?? "Cloud push failed");

    const acceptedIds: string[] = body.data?.acceptedEventIds ?? [];
    await localDb.transaction("rw", localDb.orders, localDb.inventory, async () => {
      for (const id of acceptedIds) {
        if (id.startsWith("inventory:")) {
          const itemId = id.slice("inventory:".length);
          const item = await localDb.inventory.get(itemId);
          if (item) await localDb.inventory.put({ ...item, syncStatus: "SYNCED" });
        } else {
          const order = await localDb.orders.get(id);
          if (order) await localDb.orders.put({ ...order, syncStatus: "SYNCED" });
        }
      }
    });
  }

  const pull = await fetch(`${CLOUD}/sync/pull`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store"
  });
  const pullBody = await pull.json().catch(() => ({}));
  if (!pull.ok || !pullBody.success) throw new Error(pullBody.message ?? "Cloud pull failed");
  return pullBody.data;
}
