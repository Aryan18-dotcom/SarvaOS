import crypto from "crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { RefreshSession } from "../models/RefreshSession.model";

export async function issueTokens(subjectId: string, subjectType: "ADMIN" | "OWNER", role: string, mustChangePassword = false) {
  const accessToken = jwt.sign({ type: "access", subjectType, role, mustChangePassword }, env.JWT_ACCESS_SECRET, { subject: subjectId, expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions["expiresIn"] });
  const refreshToken = crypto.randomBytes(48).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(refreshToken).digest("hex");
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86400000);
  await RefreshSession.create({ subjectId, subjectType, tokenHash, expiresAt });
  return { accessToken, refreshToken, expiresAt };
}
export async function rotateRefreshToken(rawToken: string) {
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const session = await RefreshSession.findOne({ tokenHash, revokedAt: null, expiresAt: { $gt: new Date() } }).select("+tokenHash");
  if (!session) return null;
  session.revokedAt = new Date();
  await session.save();
  let role = session.subjectType === "ADMIN" ? "SUPER_ADMIN" : "OWNER";
  let mustChange = false;
  if (session.subjectType === "ADMIN") {
    const { Admin } = await import("../models/Admin.model");
    const admin = await Admin.findById(session.subjectId);
    if (!admin || admin.status !== "ACTIVE") return null;
    mustChange = admin.mustChangePassword;
  } else {
    const { User } = await import("../models/User.model");
    const user = await User.findById(session.subjectId);
    if (!user || user.status !== "ACTIVE") return null;
  }
  return issueTokens(session.subjectId, session.subjectType as "ADMIN" | "OWNER", role, mustChange);
}
export async function revokeRefreshToken(rawToken: string) {
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  await RefreshSession.updateOne({ tokenHash, revokedAt: null }, { $set: { revokedAt: new Date() } });
}
