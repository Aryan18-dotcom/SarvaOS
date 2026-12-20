import { Router } from "express";
import * as controller from "../controllers/admin.controller";
import { requireAppAccess, requireAdmin } from "../middleware/auth.middleware";
import { asyncHandler } from "../utils/asyncHandler";
import { addAdminEventClient } from "../utils/adminEvents";
import { getTempSyncData } from "./posApp.routes";
const router = Router();
router.use(requireAppAccess, requireAdmin);
router.get("/overview", asyncHandler(controller.overview));
router.get("/applications", asyncHandler(controller.applications));
router.post("/applications/:id/review", asyncHandler(controller.review));
router.get("/restaurants", asyncHandler(controller.restaurants));
router.get("/owners", asyncHandler(controller.owners));
router.patch("/restaurants/:id/status", asyncHandler(controller.setRestaurantStatus));
router.get("/branches", asyncHandler(controller.branches));
router.get("/plans", asyncHandler(controller.plans));
router.post("/restaurants/:id/subscription", asyncHandler(controller.assignPlan));
router.get("/subscriptions", asyncHandler(controller.subscriptions));
router.patch("/subscriptions/:id/status", asyncHandler(controller.subscriptionStatus));
router.patch("/owners/:id/status", asyncHandler(controller.setOwnerStatus));
router.post("/users", asyncHandler(controller.createBranchUser));

// Features management
router.get("/features", asyncHandler(controller.listFeatures));
router.post("/features", asyncHandler(controller.createFeature));
router.patch("/features/:id", asyncHandler(controller.updateFeature));
router.delete("/features/:id", asyncHandler(controller.deleteFeature));

// Subscription plans management
router.get("/plans", asyncHandler(controller.listPlans));
router.post("/plans", asyncHandler(controller.createPlan));
router.patch("/plans/:id", asyncHandler(controller.updatePlan));
router.delete("/plans/:id", asyncHandler(controller.deletePlan));

router.get("/applications/stream", (req, res) => {
  addAdminEventClient(res);
});

export default router;
