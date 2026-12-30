import type { Request, Response } from "express";
import { Restaurant } from "../models/Restaurant.model";
import { Menu } from "../models/menu.model";
import { User } from "../models/User.model";
import { Order } from "../models/Order.model";
import { Customer } from "../models/Customer.model";
import { InventoryItem } from "../models/Inventory.model";
import { Recipe } from "../models/Recipe.model";
import { PrepItem } from "../models/PrepItmes.model";
import { getUnitFamily } from "../utils/unitConversion";
import { ProcessedSyncEvent } from "../models/ProcessedSyncEvent.model";
import { broadcastMenuEvent } from "../utils/menuEvent";

function parseTimeMs(value: unknown, fallbackMs = Date.now()): number {
  if (!value) return fallbackMs;
  const ms = new Date(String(value)).getTime();
  return Number.isNaN(ms) ? fallbackMs : ms;
}

/** GET /api/v1/pos/sync/pull */
export async function syncPull(req: Request, res: Response) {
  try {
    const posUser = (req as any).posUser;
    const subjectId =
      posUser?.sub ||
      (req as any).auth?.subjectId ||
      (req as any).user?.id ||
      (req as any).user?._id;

    let restaurantId =
      posUser?.restaurantId ||
      (req as any).auth?.restaurantId ||
      (req as any).user?.restaurantId ||
      (req.query.restaurantId ? String(req.query.restaurantId) : undefined);

    let branchId =
      posUser?.branchId ||
      (req as any).auth?.branchId ||
      (req as any).user?.branchId ||
      (req.query.branchId ? String(req.query.branchId) : undefined);

    if ((!restaurantId || !branchId) && subjectId) {
      const userDoc = await User.findById(subjectId)
        .select("restaurantId branchId")
        .lean<{ restaurantId?: any; branchId?: any } | null>();
      restaurantId = restaurantId || userDoc?.restaurantId?.toString();
      branchId = branchId || userDoc?.branchId?.toString();
    }

    const clientVersion = Number(req.headers["x-entitlements-version"] ?? 0);
    const restaurant = restaurantId
      ? await Restaurant.findById(restaurantId)
          .select("entitlementsVersion upiId upiPayerName name")
          .lean<{
            entitlementsVersion?: number;
            upiId?: string;
            upiPayerName?: string;
            name?: string;
          } | null>()
      : null;

    const serverVersion = restaurant?.entitlementsVersion ?? 1;
    const needsLeaseRefresh =
      clientVersion > 0 && clientVersion < serverVersion;

    const sinceRaw = req.query.since ? String(req.query.since) : null;
    const sinceDate = sinceRaw ? new Date(sinceRaw) : null;
    const hasValidSince = sinceDate && !Number.isNaN(sinceDate.getTime());

    let menu: any[] = [];
    let inventory: any[] = [];
    let recipes: any[] = [];
    let prepItems: any[] = [];

    if (branchId) {
      const [menuRows, invRows, recipeRows, prepRows] = await Promise.all([
        Menu.find({ branchId })
          .populate({
            path: "itemId",
            match: { isActive: true },
            select:
              "name description price servingInfo variants modifierGroups foodType sku taxPercent imageUrl updatedAt",
          })
          .populate({
            path: "categoryId",
            match: { isActive: true },
            select: "name description sortOrder updatedAt",
          })
          .lean(),
        InventoryItem.find({ branchId }).sort({ name: 1 }).lean(),
        Recipe.find({ branchId }).lean(),
        PrepItem.find({ branchId }).sort({ name: 1 }).lean(),
      ]);

      const validRows = menuRows.filter((row: any) => row.itemId && row.categoryId);

      if (hasValidSince && !needsLeaseRefresh) {
        const menuMaxMs = validRows.reduce((max: number, row: any) => {
          const itemMs = row.itemId?.updatedAt
            ? new Date(row.itemId.updatedAt).getTime()
            : 0;
          const catMs = row.categoryId?.updatedAt
            ? new Date(row.categoryId.updatedAt).getTime()
            : 0;
          const rowMs = row.updatedAt ? new Date(row.updatedAt).getTime() : 0;
          return Math.max(max, itemMs, catMs, rowMs);
        }, 0);

        const invMaxMs = invRows.reduce((max: number, row: any) => {
          const ms = row.updatedAt ? new Date(row.updatedAt).getTime() : 0;
          return Math.max(max, ms);
        }, 0);

        const recipeMaxMs = recipeRows.reduce((max: number, row: any) => {
          const ms = row.updatedAt ? new Date(row.updatedAt).getTime() : 0;
          return Math.max(max, ms);
        }, 0);

        const prepMaxMs = prepRows.reduce((max: number, row: any) => {
          const ms = row.updatedAt ? new Date(row.updatedAt).getTime() : 0;
          return Math.max(max, ms);
        }, 0);

        const latestChangeMs = Math.max(menuMaxMs, invMaxMs, recipeMaxMs, prepMaxMs);

        if (latestChangeMs <= sinceDate!.getTime()) {
          return res.status(304).end();
        }
      }

      menu = validRows
        .map((row: any) => {
          const item = row.itemId;
          const cat = row.categoryId;
          return {
            menuId: String(row._id),
            id: String(item._id),
            name: item.name,
            shortCode: item.sku || "",
            description: item.description || "",
            categoryName: cat.name,
            categorySortOrder: cat.sortOrder ?? 0,
            price: Number(item.price) || 0,
            taxPercent: Number(item.taxPercent) || 0,
            foodType: item.foodType || "VEG",
            servingInfo: item.servingInfo || "",
            variants: Array.isArray(item.variants) ? item.variants : [],
            modifierGroups: Array.isArray(item.modifierGroups)
              ? item.modifierGroups
              : [],
            imageUrl: item.imageUrl || "",
            available: Boolean(row.isAvailable),
            updatedAt: (
              item.updatedAt ||
              row.updatedAt ||
              new Date()
            ).toISOString(),
          };
        })
        .sort(
          (a: any, b: any) =>
            a.categorySortOrder - b.categorySortOrder ||
            a.name.localeCompare(b.name)
        );

      inventory = invRows.map((i: any) => ({
        id: i.localId || String(i._id),
        _id: String(i._id),
        branchId: String(i.branchId),
        name: i.name,
        quantity: Number(i.quantity) || 0,
        unit: i.unit || "pcs",
        unitFamily: i.unitFamily || getUnitFamily(i.unit || "pcs"),
        lowStockThreshold: Number(i.lowStockThreshold ?? 5),
        costPerUnit: Number(i.costPerUnit ?? 0),
        updatedAt: (i.updatedAt || new Date()).toISOString(),
      }));

      prepItems = prepRows.map((p: any) => ({
        id: String(p._id),
        branchId: String(p.branchId),
        name: p.name,
        quantity: Number(p.quantity ?? p.yieldQty ?? 0),
        lowStockThreshold: Number(p.lowStockThreshold ?? 100),
        yieldQty: Number(p.yieldQty) || 1,
        yieldUnit: p.yieldUnit || "ml",
        estimatedBatchCost: Number(p.estimatedBatchCost) || 0,
        ingredients: Array.isArray(p.ingredients)
          ? p.ingredients.map((ing: any) => ({
              inventoryItemId: String(ing.inventoryItemId),
              name: ing.name || "",
              quantity: Number(ing.quantity) || 0,
              unit: ing.unit || "pcs",
            }))
          : [],
        updatedAt: (p.updatedAt || new Date()).toISOString(),
      }));

      recipes = recipeRows.map((r: any) => ({
        id: String(r._id),
        branchId: String(r.branchId),
        menuItemId: String(r.menuItemId),
        menuItemName: r.menuItemName || "",
        variantName: r.variantName || "",
        estimatedCost: Number(r.estimatedCost) || 0,
        ingredients: Array.isArray(r.ingredients)
          ? r.ingredients.map((ing: any) => ({
              inventoryItemId: String(ing.inventoryItemId),
              name: ing.name || "",
              quantity: Number(ing.quantity) || 0,
              unit: ing.unit || "pcs",
            }))
          : [],
        prepItems: Array.isArray(r.prepItems)
          ? r.prepItems.map((p: any) => ({
              prepItemId: String(p.prepItemId),
              name: p.name || "",
              quantity: Number(p.quantity) || 0,
              unit: p.unit || "ml",
            }))
          : [],
        updatedAt: (r.updatedAt || new Date()).toISOString(),
      }));
    }

    const serverTime = new Date().toISOString();

    return res.status(200).json({
      success: true,
      data: {
        orders: [],
        inventory,
        recipes,
        prepItems,
        menu,
        needsLeaseRefresh,
        serverEntitlementsVersion: serverVersion,
        serverTime,
        syncedAt: serverTime,
        payment: {
          upiId: restaurant?.upiId || "",
          upiPayerName: restaurant?.upiPayerName || restaurant?.name || "",
        },
      },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : "Sync pull failed",
    });
  }
}

/** POST /api/v1/pos/sync/push */
export async function syncPush(req: Request, res: Response) {
  try {
    const posUser = (req as any).posUser;
    const deviceId = req.body?.deviceId ? String(req.body.deviceId) : undefined;
    const events = Array.isArray(req.body?.events) ? req.body.events : [];

    const restaurantId =
      posUser?.restaurantId ||
      (req as any).auth?.restaurantId ||
      (req as any).user?.restaurantId;
    const defaultBranchId =
      posUser?.branchId ||
      (req as any).auth?.branchId ||
      (req as any).user?.branchId;

    const acceptedEventIds: string[] = [];
    const skippedStaleIds: string[] = [];

    for (const ev of events) {
      const eventId = typeof ev?.eventId === "string" ? ev.eventId : null;
      // Support both { type, payload } (sync.ts) and { entity, action, data } (manual sync)
      const type = String(
        ev?.type || (ev?.entity && ev?.action ? `${ev.entity}_${ev.action}` : "")
      );
      const payload = ev?.payload ?? ev?.data;
      if (!eventId || !payload) continue;

      try {
        if (type.startsWith("ORDER_")) {
          const branchId = payload.branchId || defaultBranchId;
          if (!branchId || !payload.id) continue;

          if (type === "ORDER_DELETE") {
            await Order.findOneAndUpdate(
              { localId: payload.id },
              { $set: { isHidden: true, deletedAt: new Date() } }
            );
            acceptedEventIds.push(eventId);
          } else {
            const existingOrder = await Order.findOne({ localId: payload.id })
              .select("updatedAt")
              .lean<{ updatedAt?: Date } | null>();

            const incomingMs = parseTimeMs(payload.updatedAt || ev?.occurredAt || payload.createdAt);
            const serverMs = existingOrder?.updatedAt
              ? new Date(existingOrder.updatedAt).getTime()
              : 0;

            if (existingOrder && incomingMs < serverMs) {
              // Cloud has a newer version of this order -> do not overwrite
              skippedStaleIds.push(eventId);
              acceptedEventIds.push(eventId);
              continue;
            }

            const orderItems = Array.isArray(payload.items) ? payload.items : [];
            await Order.findOneAndUpdate(
              { localId: payload.id },
              {
                $set: {
                  localId: payload.id,
                  restaurantId,
                  branchId,
                  tokenNumber: Number(payload.tokenNumber) || 0,
                  customerName: payload.customerName || "Walk-in",
                  customerPhone: payload.customerPhone || "",
                  whatsappOptIn: Boolean(payload.whatsappOptIn),
                  items: orderItems,
                  subtotal: Number(payload.subtotal) || 0,
                  discountPercent: Number(payload.discountPercent) || 0,
                  discountAmount: Number(payload.discountAmount) || 0,
                  taxAmount: Number(payload.taxAmount) || 0,
                  grandTotal: Number(payload.grandTotal) || 0,
                  paymentMode: payload.paymentMode || "CASH",
                  notes: payload.notes || "",
                  status: payload.status || "SETTLED",
                  isHidden: Boolean(payload.isHidden),
                  deletedAt: payload.deletedAt ? new Date(payload.deletedAt) : undefined,
                  deletedReason: payload.deletedReason,
                  replacesOrderId: payload.replacesOrderId,
                  replacedByOrderId: payload.replacedByOrderId,
                  discardedAt: payload.discardedAt ? new Date(payload.discardedAt) : undefined,
                  deviceId,
                  createdAt: payload.createdAt ? new Date(payload.createdAt) : new Date(),
                },
              },
              { upsert: true, new: true }
            );
            acceptedEventIds.push(eventId);
          }
        } else if (type.startsWith("CUSTOMER_")) {
          const branchId = payload.branchId || defaultBranchId;
          const phone = String(payload.phone || "").replace(/\D/g, "");
          if (!phone) continue;

          const existingCust = await Customer.findOne({ branchId, phone })
            .select("updatedAt")
            .lean<{ updatedAt?: Date } | null>();

          const incomingMs = parseTimeMs(payload.updatedAt || payload.lastVisitAt || ev?.occurredAt);
          const serverMs = existingCust?.updatedAt
            ? new Date(existingCust.updatedAt).getTime()
            : 0;

          if (existingCust && incomingMs < serverMs) {
            skippedStaleIds.push(eventId);
            acceptedEventIds.push(eventId);
            continue;
          }

          await Customer.findOneAndUpdate(
            { branchId, phone },
            {
              $set: {
                restaurantId,
                branchId,
                phone,
                name: payload.name || "Customer",
                whatsappOptIn: Boolean(payload.whatsappOptIn),
                visitCount: Number(payload.visitCount) || 0,
                totalSpent: Number(payload.totalSpent) || 0,
                averageOrderCost: Number(payload.averageOrderCost) || 0,
                suggestedDiscountPercent: Number(payload.suggestedDiscountPercent) || 0,
                lastVisitAt: payload.lastVisitAt ? new Date(payload.lastVisitAt) : new Date(),
              },
            },
            { upsert: true, new: true }
          );
          acceptedEventIds.push(eventId);
        } else if (type.startsWith("INVENTORY_")) {
          const branchId = payload.branchId || defaultBranchId;
          if (!branchId || !payload.id) continue;

          // Atomic idempotent delta path (concurrent-safe with Owner Portal restocks)
          if (typeof payload.delta === "number" && Number.isFinite(payload.delta)) {
            const alreadyProcessed = await ProcessedSyncEvent.findOne({ eventId }).lean();
            if (alreadyProcessed) {
              acceptedEventIds.push(eventId);
              continue;
            }

            const inv = await InventoryItem.findOne({ localId: payload.id });
            if (inv) {
              inv.quantity = Math.max(
                0,
                Math.round((Number(inv.quantity) + payload.delta) * 10000) / 10000
              );
              await inv.save();
            }

            await ProcessedSyncEvent.create({ eventId, type }).catch(() => {});
            acceptedEventIds.push(eventId);
            continue;
          }

          // Fallback: full snapshot upsert with updatedAt collision guard
          const existingInv = await InventoryItem.findOne({ localId: payload.id })
            .select("updatedAt")
            .lean<{ updatedAt?: Date } | null>();

          const incomingMs = parseTimeMs(payload.updatedAt || ev?.occurredAt);
          const serverMs = existingInv?.updatedAt
            ? new Date(existingInv.updatedAt).getTime()
            : 0;

          if (existingInv && incomingMs < serverMs) {
            skippedStaleIds.push(eventId);
            acceptedEventIds.push(eventId);
            continue;
          }

          const safeUnit = String(payload.unit || "pcs").trim() || "pcs";
          await InventoryItem.findOneAndUpdate(
            { localId: payload.id },
            {
              $set: {
                localId: payload.id,
                branchId,
                name: payload.name || "",
                quantity: Number(payload.quantity) || 0,
                unit: safeUnit,
                unitFamily: payload.unitFamily || getUnitFamily(safeUnit),
                lowStockThreshold:
                  payload.lowStockThreshold !== undefined
                    ? Number(payload.lowStockThreshold)
                    : 5,
                costPerUnit:
                  payload.costPerUnit !== undefined
                    ? Number(payload.costPerUnit)
                    : 0,
              },
            },
            { upsert: true, new: true }
          );
          acceptedEventIds.push(eventId);
        } else if (type.startsWith("PREP_")) {
          const prepId = payload.id || payload._id;
          if (!prepId) continue;

          // Atomic idempotent delta path
          if (typeof payload.delta === "number" && Number.isFinite(payload.delta)) {
            const alreadyProcessed = await ProcessedSyncEvent.findOne({ eventId }).lean();
            if (alreadyProcessed) {
              acceptedEventIds.push(eventId);
              continue;
            }

            const prep = await PrepItem.findById(prepId);
            if (prep) {
              prep.quantity = Math.max(
                0,
                Math.round((Number(prep.quantity ?? prep.yieldQty ?? 0) + payload.delta) * 10000) / 10000
              );
              await prep.save();
            }

            await ProcessedSyncEvent.create({ eventId, type }).catch(() => {});
            acceptedEventIds.push(eventId);
            continue;
          }

          // Fallback: full snapshot upsert with updatedAt collision guard
          const existingPrep = await PrepItem.findById(prepId)
            .select("updatedAt")
            .lean<{ updatedAt?: Date } | null>();

          if (!existingPrep) continue;

          const incomingMs = parseTimeMs(payload.updatedAt || ev?.occurredAt);
          const serverMs = existingPrep.updatedAt
            ? new Date(existingPrep.updatedAt).getTime()
            : 0;

          if (incomingMs < serverMs) {
            skippedStaleIds.push(eventId);
            acceptedEventIds.push(eventId);
            continue;
          }

          await PrepItem.findByIdAndUpdate(prepId, {
            $set: {
              quantity: Math.max(0, Number(payload.quantity) || 0),
              ...(payload.lowStockThreshold !== undefined
                ? { lowStockThreshold: Number(payload.lowStockThreshold) || 0 }
                : {}),
            },
          });
          acceptedEventIds.push(eventId);
        }
      } catch (itemErr) {
        console.error(`syncPush failed for event ${eventId}:`, itemErr);
      }
    }

    const clientVersion = Number(
      req.headers["x-entitlements-version"] ?? req.body?.entitlementsVersion ?? 0
    );

    const restaurant = restaurantId
      ? await Restaurant.findById(restaurantId)
          .select("entitlementsVersion")
          .lean<{ entitlementsVersion?: number } | null>()
      : null;

    const serverVersion = restaurant?.entitlementsVersion ?? 1;
    const needsLeaseRefresh =
      clientVersion > 0 && clientVersion < serverVersion;

    const serverTime = new Date().toISOString();

    return res.status(200).json({
      success: true,
      data: {
        acceptedEventIds,
        skippedStaleIds,
        needsLeaseRefresh,
        serverEntitlementsVersion: serverVersion,
        serverTime,
        syncedAt: serverTime,
      },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : "Sync push failed",
    });
  }
}

///////DEVLOPMENT ONLY
/** GET /api/v1/pos/sync-app  (Admin Sync Monitor feed) */
export async function getSyncAppFeed(req: Request, res: Response) {
  try {
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));

    const orders = await Order.find({})
      .sort({ updatedAt: -1 })
      .limit(limit)
      .lean();

    const events = orders.map((o: any) => ({
      eventId: `order:${o.localId || String(o._id)}`,
      entity: "ORDER",
      action: o.isHidden ? "DELETE" : "UPSERT",
      createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : undefined,
      receivedAt: o.updatedAt ? new Date(o.updatedAt).toISOString() : undefined,
      reason: o.deletedReason || (o.replacesOrderId ? "REVISED" : "POS Sync"),
      data: {
        id: o.localId || String(o._id),
        tokenNumber: o.tokenNumber,
        branchId: o.branchId ? String(o.branchId) : undefined,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        whatsappOptIn: o.whatsappOptIn,
        subtotal: o.subtotal,
        discountPercent: o.discountPercent,
        discountAmount: o.discountAmount,
        taxAmount: o.taxAmount,
        grandTotal: o.grandTotal,
        paymentMode: o.paymentMode,
        status: o.status,
        isHidden: o.isHidden,
        deletedAt: o.deletedAt ? new Date(o.deletedAt).toISOString() : undefined,
        deletedReason: o.deletedReason,
        replacesOrderId: o.replacesOrderId,
        replacedByOrderId: o.replacedByOrderId,
        discardedAt: o.discardedAt ? new Date(o.discardedAt).toISOString() : undefined,
        notes: o.notes,
        createdAt: o.createdAt ? new Date(o.createdAt).toISOString() : undefined,
        updatedAt: o.updatedAt ? new Date(o.updatedAt).toISOString() : undefined,
        items: Array.isArray(o.items) ? o.items : [],
      },
    }));

    return res.status(200).json({
      success: true,
      data: { events },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : "Failed to load sync-app feed",
    });
  }
}

// PATCH /api/v1/pos/menu/:itemId/availability
export async function setBranchMenuAvailability(req: Request, res: Response) {
  try {
    const posUser = (req as any).posUser;
    const branchId = posUser?.branchId || req.body?.branchId;
    const itemId = String(req.params.itemId || "").trim();
    const isAvailable = Boolean(req.body?.isAvailable);

    if (!branchId || !itemId) {
      return res.status(400).json({
        success: false,
        message: "branchId and itemId are required",
      });
    }

    const result = await Menu.findOneAndUpdate(
      { branchId, itemId },
      { $set: { isAvailable } },
      { new: true }
    ).lean();
    const updated = Array.isArray(result) ? result[0] : result;

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Menu item not found for this branch",
      });
    }

    const eventPayload = {
      menuId: String(updated._id),
      restaurantId: String(updated.restaurantId ?? posUser?.restaurantId ?? ""),
      branchId: String(updated.branchId),
      itemId: String(updated.itemId),
      isAvailable: Boolean(updated.isAvailable),
      updatedAt: new Date().toISOString(),
    };

    broadcastMenuEvent("menu:availability", eventPayload);

    return res.status(200).json({
      success: true,
      data: eventPayload,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message:
        err instanceof Error ? err.message : "Failed to update menu availability",
    });
  }
}