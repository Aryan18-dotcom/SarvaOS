import { Schema, model, Document } from "mongoose";

export interface IAddonPricing {
  featureKey: string;
  price: number; // monthly add-on price in INR (or your base currency)
}

export interface ISubscriptionPlan extends Document {
  code: string; // e.g., "STARTER", "GROWTH", "SCALE"
  name: string;
  description?: string;
  basePrice: number;
  pricePaise?: number;
  billingCycle: "MONTHLY" | "YEARLY";
  features: Map<string, boolean>; // Base features included in this plan
  addonPricing: IAddonPricing[]; // Optional override price per add-on feature
  maxBranches: number;
  maxUsers?: number;
  limits?: { branches: number; users: number };
  isActive: boolean;
  active?: boolean;
}

const AddonPricingSchema = new Schema<IAddonPricing>(
  {
    featureKey: { type: String, required: true, trim: true },
    price: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

const SubscriptionPlanSchema = new Schema<ISubscriptionPlan>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    basePrice: { type: Number, required: true, min: 0 },
    pricePaise: { type: Number, min: 0 },
    billingCycle: {
      type: String,
      enum: ["MONTHLY", "YEARLY"],
      default: "MONTHLY",
    },
    features: {
      type: Map,
      of: Boolean,
      default: {},
    },
    addonPricing: { type: [AddonPricingSchema], default: [] },
    maxBranches: { type: Number, default: 1 },
    maxUsers: { type: Number, default: 5 },
    limits: {
      branches: { type: Number, default: 1 },
      users: { type: Number, default: 5 },
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const SubscriptionPlan = model<ISubscriptionPlan>(
  "SubscriptionPlan",
  SubscriptionPlanSchema
);