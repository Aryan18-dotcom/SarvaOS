import { Router, type Request, type Response, type NextFunction } from "express";
import { getPublicMenu } from "../controllers/publicMenu.controller";
import { subscribeMenuEvents } from "../utils/menuEvent";

const router = Router();

// Sliding-window rate limiter per IP + restaurantId
const WINDOW_MS = 60_000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 45;
const buckets = new Map<string, number[]>();

function publicMenuRateLimit(req: Request, res: Response, next: NextFunction) {
  const ip =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket.remoteAddress ||
    "unknown";
  const restro = String(req.query.restaurantId || req.query.restroId || "none");
  const key = `${ip}:${restro}`;

  const now = Date.now();
  const timestamps = (buckets.get(key) || []).filter((t) => now - t < WINDOW_MS);

  if (timestamps.length >= MAX_REQUESTS_PER_WINDOW) {
    const retryAfterSec = Math.ceil((timestamps[0] + WINDOW_MS - now) / 1000);
    res.setHeader("Retry-After", String(Math.max(1, retryAfterSec)));
    return res.status(429).json({
      success: false,
      code: "RATE_LIMITED",
      message: "Too many QR menu requests. Please wait a moment and try again.",
    });
  }

  timestamps.push(now);
  buckets.set(key, timestamps);

  // Opportunistic cleanup to prevent unbounded memory growth
  if (buckets.size > 5000) {
    for (const [k, list] of buckets.entries()) {
      const fresh = list.filter((t) => now - t < WINDOW_MS);
      if (fresh.length === 0) buckets.delete(k);
      else buckets.set(k, fresh);
    }
  }

  next();
}

router.get("/menu", publicMenuRateLimit, getPublicMenu);

router.get("/menu/stream", (req, res) => {
  const restaurantId = String(
    req.query.restaurantId || req.query.restroId || req.query.r || ""
  ).trim();
  const branchId = String(req.query.branchId || "").trim() || undefined;

  if (!restaurantId) {
    return res.status(400).json({
      success: false,
      message: "restaurantId is required for menu stream",
    });
  }

  subscribeMenuEvents({ req, res, restaurantId, branchId });
});

export default router;