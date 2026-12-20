import { Schema, model } from "mongoose";
const RefreshSessionSchema = new Schema({
  subjectId: { type: String, required: true, index: true },
  subjectType: {
    type: String,
    enum: ["ADMIN", "OWNER", "POS_STAFF"],
    required: true,
  },
  tokenHash: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  revokedAt: Date
}, { timestamps: true });
export const RefreshSession = model("RefreshSession", RefreshSessionSchema);
