import { isCustomFeatureActive } from "../features";

const FEATURE_ID = "terminal-ctrl-v-paste";

/**
 * Matches plain `Ctrl+V` on non-macOS platforms when the custom
 * `terminal-ctrl-v-paste` feature is active so both Ghostty and xterm.js
 * paste from the clipboard instead of sending `^V` to the PTY.
 */
export function isCustomTerminalCtrlVPasteEvent(
  event: Pick<KeyboardEvent, "altKey" | "code" | "ctrlKey" | "metaKey" | "shiftKey">,
  platform = typeof navigator !== "undefined" ? navigator.platform : "",
): boolean {
  if (!isCustomFeatureActive(FEATURE_ID)) return false;
  if (/mac/i.test(platform)) return false;
  return (
    event.code === "KeyV" && event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey
  );
}
