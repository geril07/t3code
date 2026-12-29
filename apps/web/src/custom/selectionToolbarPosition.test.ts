import { describe, expect, it } from "vite-plus/test";

import { resolveSelectionToolbarPosition } from "../lib/selectionActions";
import { useCustomFeaturesStore } from "./features";
import { CUSTOM_SELECTION_TOOLBAR_CURSOR_GAP } from "./selectionToolbarPosition";
import { enableCustomModeInTests } from "./testing";

const BASE_OPTIONS = {
  bounds: { left: 0, top: 48, right: 900, bottom: 760 },
  viewport: { width: 1200, height: 800 },
  selection: { top: 380, bottom: 420 },
  anchorLeft: 100,
  size: { width: 220, height: 36 },
};

describe("selection-toolbar-above-cursor", () => {
  enableCustomModeInTests();

  it("places the toolbar above the cursor on mouse drag release", () => {
    const release = { x: 300, y: 400 };
    const pos = resolveSelectionToolbarPosition({ ...BASE_OPTIONS, release });

    expect(pos.x).toBe(284);
    expect(pos.y).toBe(release.y - CUSTOM_SELECTION_TOOLBAR_CURSOR_GAP - BASE_OPTIONS.size.height);
    expect(pos.y + BASE_OPTIONS.size.height).toBeLessThan(release.y);
  });

  it("flips below the cursor when there is no room above inside the timeline", () => {
    const release = { x: 300, y: 72 };
    const pos = resolveSelectionToolbarPosition({ ...BASE_OPTIONS, release });

    expect(pos.y).toBe(release.y + CUSTOM_SELECTION_TOOLBAR_CURSOR_GAP);
    expect(pos.y).toBeGreaterThan(release.y);
  });

  it("clamps inside bounds when release is below the timeline", () => {
    const release = { x: 300, y: 790 };
    const pos = resolveSelectionToolbarPosition({ ...BASE_OPTIONS, release });

    const maxTop = BASE_OPTIONS.bounds.bottom - 8 - BASE_OPTIONS.size.height;
    expect(pos.y).toBe(maxTop);
  });

  it("restores stock on-cursor placement when disabled or in Stock mode", () => {
    const release = { x: 300, y: 400 };

    useCustomFeaturesStore.getState().setFeatureEnabled("selection-toolbar-above-cursor", false);
    expect(resolveSelectionToolbarPosition({ ...BASE_OPTIONS, release }).y).toBe(386);

    useCustomFeaturesStore.getState().setFeatureEnabled("selection-toolbar-above-cursor", true);
    useCustomFeaturesStore.getState().setStockMode(true);
    expect(resolveSelectionToolbarPosition({ ...BASE_OPTIONS, release }).y).toBe(386);
  });

  it("leaves non-release selections (double-click / keyboard) unchanged", () => {
    const customPos = resolveSelectionToolbarPosition({ ...BASE_OPTIONS, release: null });
    useCustomFeaturesStore.getState().setStockMode(true);
    const stockPos = resolveSelectionToolbarPosition({ ...BASE_OPTIONS, release: null });

    expect(customPos).toEqual(stockPos);
  });
});
