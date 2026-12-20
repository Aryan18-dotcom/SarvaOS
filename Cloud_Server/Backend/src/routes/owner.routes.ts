import { Router } from "express";
import { requireAppAccess, requireOwner } from "../middleware/auth.middleware";
import { requireFeature } from "../middleware/requireFeature";
import {
  submitApplication,
  overview,
  createBranch,
  updateBranch,
  deleteBranch,
} from "../controllers/owner.controller";
import { asyncHandler } from "../utils/asyncHandler";
import { addOwnerEventClient } from "../utils/ownerEvents";

const router = Router();
router.use(requireAppAccess, requireOwner);

// Always accessible to authenticated Owners
router.get("/overview", asyncHandler(overview));
router.post("/applications", asyncHandler(submitApplication));

// Feature-gated: requires active subscription with `multiBranch` (plan or add-on)
router.post(
  "/branches",
  requireFeature("multiBranch"),
  asyncHandler(createBranch)
);

// View / Edit / Delete existing branches (available to all owners)
router.patch("/branches/:id", asyncHandler(updateBranch));
router.delete("/branches/:id", asyncHandler(deleteBranch));


router.get("/events/stream", (req, res) => {
  const ownerId = req.auth!.subjectId;
  addOwnerEventClient(ownerId, res);
});

export default router;