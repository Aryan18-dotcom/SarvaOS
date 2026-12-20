import type { Request, Response } from "express";
import { z } from "zod";
import { AppConfig, type IAppConfig } from "../models/appConfig.model";

const DEFAULT_KEY = "pos-desktop-win";

type SyncAppEvent = {
  eventId?: string;
  entity?: string;
  action?: string;
  createdAt?: string;
  data?: unknown;
};

type TempSyncRecord = SyncAppEvent & {
  receivedAt: string;
  reason?: string;
};

// Temporary in-memory store (resets when the server restarts)
const tempSyncedData: TempSyncRecord[] = [];
const seenEventIds = new Set<string>();

const updateAppConfigSchema = z.object({
  latestVersion: z.string().trim().min(1).optional(),
  minSupportedVersion: z.string().trim().min(1).optional(),
  forceUpdate: z.boolean().optional(),
  notes: z.string().max(500).optional(),
  downloadUrl: z.string().trim().optional(),
});

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return -1;
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return 1;
  }
  return 0;
}

/** GET /api/v1/pos/app-version?currentVersion=0.2.0 */
export async function getAppVersion(req: Request, res: Response) {
  try {
    const config = await AppConfig.findOne({ key: DEFAULT_KEY }).lean<IAppConfig | null>();

    const latestVersion =
      config?.latestVersion ?? process.env.POS_LATEST_VERSION ?? "0.2.0";
    const minSupportedVersion =
      config?.minSupportedVersion ??
      process.env.POS_MIN_SUPPORTED_VERSION ??
      "0.2.0";
    const forceFlag =
      config?.forceUpdate ?? process.env.POS_FORCE_UPDATE === "true";
    const notes =
      config?.notes ??
      process.env.POS_UPDATE_NOTES ??
      "Security and stability improvements.";
    const downloadUrl = config?.downloadUrl ?? "";

    const currentVersion =
      typeof req.query.currentVersion === "string"
        ? req.query.currentVersion.trim()
        : "";

    const belowMin = currentVersion
      ? compareSemver(currentVersion, minSupportedVersion) < 0
      : false;

    const updateAvailable = currentVersion
      ? compareSemver(currentVersion, latestVersion) < 0
      : false;

    return res.json({
      success: true,
      data: {
        latestVersion,
        minSupportedVersion,
        forceUpdate: forceFlag || belowMin,
        updateAvailable,
        notes,
        downloadUrl,
      },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message:
        err instanceof Error
          ? err.message
          : "Failed to load app version config",
    });
  }
}

/** PATCH /api/v1/admin/app-version */
export async function updateAppVersion(req: Request, res: Response) {
  const parsed = updateAppConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid app version payload",
    });
  }

  try {
    const updated = await AppConfig.findOneAndUpdate(
      { key: DEFAULT_KEY },
      { $set: parsed.data },
      { new: true, upsert: true }
    ).lean();

    return res.json({
      success: true,
      data: updated,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message:
        err instanceof Error
          ? err.message
          : "Failed to update app version config",
    });
  }
}