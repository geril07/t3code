import { useEffect } from "react";

import { CUSTOM_FEATURES, isCustomFeatureEnabled, useCustomFeaturesStore } from "./features";

/**
 * Single mount point for all custom frontend behavior.
 * Mounted inside AppSidebarLayout's SidebarProvider so custom features can read
 * sidebar, right-panel, terminal, and router state directly.
 */
export function CustomRoot() {
  const stockMode = useCustomFeaturesStore((state) => state.stockMode);
  const overrides = useCustomFeaturesStore((state) => state.overrides);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps documentElement dataset flags synced with Stock mode and CSS feature toggles
  useEffect(() => {
    const root = document.documentElement;
    // Scoping custom CSS under :root[data-custom-frontend="on"] lets Stock mode
    // disable both JS features and CSS overrides immediately without a reload.
    root.dataset.customFrontend = stockMode ? "off" : "on";
    for (const feature of CUSTOM_FEATURES) {
      if (!feature.cssDatasetKey) continue;
      if (!stockMode && isCustomFeatureEnabled(overrides, feature)) {
        root.dataset[feature.cssDatasetKey] = "on";
      } else {
        delete root.dataset[feature.cssDatasetKey];
      }
    }
    return () => {
      delete root.dataset.customFrontend;
      for (const feature of CUSTOM_FEATURES) {
        if (feature.cssDatasetKey) {
          delete root.dataset[feature.cssDatasetKey];
        }
      }
    };
  }, [stockMode, overrides]);

  if (stockMode) return null;

  return (
    <>
      {CUSTOM_FEATURES.map((feature) => {
        if (!feature.Component || !isCustomFeatureEnabled(overrides, feature)) return null;
        const FeatureComponent = feature.Component;
        return <FeatureComponent key={feature.id} />;
      })}
    </>
  );
}
