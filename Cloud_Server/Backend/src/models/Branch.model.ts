import { Schema, model } from "mongoose";
const BranchSchema = new Schema({
  restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, uppercase: true, trim: true },
  address: { line1: String, city: String, state: String, postalCode: String, country: { type: String, default: "India" } },
  status: { type: String, enum: ["ACTIVE", "FROZEN", "CLOSED"], default: "ACTIVE" }
}, { timestamps: true });
BranchSchema.index({ restaurantId: 1, code: 1 }, { unique: true });
export const Branch = model("Branch", BranchSchema);
