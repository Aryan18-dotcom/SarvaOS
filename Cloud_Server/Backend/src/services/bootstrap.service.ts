import argon2 from "argon2";
import { Admin } from "../models/Admin.model";
import { Feature } from "../models/Feature.model";
import { SubscriptionPlan } from "../models/SubscriptionPlan.model";
import { env } from "../config/env";
import { logger } from "../config/logger";

export async function bootstrapAdmin() {
  const exists = await Admin.exists({});
  if (!exists) {
    if (env.NODE_ENV === "production" && !env.ALLOW_PRODUCTION_BOOTSTRAP) {
      logger.warn(
        "No admin exists. Production bootstrap is disabled; create the first admin using the secure deployment procedure."
      );
    } else {
      const passwordHash = await argon2.hash(env.ADMIN_BOOTSTRAP_PASSWORD, {
        type: argon2.argon2id,
      });
      await Admin.create({
        loginId: env.ADMIN_BOOTSTRAP_ID,
        email: env.ADMIN_BOOTSTRAP_EMAIL,
        passwordHash,
        mustChangePassword: true,
      });
      logger.warn(
        "Initial administrator created. Change the bootstrap password immediately."
      );
    }
  }

  // 1. Seed default Features catalog
  const defaultFeatures = [
    {
      key: "pos",
      name: "Point of Sale (POS)",
      description: "Order taking, billing, KOT printing, and table management",
      defaultAddonPrice: 0,
      isActive: true,
    },
    {
      key: "kds",
      name: "Kitchen Display System (KDS)",
      description: "Real-time kitchen order tickets and station tracking",
      defaultAddonPrice: 0,
      isActive: true,
    },
    {
      key: "inventory",
      name: "Inventory Management",
      description: "Stock tracking, recipes, consumption, and low-stock alerts",
      defaultAddonPrice: 299,
      isActive: true,
    },
    {
      key: "advancedReports",
      name: "Advanced Reports",
      description: "Deep sales analytics, tax summaries, and staff performance",
      defaultAddonPrice: 499,
      isActive: true,
    },
    {
      key: "multiBranch",
      name: "Multi-Branch Management",
      description: "Create and oversee multiple restaurant outlets from one account",
      defaultAddonPrice: 599,
      isActive: true,
    },
    {
      key: "purchaseManagement",
      name: "Purchase Management",
      description: "Supplier directory, purchase orders, and GRN tracking",
      defaultAddonPrice: 699,
      isActive: true,
    },
  ];

  for (const feature of defaultFeatures) {
    await Feature.updateOne(
      { key: feature.key },
      { $set: feature },
      { upsert: true }
    );
  }

  // 2. Seed default Subscription Plans
  const defaults = [
    {
      name: "Starter",
      code: "STARTER",
      description: "Essential single-outlet operations",
      basePrice: 999,
      pricePaise: 99900,
      billingCycle: "MONTHLY",
      limits: { branches: 1, users: 5 },
      maxBranches: 1,
      maxUsers: 5,
      features: {
        pos: true,
        kds: true,
        inventory: false,
        advancedReports: false,
        multiBranch: false,
        purchaseManagement: false,
      },
      addonPricing: [
        { featureKey: "inventory", price: 299 },
        { featureKey: "advancedReports", price: 499 },
        { featureKey: "multiBranch", price: 599 },
        { featureKey: "purchaseManagement", price: 699 },
      ],
      isActive: true,
    },
    {
      name: "Growth",
      code: "GROWTH",
      description: "Growing restaurant operations",
      basePrice: 1999,
      pricePaise: 199900,
      billingCycle: "MONTHLY",
      limits: { branches: 3, users: 20 },
      maxBranches: 3,
      maxUsers: 20,
      features: {
        pos: true,
        kds: true,
        inventory: true,
        advancedReports: true,
        multiBranch: true,
        purchaseManagement: false,
      },
      addonPricing: [
        { featureKey: "purchaseManagement", price: 699 },
      ],
      isActive: true,
    },
    {
      name: "Scale",
      code: "SCALE",
      description: "Larger multi-branch operations",
      basePrice: 3999,
      pricePaise: 399900,
      billingCycle: "MONTHLY",
      limits: { branches: 10, users: 100 },
      maxBranches: 10,
      maxUsers: 100,
      features: {
        pos: true,
        kds: true,
        inventory: true,
        advancedReports: true,
        multiBranch: true,
        purchaseManagement: true,
      },
      addonPricing: [],
      isActive: true,
    },
  ];

  for (const plan of defaults) {
    await SubscriptionPlan.updateOne(
      { code: plan.code },
      { $set: plan },
      { upsert: true }
    );
  }

  logger.info("Default features and subscription plans verified.");
}