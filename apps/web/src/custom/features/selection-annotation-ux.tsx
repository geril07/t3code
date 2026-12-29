/* oxlint-disable t3code/no-untranslated-copy -- custom fork UI stays English-only to avoid i18n catalog churn */
import type { ReactElement } from "react";

import { dismissChatOverlaysIn } from "~/components/chat/dismissChatOverlaysIn";
import { toastManager } from "~/components/ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";
import { FILE_PREVIEW_DIALOG_ID } from "~/lib/previewFocus";

import { useCustomFeatureActive } from "../features";

export const SELECTION_ANNOTATION_UX_FEATURE_ID = "selection-annotation-ux";
export const CUSTOM_CHAT_COMMENT_LABEL = "Comment";

export function useSelectionAnnotationUxActive(): boolean {
  return useCustomFeatureActive(SELECTION_ANNOTATION_UX_FEATURE_ID);
}

export function findContainingFileDialog(container: HTMLElement | null): HTMLElement | null {
  if (!container) return null;
  return container.closest<HTMLElement>(`#${FILE_PREVIEW_DIALOG_ID}`);
}

export function handleCustomFileQuote(input: {
  readonly container: HTMLElement | null;
  readonly view: Window;
  readonly shiftKey: boolean;
  readonly quote: () => void;
}): void {
  const dialogPopup = findContainingFileDialog(input.container);
  input.quote();

  if (dialogPopup && !input.shiftKey) {
    // Keep focus inside the open file dialog so typing/Escape stays in the modal rather
    // than landing in the hidden chat composer behind it.
    const restoreDialogFocus = () => {
      if (!dialogPopup.isConnected) return;
      const active = dialogPopup.ownerDocument.activeElement;
      if (active && dialogPopup.contains(active)) return;
      if (!dialogPopup.hasAttribute("tabindex")) {
        dialogPopup.tabIndex = -1;
      }
      dialogPopup.focus({ preventScroll: true });
    };
    restoreDialogFocus();
    queueMicrotask(restoreDialogFocus);
    input.view.requestAnimationFrame(restoreDialogFocus);
    toastManager.add({
      type: "info",
      title: "Quoted in draft",
    });
    return;
  }

  dismissChatOverlaysIn(input.view);
}

export function FileModalQuoteTooltip({
  enabled,
  children,
}: {
  readonly enabled: boolean;
  readonly children: ReactElement;
}) {
  if (!enabled) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup side="top">Shift+Click to jump to chat</TooltipPopup>
    </Tooltip>
  );
}
