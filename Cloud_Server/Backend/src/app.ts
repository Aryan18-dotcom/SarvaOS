import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import pinoHttp from "pino-http";
import { randomUUID } from "crypto";
import { allowedOrigins, env } from "./config/env";
import { logger } from "./config/logger";
import { requestContext } from "./middleware/requestContext";
import { notFound, errorHandler } from "./middleware/error.middleware";
import authRoutes from "./routes/auth.routes";
import ownerRoutes from "./routes/owner.routes";
import ownerReportsRoutes from "./routes/ownerReports.routes";
import adminRoutes from "./routes/admin.routes";
import posAuthRoutes from "./routes/posAuth.routes";
import posAppRouter, { updateAppVersion } from "./routes/posApp.routes";
import { requireAdmin } from "./middleware/auth.middleware";
import publicMenuRoutes from "./routes/publicMenu.routes"

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(requestContext);
app.use(pinoHttp({ logger, genReqId: () => randomUUID(), redact: ["req.headers.authorization", "req.headers.cookie"] }));
app.use(helmet());
app.use(cors({ origin(origin, callback) {
  if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
  return callback(new Error("Origin is not allowed by CORS"));
}, credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));
app.use(cookieParser());
app.get(`${env.API_PREFIX}/health`, (_req, res) => res.json({ ok: true,success: true, service: "sarvaos-cloud-api", status: "healthy", timestamp: new Date().toISOString() }));
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 250, standardHeaders: "draft-7", legacyHeaders: false });
app.use(env.API_PREFIX, limiter);
app.use(`${env.API_PREFIX}/auth`, authRoutes);
app.use(`${env.API_PREFIX}/owner`, ownerRoutes);
app.use(`${env.API_PREFIX}/owner/reports`, ownerReportsRoutes);
app.use(`${env.API_PREFIX}/admin`, adminRoutes);
app.use(`${env.API_PREFIX}/pos`, posAuthRoutes);
app.use(`${env.API_PREFIX}/pos`, posAppRouter);
app.patch(`${env.API_PREFIX}/admin/app-version`, requireAdmin, updateAppVersion);
app.use(`${env.API_PREFIX}/public`, publicMenuRoutes);

app.use(notFound);
app.use(errorHandler);
