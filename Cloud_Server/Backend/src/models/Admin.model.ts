import { Schema, model } from "mongoose";
const AdminSchema = new Schema({
  loginId: { type: String, required: true, unique: true, trim: true, lowercase: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  mustChangePassword: { type: Boolean, default: true },
  status: { type: String, enum: ["ACTIVE", "FROZEN"], default: "ACTIVE" },
  lastLoginAt: Date,
  passwordChangedAt: Date
}, { timestamps: true });
export const Admin = model("Admin", AdminSchema);
