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
    address: {
      line1: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      state: { type: String, trim: true, default: "" },
      postalCode: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "India" },
    },
    // GeoJSON Point: coordinates = [longitude, latitude]
    location: {
      type: {
        type: String,
        enum: ["Point"],
      },
      coordinates: {
        type: [Number],
        validate: {
          validator: (v: number[]) => !v || v.length === 2,
          message: "location.coordinates must be [lng, lat]",
        },
      },
    },
    qrGeofenceEnabled: { type: Boolean, default: true },
    qrRadiusMeters: { type: Number, default: 500, min: 50, max: 1000 },
    entitlementsVersion: { type: Number, required: true, default: 1 },
  },
  { timestamps: true }
);

RestaurantSchema.index({ location: "2dsphere" }, { sparse: true });

export const Restaurant = model("Restaurant", RestaurantSchema);