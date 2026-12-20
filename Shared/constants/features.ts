export const FEATURE_KEYS = [
  "posBilling",
  "qrOrdering",
  "kotKds",
  "inventoryManagement",
  "staffRoles",
  "multiBranch",
  "advancedReports",
  "purchaseManagement",
  "crmLoyalty",
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

export interface AddonFeaturePricing {
  key: FeatureKey;
  label: string;
  monthlyPrice: number;
}