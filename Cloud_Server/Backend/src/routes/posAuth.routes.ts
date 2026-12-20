import { Router } from "express";
import rateLimit from "express-rate-limit";
import { login, logout, refresh } from "../controllers/posAuth.controller.js";
import { bootstrap } from "../controllers/posBootstrap.controller.js";
import { syncPull, syncPush } from "../controllers/posSync.controller.js";
import { requirePosAuth } from "../middleware/posAuth.middleware.js";

const router = Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: true,
  legacyHeaders: false,
});

router.post("/auth/login", authLimiter, login);
router.post("/auth/refresh", authLimiter, refresh);
router.post("/auth/logout", logout);
router.get("/bootstrap", requirePosAuth, bootstrap);
router.post("/sync/push", requirePosAuth, syncPush);
router.get("/sync/pull", requirePosAuth, syncPull);

export default router;
