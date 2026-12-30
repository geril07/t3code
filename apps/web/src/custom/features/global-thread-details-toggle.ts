import { isCustomFeatureActive } from "../features";

const STORAGE_KEY = "t3code:custom-global-thread-details-inline:v1";
const FEATURE_ID = "global-thread-details-toggle";

let globalInlineOpen: boolean = loadInitialGlobalInlineOpen();

function loadInitialGlobalInlineOpen(): boolean {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(STORAGE_KEY) : null;
    if (raw === "false") return false;
    if (raw === "true") return true;
  } catch {}
  return true;
}

function persistGlobalInlineOpen(open: boolean): void {
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, open ? "true" : "false");
    }
  } catch {}
}

/**
 * Returns the shared inline Thread Details visibility when the feature is
 * active, or `null` when Stock/per-thread behavior should be used.
 */
export function getGlobalThreadDetailsInlineOpen(): boolean | null {
  if (!isCustomFeatureActive(FEATURE_ID)) return null;
  return globalInlineOpen;
}

/**
 * Updates the shared inline Thread Details visibility when the feature is
 * active. Returns the new boolean if handled globally, or `null` otherwise.
 */
export function setGlobalThreadDetailsInlineOpen(open: boolean): boolean | null {
  if (!isCustomFeatureActive(FEATURE_ID)) return null;
  globalInlineOpen = open;
  persistGlobalInlineOpen(open);
  return globalInlineOpen;
}

/**
 * Toggles the shared inline Thread Details visibility when the feature is
 * active. Returns the new boolean if handled globally, or `null` otherwise.
 */
export function toggleGlobalThreadDetailsInlineOpen(): boolean | null {
  if (!isCustomFeatureActive(FEATURE_ID)) return null;
  globalInlineOpen = !globalInlineOpen;
  persistGlobalInlineOpen(globalInlineOpen);
  return globalInlineOpen;
}

export function resetGlobalThreadDetailsInlineForTests(): void {
  globalInlineOpen = true;
  try {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {}
}
