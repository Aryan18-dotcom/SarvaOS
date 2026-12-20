import { Request, Response, NextFunction } from "express";
import { Subscription } from "../models/Subscription.model";
import { fail } from "../utils/apiResponse";

export function requireFeature(featureKey: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const restaurantId =
        req.params.restaurantId ||
        req.body?.restaurantId ||
        (req.query.restaurantId as string);

      if (!restaurantId) {
        return fail(res, 400, "VALIDATION_ERROR", "restaurantId is required");
      }

      const sub = await Subscription.findOne({
        restaurantId,
        status: "ACTIVE",
      }).lean();

      if (!sub) {
        return fail(
          res,
          403,
          "SUBSCRIPTION_INACTIVE",
          "An active subscription is required."
        );
      }

      const effectiveFeatures = new Set<string>([
        ...(Array.isArray((sub as any).effectiveFeatures)
          ? (sub as any).effectiveFeatures
          : []),
        ...(Array.isArray((sub as any).baseFeatures)
          ? (sub as any).baseFeatures
          : []),
        ...((sub as any).addonFeatures || []).map(
          (a: { featureKey: string }) => a.featureKey
        ),
      ]);

      if (!effectiveFeatures.has(featureKey)) {
        return fail(
          res,
          403,
          "FEATURE_LOCKED",
          `Your current plan does not include '${featureKey}'. Upgrade or add it as an add-on.`
        );
      }

      return next();
    } catch (err) {
      return next(err);
    }
  };
}