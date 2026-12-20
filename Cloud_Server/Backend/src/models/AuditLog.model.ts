import { Schema, model } from "mongoose";
const AuditLogSchema = new Schema({
  actorType: {
    type: String,
    enum: ["ADMIN", "OWNER", "POS_STAFF", "SYSTEM"],
    required: true,
  },
  actorId: String,
  action: { type: String, required: true },
  resourceType: String,
  resourceId: String,
  metadata: { type: Schema.Types.Mixed, default: {} },
  ipAddress: String
}, { timestamps: true });
AuditLogSchema.index({ resourceType: 1, resourceId: 1, createdAt: -1 });
export const AuditLog = model("AuditLog", AuditLogSchema);
