import { Request, Response } from "express";
import argon2 from "argon2";
import { z } from "zod";
import { Admin } from "../models/Admin.model";
import { User } from "../models/User.model";
import { issueTokens, rotateRefreshToken, revokeRefreshToken } from "../services/token.service";
import { syncClerkOwner } from "../services/owner.service";
import { audit } from "../services/audit.service";
import { ok, fail } from "../utils/apiResponse";

const adminLoginSchema = z.object({ loginId: z.string().min(3), password: z.string().min(1) });
export async function adminLogin(req: Request, res: Response) {
  const parsed = adminLoginSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Enter a valid administrator ID and password");
  const admin = await Admin.findOne({ loginId: parsed.data.loginId.toLowerCase() }).select("+passwordHash");
  if (!admin || admin.status !== "ACTIVE" || !(await argon2.verify(admin.passwordHash, parsed.data.password))) {
    return fail(res, 401, "INVALID_CREDENTIALS", "Invalid administrator credentials");
  }
  admin.lastLoginAt = new Date(); await admin.save();
  const tokens = await issueTokens(String(admin._id), "ADMIN", "SUPER_ADMIN", admin.mustChangePassword);
  return ok(res, { ...tokens, subject: { id: admin.id, loginId: admin.loginId, email: admin.email, mustChangePassword: admin.mustChangePassword } }, "Administrator signed in");
}
export async function ownerExchange(req: Request, res: Response) {
  const clerkUserId = req.auth?.clerkUserId;
  if (!clerkUserId) return fail(res, 401, "CLERK_AUTH_REQUIRED", "A valid Clerk session is required");
  const profileSchema = z.object({ email: z.string().email().optional(), phone: z.string().optional(), name: z.string().optional(), imageUrl: z.string().url().optional() });
  const parsed = profileSchema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "VALIDATION_ERROR", "Invalid profile information");
  const user = await syncClerkOwner(clerkUserId, parsed.data);
  const tokens = await issueTokens(String(user._id), "OWNER", "OWNER");
  return ok(res, { ...tokens, subject: { id: user.id, role: user.role, name: user.name, email: user.email } }, "Owner session created");
}
export async function refresh(req: Request, res: Response) {
  const token = req.body?.refreshToken;
  if (typeof token !== "string" || token.length < 40) return fail(res, 400, "REFRESH_TOKEN_REQUIRED", "A valid refresh token is required");
  const tokens = await rotateRefreshToken(token);
  if (!tokens) return fail(res, 401, "REFRESH_INVALID", "Refresh token is invalid, expired or revoked");
  return ok(res, tokens, "Session refreshed");
}
export async function logout(req: Request, res: Response) {
  if (typeof req.body?.refreshToken === "string") await revokeRefreshToken(req.body.refreshToken);
  return ok(res, null, "Signed out");
}
export async function changeAdminPassword(req: Request, res: Response) {
  const schema = z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(12).regex(/[A-Z]/).regex(/[a-z]/).regex(/[0-9]/).regex(/[^A-Za-z0-9]/) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return fail(res, 400, "WEAK_PASSWORD", "Use at least 12 characters with uppercase, lowercase, number and symbol");
  const admin = await Admin.findById(req.auth?.subjectId).select("+passwordHash");
  if (!admin || !(await argon2.verify(admin.passwordHash, parsed.data.currentPassword))) return fail(res, 401, "CURRENT_PASSWORD_INVALID", "Current password is incorrect");
  admin.passwordHash = await argon2.hash(parsed.data.newPassword, { type: argon2.argon2id });
  admin.mustChangePassword = false; admin.passwordChangedAt = new Date();
  await admin.save();
  await audit({ actorType: "ADMIN", actorId: admin.id, action: "ADMIN_PASSWORD_CHANGED", resourceType: "Admin", resourceId: admin.id, ipAddress: req.ip });
  return ok(res, { mustChangePassword: false }, "Password updated. Sign in again to continue.");
}
export async function me(req: Request, res: Response) {
  if (req.auth?.subjectType === "ADMIN") {
    const admin = await Admin.findById(req.auth.subjectId);
    return ok(res, { id: admin?.id, role: "SUPER_ADMIN", mustChangePassword: admin?.mustChangePassword });
  }
  const user = await User.findById(req.auth?.subjectId);
  return ok(res, { id: user?.id, role: "OWNER", name: user?.name, email: user?.email });
}
