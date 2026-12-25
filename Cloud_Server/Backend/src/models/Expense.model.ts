import mongoose, { Schema, type Document } from "mongoose";

export interface IExpense extends Document {
  restaurantId?: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  title: string;
  category?: string;
  amount: number;
  date: Date;
  notes?: string;
}

const ExpenseSchema = new Schema<IExpense>(
  {
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", index: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, default: "General" },
    amount: { type: Number, required: true, min: 0 },
    date: { type: Date, required: true, default: Date.now, index: true },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

export const Expense =
  mongoose.models.Expense || mongoose.model<IExpense>("Expense", ExpenseSchema);