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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps documentElement.dataset.customFrontend synced with Stock mode for CSS scoping
  useEffect(() => {
    const root = document.documentElement;
    // Scoping custom CSS under :root[data-custom-frontend="on"] lets Stock mode
    // disable both JS features and CSS overrides immediately without a reload.
    root.dataset.customFrontend = stockMode ? "off" : "on";
    return () => {
      delete root.dataset.customFrontend;
    };
  }, [stockMode]);

  if (stockMode) return null;

  return (
    <>
      {CUSTOM_FEATURES.map((feature) => {
        if (!isCustomFeatureEnabled(overrides, feature)) return null;
        const FeatureComponent = feature.Component;
        return <FeatureComponent key={feature.id} />;
      })}
    </>
  );
}
