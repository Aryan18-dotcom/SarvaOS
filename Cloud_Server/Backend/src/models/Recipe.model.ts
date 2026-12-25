import mongoose, { Schema, type Document } from "mongoose";

export interface IRecipeIngredient {
  inventoryItemId: mongoose.Types.ObjectId;
  name: string;
  quantity: number;
  unit: string;
}

export interface IRecipePrepItem {
  prepItemId: mongoose.Types.ObjectId;
  name: string;
  quantity: number;
  unit: string;
}

export interface IRecipe extends Document {
  ownerId: mongoose.Types.ObjectId;
  restaurantId: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  menuItemId: mongoose.Types.ObjectId;
  menuItemName: string;
  variantName: string;
  ingredients: IRecipeIngredient[];
  prepItems: IRecipePrepItem[];
  estimatedCost: number;
}

const RecipeIngredientSchema = new Schema<IRecipeIngredient>(
  {
    inventoryItemId: {
      type: Schema.Types.ObjectId,
      ref: "InventoryItem",
      required: true,
    },
    name: { type: String, trim: true, default: "" },
    quantity: { type: Number, required: true, min: 0.0001 },
    unit: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const RecipePrepItemSchema = new Schema<IRecipePrepItem>(
  {
    prepItemId: {
      type: Schema.Types.ObjectId,
      ref: "PrepItem",
      required: true,
    },
    name: { type: String, trim: true, default: "" },
    quantity: { type: Number, required: true, min: 0.0001 },
    unit: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const RecipeSchema = new Schema<IRecipe>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: "Owner",
      required: true,
      index: true,
    },
    restaurantId: {
      type: Schema.Types.ObjectId,
      ref: "Restaurant",
      required: true,
      index: true,
    },
    branchId: {
      type: Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
      index: true,
    },
    menuItemId: {
      type: Schema.Types.ObjectId,
      ref: "Item",
      required: true,
      index: true,
    },
    menuItemName: { type: String, trim: true, default: "" },
    variantName: { type: String, trim: true, default: "" },
    ingredients: {
      type: [RecipeIngredientSchema],
      default: [],
    },
    prepItems: {
      type: [RecipePrepItemSchema],
      default: [],
    },
    estimatedCost: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

// Ensure at least one raw ingredient OR in-house prep item is present
RecipeSchema.pre("validate", function (next) {
  const hasIngredients = Array.isArray(this.ingredients) && this.ingredients.length > 0;
  const hasPrepItems = Array.isArray(this.prepItems) && this.prepItems.length > 0;
  if (!hasIngredients && !hasPrepItems) {
    this.invalidate(
      "ingredients",
      "At least one ingredient or in-house prep item is required."
    );
  }
  next();
});

RecipeSchema.index(
  { branchId: 1, menuItemId: 1, variantName: 1 },
  { unique: true }
);

export const Recipe =
  mongoose.models.Recipe || mongoose.model<IRecipe>("Recipe", RecipeSchema);