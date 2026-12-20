import { Request, Response } from "express";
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

  const subscriptions = (data?.subscriptions || []).map((s: any) =>
    normalizeSubscription(typeof s?.toObject === "function" ? s.toObject() : s)
  );

  return ok(res, {
    ...data,
    subscriptions,
  });
}

export async function createBranch(req: Request, res: Response) {
  const parsed = createBranchSchema.safeParse(req.body);
  if (!parsed.success) {
    console.log("createBranch validation error:", parsed.error.flatten());
    return fail(
      res,
      400,
      "VALIDATION_ERROR",
      "Invalid branch details"
    );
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
        `Branch limit reached (${currentBranches}/${branchLimit}) for your ${plan?.name || subscription.planCode
        } plan.`
      );
    }
  }

  const branch = await addBranch(ownerId, restaurantId, {
    ...parsed.data,
    code: parsed.data.code.toUpperCase(),
  });

  await audit({
    actorType: "OWNER",
    actorId: ownerId,
    action: "BRANCH_CREATED",
    resourceType: "Branch",
    resourceId: branch.id,
  });

  return ok(res, branch, "Branch created", 201);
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