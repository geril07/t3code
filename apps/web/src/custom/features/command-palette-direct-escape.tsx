import { useEffect } from "react";

import {
  dispatchCommandPalette,
  isCommandPaletteMounted,
  useCommandPaletteStore,
} from "../../commandPaletteStore";
import type { CommandPaletteUiState } from "../../components/CommandPalette.logic";
import { registerCommands } from "../../shortcuts/dispatcher";

const PALETTE_POPUP_SELECTOR = '[data-command-palette="true"]';
const SUBMENU_BACK_BUTTON_SELECTOR = '[data-slot="autocomplete-start-addon"] button';

export type DirectEscapeAction = "close" | "watch-add-project-root" | "passthrough";

export function resolveCommandPaletteEscapeAction(
  state: Pick<CommandPaletteUiState, "open" | "mode" | "openIntent" | "parentSearch">,
): DirectEscapeAction {
  if (!state.open) return "passthrough";

  // Direct-opened file picker (Ctrl+P) or project content search (Ctrl+Shift+F)
  // has no parentSearch; ones opened from inside Ctrl+K set parentSearch.
  if (state.mode !== "command") {
    return state.parentSearch === undefined ? "close" : "passthrough";
  }

  switch (state.openIntent?.kind) {
    case "new-thread-in":
    case "change-theme":
      return "close";
    case "add-project":
      // Add-project can push inner sub-steps (environment -> source -> clone/browse);
      // let Escape step back through inner views and close once it leaves the entry view.
      return "watch-add-project-root";
    default:
      return "passthrough";
  }
}

function hasSubmenuBackButton(popup: Element): boolean {
  return popup.querySelector(SUBMENU_BACK_BUTTON_SELECTOR) !== null;
}

function isImeComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

/**
 * Closes direct-opened command palette dialogs (Ctrl+P file search, Ctrl+Shift+F
 * content search, New Thread project picker, Change Theme, and Add Project at its
 * entry step) directly on Escape instead of falling back to the root Command Palette.
 * Dialogs opened from inside Ctrl+K keep upstream's step-back behavior.
 */
export function CommandPaletteDirectEscapeFeature() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- installs and tears down a capture-phase Escape handler and transient MutationObserver for command palette close behavior
  useEffect(() => {
    let activeObserver: MutationObserver | null = null;
    let activeFrameId: number | null = null;

    const cleanupPendingWatch = () => {
      if (activeObserver !== null) {
        activeObserver.disconnect();
        activeObserver = null;
      }
      if (activeFrameId !== null) {
        cancelAnimationFrame(activeFrameId);
        activeFrameId = null;
      }
    };

    const watchAddProjectReturnToRoot = (session: number) => {
      cleanupPendingWatch();
      const popup = document.querySelector<HTMLElement>(PALETTE_POPUP_SELECTOR);
      if (!popup || !hasSubmenuBackButton(popup)) return;

      const closeIfPoppedToRoot = () => {
        if (hasSubmenuBackButton(popup)) return;
        cleanupPendingWatch();
        const current = useCommandPaletteStore.getState();
        if (current.open && current.mode === "command" && current.session === session) {
          dispatchCommandPalette({ _tag: "SetOpen", open: false });
        }
      };

      activeObserver = new MutationObserver(closeIfPoppedToRoot);
      activeObserver.observe(popup, { childList: true, subtree: true });
      activeFrameId = requestAnimationFrame(() => {
        activeFrameId = null;
        closeIfPoppedToRoot();
        cleanupPendingWatch();
      });
    };

    const dispose = registerCommands(
      {},
      {
        capture: true,
        when: (event) => isCommandPaletteMounted() && !isImeComposing(event),
        onKeyDown: (event) => {
          if (event.key !== "Escape") return false;
          const state = useCommandPaletteStore.getState();
          const action = resolveCommandPaletteEscapeAction(state);

          if (action === "close") {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) {
              dispatchCommandPalette({ _tag: "SetOpen", open: false });
            }
            return true;
          }

          if (action === "watch-add-project-root") {
            if (!event.repeat) {
              watchAddProjectReturnToRoot(state.session);
            }
            return false;
          }

          return false;
        },
      },
    );

    return () => {
      cleanupPendingWatch();
      dispose();
    };
  }, []);

  return null;
}
