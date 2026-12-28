import { afterEach, beforeEach } from "vite-plus/test";

import { useCustomFeaturesStore } from "./features";

/**
 * Enables Custom mode for tests under `apps/web/src/custom/` (upstream tests
 * run with `DEFAULT_STOCK_MODE = true` in `MODE === "test"`) and restores Stock
 * mode afterward so state never bleeds into upstream specs in the same worker.
 */
export function enableCustomModeInTests() {
  beforeEach(() => {
    const store = useCustomFeaturesStore.getState();
    store.resetAll();
    store.setStockMode(false);
    if (typeof document !== "undefined") {
      document.documentElement.dataset.customFrontend = "on";
    }
  });

  afterEach(() => {
    const store = useCustomFeaturesStore.getState();
    store.resetAll();
    store.setStockMode(true);
    if (typeof document !== "undefined") {
      delete document.documentElement.dataset.customFrontend;
    }
  });
}
