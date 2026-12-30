import { Router } from "express";
import { requireAppAccess, requireOwner } from "../middleware/auth.middleware";
import { requireFeature } from "../middleware/requireFeature";
import {
  submitApplication,
  overview,
  createBranch,
  updateBranch,
  deleteBranch,
  createMenuCategory,
  listMenuCategories,
  createMenuItem,
  getCentralizedMenu,
  toggleBranchMenuAvailability,
  updateRestaurantUpi,
  listInventoryItems,
  createInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  listRecipes,
  createRecipe,
  updateRecipe,
  deleteRecipe,
  listPrepItems,
  createPrepItem,
  deletePrepItem,
  updatePrepItem,
  updateRestaurantQrSettings,
  updateBranchQrSettings,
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

router.post("/menu/categories", createMenuCategory);
router.get("/menu/categories", listMenuCategories);
router.post("/menu/items", createMenuItem);
router.get("/menu", getCentralizedMenu);
router.patch("/menu/:menuId/availability", toggleBranchMenuAvailability);

router.patch("/restaurants/:id/upi", updateRestaurantUpi);


router.get("/inventory", listInventoryItems);
router.post("/inventory", createInventoryItem);
router.patch("/inventory/:id", updateInventoryItem);
router.delete("/inventory/:id", deleteInventoryItem);


router.get("/recipes", listRecipes);
router.post("/recipes", createRecipe);
router.patch("/recipes/:id", updateRecipe);
router.delete("/recipes/:id", deleteRecipe);

router.get("/prep-items", listPrepItems);
router.post("/prep-items", createPrepItem);
router.patch("/prep-items/:id", updatePrepItem);
router.delete("/prep-items/:id", deletePrepItem);

router.patch("/restaurants/:id/qr-settings", updateRestaurantQrSettings);
router.patch("/branches/:id/qr-settings", updateBranchQrSettings);

export default router;