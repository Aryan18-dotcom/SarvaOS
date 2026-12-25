import Dexie, { type Table } from "dexie";

export interface LocalCategory {
  id: string;
  name: string;
  parentName?: string;
  sortOrder: number;
}

export interface LocalItemVariant {
  _id?: string;
  name: string;
  servingInfo?: string;
  price: number;
  isDefault?: boolean;
}

export interface LocalModifierOption {
  _id?: string;
  name: string;
  price: number;
  foodType?: "VEG" | "NON_VEG" | "EGG" | "VEGAN";
  isDefault?: boolean;
}

export interface LocalModifierGroup {
  _id?: string;
  name: string;
  selectionType: "SINGLE" | "MULTI";
  required?: boolean;
  minSelect?: number;
  maxSelect?: number;
  options: LocalModifierOption[];
}

export interface LocalProduct {
  id: string;
  menuId?: string;
  name: string;
  shortCode?: string;
  description?: string;
  keywords?: string[];
  categoryName: string;
  parentCategoryName?: string;
  categorySortOrder?: number;
  price: number;
  costPrice?: number;
  maxDiscountPercent?: number;
  taxPercent?: number;
  foodType?: "VEG" | "NON_VEG" | "EGG" | "VEGAN";
  servingInfo?: string;
  variants?: LocalItemVariant[];
  modifierGroups?: LocalModifierGroup[];
  imageUrl?: string;
  available: boolean;
  updatedAt: string;
}

export interface LocalCustomer {
  phone: string; // 10-digit primary key
  name: string;
  whatsappOptIn: boolean;
  visitCount: number;
  totalSpent: number;
  averageOrderCost: number;
  suggestedDiscountPercent: number;
  lastVisitAt?: string;
}

export interface LocalOrderItem {
  productId: string;
  name: string;
  variantName?: string;
  quantity: number;
  unitPrice: number;
  total: number;
  specialNote?: string;
}

export interface LocalOrder {
  id: string;
  tokenNumber: number;
  branchId: string;
  customerName: string;
  customerPhone: string;
  whatsappOptIn: boolean;
  items: LocalOrderItem[];
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  taxAmount: number;
  grandTotal: number;
  paymentMode: "CASH" | "UPI" | "CARD";
  notes?: string;
  status: "SETTLED" | "CANCELLED" | "DISCARDED";
  isHidden?: boolean;
  deletedAt?: string;
  deletedReason?: string;
  replacesOrderId?: string;
  replacedByOrderId?: string;
  discardedAt?: string;
  syncStatus: "PENDING" | "SYNCED";
  createdAt: string;
  updatedAt: string;
}

export interface LocalPrinter {
  id: string;
  name: string;
  function: "Counter" | "KOT" | "Kitchen";
  connectionType: "wired" | "wifi" | "bluetooth";
  host?: string;
  port?: number;
  queueName?: string;
  paperWidth: 58 | 80;
  enabled: boolean;
}

export interface LocalBranchSettings {
  id: "branch-default";
  name: string;
  address?: string;
  gstin?: string;
  upiId?: string;
  upiPayerName?: string;
  upiCurrency: string;
  autoPrintBill: boolean;
  autoPrintKOT: boolean;
  tokenDate: string;
  lastTokenNumber: number;
}

export interface SyncQueueEvent {
  eventId: string;
  entity: "ORDER" | "PRODUCT" | "CUSTOMER" | "INVENTORY" | "PREP" | "SETTINGS";
  action: "UPSERT" | "DELETE";
  payload: unknown;
  status: "PENDING" | "SYNCED" | "FAILED";
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export type LocalInventoryItem = {
  id: string; // localId or Mongo _id string
  _id?: string; // Mongo _id for recipe ingredient linking
  branchId: string;
  name: string;
  quantity: number;
  unit: string;
  unitFamily?: "WEIGHT" | "VOLUME" | "COUNT";
  lowStockThreshold?: number;
  costPerUnit?: number;
  updatedAt: string;
  syncStatus: "PENDING" | "SYNCED";
};

export interface LocalPrepIngredient {
  inventoryItemId: string;
  name: string;
  quantity: number;
  unit: string;
}

export interface LocalPrepItem {
  id: string;
  branchId: string;
  name: string;
  quantity?: number;
  lowStockThreshold?: number;
  yieldQty: number;
  yieldUnit: string;
  estimatedBatchCost: number;
  ingredients: LocalPrepIngredient[];
  updatedAt: string;
  syncStatus?: "PENDING" | "SYNCED";
}

export interface LocalRecipePrepItem {
  prepItemId: string;
  name: string;
  quantity: number;
  unit: string;
}

export interface LocalRecipe {
  id: string;
  branchId: string;
  menuItemId: string;
  menuItemName: string;
  variantName: string;
  estimatedCost: number;
  ingredients: LocalPrepIngredient[];
  prepItems: LocalRecipePrepItem[];
  updatedAt: string;
}

class SarvaLocalDb extends Dexie {
  products!: Table<LocalProduct, string>;
  customers!: Table<LocalCustomer, string>;
  orders!: Table<LocalOrder, string>;
  printers!: Table<LocalPrinter, string>;
  settings!: Table<LocalBranchSettings, string>;
  syncQueue!: Table<SyncQueueEvent, string>;
  inventory!: Table<LocalInventoryItem, string>;
  prepItems!: Table<LocalPrepItem, string>;
  recipes!: Table<LocalRecipe, string>;

  constructor() {
    super("sarvaos_pos_edge_v3");
    this.version(1).stores({
      products: "id, categoryName, shortCode, available, updatedAt",
      customers: "phone, name, lastVisitAt",
      orders: "id, tokenNumber, customerPhone, syncStatus, createdAt",
      printers: "id, function, connectionType, enabled",
      settings: "id",
      syncQueue: "eventId, status, entity, createdAt",
    });
    this.version(2).stores({
      products: "id, categoryName, shortCode, available, updatedAt",
      customers: "phone, name, lastVisitAt",
      orders: "id, branchId, tokenNumber, customerPhone, syncStatus, createdAt",
      printers: "id, function, connectionType, enabled",
      settings: "id",
      syncQueue: "eventId, status, entity, createdAt",
      inventory: "id, branchId, name, syncStatus",
    });
    this.version(3).stores({
      products: "id, menuId, categoryName, shortCode, available, updatedAt",
      customers: "phone, name, lastVisitAt",
      orders: "id, branchId, tokenNumber, customerPhone, syncStatus, createdAt",
      printers: "id, function, connectionType, enabled",
      settings: "id",
      syncQueue: "eventId, status, entity, createdAt",
      inventory: "id, branchId, name, syncStatus",
    });
    this.version(4).stores({
      products: "id, menuId, categoryName, shortCode, available, updatedAt",
      customers: "phone, name, lastVisitAt",
      orders: "id, branchId, tokenNumber, customerPhone, syncStatus, createdAt",
      printers: "id, function, connectionType, enabled",
      settings: "id",
      syncQueue: "eventId, status, entity, createdAt",
      inventory: "id, _id, branchId, name, unitFamily, syncStatus",
      prepItems: "id, branchId, name, updatedAt",
      recipes: "id, branchId, menuItemId, variantName, updatedAt",
    });
    this.version(5).stores({
      products: "id, menuId, categoryName, shortCode, available, updatedAt",
      customers: "phone, name, lastVisitAt",
      orders: "id, branchId, tokenNumber, customerPhone, syncStatus, createdAt",
      printers: "id, function, connectionType, enabled",
      settings: "id",
      syncQueue: "eventId, status, entity, createdAt",
      inventory: "id, _id, branchId, name, unitFamily, syncStatus",
      prepItems: "id, branchId, name, updatedAt, syncStatus",
      recipes: "id, branchId, menuItemId, variantName, updatedAt",
    });
  }
}

export const localDb = new SarvaLocalDb();

export function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

export async function ensureDefaultSeed(branchName = "SarvaOS Counter") {
  const existingSettings = await localDb.settings.get("branch-default");
  if (!existingSettings) {
    await localDb.settings.put({
      id: "branch-default",
      name: branchName,
      address: "",
      gstin: "",
      upiId: "",
      upiPayerName: branchName,
      upiCurrency: "INR",
      autoPrintBill: false,
      autoPrintKOT: false,
      tokenDate: todayKey(),
      lastTokenNumber: 0,
    });
  }
}

export async function syncBranchMenuToLocal(items: LocalProduct[]) {
  await localDb.transaction("rw", localDb.products, async () => {
    await localDb.products.clear();
    if (items.length > 0) {
      await localDb.products.bulkPut(items);
    }
  });
}

export async function syncBranchInventoryToLocal(items: LocalInventoryItem[]) {
  await localDb.transaction("rw", localDb.inventory, async () => {
    // Keep any local PENDING edits so cloud pulls don't overwrite unsynced stock changes
    const pendingRows = await localDb.inventory
      .where("syncStatus")
      .equals("PENDING")
      .toArray();
    const pendingIds = new Set(pendingRows.map((p) => p.id));

    const toPut = items
      .filter((item) => !pendingIds.has(item.id))
      .map((item) => ({ ...item, syncStatus: "SYNCED" as const }));

    if (toPut.length > 0) {
      await localDb.inventory.bulkPut(toPut);
    }
  });
}

export async function syncBranchRecipesToLocal(items: LocalRecipe[]) {
  await localDb.transaction("rw", localDb.recipes, async () => {
    await localDb.recipes.clear();
    if (items.length > 0) {
      await localDb.recipes.bulkPut(items);
    }
  });
}

export async function syncBranchPrepItemsToLocal(items: LocalPrepItem[]) {
  await localDb.transaction("rw", localDb.prepItems, async () => {
    // Keep any local PENDING prep stock deductions so cloud pulls don't overwrite them
    const pendingRows = await localDb.prepItems
      .where("syncStatus")
      .equals("PENDING")
      .toArray();
    const pendingIds = new Set(pendingRows.map((p) => p.id));

    const toPut = items
      .filter((item) => !pendingIds.has(item.id))
      .map((item) => ({
        ...item,
        quantity: Number(item.quantity ?? item.yieldQty ?? 0),
        lowStockThreshold: Number(item.lowStockThreshold ?? 100),
        syncStatus: "SYNCED" as const,
      }));

    if (toPut.length > 0) {
      await localDb.prepItems.bulkPut(toPut);
    }
  });
}

export async function nextTokenNumber(): Promise<number> {
  return localDb.transaction("rw", localDb.settings, localDb.orders, async () => {
    const s = await localDb.settings.get("branch-default");
    const savedToken = Number(s?.lastTokenNumber) || 0;

    let maxOrderToken = 0;
    try {
      const latest = await localDb.orders.orderBy("tokenNumber").last();
      maxOrderToken = Number(latest?.tokenNumber) || 0;
    } catch {
      const allOrders = await localDb.orders.toArray();
      for (const o of allOrders) {
        maxOrderToken = Math.max(maxOrderToken, Number(o.tokenNumber) || 0);
      }
    }

    const next = Math.max(savedToken, maxOrderToken) + 1;

    await localDb.settings.put({
      ...(s ?? {
        id: "branch-default",
        name: "SarvaOS Counter",
        upiCurrency: "INR",
        autoPrintBill: false,
        autoPrintKOT: false,
      }),
      tokenDate: "GLOBAL",
      lastTokenNumber: next,
    });

    return next;
  });
}

export async function enqueueSyncEvent(
  entity: SyncQueueEvent["entity"],
  action: SyncQueueEvent["action"],
  payload: unknown
) {
  const now = new Date().toISOString();
  const event: SyncQueueEvent = {
    eventId: `${entity.toLowerCase()}:${crypto.randomUUID()}`,
    entity,
    action,
    payload,
    status: "PENDING",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };
  await localDb.syncQueue.put(event);
  return event;
}