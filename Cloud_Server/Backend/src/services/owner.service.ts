import { User } from "../models/User.model";
import { RestaurantApplication } from "../models/RestaurantApplication.model";
import { Restaurant } from "../models/Restaurant.model";
import { Branch } from "../models/Branch.model";
import { Subscription } from "../models/Subscription.model";
import { SubscriptionPlan } from "../models/SubscriptionPlan.model";

export async function syncClerkOwner(clerkUserId: string, profile: { email?: string; phone?: string; name?: string; imageUrl?: string }) {
  return User.findOneAndUpdate(
    { clerkUserId },
    { $set: { email: profile.email, phone: profile.phone, name: profile.name, imageUrl: profile.imageUrl } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
}
export async function createApplication(ownerId: string, input: any) {
  const pending = await RestaurantApplication.findOne({ ownerId, status: "PENDING" });
  if (pending) throw Object.assign(new Error("You already have a pending restaurant application"), { status: 409 });
  return RestaurantApplication.create({ ownerId, ...input, ownerName: input.ownerName, ownerEmail: input.ownerEmail, ownerPhone: input.ownerPhone });
}
export async function getOwnerOverview(ownerId: string) {
  const restaurants = await Restaurant.find({ ownerId }).lean();
  const ids = restaurants.map(r => r._id);
  const [branches, subscriptions, applications] = await Promise.all([
    Branch.find({ restaurantId: { $in: ids } }).lean(),
    Subscription.find({ restaurantId: { $in: ids } }).populate("planId").lean(),
    RestaurantApplication.find({ ownerId }).sort({ createdAt: -1 }).lean()
  ]);
  return { restaurants, branches, subscriptions, applications };
}
export async function addBranch(ownerId: string, restaurantId: string, input: { name: string; code: string; address?: any }) {
  const restaurant = await Restaurant.findOne({ _id: restaurantId, ownerId, status: "ACTIVE" });
  if (!restaurant) throw Object.assign(new Error("Restaurant not found or unavailable"), { status: 404 });
  const subscription = await Subscription.findOne({ restaurantId, status: { $in: ["ACTIVE", "TRIAL"] } }).sort({ createdAt: -1 });
  if (!subscription) throw Object.assign(new Error("An active subscription is required"), { status: 403 });
  const count = await Branch.countDocuments({ restaurantId, status: { $ne: "CLOSED" } });
  if (count >= subscription.branchLimitSnapshot) throw Object.assign(new Error("Your subscription branch limit has been reached"), { status: 403 });
  return Branch.create({ restaurantId, ...input });
}
