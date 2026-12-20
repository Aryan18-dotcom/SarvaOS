import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { verifyToken } from "@clerk/backend";
import { env } from "../config/env";
import { fail } from "../utils/apiResponse";
import { Admin } from "../models/Admin.model";
import { User } from "../models/User.model";

export async function requireAppAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    const queryToken = typeof req.query.token === "string" ? req.query.token.trim() : "";

    const token = header?.startsWith("Bearer ")
      ? header.slice(7).trim()
      : queryToken;

    if (!token) return fail(res, 401, "AUTH_REQUIRED", "Authentication required");

    try {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as jwt.JwtPayload;
      if (decoded.type !== "access") return fail(res, 401, "INVALID_TOKEN", "Invalid access token");
      req.auth = {
        subjectId: String(decoded.sub),
        subjectType: decoded.subjectType,
        role: String(decoded.role),
        mustChangePassword: Boolean(decoded.mustChangePassword),
      };
      if (req.auth.subjectType === "ADMIN") {
        const admin = await Admin.findById(req.auth.subjectId);
        if (!admin || admin.status !== "ACTIVE") {
          return fail(res, 403, "ACCOUNT_BLOCKED", "Administrator account is unavailable");
        }
        req.auth.mustChangePassword = admin.mustChangePassword;
      } else {
        const user = await User.findById(req.auth.subjectId);
        if (!user || user.status !== "ACTIVE") {
          return fail(res, 403, "ACCOUNT_BLOCKED", "User account is unavailable");
        }
        req.auth.mustChangePassword = Boolean(user.mustChangePassword);
      }
      return next();
    } catch {
      // A Clerk session token can be supplied directly for owner-only bootstrap/profile operations.
      const claims = await verifyToken(token, { secretKey: env.CLERK_SECRET_KEY });
      const clerkUserId = String(claims.sub || "");
      if (!clerkUserId) return fail(res, 401, "INVALID_TOKEN", "Invalid Clerk session");
      const user = await User.findOne({ clerkUserId });
      if (!user || user.status !== "ACTIVE") {
        return fail(res, 403, "OWNER_PROFILE_REQUIRED", "Complete owner profile setup first");
      }
      req.auth = { subjectId: String(user._id), subjectType: "OWNER", role: "OWNER", clerkUserId };
      return next();
    }
  } catch {
    return fail(res, 401, "INVALID_TOKEN", "Authentication token is invalid or expired");
  }
}

export async function requireClerkIdentity(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) {
      return fail(res, 401, "CLERK_AUTH_REQUIRED", "A valid Clerk session is required");
    }
    const claims = await verifyToken(header.slice(7), { secretKey: env.CLERK_SECRET_KEY });
    const clerkUserId = String(claims.sub || "");
    if (!clerkUserId) return fail(res, 401, "INVALID_CLERK_SESSION", "Clerk session is invalid");
    req.auth = { subjectId: "", subjectType: "OWNER", role: "OWNER", clerkUserId };
    next();
  } catch {
    return fail(res, 401, "INVALID_CLERK_SESSION", "Clerk session is invalid or expired");
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.auth?.subjectType !== "ADMIN") {
    return fail(res, 403, "ADMIN_REQUIRED", "Administrator access required");
  }
  if (req.auth.mustChangePassword) {
    return fail(res, 403, "PASSWORD_CHANGE_REQUIRED", "Change your bootstrap password before continuing");
  }
  next();
}

export function requireOwner(req: Request, res: Response, next: NextFunction) {
  if (req.auth?.subjectType !== "OWNER") {
    return fail(res, 403, "OWNER_REQUIRED", "Owner access required");
  }
  next();
}