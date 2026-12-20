import { Schema, model } from "mongoose";
const RestaurantApplicationSchema = new Schema({
  ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  ownerName: { type: String, required: true, trim: true },
  ownerEmail: { type: String, required: true, lowercase: true, trim: true },
  ownerPhone: { type: String, required: true, trim: true },
  restaurantName: { type: String, required: true, trim: true },
  businessType: { type: String, enum: ["RESTAURANT", "CAFE", "QSR", "FOOD_TRUCK", "CLOUD_KITCHEN", "FOOD_COURT", "OTHER"], default: "RESTAURANT" },
  address: { line1: String, city: String, state: String, postalCode: String, country: { type: String, default: "India" } },
  requestedBranches: { type: Number, min: 1, default: 1 },
  status: { type: String, enum: ["PENDING", "APPROVED", "REJECTED", "WITHDRAWN"], default: "PENDING", index: true },
  adminNote: String,
  reviewedBy: { type: Schema.Types.ObjectId, ref: "Admin" },
  reviewedAt: Date,
  restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant" }
}, { timestamps: true });
RestaurantApplicationSchema.index({ ownerId: 1, status: 1 });
export const RestaurantApplication = model("RestaurantApplication", RestaurantApplicationSchema);
