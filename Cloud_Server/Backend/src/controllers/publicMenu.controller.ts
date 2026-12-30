import type { Request, Response } from "express";
import mongoose from "mongoose";
import { Restaurant } from "../models/Restaurant.model";
import { Branch } from "../models/Branch.model";
import { Menu } from "../models/menu.model";

const DEFAULT_RADIUS_METERS = Number(process.env.QR_MENU_DEFAULT_RADIUS_M) || 500;
const MAX_ALLOWED_RADIUS_METERS = Number(process.env.QR_MENU_MAX_RADIUS_M) || 1000;

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function extractCoordinates(doc: any): { lat: number; lng: number } | null {
  if (!doc) return null;

  // GeoJSON Point: { type: "Point", coordinates: [lng, lat] }
  const coords = doc.location?.coordinates ?? doc.geoLocation?.coordinates;
  if (Array.isArray(coords) && coords.length === 2) {
    const lng = Number(coords[0]);
    const lat = Number(coords[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return { lat, lng };
    }
  }

  // Flat fields fallback
  const lat = Number(doc.lat ?? doc.latitude ?? doc.location?.lat);
  const lng = Number(doc.lng ?? doc.longitude ?? doc.location?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }

  return null;
}

function formatAddress(addr: any): string {
  if (!addr) return "";
  if (typeof addr === "string") return addr.trim();
  if (typeof addr === "object") {
    return [addr.line1, addr.city, addr.state, addr.postalCode]
      .map((part) => (typeof part === "string" ? part.trim() : ""))
      .filter(Boolean)
      .join(", ");
  }
  return "";
}

function resolveRadiusMeters(
  restaurant: any,
  branch: any,
  queryRadius?: unknown
): number {
  const raw =
    branch?.qrRadiusMeters ??
    restaurant?.qrRadiusMeters ??
    queryRadius ??
    DEFAULT_RADIUS_METERS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_RADIUS_METERS;
  return Math.min(Math.max(parsed, 50), MAX_ALLOWED_RADIUS_METERS);
}

/** GET /api/v1/public/menu?restaurantId=...&branchId=...&lat=...&lng=... */
export async function getPublicMenu(req: Request, res: Response) {
  try {
    const restaurantId = String(
      req.query.restaurantId || req.query.restroId || req.query.r || ""
    ).trim();
    const branchIdParam = String(req.query.branchId || "").trim();

    if (!restaurantId || !mongoose.Types.ObjectId.isValid(restaurantId)) {
      return res.status(400).json({
        success: false,
        code: "INVALID_RESTAURANT_ID",
        message:
          "QR link / QR menu is not available right now. Please contact the restaurant/cafe ASAP.",
      });
    }

    const restaurant: any = await Restaurant.findById(restaurantId)
      .select(
        "name slug status address location lat lng qrRadiusMeters qrGeofenceEnabled"
      )
      .lean();

    if (!restaurant) {
      return res.status(404).json({
        success: false,
        code: "RESTAURANT_NOT_FOUND",
        message:
          "QR link / QR menu is not available right now. Please contact the restaurant/cafe ASAP.",
      });
    }

    const branches: any[] = await Branch.find({ restaurantId: restaurant._id })
      .select("name code address location lat lng qrRadiusMeters isActive")
      .lean();

    const activeBranch =
      (branchIdParam && mongoose.Types.ObjectId.isValid(branchIdParam)
        ? branches.find((b) => String(b._id) === branchIdParam)
        : null) ||
      branches.find((b) => b.isActive !== false) ||
      branches[0] ||
      null;

    const targetBranchId = activeBranch?._id;
    const targetCoords =
      extractCoordinates(activeBranch) || extractCoordinates(restaurant);
    const radiusMeters = resolveRadiusMeters(
      restaurant,
      activeBranch,
      req.query.radiusMeters
    );

    const hasLat = req.query.lat !== undefined && req.query.lat !== "";
    const hasLng = req.query.lng !== undefined && req.query.lng !== "";
    const userLat = hasLat ? Number(req.query.lat) : NaN;
    const userLng = hasLng ? Number(req.query.lng) : NaN;
    const hasUserCoords =
      Number.isFinite(userLat) &&
      Number.isFinite(userLng) &&
      Math.abs(userLat) <= 90 &&
      Math.abs(userLng) <= 180;

    const geofenceEnabled =
      activeBranch?.qrGeofenceEnabled ??
      restaurant?.qrGeofenceEnabled ??
      true;

    let distanceMeters: number | null = null;
    let withinBoundary = false;
    let reason:
      | "OK"
      | "LOCATION_REQUIRED"
      | "OUT_OF_BOUNDS"
      | "VENUE_LOCATION_UNSET" = "OK";

    if (geofenceEnabled) {
      if (!targetCoords) {
        reason = "VENUE_LOCATION_UNSET";
        withinBoundary = false;
      } else if (!hasUserCoords) {
        reason = "LOCATION_REQUIRED";
        withinBoundary = false;
      } else {
        distanceMeters = Math.round(
          haversineMeters(userLat, userLng, targetCoords.lat, targetCoords.lng)
        );
        withinBoundary = distanceMeters <= radiusMeters;
        reason = withinBoundary ? "OK" : "OUT_OF_BOUNDS";
      }
    } else {
      withinBoundary = true;
    }

    const geofencePayload = {
      enabled: Boolean(geofenceEnabled),
      radiusMeters,
      maxAllowedRadiusMeters: MAX_ALLOWED_RADIUS_METERS,
      venueLocation: targetCoords,
      distanceMeters,
      withinBoundary,
      reason,
      checkedAt: new Date().toISOString(),
    };

    const formattedAddress = formatAddress(
      activeBranch?.address || restaurant.address || ""
    );

    // Block menu items if outside boundary or missing location when geofence is active
    if (!withinBoundary) {
      return res.status(403).json({
        success: false,
        code: reason,
        message:
          reason === "OUT_OF_BOUNDS"
            ? `You are ${distanceMeters}m away. Menu access is restricted to within ${radiusMeters}m of ${restaurant.name}.`
            : reason === "LOCATION_REQUIRED"
              ? "Location permission is required to verify you are near the restaurant."
              : "QR menu location is not configured yet. Please contact the restaurant/cafe ASAP.",
        data: {
          restaurantName: restaurant.name,
          branchName: activeBranch?.name || "",
          address: formattedAddress,
          geofence: geofencePayload,
          items: [],
        },
      });
    }

    const menuQuery: Record<string, any> = targetBranchId
      ? { branchId: targetBranchId }
      : {};

    const menuRows: any[] = await Menu.find(menuQuery)
      .populate({
        path: "itemId",
        match: { isActive: true },
        select:
          "name description price servingInfo variants modifierGroups foodType sku taxPercent imageUrl",
      })
      .populate({
        path: "categoryId",
        match: { isActive: true },
        select: "name sortOrder",
      })
      .lean();

    const items = menuRows
      .filter((row) => row.itemId && row.categoryId)
      .map((row) => ({
        id: String(row.itemId._id),
        name: String(row.itemId.name || "").trim(),
        description: String(row.itemId.description || "").trim(),
        categoryName: String(row.categoryId.name || "").trim(),
        categorySortOrder: row.categoryId.sortOrder ?? 0,
        price: Number(row.itemId.price) || 0,
        foodType: row.itemId.foodType || "",
        servingInfo: String(row.itemId.servingInfo || "").trim(),
        sku: String(row.itemId.sku || "").trim(),
        taxPercent:
          typeof row.itemId.taxPercent === "number" ? row.itemId.taxPercent : undefined,
        imageUrl: String(row.itemId.imageUrl || "").trim(),
        variants: Array.isArray(row.itemId.variants) ? row.itemId.variants : [],
        modifierGroups: Array.isArray(row.itemId.modifierGroups)
          ? row.itemId.modifierGroups
          : [],
        available: row.isAvailable !== false,
      }));

    return res.status(200).json({
      success: true,
      data: {
        restaurantName: restaurant.name,
        branchName: activeBranch?.name || "",
        address: formattedAddress,
        geofence: geofencePayload,
        items,
      },
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err instanceof Error ? err.message : "Failed to load public menu",
    });
  }
}