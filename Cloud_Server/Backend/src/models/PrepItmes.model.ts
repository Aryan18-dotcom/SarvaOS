import mongoose, { Schema, type Document } from "mongoose";

export interface IPrepIngredient {
  inventoryItemId: mongoose.Types.ObjectId;
  name: string;
  quantity: number;
  unit: string;
}

export interface IPrepItem extends Document {
  ownerId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  name: string;
  yieldQty: number;
  yieldUnit: string; // e.g., gm, ml, pcs
  ingredients: IPrepIngredient[];
  estimatedBatchCost: number;
  quantity?: number;
  lowStockThreshold?: number;
}

const PrepIngredientSchema = new Schema<IPrepIngredient>(
  {
    inventoryItemId: { type: Schema.Types.ObjectId, ref: "InventoryItem", required: true },
    name: { type: String, trim: true, default: "" },
    quantity: { type: Number, required: true, min: 0.0001 },
    unit: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const PrepItemSchema = new Schema<IPrepItem>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "Owner", required: true, index: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    name: { type: String, required: true, trim: true },
    yieldQty: { type: Number, required: true, min: 0.0001 },
    yieldUnit: { type: String, required: true, trim: true, default: "ml" },
    ingredients: { type: [PrepIngredientSchema], default: [] },
    estimatedBatchCost: { type: Number, default: 0, min: 0 },
    quantity: { type: Number, default: 0, min: 0 },
    lowStockThreshold: { type: Number, default: 100, min: 0 },
  },
  { timestamps: true }
);

PrepItemSchema.index({ branchId: 1, name: 1 }, { unique: true });

export const PrepItem =
  mongoose.models.PrepItem || mongoose.model<IPrepItem>("PrepItem", PrepItemSchema);