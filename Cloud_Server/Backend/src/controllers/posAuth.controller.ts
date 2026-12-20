import type { Request, Response, NextFunction } from "express";
import { loginPos, rotateRefreshToken, revokeRefreshToken } from "../services/posAuth.service.js";

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const { loginId, password, deviceId } = req.body ?? {};
    if (typeof loginId !== "string" || typeof password !== "string" || typeof deviceId !== "string" || !deviceId.trim()) {
      return res.status(400).json({ success: false, message: "loginId, password and deviceId are required" });
    }
    const data = await loginPos({ loginId, password, deviceId }, req.ip);
    console.log("login data", data);
    return res.json({ success: true, data });
  } catch (error: any) {
    console.error("login error", error);
    return res.status(error.status ?? 500).json({ success: false, message: error ? error.message : "Login failed" });
  }
}

export async function refresh(req: Request, res: Response) {
  try {
    const { refreshToken, deviceId } = req.body ?? {};
    if (typeof refreshToken !== "string" || typeof deviceId !== "string") {
      return res.status(400).json({ success: false, message: "refreshToken and deviceId are required" });
    }
    const data = await rotateRefreshToken(refreshToken, deviceId, req.ip);
    return res.json({ success: true, data });
  } catch (error: any) {
    return res.status(error.status ?? 500).json({ success: false, message: error.status ? error.message : "Refresh failed" });
  }
}

export async function logout(req: Request, res: Response) {
  const { refreshToken } = req.body ?? {};
  if (typeof refreshToken === "string") await revokeRefreshToken(refreshToken);
  return res.json({ success: true });
}
