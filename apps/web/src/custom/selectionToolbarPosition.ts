import { isCustomFeatureActive } from "./features";

// Clears the upper half of a text I-beam cursor so a repeat click hits the text instead of Cite.
export const CUSTOM_SELECTION_TOOLBAR_CURSOR_GAP = 10;

export function resolveCustomReleaseToolbarY(input: {
  readonly release: { readonly x: number; readonly y: number };
  readonly size: { readonly width: number; readonly height: number };
  readonly minTop: number;
  readonly maxTop: number;
}): number | null {
  if (!isCustomFeatureActive("selection-toolbar-above-cursor")) return null;
  const { release, size, minTop, maxTop } = input;
  const above = release.y - CUSTOM_SELECTION_TOOLBAR_CURSOR_GAP - size.height;
  const below = release.y + CUSTOM_SELECTION_TOOLBAR_CURSOR_GAP;
  const preferredY = above >= minTop ? above : below <= maxTop ? below : above;
  return Math.max(minTop, Math.min(preferredY, maxTop));
}
