import { Schema, model, Document, Types } from "mongoose";

export interface IAddonFeatureItem {
  featureKey: string;
  price: number; // locked-in price at time of approval/assignment
}

export interface ISubscription extends Document {
  restaurantId: Types.ObjectId;
  planId: Types.ObjectId;
  planCode: string;
  status: "ACTIVE" | "TRIAL" | "PAUSED" | "CANCELLED" | "EXPIRED" | "STOPPED" | "PAST_DUE";
  basePrice: number;
  baseFeatures: string[];
  addonFeatures: IAddonFeatureItem[];
  effectiveFeatures: string[]; // union of baseFeatures + addonFeatures keys
  addonTotal: number;
  totalPrice: number; // basePrice + addonTotal
  pricePaiseSnapshot?: number;
  branchLimitSnapshot: number;
  featureOverrides: Map<string, boolean>;
  startDate: Date;
  endDate?: Date;
  stoppedAt?: Date;
}

const AddonFeatureItemSchema = new Schema<IAddonFeatureItem>(
  {
    featureKey: { type: String, required: true, trim: true },
    price: { type: Number, required: true, min: 0, default: 0 },
  },
  { _id: false }
);

const SubscriptionSchema = new Schema<ISubscription>(
  {
    restaurantId: {
      type: Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
      index: true,
    },
    planId: {
      type: Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true,
    },
    planCode: { type: String, required: true, uppercase: true, trim: true },
    status: {
      type: String,
      enum: ["ACTIVE", "TRIAL", "PAUSED", "CANCELLED", "EXPIRED", "STOPPED", "PAST_DUE"],
      default: "ACTIVE",
    },
    basePrice: { type: Number, required: true, min: 0 },
    baseFeatures: { type: [String], default: [] },
    addonFeatures: { type: [AddonFeatureItemSchema], default: [] },
    effectiveFeatures: { type: [String], default: [] },
    addonTotal: { type: Number, required: true, min: 0, default: 0 },
    totalPrice: { type: Number, required: true, min: 0 },
    pricePaiseSnapshot: { type: Number, min: 0 },
    branchLimitSnapshot: { type: Number, required: true, default: 1 },
    featureOverrides: { type: Map, of: Boolean, default: {} },
    startDate: { type: Date, default: Date.now },
    endDate: { type: Date },
    stoppedAt: { type: Date },
  },
  { timestamps: true }
);

export const Subscription = model<ISubscription>("Subscription", SubscriptionSchema);