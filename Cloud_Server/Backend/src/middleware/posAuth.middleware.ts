import type { Response, NextFunction } from "express";
import type { PosAuthedRequest } from "../types/posAuth.types.js";
import { verifyAccessToken } from "../services/posAuth.service.js";

export function requirePosAuth(req: PosAuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ success: false, message: "Bearer access token required" });
  }
  try {
    req.posUser = verifyAccessToken(header.slice(7));
    return next();
  } catch {
    return res.status(401).json({ success: false, message: "Access token invalid or expired" });
  }
}
