import "~/index.css";
import { useEffect, useRef } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { getDiffHeaderClickAction } from "../../components/diffs/diffHeaderClick";
import { render } from "../../../test/render";
import { useCustomFeaturesStore } from "../features";
import { enableCustomModeInTests } from "../testing";
import {
  type CustomDiffOpenTarget,
  DiffFilenameCollapseFeature,
  getCustomDiffClickTarget,
  getCustomDiffContextMenuItems,
  getCustomDiffMiddleClickFilePath,
  handleCustomDiffContextMenuClick,
} from "./diff-filename-collapse";

function DiffHeaderHostFixture(props: {
  readonly onOpen: (filePath: string, target: CustomDiffOpenTarget) => void;
  readonly onToggle: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || host.shadowRoot) return;
    const shadow = host.attachShadow({ mode: "open" });
    const header = document.createElement("div");
    header.setAttribute("data-diffs-header", "");
    const title = document.createElement("span");
    title.setAttribute("data-title", "");
    title.textContent = "src/app.ts";
    header.append(title);
    shadow.append(header);
  }, []);

  return (
    <>
      <DiffFilenameCollapseFeature />
      <div
        onClickCapture={(event) => {
          const action = getDiffHeaderClickAction(event.nativeEvent);
          if (action?.type === "open") {
            props.onOpen(action.filePath, getCustomDiffClickTarget(event.nativeEvent));
          }
        }}
        onAuxClickCapture={(event) => {
          const filePath = getCustomDiffMiddleClickFilePath(event.nativeEvent);
          if (!filePath) return;
          event.preventDefault();
          props.onOpen(filePath, "tab");
        }}
      >
        <div ref={hostRef} data-testid="diff-host">
          <button type="button" data-diff-file-key="file-1" onClick={props.onToggle}>
            Toggle
          </button>
          <span data-diff-copy-path="">Copy</span>
        </div>
      </div>
    </>
  );
}

describe("DiffFilenameCollapseFeature", () => {
  enableCustomModeInTests();

  it("collapses on plain click, opens dialog on Ctrl/Cmd+Click, and opens tab on Ctrl/Cmd+Shift+Click or middle-click", async () => {
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    await using screen = await render(
      <DiffHeaderHostFixture onOpen={onOpen} onToggle={onToggle} />,
    );

    const host = screen.container.querySelector("[data-testid='diff-host']");
    const title = host?.shadowRoot?.querySelector<HTMLElement>("[data-title]");
    expect(title).not.toBeNull();

    // Plain left-click collapses.
    title!.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, button: 0 }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();

    // Ctrl/Cmd+Click opens in dialog.
    title!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, button: 0, ctrlKey: true }),
    );
    expect(onOpen).toHaveBeenNthCalledWith(1, "src/app.ts", "dialog");

    title!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, button: 0, metaKey: true }),
    );
    expect(onOpen).toHaveBeenNthCalledWith(2, "src/app.ts", "dialog");

    // Ctrl/Cmd+Shift+Click opens in tab.
    title!.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        composed: true,
        button: 0,
        ctrlKey: true,
        shiftKey: true,
      }),
    );
    expect(onOpen).toHaveBeenNthCalledWith(3, "src/app.ts", "tab");

    // Middle-click mousedown is prevented (avoids autoscroll) and auxclick opens in tab.
    const middleDown = new MouseEvent("mousedown", {
      bubbles: true,
      composed: true,
      cancelable: true,
      button: 1,
    });
    title!.dispatchEvent(middleDown);
    expect(middleDown.defaultPrevented).toBe(true);

    title!.dispatchEvent(
      new MouseEvent("auxclick", { bubbles: true, composed: true, cancelable: true, button: 1 }),
    );
    expect(onOpen).toHaveBeenNthCalledWith(4, "src/app.ts", "tab");
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("exposes Open in dialog and Open in tab context menu items only when active", () => {
    const onOpenInDialog = vi.fn();
    const onOpenInTab = vi.fn();
    const callbacks = { onOpenInDialog, onOpenInTab };

    expect(getCustomDiffContextMenuItems(callbacks)).toEqual([
      { id: "open-in-dialog", label: "Open in dialog" },
      { id: "open-in-tab", label: "Open in tab" },
    ]);
    expect(getCustomDiffContextMenuItems({})).toEqual([]);

    expect(handleCustomDiffContextMenuClick("open-in-dialog", callbacks)).toBe(true);
    expect(onOpenInDialog).toHaveBeenCalledTimes(1);
    expect(handleCustomDiffContextMenuClick("open-in-tab", callbacks)).toBe(true);
    expect(onOpenInTab).toHaveBeenCalledTimes(1);
    expect(handleCustomDiffContextMenuClick("copy-file", callbacks)).toBe(false);

    useCustomFeaturesStore.getState().setFeatureEnabled("diff-filename-collapse", false);
    expect(getCustomDiffContextMenuItems(callbacks)).toEqual([]);

    useCustomFeaturesStore.getState().setFeatureEnabled("diff-filename-collapse", true);
    useCustomFeaturesStore.getState().setStockMode(true);
    expect(getCustomDiffContextMenuItems(callbacks)).toEqual([]);
  });
});
