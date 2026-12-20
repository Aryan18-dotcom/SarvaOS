import { Request, Response } from "express";
import { RestaurantApplication } from "../models/RestaurantApplication.model";
import { Restaurant } from "../models/Restaurant.model";
import { SubscriptionPlan } from "../models/SubscriptionPlan.model";
import { Feature } from "../models/Feature.model";
import { Subscription, IAddonFeatureItem } from "../models/Subscription.model";
import { Branch } from "../models/Branch.model";
import { User } from "../models/User.model";
import crypto from "crypto";
import argon2 from "argon2";
import { z } from "zod";
import { broadcastAdminEvent } from "../utils/adminEvents";
import { broadcastToOwner } from "../utils/ownerEvents";


type AddonInput = string | { featureKey: string; price?: number };

/**
 * Extracts enabled feature keys regardless of whether plan.features is a
 * Mongoose Map, plain boolean object, or string array.
 */
function getEnabledBaseFeatures(features: any): string[] {
  if (!features) return [];
  if (Array.isArray(features)) return features;
  if (features instanceof Map) {
    return Array.from(features.entries())
      .filter(([, enabled]) => Boolean(enabled))
      .map(([key]) => key);
  }
  return Object.entries(features)
    .filter(([, enabled]) => Boolean(enabled))
    .map(([key]) => key);
}

/**
 * Normalizes add-ons against the chosen plan:
 * - Removes duplicates and features already included in the base plan
 * - Resolves each add-on's price from request override, plan.addonPricing, or 0
 */
function buildSubscriptionPayload(
  plan: {
    _id: any;
    code: string;
    basePrice: number;
    features: any;
    addonPricing?: { featureKey: string; price: number }[];
  },
  rawAddons: AddonInput[] = []
) {
  const baseSet = new Set(getEnabledBaseFeatures(plan.features));
  const pricingMap = new Map(
    (plan.addonPricing || []).map((a) => [a.featureKey, a.price])
  );

  const seenAddons = new Set<string>();
  const addonFeatures: IAddonFeatureItem[] = [];

  for (const item of rawAddons) {
    const featureKey = (typeof item === "string" ? item : item.featureKey)?.trim();
    if (!featureKey) continue;
    if (baseSet.has(featureKey) || seenAddons.has(featureKey)) continue;

    seenAddons.add(featureKey);
    const customPrice =
      typeof item === "object" && typeof item.price === "number" && item.price >= 0
        ? item.price
        : undefined;

    const resolvedPrice = customPrice ?? pricingMap.get(featureKey) ?? 0;
    addonFeatures.push({ featureKey, price: resolvedPrice });
  }

  const addonTotal = addonFeatures.reduce((sum, a) => sum + a.price, 0);
  const totalPrice = (plan.basePrice || 0) + addonTotal;
  const effectiveFeatures = Array.from(
    new Set([...baseSet, ...addonFeatures.map((a) => a.featureKey)])
  );

  return {
    planId: plan._id,
    planCode: plan.code,
    basePrice: plan.basePrice,
    baseFeatures: Array.from(baseSet),
    addonFeatures,
    effectiveFeatures,
    addonTotal,
    totalPrice,
  };
}

/** GET /admin/overview */
export async function overview(_req: Request, res: Response) {
  const [
    pendingApplications,
    restaurants,
    owners,
    branches,
    activeSubscriptions,
  ] = await Promise.all([
    RestaurantApplication.countDocuments({ status: "PENDING" }),
    Restaurant.countDocuments(),
    User.countDocuments({ role: "OWNER" }),
    Branch.countDocuments(),
    Subscription.countDocuments({ status: "ACTIVE" }),
  ]);

  return res.json({
    pendingApplications,
    restaurants,
    owners,
    branches,
    activeSubscriptions,
  });
}

/** GET /admin/applications?status=PENDING */
export async function applications(req: Request, res: Response) {
  const filter: Record<string, any> = {};
  if (typeof req.query.status === "string" && req.query.status.trim()) {
    filter.status = req.query.status.toUpperCase();
  }
  const items = await RestaurantApplication.find(filter)
    .sort({ createdAt: -1 })
    .lean();
  return res.json(items);
}

/**
 * POST /admin/applications/:id/review
 * Body: { decision: "APPROVE" | "REJECT", planCode?: string, addonFeatures?: AddonInput[] }
 */
function createSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function review(req: Request, res: Response) {
  const { id } = req.params;
  const { decision, planCode, addonFeatures = [] } = req.body as {
    decision: "APPROVE" | "REJECT";
    planCode?: string;
    addonFeatures?: AddonInput[];
  };

  const application = await RestaurantApplication.findById(id);
  if (!application) {
    return res.status(404).json({ message: "Application not found" });
  }

  if (application.status !== "PENDING") {
    return res.status(400).json({ message: "Application already reviewed" });
  }

  if (decision === "REJECT") {
    application.status = "REJECTED";
    await application.save();
    broadcastAdminEvent("application:reviewed", {
      _id: application._id,
      status: application.status,
    });
    return res.json({ ok: true, application });
  }

  if (decision !== "APPROVE" || !planCode) {
    return res
      .status(400)
      .json({ message: "planCode is required when approving an application" });
  }

  const plan = await SubscriptionPlan.findOne({
    code: planCode.toUpperCase(),
    isActive: true,
  });
  if (!plan) {
    return res.status(404).json({ message: `Plan '${planCode}' not found` });
  }

  const baseSlug = createSlug(application.restaurantName);
  const suffix = application._id.toString().slice(-4);
  const slug = `${baseSlug}-${suffix}`;

  const restaurant = await Restaurant.create({
    name: application.restaurantName,
    slug,
    applicationId: application._id,
    businessType: application.businessType,
    ownerId: (application as any).ownerId,
    status: "ACTIVE",
  });

  // Auto-create default Main Branch
  const codePrefix =
    baseSlug.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "REST";
  const branchCode = `${codePrefix}-MAIN-${suffix.toUpperCase()}`;

  const mainBranch = await Branch.create({
    restaurantId: restaurant._id,
    name: "Main Branch",
    code: branchCode,
    address: (application as any).address || "",
    status: "ACTIVE",
  });

  const subData = buildSubscriptionPayload(plan, addonFeatures);
  const subscription = await Subscription.create({
    restaurantId: restaurant._id,
    status: "ACTIVE",
    startDate: new Date(),
    ...subData,
  });

  application.status = "APPROVED";
  await application.save();

  const ownerId = (application as any).ownerId?.toString();
  console.log("===========================================")
  console.log("[review] Broadcasting events to ownerId:", ownerId);
  console.log("===========================================")
  if (ownerId) {
    broadcastToOwner(ownerId, "restaurant:approved", {
      restaurant,
      branch: mainBranch,
      subscription,
    });
  }
  broadcastAdminEvent("application:reviewed", { _id: application._id, status: application.status });

  return res.status(201).json({
    ok: true,
    application,
    restaurant,
    branch: mainBranch,
    subscription,
  });
}

/** GET /admin/restaurants */
export async function restaurants(_req: Request, res: Response) {
  const items = await Restaurant.find().sort({ createdAt: -1 }).lean();
  const restaurantIds = items.map((r) => r._id);

  const [subscriptions, branches, staffUsers] = await Promise.all([
    Subscription.find({
      restaurantId: { $in: restaurantIds },
      status: "ACTIVE",
    })
      .populate("planId", "code name basePrice pricePaise billingCycle maxBranches")
      .lean(),
    Branch.find({ restaurantId: { $in: restaurantIds } })
      .sort({ createdAt: 1 })
      .lean(),
    User.find({
      restaurantId: { $in: restaurantIds },
      role: { $ne: "OWNER" },
    })
      .select("name loginId email phone role status mustChangePassword restaurantId branchId createdAt")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const subscriptionMap = new Map(
    subscriptions.map((s) => [s.restaurantId.toString(), s])
  );

  // Group staff users by branchId
  const usersByBranchMap = new Map<string, any[]>();
  const staffCountByRestroMap = new Map<string, number>();

  for (const u of staffUsers) {
    const restroKey = u.restaurantId?.toString();
    if (restroKey) {
      staffCountByRestroMap.set(
        restroKey,
        (staffCountByRestroMap.get(restroKey) || 0) + 1
      );
    }

    const branchKey = u.branchId?.toString();
    if (branchKey) {
      if (!usersByBranchMap.has(branchKey)) {
        usersByBranchMap.set(branchKey, []);
      }
      usersByBranchMap.get(branchKey)!.push({
        _id: u._id,
        name: u.name,
        loginId: u.loginId,
        email: u.email,
        phone: u.phone,
        role: u.role,
        status: u.status,
        mustChangePassword: u.mustChangePassword,
        createdAt: (u as any).createdAt,
      });
    }
  }

  // Group enriched branches by restaurantId
  const branchesByRestroMap = new Map<string, any[]>();
  for (const b of branches) {
    const restroKey = b.restaurantId.toString();
    if (!branchesByRestroMap.has(restroKey)) {
      branchesByRestroMap.set(restroKey, []);
    }
    branchesByRestroMap.get(restroKey)!.push({
      _id: b._id,
      name: b.name,
      code: b.code,
      status: b.status,
      address: (b as any).address,
      createdAt: (b as any).createdAt,
      users: usersByBranchMap.get(b._id.toString()) || [],
    });
  }

  const ownerIds = items.map((r) => r.ownerId).filter(Boolean);
  const owners = await User.find({ _id: { $in: ownerIds } })
    .select("name email phone status createdAt")
    .lean();
  const ownerMap = new Map(owners.map((o) => [o._id.toString(), o]));

  const enrichedItems = items.map((r) => {
    const restroKey = r._id.toString();
    const owner = r.ownerId ? ownerMap.get(r.ownerId.toString()) : null;
    const subscription = subscriptionMap.get(restroKey) || null;
    const restroBranches = branchesByRestroMap.get(restroKey) || [];

    return {
      ...r,
      owner: owner
        ? {
          _id: owner._id,
          name: owner.name,
          email: owner.email,
          phone: owner.phone,
          status: owner.status,
          createdAt: (owner as any).createdAt,
        }
        : null,
      subscription,
      branches: restroBranches,
      branchCount: restroBranches.length,
      staffCount: staffCountByRestroMap.get(restroKey) || 0,
    };
  });

  return res.json(enrichedItems);
}

/** GET /admin/owners */
export async function owners(_req: Request, res: Response) {
  const items = await User.find({ role: "OWNER" })
    .select("-passwordHash -__v")
    .sort({ createdAt: -1 })
    .lean();

  const ownerIds = items.map((o) => o._id);

  // Match restaurants via ownerId (since one owner can have 1 or more restaurants)
  const restaurants = await Restaurant.find({ ownerId: { $in: ownerIds } })
    .select("name slug status ownerId createdAt")
    .sort({ createdAt: -1 })
    .lean();

  const restaurantsByOwner = new Map<string, any[]>();
  for (const r of restaurants) {
    const key = r.ownerId?.toString();
    if (!key) continue;
    if (!restaurantsByOwner.has(key)) {
      restaurantsByOwner.set(key, []);
    }
    restaurantsByOwner.get(key)!.push({
      _id: r._id,
      name: r.name,
      slug: r.slug,
      status: r.status,
      createdAt: (r as any).createdAt,
    });
  }

  const enrichedItems = items.map((o) => {
    const ownerRestaurants = restaurantsByOwner.get(o._id.toString()) || [];
    return {
      ...o,
      restaurants: ownerRestaurants,
      restaurantCount: ownerRestaurants.length,
      // Keeps compatibility if your UI reads `owner.restaurant`
      restaurant: ownerRestaurants[0] || null,
    };
  });

  return res.json(enrichedItems);
}

/** PATCH /admin/restaurants/:id/status */
export async function setRestaurantStatus(req: Request, res: Response) {
  const { id } = req.params;
  const { status } = req.body as { status: string };

  const restaurant = await Restaurant.findByIdAndUpdate(
    id,
    { $set: { status } },
    { new: true }
  );
  if (!restaurant) {
    return res.status(404).json({ message: "Restaurant not found" });
  }

  const ownerId = restaurant.ownerId?.toString();
  if (ownerId) {
    broadcastToOwner(ownerId, "restaurant:status_updated", {
      restaurantId: restaurant._id,
      status: restaurant.status,
      restaurant,
    });
  }

  broadcastAdminEvent("restaurant:status_updated", {
    _id: restaurant._id,
    status: restaurant.status,
  });

  return res.json(restaurant);
}

/** GET /admin/branches */
export async function branches(_req: Request, res: Response) {
  const items = await Branch.find().sort({ createdAt: -1 }).lean();
  const restaurantIds = items.map((b) => b.restaurantId).filter(Boolean);
  const restaurants = await Restaurant.find({ _id: { $in: restaurantIds } })
    .select("name status")
    .lean();
  const restaurantMap = new Map(
    restaurants.map((r) => [r._id.toString(), r])
  );

  const enrichedItems = items.map((b) => {
    const restaurant = b.restaurantId
      ? restaurantMap.get(b.restaurantId.toString())
      : null;
    return {
      ...b,
      restaurant: restaurant
        ? {
          _id: restaurant._id,
          name: restaurant.name,
          status: restaurant.status,
        }
        : null,
    };
  });
  return res.json(enrichedItems);
}

/** GET /admin/plans */
export async function plans(_req: Request, res: Response) {
  const items = await SubscriptionPlan.find({ isActive: true })
    .sort({ basePrice: 1 })
    .lean();
  return res.json(items);
}

/**
 * POST /admin/restaurants/:id/subscription
 * Body: { planCode: string, addonFeatures?: AddonInput[] }
 */
export async function assignPlan(req: Request, res: Response) {
  const { id: restaurantId } = req.params;
  const { planCode, addonFeatures = [] } = req.body as {
    planCode: string;
    addonFeatures?: AddonInput[];
  };

  if (!planCode) {
    return res.status(400).json({ message: "planCode is required" });
  }

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) {
    return res.status(404).json({ message: "Restaurant not found" });
  }

  const plan = await SubscriptionPlan.findOne({
    code: planCode.toUpperCase(),
    isActive: true,
  });
  if (!plan) {
    return res.status(404).json({ message: `Plan '${planCode}' not found` });
  }

  const subData = buildSubscriptionPayload(plan, addonFeatures);

  await Subscription.updateMany(
    { restaurantId: restaurant._id, status: "ACTIVE" },
    { $set: { status: "CANCELLED" } }
  );

  const subscription = await Subscription.create({
    restaurantId: restaurant._id,
    status: "ACTIVE",
    startDate: new Date(),
    ...subData,
  });

  await Restaurant.findByIdAndUpdate(restaurant._id, {
    $set: { subscriptionId: subscription._id },
    $inc: { entitlementsVersion: 1 },
  });

  const ownerId = restaurant.ownerId?.toString();
  if (ownerId) {
    broadcastToOwner(ownerId, "subscription:updated", {
      restaurantId: restaurant._id,
      subscription,
    });
  }

  return res.status(201).json({ ok: true, subscription });
}

/** GET /admin/subscriptions */
export async function subscriptions(_req: Request, res: Response) {
  const items = await Subscription.find()
    .populate("restaurantId", "name status")
    .populate("planId", "code name")
    .sort({ createdAt: -1 })
    .lean();
  return res.json(items);
}

/** PATCH /admin/subscriptions/:id/status */
export async function subscriptionStatus(req: Request, res: Response) {
  const { id } = req.params;
  const { status } = req.body as { status: string };

  const subscription = await Subscription.findByIdAndUpdate(
    id,
    { $set: { status } },
    { new: true }
  );
  if (!subscription) {
    return res.status(404).json({ message: "Subscription not found" });
  }

  const restaurant = await Restaurant.findByIdAndUpdate(
    subscription.restaurantId,
    { $inc: { entitlementsVersion: 1 } },
    { new: true }
  )
    .select("ownerId")
    .lean();

  if (restaurant?.ownerId) {
    broadcastToOwner(restaurant.ownerId.toString(), "subscription:updated", {
      restaurantId: subscription.restaurantId,
      subscription,
    });
  }

  return res.json(subscription);
}

/** PATCH /admin/owners/:id/status */
export async function setOwnerStatus(req: Request, res: Response) {
  const { id } = req.params;
  const { status } = req.body as { status: string };

  const owner = await User.findByIdAndUpdate(
    id,
    { $set: { status } },
    { new: true }
  ).select("-passwordHash -__v");
  if (!owner) {
    return res.status(404).json({ message: "Owner not found" });
  }

  const ownerId = owner._id.toString();
  if (status === "BLOCKED" || status === "FROZEN" || status === "SUSPENDED") {
    broadcastToOwner(ownerId, "owner:blocked", {
      status: owner.status,
      message: "Your account has been frozen. Contact SarvaOS Restro's Admin.",
    });
  } else if (status === "ACTIVE") {
    broadcastToOwner(ownerId, "owner:unblocked", {
      status: owner.status,
    });
  }

  return res.json(owner);
}


const STAFF_ROLES = [
  "BRANCH_MANAGER",
  "CAPTAIN",
  "CASHIER",
  "CHEF",
  "KDS",
  "WAITER",
] as const;

const createBranchUserSchema = z.object({
  restaurantId: z.string().length(24),
  branchId: z.string().length(24),
  role: z.enum(STAFF_ROLES),
  name: z.string().min(2).max(100).optional(),
});

function generateTempPassword(length = 12): string {
  const chars =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*";
  const bytes = crypto.randomBytes(length);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function generateLoginId(branchCode: string, role: string): string {
  const cleanBranch = branchCode.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6);
  const rolePrefix = role.replace(/_/g, "").slice(0, 3).toUpperCase();
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${cleanBranch}-${rolePrefix}-${suffix}`;
}

/**
 * POST /admin/users
 * Body: { restaurantId, branchId, role, name? }
 */
export async function createBranchUser(req: Request, res: Response) {
  console.log("[createBranchUser] 1. hit", req.body);
  const parsed = createBranchUserSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: "Invalid user details. Select restaurant, branch, and role.",
    });
  }

  const { restaurantId, branchId, role, name } = parsed.data;

  const restaurant = await Restaurant.findById(restaurantId).lean();
  if (!restaurant) {
    return res.status(404).json({ success: false, message: "Restaurant not found" });
  }

  const branch = await Branch.findOne({
    _id: branchId,
    restaurantId: restaurant._id,
  }).lean();
  if (!branch) {
    return res.status(404).json({
      success: false,
      message: "Branch not found for this restaurant",
    });
  }

  let loginId = generateLoginId(branch.code || "BR", role);
  let attempts = 0;
  while ((await User.exists({ loginId })) && attempts < 5) {
    loginId = generateLoginId(branch.code || "BR", role);
    attempts++;
  }
  if (attempts >= 5) {
    return res.status(500).json({
      success: false,
      message: "Could not generate a unique Login ID. Ensure `loginId` is in User.model.ts.",
    });
  }

  const tempPassword = generateTempPassword(12);
  const passwordHash = await argon2.hash(tempPassword, { type: argon2.argon2id });

  const user = await User.create({
    name: name?.trim() || `${role.replace(/_/g, " ")} (${branch.name})`,
    loginId,
    passwordHash,
    role,
    restaurantId: restaurant._id,
    branchId: branch._id,
    status: "ACTIVE",
    mustChangePassword: true,
  });

  return res.status(201).json({
    success: true,
    data: {
      user: {
        _id: user._id,
        name: user.name,
        role: user.role,
        restaurantId: restaurant._id,
        restaurantName: restaurant.name,
        branchId: branch._id,
        branchName: branch.name,
        branchCode: branch.code,
        mustChangePassword: true,
      },
      credentials: { loginId, tempPassword },
    },
  });
}

// ────────────────────────── VALIDATION SCHEMAS ──────────────────────────

const featureSchema = z.object({
  key: z
    .string()
    .min(2)
    .max(50)
    .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, "Use camelCase or alphanumeric key (no spaces)"),
  name: z.string().min(2).max(80),
  description: z.string().max(240).optional().default(""),
  defaultAddonPrice: z.number().min(0).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

const planSchema = z.object({
  code: z.string().min(2).max(30).transform((v) => v.toUpperCase().trim()),
  name: z.string().min(2).max(80),
  basePrice: z.number().min(0),
  billingCycle: z.enum(["MONTHLY", "QUARTERLY", "YEARLY"]).optional().default("MONTHLY"),
  maxBranches: z.number().int().min(1).optional().default(1),
  maxUsers: z.number().int().min(1).optional().default(5),
  features: z.array(z.string()).default([]),
  addonPricing: z
    .array(
      z.object({
        featureKey: z.string(),
        price: z.number().min(0),
      })
    )
    .default([]),
  isActive: z.boolean().optional().default(true),
});

// ────────────────────────── FEATURES CRUD ──────────────────────────

/** GET /admin/features */
export async function listFeatures(_req: Request, res: Response) {
  const items = await Feature.find().sort({ createdAt: -1 }).lean();
  return res.json(items);
}

/** POST /admin/features */
export async function createFeature(req: Request, res: Response) {
  const parsed = featureSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid feature details",
    });
  }

  const exists = await Feature.exists({ key: parsed.data.key });
  if (exists) {
    return res.status(409).json({
      success: false,
      message: `Feature key '${parsed.data.key}' already exists`,
    });
  }

  const created = await Feature.create(parsed.data);
  return res.status(201).json(created);
}

/** PATCH /admin/features/:id */
export async function updateFeature(req: Request, res: Response) {
  const parsed = featureSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid feature update",
    });
  }

  const updated = await Feature.findByIdAndUpdate(
    req.params.id,
    { $set: parsed.data },
    { new: true }
  ).lean();

  if (!updated) {
    return res.status(404).json({ success: false, message: "Feature not found" });
  }
  return res.json(updated);
}

/** DELETE /admin/features/:id */
export async function deleteFeature(req: Request, res: Response) {
  const feature = await Feature.findById(req.params.id).lean();
  if (!feature) {
    return res.status(404).json({ success: false, message: "Feature not found" });
  }

  // Pull this feature key out of any plans referencing it
  await SubscriptionPlan.updateMany(
    {},
    {
      $pull: {
        features: feature.key,
        addonPricing: { featureKey: feature.key },
      },
    }
  );

  await Feature.findByIdAndDelete(req.params.id);
  return res.json({ success: true, deletedId: req.params.id });
}

// ────────────────────────── PLANS CRUD ──────────────────────────

/** GET /admin/plans */
export async function listPlans(_req: Request, res: Response) {
  const items = await SubscriptionPlan.find().sort({ basePrice: 1, createdAt: 1 }).lean();
  return res.json(items);
}

/** POST /admin/plans */
export async function createPlan(req: Request, res: Response) {
  const parsed = planSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid plan details",
    });
  }

  const exists = await SubscriptionPlan.exists({ code: parsed.data.code });
  if (exists) {
    return res.status(409).json({
      success: false,
      message: `Plan code '${parsed.data.code}' already exists`,
    });
  }

  const created = await SubscriptionPlan.create({
    ...parsed.data,
    pricePaise: Math.round(parsed.data.basePrice * 100),
  });
  return res.status(201).json(created);
}

/** PATCH /admin/plans/:id */
export async function updatePlan(req: Request, res: Response) {
  const parsed = planSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid plan update",
    });
  }

  const updatePayload: any = { ...parsed.data };
  if (typeof parsed.data.basePrice === "number") {
    updatePayload.pricePaise = Math.round(parsed.data.basePrice * 100);
  }

  const updated = await SubscriptionPlan.findByIdAndUpdate(
    req.params.id,
    { $set: updatePayload },
    { new: true }
  ).lean();

  if (!updated) {
    return res.status(404).json({ success: false, message: "Plan not found" });
  }
  return res.json(updated);
}

/** DELETE /admin/plans/:id */
export async function deletePlan(req: Request, res: Response) {
  const inUse = await Subscription.exists({
    planId: req.params.id,
    status: "ACTIVE",
  });
  if (inUse) {
    return res.status(409).json({
      success: false,
      message: "Cannot delete a plan that has active restaurant subscriptions.",
    });
  }

  const deleted = await SubscriptionPlan.findByIdAndDelete(req.params.id);
  if (!deleted) {
    return res.status(404).json({ success: false, message: "Plan not found" });
  }
  return res.json({ success: true, deletedId: req.params.id });
}