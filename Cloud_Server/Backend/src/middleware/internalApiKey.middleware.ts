import { Request, Response, NextFunction } from "express";
import crypto from "crypto";

export function requireInternalApiKey(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const configuredKey = process.env.POS_INTERNAL_API_KEY;
  if (!configuredKey) {
    return res.status(500).json({
      success: false,
      message: "POS_INTERNAL_API_KEY is not configured on the server.",
    });
  }

  const providedKey = req.header("x-pos-internal-key") || "";
  const a = Buffer.from(providedKey);
  const b = Buffer.from(configuredKey);

  // Constant-time comparison prevents timing attacks
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({
      success: false,
      error: { code: "INVALID_INTERNAL_KEY" },
      message: "Unauthorized POS client.",
    });
  }

  return next();
}