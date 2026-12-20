import type { Request, Response } from "express";
import { Restaurant } from "../models/Restaurant.model";

/** GET /api/v1/pos/sync/pull */
export async function syncPull(req: Request, res: Response) {
  try {
    const restaurantId = (req as any).user?.restaurantId;
    const clientVersion = Number(req.headers["x-entitlements-version"] ?? 0);

    const restaurant = restaurantId
      ? await Restaurant.findById(restaurantId)
          .select("entitlementsVersion")
          .lean<{ entitlementsVersion?: number } | null>()
      : null;

    const serverVersion = restaurant?.entitlementsVersion ?? 1;
    const needsLeaseRefresh =
      clientVersion > 0 && clientVersion < serverVersion;

    return res.status(200).json({
      success: true,
      data: {
        orders: [],
        inventory: [],
        needsLeaseRefresh,
        serverEntitlementsVersion: serverVersion,
        syncedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : "Sync pull failed",
    });
  }
}

/** POST /api/v1/pos/sync/push */
export async function syncPush(req: Request, res: Response) {
  try {
    const events = Array.isArray(req.body?.events) ? req.body.events : [];
    const acceptedEventIds = events
      .map((e: any) => e?.eventId)
      .filter((id: unknown): id is string => typeof id === "string");

    const restaurantId = (req as any).user?.restaurantId;
    const clientVersion = Number(
      req.headers["x-entitlements-version"] ?? req.body?.entitlementsVersion ?? 0
    );

    const restaurant = restaurantId
      ? await Restaurant.findById(restaurantId)
          .select("entitlementsVersion")
          .lean<{ entitlementsVersion?: number } | null>()
      : null;

    const serverVersion = restaurant?.entitlementsVersion ?? 1;
    const needsLeaseRefresh =
      clientVersion > 0 && clientVersion < serverVersion;

    return res.status(200).json({
      success: true,
      data: {
        acceptedEventIds,
        needsLeaseRefresh,
        serverEntitlementsVersion: serverVersion,
        syncedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : "Sync push failed",
    });
  }
}