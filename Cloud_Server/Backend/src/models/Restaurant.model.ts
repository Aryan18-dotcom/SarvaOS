import { Schema, model } from "mongoose";

const RestaurantSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    applicationId: { type: Schema.Types.ObjectId, ref: "RestaurantApplication", required: true, unique: true },
    status: { type: String, enum: ["ACTIVE", "FROZEN", "CLOSED"], default: "ACTIVE", index: true },
    subscriptionId: { type: Schema.Types.ObjectId, ref: "Subscription" },
    featureOverrides: { type: Map, of: Boolean, default: {} },
    upiId: { type: String, trim: true, default: "" },
    upiPayerName: { type: String, trim: true, default: "" },
    entitlementsVersion: { type: Number, required: true, default: 1 }
  },
  { timestamps: true }
);

export const Restaurant = model("Restaurant", RestaurantSchema);