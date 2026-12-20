import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import argon2 from "argon2";
import { User } from "../models/User.model.js";
import { Restaurant } from "../models/Restaurant.model.js";
import { Branch } from "../models/Branch.model.js";
import { Subscription } from "../models/Subscription.model.js";
import { RefreshSession } from "../models/RefreshSession.model.js";
import { SubscriptionPlan } from "../models/SubscriptionPlan.model.js";
import { AuditLog } from "../models/AuditLog.model.js";
import { resolveEffectiveFeatures } from "./featureEntitlements.service.js";
import { pem, sha256 } from "../utils/crypto.js";

const issuer = process.env.JWT_ISSUER ?? "sarvaos-cloud";
const audience = process.env.JWT_AUDIENCE ?? "sarvaos-pos-edge";
const accessSecret = process.env.JWT_ACCESS_SECRET;
const refreshDays = Number(process.env.REFRESH_TOKEN_DAYS ?? 14);
const leaseDays = Number(process.env.OFFLINE_LEASE_DAYS ?? 7);
const graceHours = Number(process.env.OFFLINE_LEASE_GRACE_HOURS ?? 24);

if (!accessSecret || accessSecret.length < 32) {
  throw new Error("JWT_ACCESS_SECRET must contain at least 32 characters");
}

function signAccess(user: any, restaurant: any, branch: any, deviceId: string) {
  return jwt.sign(
    {
      role: user.role,
      restaurantId: String(restaurant._id),
      branchId: String(branch._id),
      deviceId,
      tokenUse: "access",
    },
    accessSecret!,
    {
      subject: String(user._id),
      issuer,
      audience,
      expiresIn: (process.env.ACCESS_TOKEN_TTL ?? "15m") as jwt.SignOptions["expiresIn"],
    }
  );
}

function issueRefreshToken() {
  return crypto.randomBytes(48).toString("base64url");
}

async function issueOfflineLease(context: {
  user: any;
  restaurant: any;
  branch: any;
  subscription: any;
  plan: any;
  effectiveFeatures: string[];
  deviceId: string;
  sessionExpiresAt: Date;
}) {
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + leaseDays * 86400000);
  const graceExpiresAt = new Date(leaseExpiresAt.getTime() + graceHours * 3600000);

  const claims = {
    sub: String(context.user._id),
    restaurantId: String(context.restaurant._id),
    branchId: String(context.branch._id),
    deviceId: context.deviceId,
    role: context.user.role,
    planCode: context.subscription.planCode,
    effectiveFeatures: context.effectiveFeatures,
    maxBranches: context.plan.maxBranches ?? 1,
    issuedAt: now.toISOString(),
    leaseExpiresAt: leaseExpiresAt.toISOString(),
    graceExpiresAt: graceExpiresAt.toISOString(),
    sessionExpiresAt: context.sessionExpiresAt.toISOString(),
  };

  const privateKey = crypto.createPrivateKey(pem(process.env.OFFLINE_LEASE_PRIVATE_KEY));
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = crypto.sign(null, Buffer.from(payload), privateKey).toString("base64url");

  return { payload, signature, algorithm: "Ed25519" as const };
}

async function resolveRestaurantAndBranch(user: any) {
  const restaurant =
    user.role === "OWNER"
      ? await Restaurant.findOne({ ownerId: user._id })
      : await Restaurant.findById(user.restaurantId);

  if (!restaurant || restaurant.status !== "ACTIVE") {
    throw Object.assign(new Error("Restaurant is not active"), { status: 403 });
  }

  // If a branch staff member logs in, verify the restaurant owner is also active
  if (user.role !== "OWNER" && restaurant.ownerId) {
    const owner = await User.findById(restaurant.ownerId).select("status").lean();
    if (owner && owner.status !== "ACTIVE") {
      throw Object.assign(new Error("Owner account is frozen"), { status: 403 });
    }
  }

  const branch =
    user.role !== "OWNER" && user.branchId
      ? await Branch.findOne({
          _id: user.branchId,
          restaurantId: restaurant._id,
          status: "ACTIVE",
        })
      : await Branch.findOne({
          restaurantId: restaurant._id,
          status: "ACTIVE",
        }).sort({ createdAt: 1 });

  if (!branch) {
    throw Object.assign(new Error("No active branch is assigned"), { status: 403 });
  }

  return { restaurant, branch };
}

async function loadPosContext(loginId: string, password: string, deviceId: string) {
  const normalizedLoginId = loginId.trim().toUpperCase();
  const user = await User.findOne({ loginId: normalizedLoginId }).select("+passwordHash");

  if (!user || user.status !== "ACTIVE") {
    throw Object.assign(new Error("Invalid login or account unavailable"), { status: 401 });
  }
  if (!user.passwordHash || !(await argon2.verify(user.passwordHash, password))) {
    throw Object.assign(new Error("Invalid login or account unavailable"), { status: 401 });
  }

  const { restaurant, branch } = await resolveRestaurantAndBranch(user);

  const subscription = restaurant.subscriptionId
    ? await Subscription.findById(restaurant.subscriptionId)
    : await Subscription.findOne({ restaurantId: restaurant._id, status: "ACTIVE" }).sort({
        createdAt: -1,
      });

  if (!subscription || subscription.status !== "ACTIVE") {
    throw Object.assign(new Error("An active subscription is required"), { status: 403 });
  }

  const plan = await SubscriptionPlan.findById(subscription.planId);
  if (!plan || !plan.isActive) {
    throw Object.assign(new Error("Subscription plan is unavailable"), { status: 403 });
  }

  const effectiveFeatures = resolveEffectiveFeatures(subscription, restaurant.featureOverrides);
  return { user, restaurant, branch, subscription, plan, effectiveFeatures, deviceId };
}

export async function loginPos(
  input: { loginId: string; password: string; deviceId: string },
  ip?: string
) {
  const context = await loadPosContext(input.loginId, input.password, input.deviceId);
  const refreshToken = issueRefreshToken();
  const expiresAt = new Date(Date.now() + refreshDays * 86400000);
  const subjectType = context.user.role === "OWNER" ? "OWNER" : "POS_STAFF";

  await RefreshSession.create({
    subjectId: String(context.user._id),
    subjectType,
    tokenHash: sha256(refreshToken),
    expiresAt,
  });

  const offlineLease = await issueOfflineLease({
    ...context,
    sessionExpiresAt: expiresAt,
  });

  await AuditLog.create({
    actorType: subjectType,
    actorId: String(context.user._id),
    action: "POS_LOGIN",
    resourceType: "Restaurant",
    resourceId: String(context.restaurant._id),
    metadata: { deviceId: input.deviceId },
    ipAddress: ip,
  });

  return {
    accessToken: signAccess(context.user, context.restaurant, context.branch, input.deviceId),
    refreshToken,
    refreshExpiresAt: expiresAt.toISOString(),
    offlineLease,
    user: {
      id: String(context.user._id),
      name: context.user.name,
      loginId: context.user.loginId,
      role: context.user.role,
      mustChangePassword: Boolean(context.user.mustChangePassword),
    },
    restaurant: { id: String(context.restaurant._id), name: context.restaurant.name },
    branch: {
      id: String(context.branch._id),
      name: context.branch.name,
      code: context.branch.code,
    },
    subscription: {
      planCode: context.subscription.planCode,
      status: context.subscription.status,
      effectiveFeatures: context.effectiveFeatures,
      maxBranches: context.plan.maxBranches ?? 1,
      leaseDays,
      graceHours,
    },
  };
}

export async function rotateRefreshToken(refreshToken: string, deviceId: string, ip?: string) {
  const tokenHash = sha256(refreshToken);
  const session = await RefreshSession.findOne({
    tokenHash,
    revokedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  }).select("+tokenHash");

  if (!session) {
    throw Object.assign(new Error("Refresh session expired or revoked. Please log in online."), {
      status: 401,
    });
  }

  const user = await User.findById(session.subjectId);
  if (!user || user.status !== "ACTIVE") {
    session.revokedAt = new Date();
    await session.save();
    throw Object.assign(new Error("Account unavailable"), { status: 403 });
  }

  const { restaurant, branch } = await resolveRestaurantAndBranch(user);

  const subscription = restaurant.subscriptionId
    ? await Subscription.findById(restaurant.subscriptionId)
    : await Subscription.findOne({ restaurantId: restaurant._id, status: "ACTIVE" }).sort({
        createdAt: -1,
      });

  if (!subscription || subscription.status !== "ACTIVE") {
    throw Object.assign(new Error("Subscription unavailable"), { status: 403 });
  }

  const plan = await SubscriptionPlan.findById(subscription.planId);
  if (!plan || !plan.isActive) {
    throw Object.assign(new Error("Subscription plan unavailable"), { status: 403 });
  }

  session.revokedAt = new Date();
  await session.save();

  const nextRefresh = issueRefreshToken();
  // Keep the original absolute expiry. Rotation must not extend the hard 14-day session.
  const expiresAt = session.expiresAt;
  const subjectType = user.role === "OWNER" ? "OWNER" : "POS_STAFF";

  await RefreshSession.create({
    subjectId: String(user._id),
    subjectType,
    tokenHash: sha256(nextRefresh),
    expiresAt,
  });

  const effectiveFeatures = resolveEffectiveFeatures(subscription, restaurant.featureOverrides);
  const offlineLease = await issueOfflineLease({
    user,
    restaurant,
    branch,
    subscription,
    plan,
    effectiveFeatures,
    deviceId,
    sessionExpiresAt: expiresAt,
  });

  await AuditLog.create({
    actorType: subjectType,
    actorId: String(user._id),
    action: "POS_REFRESH_ROTATED",
    resourceType: "RefreshSession",
    resourceId: String(session._id),
    metadata: { deviceId },
    ipAddress: ip,
  });

  return {
    accessToken: signAccess(user, restaurant, branch, deviceId),
    refreshToken: nextRefresh,
    refreshExpiresAt: expiresAt.toISOString(),
    offlineLease,
    user: {
      id: String(user._id),
      name: user.name,
      loginId: user.loginId,
      role: user.role,
      mustChangePassword: Boolean(user.mustChangePassword),
    },
    restaurant: { id: String(restaurant._id), name: restaurant.name },
    branch: { id: String(branch._id), name: branch.name, code: branch.code },
    subscription: {
      planCode: subscription.planCode,
      status: subscription.status,
      effectiveFeatures,
      maxBranches: plan.maxBranches ?? 1,
      leaseDays,
      graceHours,
    },
  };
}

export async function revokeRefreshToken(refreshToken: string) {
  await RefreshSession.updateOne(
    { tokenHash: sha256(refreshToken), revokedAt: { $exists: false } },
    { $set: { revokedAt: new Date() } }
  );
}

export function verifyAccessToken(token: string) {
  const decoded = jwt.verify(token, accessSecret!, { issuer, audience }) as any;
  if (decoded.tokenUse !== "access") throw new Error("Invalid token use");
  return decoded;
}