import { Request, Response } from "express";
import crypto from "crypto";
import { z } from "zod";
import {
  createApplication,
  getOwnerOverview,
  addBranch,
} from "../services/owner.service";
import { ok, fail } from "../utils/apiResponse";
import { audit } from "../services/audit.service";
import { Restaurant } from "../models/Restaurant.model";
import { Subscription } from "../models/Subscription.model";
import { Branch } from "../models/Branch.model";
import { broadcastAdminEvent } from "../utils/adminEvents";
import { Category } from "../models/category.model";
import { Item } from "../models/item.model";
import { Menu } from "../models/menu.model";
import { InventoryItem } from "../models/Inventory.model";
import { Recipe } from "../models/Recipe.model";
import { areUnitsCompatible, convertUnit, getUnitFamily } from "../utils/unitConversion";
import { PrepItem } from "../models/PrepItmes.model";

const applicationSchema = z.object({
  ownerName: z.string().min(2).max(100),
  ownerEmail: z.string().email(),
  ownerPhone: z.string().min(8).max(20),
  restaurantName: z.string().min(2).max(120),
  businessType: z
    .enum([
      "RESTAURANT",
      "CAFE",
      "QSR",
      "FOOD_TRUCK",
      "CLOUD_KITCHEN",
      "FOOD_COURT",
      "OTHER",
    ])
    .default("RESTAURANT"),
  requestedBranches: z.number().int().min(1).max(100).default(1),
  address: z.object({
    line1: z.string().min(3),
    city: z.string().min(2),
    state: z.string().min(2),
    postalCode: z.string().min(4),
    country: z.string().default("India"),
  }),
});

const createBranchSchema = z.object({
  restaurantId: z.string().length(24),
  name: z.string().min(2).max(100),
  code: z.string().min(2).max(14),
  address: z
    .object({
      line1: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      postalCode: z.string().optional(),
      country: z.string().optional(),
    })
    .optional(),
});

function parseGeoPoint(input: any): { type: "Point"; coordinates: [number, number] } | undefined {
  if (!input) return undefined;
  const lat = Number(input.lat ?? input.latitude);
  const lng = Number(input.lng ?? input.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    return { type: "Point", coordinates: [lng, lat] };
  }
  if (Array.isArray(input.coordinates) && input.coordinates.length === 2) {
    const cLng = Number(input.coordinates[0]);
    const cLat = Number(input.coordinates[1]);
    if (Number.isFinite(cLat) && Number.isFinite(cLng) && Math.abs(cLat) <= 90 && Math.abs(cLng) <= 180) {
      return { type: "Point", coordinates: [cLng, cLat] };
    }
  }
  return undefined;
}

function normalizeSubscription(sub: any) {
  const addonFeatures = Array.isArray(sub?.addonFeatures)
    ? sub.addonFeatures
    : [];
  const baseFeatures = Array.isArray(sub?.baseFeatures)
    ? sub.baseFeatures
    : [];
  const addonTotal =
    typeof sub?.addonTotal === "number"
      ? sub.addonTotal
      : addonFeatures.reduce(
        (sum: number, a: { price?: number }) => sum + (a?.price ?? 0),
        0
      );
  const basePrice =
    typeof sub?.basePrice === "number"
      ? sub.basePrice
      : typeof sub?.pricePaiseSnapshot === "number"
        ? sub.pricePaiseSnapshot / 100
        : 0;
  const totalPrice =
    typeof sub?.totalPrice === "number"
      ? sub.totalPrice
      : basePrice + addonTotal;
  const effectiveFeatures =
    Array.isArray(sub?.effectiveFeatures) && sub.effectiveFeatures.length > 0
      ? sub.effectiveFeatures
      : Array.from(
        new Set([
          ...baseFeatures,
          ...addonFeatures.map((a: { featureKey: string }) => a.featureKey),
        ])
      );

  return {
    ...sub,
    basePrice,
    baseFeatures,
    addonFeatures,
    addonTotal,
    totalPrice,
    effectiveFeatures,
  };
}

export async function submitApplication(req: Request, res: Response) {
  const parsed = applicationSchema.safeParse(req.body);
  if (!parsed.success) {
    return fail(
      res,
      400,
      "VALIDATION_ERROR",
      "Please complete all required owner and restaurant details"
    );
  }

  const application = await createApplication(req.auth!.subjectId, parsed.data);

  broadcastAdminEvent("application:created", application);

  await audit({
    actorType: "OWNER",
    actorId: req.auth!.subjectId,
    action: "RESTAURANT_APPLICATION_SUBMITTED",
    resourceType: "RestaurantApplication",
    resourceId: application.id,
  });

  return ok(
    res,
    application,
    "Restaurant application submitted for review",
    201
  );
}

export async function overview(req: Request, res: Response) {
  const ownerId = req.auth!.subjectId;
  const data = await getOwnerOverview(ownerId);

  const now = Date.now();
  const normalized = (data?.subscriptions || []).map((s: any) =>
    normalizeSubscription(typeof s?.toObject === "function" ? s.toObject() : s)
  );

  const activeSubscription =
    normalized.find((s: any) => {
      const status = String(s?.status || "").toUpperCase();
      const notExpired = !s?.expiresAt || new Date(s.expiresAt).getTime() > now;
      return (status === "ACTIVE" || status === "TRIALING") && notExpired;
    }) ?? null;

  return ok(res, {
    ...data,
    subscriptions: activeSubscription ? [activeSubscription] : [],
  });
}

export async function createBranch(req: Request, res: Response) {
  const parsed = createBranchSchema.safeParse(req.body);
  if (!parsed.success) {
    console.log("createBranch validation error:", parsed.error.flatten());
    return fail(res, 400, "VALIDATION_ERROR", "Invalid branch details");
  }

  const ownerId = req.auth!.subjectId;
  const { restaurantId } = parsed.data;

  const restaurant = await Restaurant.findOne({
    _id: restaurantId,
    ownerId,
  }).lean();
  if (!restaurant) {
    return fail(res, 404, "NOT_FOUND", "Restaurant not found");
  }

  if (restaurant.status === "FROZEN") {
    return fail(
      res,
      403,
      "RESTAURANT_FROZEN",
      "This restaurant is frozen. Contact Sarva support to create new branches."
    );
  }

  const subscription = await Subscription.findOne({
    restaurantId: restaurant._id,
    status: "ACTIVE",
  })
    .populate("planId", "code name maxBranches limits")
    .lean();

  if (!subscription) {
    return fail(
      res,
      403,
      "SUBSCRIPTION_INACTIVE",
      "An active subscription is required to create branches."
    );
  }

  const plan: any = subscription.planId;
  const branchLimit: number | undefined =
    (subscription as any).branchLimitSnapshot ??
    plan?.maxBranches ??
    plan?.limits?.branches;

  console.log("Branch limit for plan:", plan?.name, "is", branchLimit);

  if (typeof branchLimit === "number" && branchLimit > 0) {
    const currentBranches = await Branch.countDocuments({
      restaurantId: restaurant._id,
    });
    if (currentBranches >= branchLimit) {
      return fail(
        res,
        403,
        "BRANCH_LIMIT_REACHED",
        `Branch limit reached (${currentBranches}/${branchLimit}) for your ${
          plan?.name || subscription.planCode
        } plan.`
      );
    }
  }

  const branch = await addBranch(ownerId, restaurantId, {
    ...parsed.data,
    code: parsed.data.code.toUpperCase(),
  });

  // Seed this new branch's own independent copy of all active master menu items
  const newBranchId = (branch as any)?._id ?? (branch as any)?.id;
  let syncedMenuItems = 0;

  if (newBranchId) {
    const masterItems = await Item.find({
      ownerId,
      restaurantId: restaurant._id,
      isActive: true,
    })
      .select("_id categoryId")
      .lean();

    if (masterItems.length > 0) {
      const ops = masterItems.map((item) => ({
        updateOne: {
          filter: { branchId: newBranchId, itemId: item._id },
          update: {
            $setOnInsert: {
              ownerId,
              restaurantId: restaurant._id,
              branchId: newBranchId,
              categoryId: item.categoryId,
              itemId: item._id,
              isAvailable: true,
              createdBy: ownerId,
            },
          },
          upsert: true,
        },
      }));
      await Menu.bulkWrite(ops);
      syncedMenuItems = masterItems.length;
    }
  }

  await audit({
    actorType: "OWNER",
    actorId: ownerId,
    action: "BRANCH_CREATED",
    resourceType: "Branch",
    resourceId: String(newBranchId || branch.id),
  });

  return ok(
    res,
    {
      ...(typeof (branch as any)?.toObject === "function"
        ? (branch as any).toObject()
        : branch),
      syncedMenuItems,
    },
    "Branch created",
    201
  );
}

export async function updateBranch(req: Request, res: Response) {
  const { id } = req.params;
  const { name, code, status } = req.body as {
    name?: string;
    code?: string;
    status?: "ACTIVE" | "FROZEN" | "CLOSED";
  };

  const branch = await Branch.findById(id);
  if (!branch) return fail(res, 404, "NOT_FOUND", "Branch not found");

  // Ensure the authenticated owner owns this branch's restaurant
  const restaurant = await Restaurant.findOne({
    _id: branch.restaurantId,
    ownerId: req.auth!.subjectId,
  }).lean();
  if (!restaurant) return fail(res, 403, "FORBIDDEN", "Not authorized to update this branch");

  if (name?.trim()) branch.name = name.trim();
  if (code?.trim()) branch.code = code.trim().toUpperCase();
  if (status === "ACTIVE" || status === "FROZEN" || status === "CLOSED") {
    branch.status = status;
  }

  await branch.save();
  return res.json(branch);
}

export async function deleteBranch(req: Request, res: Response) {
  const { id } = req.params;

  const branch = await Branch.findById(id);
  if (!branch) return fail(res, 404, "NOT_FOUND", "Branch not found");

  const restaurant = await Restaurant.findOne({
    _id: branch.restaurantId,
    ownerId: req.auth!.subjectId,
  }).lean();
  if (!restaurant) return fail(res, 403, "FORBIDDEN", "Not authorized to delete this branch");

  if (branch.name.toLowerCase() === "main branch") {
    return fail(res, 400, "MAIN_BRANCH_PROTECTED", "The Main Branch cannot be deleted.");
  }

  await Branch.findByIdAndDelete(id);
  return res.json({ success: true, deletedId: id });
}

// PATCH /api/v1/owner/restaurants/:id/qr-settings
export async function updateRestaurantQrSettings(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { id } = req.params;
    const { lat, lng, location, qrRadiusMeters, qrGeofenceEnabled } = req.body;

    const update: Record<string, any> = {};
    const geo = parseGeoPoint(location ?? { lat, lng });
    if (geo) update.location = geo;

    if (qrRadiusMeters !== undefined) {
      const r = Number(qrRadiusMeters);
      if (Number.isFinite(r) && r >= 50 && r <= 1000) {
        update.qrRadiusMeters = r;
      }
    }
    if (typeof qrGeofenceEnabled === "boolean") {
      update.qrGeofenceEnabled = qrGeofenceEnabled;
    }

    const updated = await Restaurant.findOneAndUpdate(
      { _id: id, ownerId },
      { $set: update },
      { new: true }
    ).lean();

    if (!updated) return fail(res, 404, "NOT_FOUND", "Restaurant not found.");
    return ok(res, updated, "Restaurant QR settings updated");
  } catch (err: any) {
    return fail(res, 500, "SERVER_ERROR", err?.message || "Failed to update QR settings.");
  }
}

// PATCH /api/v1/owner/branches/:id/qr-settings
export async function updateBranchQrSettings(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { id } = req.params;
    const { lat, lng, location, qrRadiusMeters, qrGeofenceEnabled } = req.body;

    const branch = await Branch.findById(id);
    if (!branch) return fail(res, 404, "NOT_FOUND", "Branch not found.");

    const restaurant = await Restaurant.findOne({
      _id: branch.restaurantId,
      ownerId,
    }).lean();
    if (!restaurant) return fail(res, 403, "FORBIDDEN", "Not authorized to update this branch.");

    const geo = parseGeoPoint(location ?? { lat, lng });
    if (geo) branch.location = geo as any;

    if (qrRadiusMeters !== undefined) {
      const r = Number(qrRadiusMeters);
      if (Number.isFinite(r) && r >= 50 && r <= 1000) {
        branch.qrRadiusMeters = r;
      }
    }
    if (typeof qrGeofenceEnabled === "boolean") {
      branch.qrGeofenceEnabled = qrGeofenceEnabled;
    }

    await branch.save();
    return ok(res, branch, "Branch QR settings updated");
  } catch (err: any) {
    return fail(res, 500, "SERVER_ERROR", err?.message || "Failed to update branch QR settings.");
  }
}

function getOwnerId(req: Request): string {
  return String(
    req.auth?.subjectId ||
      (req as any).user?.ownerId ||
      (req as any).user?.id ||
      (req as any).owner?._id ||
      ""
  );
}

// POST /api/v1/owner/menu/categories
export async function createMenuCategory(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { restaurantId, name, description = "", sortOrder = 0 } = req.body;

    if (!restaurantId || !name?.trim()) {
      return res.status(400).json({
        success: false,
        message: "restaurantId and category name are required.",
      });
    }

    const restaurant = await Restaurant.findOne({
      _id: restaurantId,
      ownerId,
    }).lean();
    if (!restaurant) {
      return res.status(404).json({
        success: false,
        message: "Restaurant not found for this owner.",
      });
    }

    const category = await Category.create({
      ownerId,
      restaurantId,
      name: name.trim(),
      description: String(description).trim(),
      sortOrder: Number(sortOrder) || 0,
      createdBy: ownerId,
    });

    return res.status(201).json({ success: true, data: category });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Category with this name already exists for this restaurant.",
      });
    }
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to create category.",
    });
  }
}

// GET /api/v1/owner/menu/categories?restaurantId=...
export async function listMenuCategories(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { restaurantId } = req.query;

    const filter: Record<string, any> = { ownerId, isActive: true };
    if (restaurantId) filter.restaurantId = String(restaurantId);

    const categories = await Category.find(filter)
      .sort({ sortOrder: 1, name: 1 })
      .populate("restaurantId", "name")
      .lean();

    return res.json({ success: true, data: categories });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to load categories.",
    });
  }
}

// POST /api/v1/owner/menu/items
// Creates master item (with sizes/variants & add-ons/modifierGroups) AND seeds a Menu copy for selected or all branches
export async function createMenuItem(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const {
      restaurantId,
      categoryId,
      branchIds,
      name,
      description = "",
      price,
      servingInfo = "",
      variants = [],
      modifierGroups = [],
      foodType = "VEG",
      sku = "",
      taxPercent = 5,
      imageUrl = "",
    } = req.body;

    if (
      !restaurantId ||
      !categoryId ||
      !name?.trim() ||
      price === undefined ||
      Number(price) < 0
    ) {
      return res.status(400).json({
        success: false,
        message:
          "restaurantId, categoryId, name, and a valid non-negative price are required.",
      });
    }

    const parsedTax =
      taxPercent === "" || taxPercent === null || taxPercent === undefined
        ? 5
        : Number(taxPercent);
    const safeTaxPercent =
      Number.isFinite(parsedTax) && parsedTax >= 0 && parsedTax <= 100
        ? parsedTax
        : 0;

    const category = await Category.findOne({
      _id: categoryId,
      restaurantId,
      ownerId,
    }).lean();
    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found for this restaurant.",
      });
    }

    const item = await Item.create({
      ownerId,
      restaurantId,
      categoryId,
      name: name.trim(),
      description: String(description).trim(),
      price: Number(price),
      servingInfo: String(servingInfo).trim(),
      variants: Array.isArray(variants)
        ? variants
            .filter((v: any) => v?.name?.trim())
            .map((v: any, idx: number) => ({
              name: String(v.name).trim(),
              servingInfo: String(v.servingInfo || "").trim(),
              price: Number(v.price) || 0,
              isDefault: Boolean(v.isDefault) || idx === 0,
            }))
        : [],
      modifierGroups: Array.isArray(modifierGroups)
        ? modifierGroups
            .filter((g: any) => g?.name?.trim())
            .map((g: any) => ({
              name: String(g.name).trim(),
              selectionType: g.selectionType === "SINGLE" ? "SINGLE" : "MULTI",
              required: Boolean(g.required),
              minSelect: Number(g.minSelect) || 0,
              maxSelect: Number(g.maxSelect) || 0,
              options: Array.isArray(g.options)
                ? g.options
                    .filter((o: any) => o?.name?.trim())
                    .map((o: any) => ({
                      name: String(o.name).trim(),
                      price: Number(o.price) || 0,
                      foodType: o.foodType || "VEG",
                      isDefault: Boolean(o.isDefault),
                    }))
                : [],
            }))
        : [],
      foodType,
      sku: String(sku).trim(),
      taxPercent: safeTaxPercent,
      imageUrl: String(imageUrl).trim(),
      createdBy: ownerId,
    });

    // Seed branch-level copy for selected branchIds or all branches under this restaurant
    const branchQuery: Record<string, any> = { restaurantId };
    if (Array.isArray(branchIds) && branchIds.length > 0) {
      branchQuery._id = { $in: branchIds };
    }
    const branches = await Branch.find(branchQuery).select("_id").lean();

    if (branches.length > 0) {
      const ops = branches.map((b) => ({
        updateOne: {
          filter: { branchId: b._id, itemId: item._id },
          update: {
            $setOnInsert: {
              ownerId,
              restaurantId,
              branchId: b._id,
              categoryId,
              itemId: item._id,
              isAvailable: true,
              createdBy: ownerId,
            },
          },
          upsert: true,
        },
      }));
      await Menu.bulkWrite(ops);
    }

    return res.status(201).json({
      success: true,
      data: item,
      syncedBranches: branches.length,
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Item with this name already exists in this category.",
      });
    }
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to create menu item.",
    });
  }
}

// GET /api/v1/owner/menu?restaurantId=...&categoryId=...
// Returns grouped centralized menu: Restro -> Category -> Item (with variants, modifiers & branch availability)
export async function getCentralizedMenu(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { restaurantId, categoryId } = req.query;

    const filter: Record<string, any> = { ownerId, isActive: true };
    if (restaurantId) filter.restaurantId = String(restaurantId);
    if (categoryId) filter.categoryId = String(categoryId);

    const items = await Item.find(filter)
      .sort({ createdAt: -1 })
      .populate("restaurantId", "name")
      .populate("categoryId", "name sortOrder")
      .populate("createdBy", "name email")
      .lean();

    const itemIds = items.map((i) => i._id);
    const menuCopies = await Menu.find({ ownerId, itemId: { $in: itemIds } })
      .populate("branchId", "name code")
      .lean();

    const availabilityByItem = new Map<string, any[]>();
    for (const row of menuCopies) {
      const key = String(row.itemId);
      const list = availabilityByItem.get(key) || [];
      list.push({
        menuId: row._id,
        branchId: row.branchId?._id ?? row.branchId,
        branchName: (row.branchId as any)?.name ?? "Branch",
        branchCode: (row.branchId as any)?.code ?? "",
        isAvailable: row.isAvailable,
      });
      availabilityByItem.set(key, list);
    }

    const data = items.map((item) => ({
      ...item,
      branchAvailability: availabilityByItem.get(String(item._id)) || [],
    }));

    return res.json({ success: true, data });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to fetch menu.",
    });
  }
}

// PATCH /api/v1/owner/menu/:menuId/availability
// Used by Branch Manager (or Owner) — ONLY updates isAvailable on that branch's copy
export async function toggleBranchMenuAvailability(req: Request, res: Response) {
  try {
    const { menuId } = req.params;
    const { isAvailable } = req.body;
    const actorId = req.auth?.subjectId || (req as any).user?.id || getOwnerId(req);

    if (typeof isAvailable !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isAvailable boolean is required.",
      });
    }

    const updated = await Menu.findByIdAndUpdate(
      menuId,
      { $set: { isAvailable, updatedBy: actorId } },
      { new: true }
    )
      .populate("itemId", "name price foodType")
      .populate("branchId", "name code")
      .lean();

    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Branch menu item not found.",
      });
    }

    return res.json({ success: true, data: updated });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to update availability.",
    });
  }
}

// Controller:
export async function updateRestaurantUpi(req: Request, res: Response) {
  try {
    const ownerId = (req as any).auth?.subjectId || (req as any).user?.id;
    const restaurantId = req.params.id;
    const upiId = String(req.body?.upiId ?? "").trim();
    const upiPayerName = String(req.body?.upiPayerName ?? "").trim();

    if (upiId && !/^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/.test(upiId)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid UPI ID (e.g. restaurant@okicici).",
      });
    }

    const updated = await Restaurant.findOneAndUpdate(
      { _id: restaurantId, ...(ownerId ? { ownerId } : {}) },
      { $set: { upiId, upiPayerName } },
      { new: true }
    ).lean();

    if (!updated) {
      return res.status(404).json({ success: false, message: "Restaurant not found." });
    }

    return res.status(200).json({ success: true, data: updated });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : "Failed to update UPI ID",
    });
  }
}

// Helper: validate raw ingredients against InventoryItem unit families and compute COGS
async function validateAndCostIngredients(rawIngredients: any[]) {
  const cleaned: {
    inventoryItemId: string;
    name: string;
    quantity: number;
    unit: string;
  }[] = [];
  let estimatedCost = 0;

  for (const ing of rawIngredients) {
    const qty = Number(ing?.quantity);
    if (!ing?.inventoryItemId || !Number.isFinite(qty) || qty <= 0) continue;

    const inv: any = await InventoryItem.findById(ing.inventoryItemId).lean();
    if (!inv) {
      throw new Error(
        `Inventory item not found: ${ing.name || ing.inventoryItemId}`
      );
    }

    const reqUnit = String(ing.unit || inv.unit || "pcs").trim();
    if (!areUnitsCompatible(reqUnit, inv.unit)) {
      throw new Error(
        `Invalid unit "${reqUnit}" for "${inv.name}". Expected same unit family as "${inv.unit}".`
      );
    }

    const convertedQty = convertUnit(qty, reqUnit, inv.unit);
    const costPerUnit = Number(inv.costPerUnit) || 0;
    estimatedCost += convertedQty * costPerUnit;

    cleaned.push({
      inventoryItemId: String(inv._id),
      name: String(ing.name || inv.name || "").trim(),
      quantity: qty,
      unit: reqUnit,
    });
  }

  return {
    ingredients: cleaned,
    estimatedCost: Math.round(estimatedCost * 100) / 100,
  };
}

// Helper: validate in-house prep items (e.g., Pizza Sauce) and compute proportional batch COGS
async function validateAndCostPrepItems(rawPrepItems: any[]) {
  const cleaned: {
    prepItemId: string;
    name: string;
    quantity: number;
    unit: string;
  }[] = [];
  let estimatedCost = 0;

  for (const p of rawPrepItems) {
    const qty = Number(p?.quantity);
    if (!p?.prepItemId || !Number.isFinite(qty) || qty <= 0) continue;

    const prep: any = await PrepItem.findById(p.prepItemId).lean();
    if (!prep) {
      throw new Error(`In-house prep item not found: ${p.name || p.prepItemId}`);
    }

    const reqUnit = String(p.unit || prep.yieldUnit || "ml").trim();
    if (!areUnitsCompatible(reqUnit, prep.yieldUnit)) {
      throw new Error(
        `Invalid unit "${reqUnit}" for in-house item "${prep.name}". Expected same unit family as "${prep.yieldUnit}".`
      );
    }

    const convertedQty = convertUnit(qty, reqUnit, prep.yieldUnit);
    const ratio = convertedQty / (Number(prep.yieldQty) || 1);
    estimatedCost += ratio * (Number(prep.estimatedBatchCost) || 0);

    cleaned.push({
      prepItemId: String(prep._id),
      name: String(p.name || prep.name || "").trim(),
      quantity: qty,
      unit: reqUnit,
    });
  }

  return {
    prepItems: cleaned,
    estimatedCost: Math.round(estimatedCost * 100) / 100,
  };
}

// GET /api/v1/owner/inventory?branchId=...
export async function listInventoryItems(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { branchId } = req.query;

    const restaurants = await Restaurant.find({ ownerId }).select("_id").lean();
    const restaurantIds = restaurants.map((r) => r._id);

    const branchFilter: Record<string, any> = {
      restaurantId: { $in: restaurantIds },
    };
    if (branchId && String(branchId) !== "all") {
      branchFilter._id = String(branchId);
    }

    const branches = await Branch.find(branchFilter).select("_id").lean();
    const branchIds = branches.map((b) => b._id);

    if (branchIds.length === 0) {
      return res.json({ success: true, data: [] });
    }

    const items = await InventoryItem.find({ branchId: { $in: branchIds } })
      .sort({ name: 1 })
      .populate("branchId", "name code")
      .lean();

    return res.json({ success: true, data: items });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to load inventory items.",
    });
  }
}

// POST /api/v1/owner/inventory
export async function createInventoryItem(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const {
      branchId,
      name,
      quantity = 0,
      unit = "pcs",
      lowStockThreshold = 5,
      costPerUnit = 0,
      localId,
    } = req.body;

    if (!branchId || !name?.trim()) {
      return res.status(400).json({
        success: false,
        message: "branchId and item name are required.",
      });
    }

    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty < 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity must be a valid non-negative number.",
      });
    }

    const threshold = Number(lowStockThreshold);
    const cost = Number(costPerUnit);

    const branch = await Branch.findById(branchId).lean();
    if (!branch) {
      return res.status(404).json({
        success: false,
        message: "Branch not found.",
      });
    }

    const restaurant = await Restaurant.findOne({
      _id: branch.restaurantId,
      ownerId,
    }).lean();
    if (!restaurant) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to add inventory to this branch.",
      });
    }

    const safeUnit = String(unit || "pcs").trim() || "pcs";
    const generatedLocalId =
      typeof localId === "string" && localId.trim()
        ? localId.trim()
        : `inv_${crypto.randomUUID()}`;

    const item = await InventoryItem.create({
      localId: generatedLocalId,
      branchId,
      name: String(name).trim(),
      quantity: qty,
      unit: safeUnit,
      unitFamily: getUnitFamily(safeUnit),
      lowStockThreshold:
        Number.isFinite(threshold) && threshold >= 0 ? threshold : 5,
      costPerUnit: Number.isFinite(cost) && cost >= 0 ? cost : 0,
    });

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "INVENTORY_ITEM_CREATED",
      resourceType: "InventoryItem",
      resourceId: String(item._id),
    });

    return res.status(201).json({ success: true, data: item });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An inventory item with this localId already exists.",
      });
    }
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to create inventory item.",
    });
  }
}

// PATCH /api/v1/owner/inventory/:id
export async function updateInventoryItem(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { id } = req.params;
    const { name, quantity, unit, branchId, lowStockThreshold, costPerUnit } =
      req.body;

    const item = await InventoryItem.findById(id);
    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Inventory item not found.",
      });
    }

    const currentBranch = await Branch.findById(item.branchId).lean();
    if (!currentBranch) {
      return res.status(404).json({
        success: false,
        message: "Associated branch not found.",
      });
    }

    const restaurant = await Restaurant.findOne({
      _id: currentBranch.restaurantId,
      ownerId,
    }).lean();
    if (!restaurant) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to update this inventory item.",
      });
    }

    if (branchId && String(branchId) !== String(item.branchId)) {
      const targetBranch = await Branch.findById(branchId).lean();
      if (!targetBranch) {
        return res.status(404).json({
          success: false,
          message: "Target branch not found.",
        });
      }
      const targetRestaurant = await Restaurant.findOne({
        _id: targetBranch.restaurantId,
        ownerId,
      }).lean();
      if (!targetRestaurant) {
        return res.status(403).json({
          success: false,
          message: "Not authorized to move inventory to the target branch.",
        });
      }
      item.branchId = targetBranch._id as any;
    }

    if (name !== undefined && String(name).trim()) {
      item.name = String(name).trim();
    }

    if (quantity !== undefined) {
      const qty = Number(quantity);
      if (!Number.isFinite(qty) || qty < 0) {
        return res.status(400).json({
          success: false,
          message: "Quantity must be a valid non-negative number.",
        });
      }
      item.quantity = qty;
    }

    if (unit !== undefined && String(unit).trim()) {
      const safeUnit = String(unit).trim();
      item.unit = safeUnit;
      item.unitFamily = getUnitFamily(safeUnit);
    }

    if (lowStockThreshold !== undefined) {
      const t = Number(lowStockThreshold);
      if (Number.isFinite(t) && t >= 0) {
        item.lowStockThreshold = t;
      }
    }

    if (costPerUnit !== undefined) {
      const c = Number(costPerUnit);
      if (Number.isFinite(c) && c >= 0) {
        item.costPerUnit = c;
      }
    }

    await item.save();

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "INVENTORY_ITEM_UPDATED",
      resourceType: "InventoryItem",
      resourceId: String(item._id),
    });

    return res.json({ success: true, data: item });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to update inventory item.",
    });
  }
}

// DELETE /api/v1/owner/inventory/:id
export async function deleteInventoryItem(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { id } = req.params;

    const item = await InventoryItem.findById(id);
    if (!item) {
      return res.status(404).json({
        success: false,
        message: "Inventory item not found.",
      });
    }

    const branch = await Branch.findById(item.branchId).lean();
    if (!branch) {
      return res.status(404).json({
        success: false,
        message: "Associated branch not found.",
      });
    }

    const restaurant = await Restaurant.findOne({
      _id: branch.restaurantId,
      ownerId,
    }).lean();
    if (!restaurant) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to delete this inventory item.",
      });
    }

    await InventoryItem.findByIdAndDelete(id);

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "INVENTORY_ITEM_DELETED",
      resourceType: "InventoryItem",
      resourceId: String(id),
    });

    return res.json({ success: true, deletedId: id });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to delete inventory item.",
    });
  }
}

// GET /api/v1/owner/prep-items?branchId=...
export async function listPrepItems(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { branchId } = req.query;

    const filter: Record<string, any> = { ownerId };
    if (branchId && String(branchId) !== "all") {
      filter.branchId = String(branchId);
    }

    const items = await PrepItem.find(filter).sort({ name: 1 }).lean();
    return res.json({ success: true, data: items });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to load in-house items.",
    });
  }
}

// POST /api/v1/owner/prep-items
export async function createPrepItem(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const {
      branchId,
      name,
      yieldQty,
      yieldUnit = "ml",
      quantity,
      lowStockThreshold = 100,
      ingredients = [],
    } = req.body;

    if (!branchId || !name?.trim() || !Number(yieldQty) || Number(yieldQty) <= 0) {
      return res.status(400).json({
        success: false,
        message: "branchId, name, and valid yieldQty are required.",
      });
    }

    let validated;
    try {
      validated = await validateAndCostIngredients(ingredients);
    } catch (e: any) {
      return res.status(400).json({ success: false, message: e.message });
    }

    if (validated.ingredients.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Add at least one valid raw ingredient.",
      });
    }

    const initialQty =
      quantity !== undefined &&
      Number.isFinite(Number(quantity)) &&
      Number(quantity) >= 0
        ? Number(quantity)
        : Number(yieldQty);

    const safeThreshold =
      Number.isFinite(Number(lowStockThreshold)) && Number(lowStockThreshold) >= 0
        ? Number(lowStockThreshold)
        : 100;

    const doc = await PrepItem.create({
      ownerId,
      branchId,
      name: String(name).trim(),
      yieldQty: Number(yieldQty),
      yieldUnit: String(yieldUnit).trim(),
      quantity: initialQty,
      lowStockThreshold: safeThreshold,
      ingredients: validated.ingredients,
      estimatedBatchCost: validated.estimatedCost,
    });

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "PREP_ITEM_CREATED",
      resourceType: "PrepItem",
      resourceId: String(doc._id),
    });

    return res.status(201).json({ success: true, data: doc });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "An in-house item with this name already exists in this branch.",
      });
    }
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to create in-house item.",
    });
  }
}

// PATCH /api/v1/owner/prep-items/:id
export async function updatePrepItem(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { id } = req.params;
    const {
      name,
      quantity,
      lowStockThreshold,
      yieldQty,
      yieldUnit,
      ingredients,
    } = req.body;

    const doc: any = await PrepItem.findOne({ _id: id, ownerId });
    if (!doc) {
      return res.status(404).json({
        success: false,
        message: "In-house item not found.",
      });
    }

    if (name !== undefined && String(name).trim()) {
      doc.name = String(name).trim();
    }
    if (
      quantity !== undefined &&
      Number.isFinite(Number(quantity)) &&
      Number(quantity) >= 0
    ) {
      doc.quantity = Number(quantity);
    }
    if (
      lowStockThreshold !== undefined &&
      Number.isFinite(Number(lowStockThreshold)) &&
      Number(lowStockThreshold) >= 0
    ) {
      doc.lowStockThreshold = Number(lowStockThreshold);
    }
    if (yieldQty !== undefined && Number(yieldQty) > 0) {
      doc.yieldQty = Number(yieldQty);
    }
    if (yieldUnit !== undefined && String(yieldUnit).trim()) {
      doc.yieldUnit = String(yieldUnit).trim();
    }

    if (ingredients !== undefined) {
      let validated;
      try {
        validated = await validateAndCostIngredients(
          Array.isArray(ingredients) ? ingredients : []
        );
      } catch (e: any) {
        return res.status(400).json({ success: false, message: e.message });
      }
      if (validated.ingredients.length === 0) {
        return res.status(400).json({
          success: false,
          message: "At least one valid raw ingredient is required.",
        });
      }
      doc.ingredients = validated.ingredients;
      doc.estimatedBatchCost = validated.estimatedCost;
    }

    await doc.save();

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "PREP_ITEM_UPDATED",
      resourceType: "PrepItem",
      resourceId: String(doc._id),
    });

    return res.json({ success: true, data: doc });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "Another in-house item with this name already exists in this branch.",
      });
    }
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to update in-house item.",
    });
  }
}

// DELETE /api/v1/owner/prep-items/:id
export async function deletePrepItem(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { id } = req.params;

    const deleted = await PrepItem.findOneAndDelete({ _id: id, ownerId });
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "In-house item not found.",
      });
    }

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "PREP_ITEM_DELETED",
      resourceType: "PrepItem",
      resourceId: String(id),
    });

    return res.json({ success: true, deletedId: id });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to delete in-house item.",
    });
  }
}

// GET /api/v1/owner/recipes?branchId=...
export async function listRecipes(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { branchId } = req.query;

    const filter: Record<string, any> = { ownerId };
    if (branchId && String(branchId) !== "all") {
      filter.branchId = String(branchId);
    }

    const recipes = await Recipe.find(filter)
      .sort({ updatedAt: -1 })
      .populate("branchId", "name code")
      .populate("menuItemId", "name price variants")
      .lean();

    return res.json({ success: true, data: recipes });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to load recipes.",
    });
  }
}

// POST /api/v1/owner/recipes
export async function createRecipe(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const {
      branchId,
      menuItemId,
      menuItemName = "",
      variantName = "",
      ingredients = [],
      prepItems = [],
    } = req.body;

    if (!branchId || !menuItemId) {
      return res.status(400).json({
        success: false,
        message: "branchId and menuItemId are required.",
      });
    }

    const hasRaw = Array.isArray(ingredients) && ingredients.length > 0;
    const hasPrep = Array.isArray(prepItems) && prepItems.length > 0;
    if (!hasRaw && !hasPrep) {
      return res.status(400).json({
        success: false,
        message: "At least one ingredient or in-house prep item is required.",
      });
    }

    const branch = await Branch.findById(branchId).lean();
    if (!branch) {
      return res.status(404).json({
        success: false,
        message: "Branch not found.",
      });
    }

    const restaurant = await Restaurant.findOne({
      _id: branch.restaurantId,
      ownerId,
    }).lean();
    if (!restaurant) {
      return res.status(403).json({
        success: false,
        message: "Not authorized to create recipes for this branch.",
      });
    }

    const menuItem = await Item.findOne({
      _id: menuItemId,
      ownerId,
    }).lean();
    if (!menuItem) {
      return res.status(404).json({
        success: false,
        message: "Menu item not found.",
      });
    }

    let validatedIng;
    let validatedPrep;
    try {
      validatedIng = await validateAndCostIngredients(
        Array.isArray(ingredients) ? ingredients : []
      );
      validatedPrep = await validateAndCostPrepItems(
        Array.isArray(prepItems) ? prepItems : []
      );
    } catch (e: any) {
      return res.status(400).json({
        success: false,
        message: e.message,
      });
    }

    if (
      validatedIng.ingredients.length === 0 &&
      validatedPrep.prepItems.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Every ingredient or in-house item must have a valid ID and quantity > 0.",
      });
    }

    const totalCost =
      Math.round((validatedIng.estimatedCost + validatedPrep.estimatedCost) * 100) /
      100;

    const recipe = await Recipe.create({
      ownerId,
      restaurantId: branch.restaurantId,
      branchId,
      menuItemId,
      menuItemName: String(menuItemName || (menuItem as any).name || "").trim(),
      variantName: String(variantName || "").trim(),
      ingredients: validatedIng.ingredients,
      prepItems: validatedPrep.prepItems,
      estimatedCost: totalCost,
    });

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "RECIPE_CREATED",
      resourceType: "Recipe",
      resourceId: String(recipe._id),
    });

    return res.status(201).json({ success: true, data: recipe });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "A recipe for this menu item and variant already exists in this branch.",
      });
    }
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to create recipe.",
    });
  }
}

// PATCH /api/v1/owner/recipes/:id
export async function updateRecipe(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { id } = req.params;
    const { variantName, ingredients, prepItems } = req.body;

    const recipe = await Recipe.findOne({ _id: id, ownerId });
    if (!recipe) {
      return res.status(404).json({
        success: false,
        message: "Recipe not found.",
      });
    }

    if (variantName !== undefined) {
      recipe.variantName = String(variantName || "").trim();
    }

    if (ingredients !== undefined || prepItems !== undefined) {
      const nextIngInput =
        ingredients !== undefined ? ingredients : recipe.ingredients;
      const nextPrepInput =
        prepItems !== undefined ? prepItems : recipe.prepItems || [];

      let validatedIng;
      let validatedPrep;
      try {
        validatedIng = await validateAndCostIngredients(
          Array.isArray(nextIngInput) ? nextIngInput : []
        );
        validatedPrep = await validateAndCostPrepItems(
          Array.isArray(nextPrepInput) ? nextPrepInput : []
        );
      } catch (e: any) {
        return res.status(400).json({
          success: false,
          message: e.message,
        });
      }

      if (
        validatedIng.ingredients.length === 0 &&
        validatedPrep.prepItems.length === 0
      ) {
        return res.status(400).json({
          success: false,
          message:
            "At least one ingredient or in-house prep item with quantity > 0 is required.",
        });
      }

      recipe.ingredients = validatedIng.ingredients as any;
      recipe.prepItems = validatedPrep.prepItems as any;
      recipe.estimatedCost =
        Math.round((validatedIng.estimatedCost + validatedPrep.estimatedCost) * 100) /
        100;
    }

    await recipe.save();

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "RECIPE_UPDATED",
      resourceType: "Recipe",
      resourceId: String(recipe._id),
    });

    return res.json({ success: true, data: recipe });
  } catch (err: any) {
    if (err?.code === 11000) {
      return res.status(409).json({
        success: false,
        message:
          "Another recipe already exists for this menu item and variant in this branch.",
      });
    }
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to update recipe.",
    });
  }
}

// DELETE /api/v1/owner/recipes/:id
export async function deleteRecipe(req: Request, res: Response) {
  try {
    const ownerId = getOwnerId(req);
    const { id } = req.params;

    const deleted = await Recipe.findOneAndDelete({ _id: id, ownerId });
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: "Recipe not found.",
      });
    }

    await audit({
      actorType: "OWNER",
      actorId: ownerId,
      action: "RECIPE_DELETED",
      resourceType: "Recipe",
      resourceId: String(id),
    });

    return res.json({ success: true, deletedId: id });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      message: err?.message || "Failed to delete recipe.",
    });
  }
}