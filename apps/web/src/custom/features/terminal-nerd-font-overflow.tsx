import { setGhosttyPuaIconOverflow } from "@t3tools/terminal-ghostty/renderer";
import { useLayoutEffect } from "react";

/**
 * Allows Nerd Font (Private Use Area) icons in the Ghostty Canvas renderer to
 * span a trailing blank cell instead of being horizontally squished into 1 cell
 * or shifting subsequent text in same-color runs.
 */
export function TerminalNerdFontOverflowFeature() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- toggles the module-level Ghostty renderer flag before paint and restores Stock behavior on unmount
  useLayoutEffect(() => {
    setGhosttyPuaIconOverflow(true);
    return () => {
      setGhosttyPuaIconOverflow(false);
    };
  }, []);

  return null;
}
