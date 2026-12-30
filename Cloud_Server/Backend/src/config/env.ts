import dotenv from "dotenv";
import crypto from "node:crypto";
import { z } from "zod";
dotenv.config();

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4300),
  API_PREFIX: z.string().default("/api/v1"),
  MONGODB_URI: z.string().min(1),
  FRONTEND_ORIGINS: z.string().default("http://localhost:3000,http://localhost:3001,sarvaos://app"),
  OFFLINE_LEASE_PRIVATE_KEY: z.string().min(1).refine((value) => {
    try {
      return crypto.createPrivateKey(value.replace(/\\n/g, "\n")).asymmetricKeyType === "ed25519";
    } catch {
      return false;
    }
  }, "Must be a valid Ed25519 private key"),
  CLERK_SECRET_KEY: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  COOKIE_SECURE: z.string().default("false").transform(v => v === "true"),
  ADMIN_BOOTSTRAP_ID: z.string().min(3),
  ADMIN_BOOTSTRAP_EMAIL: z.string().email(),
  ADMIN_BOOTSTRAP_PASSWORD: z.string().min(8),
  ALLOW_PRODUCTION_BOOTSTRAP: z.string().default("false").transform(v => v === "true"),
  LOG_LEVEL: z.string().default("info")
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid backend environment:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}
if (parsed.data.NODE_ENV === "production" && parsed.data.ALLOW_PRODUCTION_BOOTSTRAP) {
  throw new Error("Production bootstrap must not be enabled with shared bootstrap credentials.");
}
export const env = parsed.data;
export const allowedOrigins = env.FRONTEND_ORIGINS.split(",").map(s => s.trim()).filter(Boolean);
