import type { Response, NextFunction } from "express";
import type { PosAuthedRequest } from "../types/posAuth.types.js";
import { User } from "../models/User.model.js";
import { Restaurant } from "../models/Restaurant.model.js";
import { Branch } from "../models/Branch.model.js";
import { Subscription } from "../models/Subscription.model.js";
import { SubscriptionPlan } from "../models/SubscriptionPlan.model.js";
import { resolveEffectiveFeatures } from "../services/featureEntitlements.service.js";

export async function bootstrap(req: PosAuthedRequest, res: Response, next: NextFunction) {
  try {
    const claims = req.posUser!;
    const [user, restaurant] = await Promise.all([
      User.findById(claims.sub).select("name loginId role status"),
      Restaurant.findById(claims.restaurantId),
    ]);
    if (!user || user.status !== "ACTIVE" || !restaurant || restaurant.status !== "ACTIVE") {
      return res.status(403).json({ success: false, message: "Account or restaurant is unavailable" });
    }
    const branch = await Branch.findOne({ _id: claims.branchId, restaurantId: restaurant._id, status: "ACTIVE" });
    const subscription = restaurant.subscriptionId
      ? await Subscription.findById(restaurant.subscriptionId)
      : await Subscription.findOne({ restaurantId: restaurant._id, status: "ACTIVE" }).sort({ createdAt: -1 });
    if (!branch || !subscription || subscription.status !== "ACTIVE") {
      return res.status(403).json({ success: false, message: "Branch or subscription is unavailable" });
    }
    const plan = await SubscriptionPlan.findById(subscription.planId);
    if (!plan || !plan.isActive) return res.status(403).json({ success: false, message: "Subscription plan is unavailable" });
    const effectiveFeatures = resolveEffectiveFeatures(subscription, restaurant.featureOverrides);
    return res.json({
      success: true,
      data: {
        user: { id: String(user._id), name: user.name, loginId: user.loginId, role: user.role },
        restaurant: { id: String(restaurant._id), name: restaurant.name },
        branch: { id: String(branch._id), name: branch.name, code: branch.code },
        subscription: { planCode: subscription.planCode, status: subscription.status, effectiveFeatures, maxBranches: plan.maxBranches ?? 1 },
      },
    });
  } catch (error) { return next(error); }
}
