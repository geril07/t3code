/* oxlint-disable t3code/no-untranslated-copy -- custom fork UI stays English-only to avoid i18n catalog churn */
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { useEffect } from "react";
import { isCustomFeatureActive } from "../features";

function isElement(node: unknown): node is Element {
  return typeof node === "object" && node !== null && "nodeType" in node && node.nodeType === 1;
}

export function getCustomDiffOpenInTabMenuItem(
  onOpenInTab?: () => void,
): readonly ContextMenuItem<"open-in-tab">[] {
  if (!onOpenInTab || !isCustomFeatureActive("diff-filename-collapse")) {
    return [];
  }
  return [{ id: "open-in-tab", label: "Open in tab" }];
}

/**
 * #4: Intercept plain left-clicks on diff filenames inside DiffPanel so they toggle
 * collapse instead of opening the file. Ctrl/Cmd+Click still opens the file in a tab,
 * and right-click gains an "Open in tab" entry alongside Open / Reveal.
 */
export function DiffFilenameCollapseFeature() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches and cleans up the window capture listener for diff filename clicks
  useEffect(() => {
    const onClickCapture = (event: MouseEvent) => {
      if (event.button !== 0 || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey) return;
      const path = event.composedPath().filter(isElement);
      if (path.some((node) => node.matches("button, a"))) return;

      const hasTitle = path.some((node) => node.hasAttribute("data-title"));
      if (!hasTitle) return;

      const header = path.find((node) => node.hasAttribute("data-diffs-header"));
      if (!header) return;

      const root = header.getRootNode();
      if (!("host" in root) || !isElement(root.host)) return;
      // Scope to DiffPanel (PR Code tab already collapses on filename click and lacks copy-path).
      if (!root.host.querySelector("[data-diff-copy-path]")) return;

      const collapseButton = root.host.querySelector<HTMLButtonElement>("[data-diff-file-key]");
      if (!collapseButton) return;

      event.preventDefault();
      event.stopPropagation();
      collapseButton.click();
    };

    window.addEventListener("click", onClickCapture, true);
    return () => {
      window.removeEventListener("click", onClickCapture, true);
    };
  }, []);

  return null;
}
