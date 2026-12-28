import { useEffect } from "react";

function isElement(node: unknown): node is Element {
  return typeof node === "object" && node !== null && "nodeType" in node && node.nodeType === 1;
}

/**
 * #4: Intercept left-clicks on diff filenames inside DiffPanel so they toggle
 * collapse instead of opening the file. Right-click Open / Reveal stays intact
 * because only `click` is intercepted and `[data-title]` keeps pointer events.
 */
export function DiffFilenameCollapseFeature() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attaches and cleans up the window capture listener for diff filename clicks
  useEffect(() => {
    const onClickCapture = (event: MouseEvent) => {
      if (event.button !== 0 || event.defaultPrevented) return;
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
