import mongoose, { Schema, type Document } from "mongoose";

export interface IInventoryItem extends Document {
  localId: string;
  branchId: mongoose.Types.ObjectId;
  name: string;
  quantity: number;
  unit: string;
  unitFamily: "WEIGHT" | "VOLUME" | "COUNT";
  lowStockThreshold: number;
  costPerUnit: number;
}

const InventorySchema = new Schema<IInventoryItem>(
  {
    localId: { type: String, required: true, unique: true, index: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    name: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, default: 0 },
    unit: { type: String, default: "pcs", trim: true },
    unitFamily: {
      type: String,
      enum: ["WEIGHT", "VOLUME", "COUNT"],
      default: "COUNT",
    },
    lowStockThreshold: { type: Number, default: 5, min: 0 },
    costPerUnit: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

export const InventoryItem =
  mongoose.models.InventoryItem ||
  mongoose.model<IInventoryItem>("InventoryItem", InventorySchema);