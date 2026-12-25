import mongoose, { Schema, type Document } from "mongoose";

export type FoodType = "VEG" | "NON_VEG" | "EGG" | "VEGAN";

export interface IItemVariant {
  name: string;        // e.g., "Regular", "Medium", "Large"
  servingInfo?: string; // e.g., "6 inch", "Serves 2", "250 ml"
  price: number;       // Variant price (overrides base price if selected)
  isDefault: boolean;
}

export interface IModifierOption {
  name: string;        // e.g., "Extra Cheese", "Tomatoes", "Paprika", "Liquid Cheese"
  price: number;       // Additional price (0 for free)
  foodType?: FoodType;
  isDefault?: boolean;
}

export interface IModifierGroup {
  name: string;        // e.g., "Add-ons", "Toppings", "Dips"
  selectionType: "SINGLE" | "MULTI";
  required: boolean;
  minSelect: number;
  maxSelect: number;   // 0 = unlimited
  options: IModifierOption[];
}

export interface IItem extends Document {
  ownerId: mongoose.Types.ObjectId;
  restaurantId: mongoose.Types.ObjectId;
  categoryId: mongoose.Types.ObjectId;
  name: string;
  description?: string;
  price: number;       // Base price (used when no variants are defined)
  servingInfo?: string; // Optional default serving label (e.g., "Serves 1")
  variants: IItemVariant[];
  modifierGroups: IModifierGroup[];
  foodType: FoodType;
  sku?: string;
  taxPercent: number;
  imageUrl?: string;
  isActive: boolean;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const variantSchema = new Schema<IItemVariant>(
  {
    name: { type: String, required: true, trim: true },
    servingInfo: { type: String, trim: true, default: "" },
    price: { type: Number, required: true, min: 0 },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true }
);

const modifierOptionSchema = new Schema<IModifierOption>(
  {
    name: { type: String, required: true, trim: true },
    price: { type: Number, required: true, min: 0, default: 0 },
    foodType: {
      type: String,
      enum: ["VEG", "NON_VEG", "EGG", "VEGAN"],
      default: "VEG",
    },
    isDefault: { type: Boolean, default: false },
  },
  { _id: true }
);

const modifierGroupSchema = new Schema<IModifierGroup>(
  {
    name: { type: String, required: true, trim: true },
    selectionType: { type: String, enum: ["SINGLE", "MULTI"], default: "MULTI" },
    required: { type: Boolean, default: false },
    minSelect: { type: Number, default: 0, min: 0 },
    maxSelect: { type: Number, default: 0, min: 0 },
    options: { type: [modifierOptionSchema], default: [] },
  },
  { _id: true }
);

const itemSchema = new Schema<IItem>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, default: "" },
    price: { type: Number, required: true, min: 0 },
    servingInfo: { type: String, trim: true, default: "" },
    variants: { type: [variantSchema], default: [] },
    modifierGroups: { type: [modifierGroupSchema], default: [] },
    foodType: {
      type: String,
      enum: ["VEG", "NON_VEG", "EGG", "VEGAN"],
      default: "VEG",
    },
    sku: { type: String, trim: true, default: "" },
    taxPercent: { type: Number, default: 5, min: 0, max: 100 },
    imageUrl: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

itemSchema.index({ restaurantId: 1, categoryId: 1, name: 1 }, { unique: true });

export const Item =
  mongoose.models.Item || mongoose.model<IItem>("Item", itemSchema);