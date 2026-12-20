type FeatureOverrideMap = Map<string, boolean> | Record<string, boolean> | undefined;

export function resolveEffectiveFeatures(
  subscription: { effectiveFeatures?: string[]; status?: string } | null,
  restaurantOverrides?: FeatureOverrideMap
): string[] {
  if (!subscription || subscription.status !== "ACTIVE") return [];

  const features = new Set(subscription.effectiveFeatures ?? []);
  const overrides =
    restaurantOverrides instanceof Map
      ? Object.fromEntries(restaurantOverrides.entries())
      : (restaurantOverrides ?? {});

  for (const [key, enabled] of Object.entries(overrides)) {
    if (enabled) features.add(key);
    else features.delete(key);
  }

  return [...features].sort();
}
