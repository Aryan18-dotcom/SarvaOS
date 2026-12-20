import { Schema, model } from "mongoose";

const UserSchema = new Schema(
  {
    // Used by Clerk-authenticated Owners (optional for branch staff)
    clerkUserId: { type: String, unique: true, sparse: true, index: true },

    // Used by Admin-created branch staff (optional for Clerk Owners)
    loginId: { type: String, unique: true, sparse: true, trim: true, index: true },
    passwordHash: { type: String },
    mustChangePassword: { type: Boolean, default: false },

    // Branch / restaurant scoping for staff users
    restaurantId: { type: Schema.Types.ObjectId, ref: "Restaurant", index: true },
    branchId: { type: Schema.Types.ObjectId, ref: "Branch", index: true },

    email: { type: String, lowercase: true, trim: true },
    phone: String,
    name: { type: String, trim: true },
    imageUrl: String,
    status: { type: String, enum: ["ACTIVE", "FROZEN"], default: "ACTIVE" },
    role: {
      type: String,
      enum: [
        "OWNER",
        "BRANCH_MANAGER",
        "CAPTAIN",
        "CASHIER",
        "CHEF",
        "KDS",
        "WAITER",
      ],
      default: "OWNER",
    },
  },
  { timestamps: true }
);

export const User = model("User", UserSchema);