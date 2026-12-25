import mongoose, { Schema, type Document } from "mongoose";

export interface ICustomer extends Document {
  restaurantId?: mongoose.Types.ObjectId;
  branchId?: mongoose.Types.ObjectId;
  phone: string;
  name: string;
  whatsappOptIn: boolean;
  visitCount: number;
  totalSpent: number;
  averageOrderCost: number;
  suggestedDiscountPercent: number;
  lastVisitAt?: Date;
}

const CustomerSchema = new Schema<ICustomer>(
  {
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", index: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", index: true },
    phone: { type: String, required: true, index: true },
    name: { type: String, default: "Customer" },
    whatsappOptIn: { type: Boolean, default: false },
    visitCount: { type: Number, default: 0 },
    totalSpent: { type: Number, default: 0 },
    averageOrderCost: { type: Number, default: 0 },
    suggestedDiscountPercent: { type: Number, default: 0 },
    lastVisitAt: { type: Date },
  },
  { timestamps: true }
);

CustomerSchema.index({ branchId: 1, phone: 1 }, { unique: true });

export const Customer =
  mongoose.models.Customer ||
  mongoose.model<ICustomer>("Customer", CustomerSchema);