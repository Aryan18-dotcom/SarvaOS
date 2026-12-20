import { Router } from "express";
import { getAppVersion, updateAppVersion } from "../controllers/posApp.controller";

const posAppRouter = Router();

// Public POS client check: GET /api/v1/pos/app-version?currentVersion=0.2.0
posAppRouter.get("/app-version", getAppVersion);

export default posAppRouter;

// Export separately so you can mount it behind your admin auth middleware
export { updateAppVersion };