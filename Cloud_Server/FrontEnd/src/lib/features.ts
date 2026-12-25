export type FeatureKey =
  | "pos"
  | "kds"
  | "inventory"
  | "advancedReports"
  | "multiBranch"
  | "purchaseManagement";

export type OwnerNavItem = {
  href: string;
  label: string;
  featureKey?: FeatureKey; // Undefined = always visible to Owners
};

export const OWNER_NAV_ITEMS: OwnerNavItem[] = [
  { href: "/owner", label: "Dashboard" },
  { href: "/owner/register", label: "Register Restaurant" },
  { href: "/owner/subscription", label: "Subscription & Add-ons" },
  { href: "/owner/branches", label: "Branches" },
  { href: "/owner/menu", label: "Menu" },
  { href: "/owner/create-recipe", label: "Create Recipe" },
  
  // Locked
  // { href: "/owner/pos", label: "POS", featureKey: "pos" },
  // { href: "/owner/kds", label: "KDS", featureKey: "kds" },
  { href: "/owner/branches/create", label: "Create Branch", featureKey: "multiBranch" }, 
  { href: "/owner/inventory", label: "Inventory", featureKey: "inventory" },
  { href: "/owner/reports", label: "Advanced Reports", featureKey: "advancedReports" },
  { href: "/owner/purchases", label: "Purchase Management", featureKey: "purchaseManagement" },
  
];

export function computeEffectiveFeatures(subscriptions: any[] = []): string[] {
  const activeSubs = subscriptions.filter((s) => s.status === "ACTIVE");
  const set = new Set<string>();

  for (const s of activeSubs) {
    if (Array.isArray(s.effectiveFeatures) && s.effectiveFeatures.length > 0) {
      s.effectiveFeatures.forEach((f: string) => set.add(f));
    } else {
      (s.baseFeatures || []).forEach((f: string) => set.add(f));
      (s.addonFeatures || []).forEach((a: { featureKey: string }) => {
        if (a?.featureKey) set.add(a.featureKey);
      });
    }
  }

  return Array.from(set);
}