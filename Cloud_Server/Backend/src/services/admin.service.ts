import { RestaurantApplication } from "../models/RestaurantApplication.model";
import { Restaurant } from "../models/Restaurant.model";
import { Branch } from "../models/Branch.model";
import { SubscriptionPlan } from "../models/SubscriptionPlan.model";
import { Subscription } from "../models/Subscription.model";
import { User } from "../models/User.model";
import { Admin } from "../models/Admin.model";
import { audit } from "./audit.service";

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export async function adminOverview() {
  const [restaurants, branches, owners, pending, activeSubs, plans, frozen] = await Promise.all([
    Restaurant.countDocuments(), Branch.countDocuments(), User.countDocuments(), RestaurantApplication.countDocuments({ status: "PENDING" }),
    Subscription.countDocuments({ status: "ACTIVE" }), SubscriptionPlan.countDocuments({ active: true }),
    Restaurant.countDocuments({ status: "FROZEN" })
  ]);
  return { restaurants, branches, owners, pendingApplications: pending, activeSubscriptions: activeSubs, activePlans: plans, frozenRestaurants: frozen };
}
export async function listApplications(status?: string) {
  return RestaurantApplication.find(status ? { status } : {}).populate("ownerId", "name email phone").sort({ createdAt: -1 }).lean();
}
export async function reviewApplication(applicationId: string, adminId: string, decision: "APPROVE" | "REJECT", planCode?: string, note?: string) {
  const application = await RestaurantApplication.findById(applicationId);
  if (!application || application.status !== "PENDING") throw Object.assign(new Error("Pending application not found"), { status: 404 });
  if (decision === "REJECT") {
    application.status = "REJECTED"; application.adminNote = note; application.reviewedBy = adminId as any; application.reviewedAt = new Date();
    await application.save();
    await audit({ actorType: "ADMIN", actorId: adminId, action: "APPLICATION_REJECTED", resourceType: "RestaurantApplication", resourceId: applicationId, metadata: { note } });
    return { application };
  }
  if (!planCode) throw Object.assign(new Error("Select a subscription plan before approval"), { status: 400 });
  const plan = await SubscriptionPlan.findOne({ code: planCode.toUpperCase(), active: true });
  if (!plan) throw Object.assign(new Error("Selected subscription plan is unavailable"), { status: 400 });
  const base = slugify(application.restaurantName) || "restaurant";
  const slug = `${base}-${String(application._id).slice(-6)}`;
  const restaurant = await Restaurant.create({ name: application.restaurantName, slug, ownerId: application.ownerId, applicationId: application._id });
  const branch = await Branch.create({
    restaurantId: restaurant._id, name: "Main Branch", code: "MAIN",
    address: application.address
  });
  if (!plan.limits) throw Object.assign(new Error("Selected subscription plan has invalid limits"), { status: 400 });
  const subscription = await Subscription.create({
    restaurantId: restaurant._id, planId: plan._id, status: "ACTIVE",
    pricePaiseSnapshot: plan.pricePaise, branchLimitSnapshot: plan.limits.branches, 
    featureOverrides: {}
  });
  restaurant.subscriptionId = subscription._id as any;
  await restaurant.save();
  application.status = "APPROVED"; application.adminNote = note; application.reviewedBy = adminId as any;
  application.reviewedAt = new Date(); application.restaurantId = restaurant._id as any;
  await application.save();
  await audit({ actorType: "ADMIN", actorId: adminId, action: "APPLICATION_APPROVED", resourceType: "Restaurant", resourceId: String(restaurant._id), metadata: { applicationId, planCode, branchId: String(branch._id) } });
  return { application, restaurant, branch, subscription };
}
export async function updateRestaurantStatus(restaurantId: string, status: "ACTIVE" | "FROZEN" | "CLOSED", adminId: string) {
  const restaurant = await Restaurant.findByIdAndUpdate(restaurantId, { status }, { new: true });
  if (!restaurant) throw Object.assign(new Error("Restaurant not found"), { status: 404 });
  await audit({ actorType: "ADMIN", actorId: adminId, action: `RESTAURANT_${status}`, resourceType: "Restaurant", resourceId: restaurantId });
  return restaurant;
}
export async function assignPlan(restaurantId: string, planCode: string, adminId: string, featureOverrides?: Record<string, boolean>) {
  const [restaurant, plan] = await Promise.all([
    Restaurant.findById(restaurantId),
    SubscriptionPlan.findOne({ code: planCode.toUpperCase(), active: true })
  ]);
  if (!restaurant || !plan) throw Object.assign(new Error("Restaurant or plan not found"), { status: 404 });
  if (!plan.limits) throw Object.assign(new Error("Selected subscription plan has invalid limits"), { status: 400 });
  const subscription = await Subscription.create({
    restaurantId, planId: plan._id, status: "ACTIVE", pricePaiseSnapshot: plan.pricePaise,
    branchLimitSnapshot: plan.limits.branches,
    featureOverrides: featureOverrides || {}
  });
  restaurant.subscriptionId = subscription._id as any;
  restaurant.featureOverrides = featureOverrides as any || {};
  await restaurant.save();
  await audit({ actorType: "ADMIN", actorId: adminId, action: "SUBSCRIPTION_ASSIGNED", resourceType: "Restaurant", resourceId: restaurantId, metadata: { planCode, featureOverrides } });
  return subscription;
}
export async function setSubscriptionStatus(subscriptionId: string, status: "ACTIVE" | "STOPPED" | "PAST_DUE", adminId: string) {
  const subscription = await Subscription.findByIdAndUpdate(subscriptionId, { status, ...(status === "STOPPED" ? { stoppedAt: new Date() } : {}) }, { new: true });
  if (!subscription) throw Object.assign(new Error("Subscription not found"), { status: 404 });
  await audit({ actorType: "ADMIN", actorId: adminId, action: `SUBSCRIPTION_${status}`, resourceType: "Subscription", resourceId: subscriptionId });
  return subscription;
}
export async function setOwnerStatus(ownerId: string, status: "ACTIVE" | "FROZEN", adminId: string) {
  const user = await User.findByIdAndUpdate(ownerId, { status }, { new: true });
  if (!user) throw Object.assign(new Error("Owner not found"), { status: 404 });
  await audit({ actorType: "ADMIN", actorId: adminId, action: `OWNER_${status}`, resourceType: "User", resourceId: ownerId });
  return user;
}
export async function listRestaurants() {
  return Restaurant.find().populate("ownerId", "name email phone").populate({ path: "subscriptionId", populate: { path: "planId" } }).sort({ createdAt: -1 }).lean();
}
