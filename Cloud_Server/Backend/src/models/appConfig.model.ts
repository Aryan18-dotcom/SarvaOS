import mongoose, { Schema, type Document } from "mongoose";

export interface IAppConfig extends Document {
  key: string; // e.g. "pos-desktop-win"
  latestVersion: string;
  minSupportedVersion: string;
  forceUpdate: boolean;
  notes: string;
  downloadUrl?: string;
  updatedAt: Date;
}

const AppConfigSchema = new Schema<IAppConfig>(
  {
    key: { type: String, required: true, unique: true, default: "pos-desktop-win" },
    latestVersion: { type: String, required: true, default: "0.2.0" },
    minSupportedVersion: { type: String, required: true, default: "0.2.0" },
    forceUpdate: { type: Boolean, required: true, default: false },
    notes: { type: String, default: "Security and stability improvements." },
    downloadUrl: { type: String, default: "" }
  },
  { timestamps: true }
);

export const AppConfig =
  mongoose.models.AppConfig || mongoose.model<IAppConfig>("AppConfig", AppConfigSchema);