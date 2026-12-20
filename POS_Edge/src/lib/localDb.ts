import Dexie, { type Table } from "dexie";

export interface LocalCategory {
  id: string;
  name: string;
  parentName?: string;
  sortOrder: number;
}

export interface LocalProduct {
  id: string;
  name: string;
  shortCode?: string;
  keywords?: string[];
  categoryName: string;
  parentCategoryName?: string;
  price: number;
  costPrice?: number;
  maxDiscountPercent?: number;
  taxPercent?: number;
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
  isHidden?: boolean;          // true when user clicks "Delete Order" (soft-delete)
  deletedAt?: string;
  deletedReason?: string;
  replacesOrderId?: string;    // set on the NEW order created via Edit Order
  replacedByOrderId?: string;  // set on the OLD discarded order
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
  host?: string; // Wi-Fi/LAN IP (e.g. 192.168.1.200)
  port?: number; // Default 9100
  queueName?: string; // Windows OS printer name for USB/Bluetooth fallback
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
  tokenDate: string; // YYYY-MM-DD
  lastTokenNumber: number;
}

export interface SyncQueueEvent {
  eventId: string;
  entity: "ORDER" | "PRODUCT" | "CUSTOMER" | "SETTINGS";
  action: "UPSERT" | "DELETE";
  payload: unknown;
  status: "PENDING" | "SYNCED" | "FAILED";
  attempts: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}

export type LocalInventoryItem = {
  id: string;
  branchId: string;
  name: string;
  quantity: number;
  unit: string;
  updatedAt: string;
  syncStatus: "PENDING" | "SYNCED";
};

class SarvaLocalDb extends Dexie {
  products!: Table<LocalProduct, string>;
  customers!: Table<LocalCustomer, string>;
  orders!: Table<LocalOrder, string>;
  printers!: Table<LocalPrinter, string>;
  settings!: Table<LocalBranchSettings, string>;
  syncQueue!: Table<SyncQueueEvent, string>;
  inventory!: Table<LocalInventoryItem, string>;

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
  }
}

export const localDb = new SarvaLocalDb();

export function todayKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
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

  const productCount = await localDb.products.count();
  if (productCount === 0) {
    const now = new Date().toISOString();
    await localDb.products.bulkPut([
      {
        id: "pbm-1",
        name: "Paneer Butter Masala",
        shortCode: "PBM",
        keywords: ["paneer", "butter", "masala", "sabji"],
        categoryName: "Paneer Specials",
        parentCategoryName: "Main Course",
        price: 260,
        costPrice: 120,
        maxDiscountPercent: 15,
        available: true,
        updatedAt: now,
      },
      {
        id: "kcp-1",
        name: "Kadhai Paneer",
        shortCode: "KP",
        keywords: ["kadai", "paneer", "spicy"],
        categoryName: "Paneer Specials",
        parentCategoryName: "Main Course",
        price: 270,
        costPrice: 130,
        maxDiscountPercent: 15,
        available: true,
        updatedAt: now,
      },
      {
        id: "bn-1",
        name: "Butter Naan",
        shortCode: "BN",
        keywords: ["roti", "bread", "naan"],
        categoryName: "Breads",
        parentCategoryName: "Main Course",
        price: 55,
        costPrice: 18,
        maxDiscountPercent: 20,
        available: true,
        updatedAt: now,
      },
      {
        id: "jr-1",
        name: "Jeera Rice",
        shortCode: "JR",
        keywords: ["rice", "jeera"],
        categoryName: "Rice",
        parentCategoryName: "Main Course",
        price: 160,
        costPrice: 60,
        maxDiscountPercent: 20,
        available: true,
        updatedAt: now,
      },
      {
        id: "msl-1",
        name: "Masala Chaas",
        shortCode: "MC",
        keywords: ["buttermilk", "drink", "chaas"],
        categoryName: "Beverages",
        price: 40,
        costPrice: 12,
        maxDiscountPercent: 25,
        available: true,
        updatedAt: now,
      },
    ]);
  }
}

export async function nextTokenNumber(): Promise<number> {
  const today = todayKey();
  return localDb.transaction("rw", localDb.settings, async () => {
    const s = await localDb.settings.get("branch-default");
    const current = s?.tokenDate === today ? s.lastTokenNumber : 0;
    const next = current + 1;
    await localDb.settings.put({
      ...(s ?? {
        id: "branch-default",
        name: "SarvaOS Counter",
        upiCurrency: "INR",
        autoPrintBill: false,
        autoPrintKOT: false,
      }),
      tokenDate: today,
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