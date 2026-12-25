import mongoose, { Schema, type Document } from "mongoose";

export interface IMenu extends Document {
  ownerId: mongoose.Types.ObjectId;
  restaurantId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  categoryId: mongoose.Types.ObjectId;
  itemId: mongoose.Types.ObjectId;
  isAvailable: boolean; // Branch Manager can ONLY toggle this field
  createdBy: mongoose.Types.ObjectId;
  updatedBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const menuSchema = new Schema<IMenu>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true, index: true },
    itemId: { type: Schema.Types.ObjectId, ref: "Item", required: true, index: true },
    isAvailable: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

// One menu copy row per branch + item
menuSchema.index({ branchId: 1, itemId: 1 }, { unique: true });

export const Menu =
  mongoose.models.Menu || mongoose.model<IMenu>("Menu", menuSchema);