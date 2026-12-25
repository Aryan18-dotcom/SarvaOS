import mongoose, { Schema, type Document } from "mongoose";

export interface IOrderItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  taxAmount?: number;
  specialNote?: string;
}

export interface IOrder extends Document {
  localId: string; // Dexie order.id (ord-...) for idempotent sync
  restaurantId?: mongoose.Types.ObjectId;
  branchId: mongoose.Types.ObjectId;
  tokenNumber: number;
  customerName: string;
  customerPhone: string;
  whatsappOptIn: boolean;
  items: IOrderItem[];
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  taxAmount: number;
  grandTotal: number;
  paymentMode: "CASH" | "UPI" | "CARD";
  notes?: string;
  status: "SETTLED" | "CANCELLED" | "DISCARDED";
  isHidden?: boolean;
  deletedAt?: Date;
  deletedReason?: string;
  replacesOrderId?: string;
  replacedByOrderId?: string;
  discardedAt?: Date;
  deviceId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const OrderItemSchema = new Schema<IOrderItem>(
  {
    productId: { type: String, required: true },
    name: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, default: 0 },
    total: { type: Number, required: true, default: 0 },
    taxAmount: { type: Number, default: 0 },
    specialNote: { type: String, default: "" },
  },
  { _id: false }
);

const OrderSchema = new Schema<IOrder>(
  {
    localId: { type: String, required: true, unique: true, index: true },
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", index: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    tokenNumber: { type: Number, required: true, index: true },
    customerName: { type: String, default: "Walk-in" },
    customerPhone: { type: String, default: "", index: true },
    whatsappOptIn: { type: Boolean, default: false },
    items: { type: [OrderItemSchema], default: [] },
    subtotal: { type: Number, required: true, default: 0 },
    discountPercent: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    taxAmount: { type: Number, default: 0 },
    grandTotal: { type: Number, required: true, default: 0 },
    paymentMode: {
      type: String,
      enum: ["CASH", "UPI", "CARD"],
      default: "CASH",
    },
    notes: { type: String, default: "" },
    status: {
      type: String,
      enum: ["SETTLED", "CANCELLED", "DISCARDED"],
      default: "SETTLED",
      index: true,
    },
    isHidden: { type: Boolean, default: false },
    deletedAt: { type: Date },
    deletedReason: { type: String },
    replacesOrderId: { type: String },
    replacedByOrderId: { type: String },
    discardedAt: { type: Date },
    deviceId: { type: String },
  },
  { timestamps: true }
);

OrderSchema.index({ branchId: 1, createdAt: -1 });
OrderSchema.index({ branchId: 1, status: 1, createdAt: -1 });

export const Order =
  mongoose.models.Order || mongoose.model<IOrder>("Order", OrderSchema);