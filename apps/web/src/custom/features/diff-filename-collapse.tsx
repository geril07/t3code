/* oxlint-disable t3code/no-untranslated-copy -- custom fork UI stays English-only to avoid i18n catalog churn */
import { projectPanelPath } from "@t3tools/client-runtime/project-entry-path";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { useEffect } from "react";
import { openFileInPreviewDialog } from "../../components/files/FilePreviewDialog";
import { resolveDiffPathForWorkspace } from "../../diffFileActions";
import { isCustomFeatureActive } from "../features";

export type CustomDiffOpenTarget = "dialog" | "tab";

export interface CustomDiffContextMenuCallbacks {
  readonly onOpenInDialog?: () => void;
  readonly onOpenInTab?: () => void;
}

function isElement(node: unknown): node is Element {
  return typeof node === "object" && node !== null && "nodeType" in node && node.nodeType === 1;
}

function findDiffPanelFilenameHost(event: MouseEvent): Element | null {
  const path = event.composedPath().filter(isElement);
  if (path.some((node) => node.matches("button, a"))) return null;

  const hasTitle = path.some((node) => node.hasAttribute("data-title"));
  if (!hasTitle) return null;

  const header = path.find((node) => node.hasAttribute("data-diffs-header"));
  if (!header) return null;

  const root = header.getRootNode();
  if (!("host" in root) || !isElement(root.host)) return null;
  // Scope to DiffPanel (PR Code tab already collapses on filename click and lacks copy-path).
  if (!root.host.querySelector("[data-diff-copy-path]")) return null;
  return root.host;
}

export function getCustomDiffClickTarget(event: MouseEvent): CustomDiffOpenTarget {
  if (!isCustomFeatureActive("diff-filename-collapse")) return "tab";
  if ((event.metaKey || event.ctrlKey) && !event.shiftKey) return "dialog";
  return "tab";
}

export function getCustomDiffMiddleClickFilePath(event: MouseEvent): string | null {
  if (event.button !== 1 || event.defaultPrevented) return null;
  if (!isCustomFeatureActive("diff-filename-collapse")) return null;
  const path = event.composedPath().filter(isElement);
  if (path.some((node) => node.matches("button, a"))) return null;
  return path.find((node) => node.hasAttribute("data-title"))?.textContent || null;
}

export function tryOpenCustomDiffFileInDialog(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly filePath: string;
  readonly activeCwd: string | undefined;
  readonly repositoryRoot?: string | undefined;
}): boolean {
  if (!input.threadRef) return false;
  const workspaceFilePath = resolveDiffPathForWorkspace({
    filePath: input.filePath,
    workspaceRoot: input.activeCwd,
    repositoryRoot: input.repositoryRoot,
  });
  if (!workspaceFilePath) return false;
  openFileInPreviewDialog(input.threadRef, projectPanelPath(workspaceFilePath));
  return true;
}

export type CustomDiffContextMenuAction = "open-in-dialog" | "open-in-tab";

export function getCustomDiffContextMenuItems(
  callbacks: CustomDiffContextMenuCallbacks,
): readonly ContextMenuItem<CustomDiffContextMenuAction>[] {
  if (!isCustomFeatureActive("diff-filename-collapse")) {
    return [];
  }
  const items: ContextMenuItem<CustomDiffContextMenuAction>[] = [];
  if (callbacks.onOpenInDialog) {
    items.push({ id: "open-in-dialog", label: "Open in dialog" });
  }
  if (callbacks.onOpenInTab) {
    items.push({ id: "open-in-tab", label: "Open in tab" });
  }
  return items;
}

export function handleCustomDiffContextMenuClick(
  clicked: string,
  callbacks: CustomDiffContextMenuCallbacks,
): clicked is CustomDiffContextMenuAction {
  if (clicked === "open-in-dialog") {
    callbacks.onOpenInDialog?.();
    return true;
  }
  if (clicked === "open-in-tab") {
    callbacks.onOpenInTab?.();
    return true;
  }
  return false;
}

/**
 * #4: Intercept plain left-clicks on diff filenames inside DiffPanel so they toggle
 * collapse instead of opening the file. Ctrl/Cmd+Click opens the file in a preview dialog,
 * middle-click or Ctrl/Cmd+Shift+Click opens it in a right-panel tab, and right-click
 * offers explicit "Open in dialog" and "Open in tab" entries.
 */
export function DiffFilenameCollapseFeature() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches and cleans up window capture listeners for diff filename clicks
  useEffect(() => {
    const onClickCapture = (event: MouseEvent) => {
      if (event.button !== 0 || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey) return;

      const host = findDiffPanelFilenameHost(event);
      if (!host) return;

      const collapseButton = host.querySelector<HTMLButtonElement>("[data-diff-file-key]");
      if (!collapseButton) return;

      event.preventDefault();
      event.stopPropagation();
      collapseButton.click();
    };

    const onMouseDownCapture = (event: MouseEvent) => {
      if (event.button !== 1 || event.defaultPrevented) return;
      if (!findDiffPanelFilenameHost(event)) return;
      // Prevent Chromium middle-click autoscroll before auxclick opens the file in a tab.
      event.preventDefault();
    };

    window.addEventListener("click", onClickCapture, true);
    window.addEventListener("mousedown", onMouseDownCapture, true);
    return () => {
      window.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("mousedown", onMouseDownCapture, true);
    };
  }, []);

  return null;
}
