import { Schema, model, Document } from "mongoose";

export interface IAddonPricing {
  featureKey: string;
  price: number; // monthly add-on price in INR (or your base currency)
}

export interface ISubscriptionPlan extends Document {
  code: string; // e.g., "STARTER", "GROWTH", "SCALE"
  name: string;
  basePrice: number;
  billingCycle: "MONTHLY" | "YEARLY";
  features: Map<string, boolean>; // Base features included in this plan
  addonPricing: IAddonPricing[]; // Optional override price per add-on feature
  maxBranches: number;
  isActive: boolean;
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
    basePrice: { type: Number, required: true, min: 0 },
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
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const SubscriptionPlan = model<ISubscriptionPlan>(
  "SubscriptionPlan",
  SubscriptionPlanSchema
);