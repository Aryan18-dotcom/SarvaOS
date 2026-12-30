import { Schema, model } from "mongoose";

const BranchSchema = new Schema(
  {
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    address: {
      line1: String,
      city: String,
      state: String,
      postalCode: String,
      country: { type: String, default: "India" },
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
    status: { type: String, enum: ["ACTIVE", "FROZEN", "CLOSED"], default: "ACTIVE" },
  },
  { timestamps: true }
);

BranchSchema.index({ restaurantId: 1, code: 1 }, { unique: true });
BranchSchema.index({ location: "2dsphere" }, { sparse: true });

export const Branch = model("Branch", BranchSchema);