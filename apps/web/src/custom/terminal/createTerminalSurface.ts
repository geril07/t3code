import type { GhosttyTerminalSurfaceOptions } from "@t3tools/terminal-ghostty/surface";
import type { TerminalSurfaceLike } from "./XtermTerminalSurface";

export type { TerminalSurfaceLike };

/** Dynamically loads the xterm.js (+ WebGL) surface so Stock/Ghostty mode pays zero bundle cost. */
export async function createCustomTerminalSurface(
  mount: HTMLElement,
  options: GhosttyTerminalSurfaceOptions,
): Promise<TerminalSurfaceLike> {
  const { XtermTerminalSurface } = await import("./XtermTerminalSurface");
  return XtermTerminalSurface.create(mount, options);
}
