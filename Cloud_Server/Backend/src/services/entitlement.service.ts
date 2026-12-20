import { Restaurant } from "../models/Restaurant.model";
import { Subscription } from "../models/Subscription.model";
import { SubscriptionPlan } from "../models/SubscriptionPlan.model";

/** Backend-authoritative feature resolution. Frontend visibility is not access control. */
export async function getRestaurantEntitlements(restaurantId: string) {
  const restaurant = await Restaurant.findById(restaurantId).lean();
  if (!restaurant || restaurant.status !== "ACTIVE") throw Object.assign(new Error("Restaurant is unavailable"), { status: 403 });
  const subscription = await Subscription.findOne({ _id: restaurant.subscriptionId, status: { $in: ["ACTIVE", "TRIAL"] } }).lean();
  if (!subscription) throw Object.assign(new Error("An active subscription is required"), { status: 403 });
  const plan = await SubscriptionPlan.findById(subscription.planId).lean();
  if (!plan) throw Object.assign(new Error("Subscription plan is unavailable"), { status: 403 });
  const features: Record<string, boolean> = {};
  const planFeatures = plan.features as unknown;
  if (planFeatures instanceof Map) {
    for (const [key, value] of planFeatures.entries()) features[String(key)] = Boolean(value);
  } else if (planFeatures && typeof planFeatures === "object") {
    for (const [key, value] of Object.entries(planFeatures as Record<string, boolean>)) features[key] = value;
  }
  for (const [key, value] of Object.entries(subscription.featureOverrides || {})) features[key] = value as boolean;
  for (const [key, value] of Object.entries(restaurant.featureOverrides || {})) features[key] = value as boolean;
  return { features, limits: { branches: subscription.branchLimitSnapshot }, plan: plan.code };
}
