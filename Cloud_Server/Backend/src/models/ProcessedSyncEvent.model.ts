import mongoose, { Schema } from "mongoose";

const ProcessedSyncEventSchema = new Schema(
  {
    eventId: { type: String, required: true, unique: true, index: true },
    type: { type: String, required: true },
    processedAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 }, // auto-clean after 30 days
  },
  { versionKey: false }
);

export const ProcessedSyncEvent =
  mongoose.models.ProcessedSyncEvent ||
  mongoose.model("ProcessedSyncEvent", ProcessedSyncEventSchema);