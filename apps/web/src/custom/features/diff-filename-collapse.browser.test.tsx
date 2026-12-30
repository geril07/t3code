import "~/index.css";
import { useEffect, useRef } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { getDiffHeaderClickAction } from "../../components/diffs/diffHeaderClick";
import { render } from "../../../test/render";
import { useCustomFeaturesStore } from "../features";
import { enableCustomModeInTests } from "../testing";
import {
  DiffFilenameCollapseFeature,
  getCustomDiffOpenInTabMenuItem,
} from "./diff-filename-collapse";

function DiffHeaderHostFixture(props: {
  readonly onOpen: (filePath: string) => void;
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
          if (action?.type === "open") props.onOpen(action.filePath);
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

  it("collapses on plain left-click and opens on Ctrl/Cmd+Click", async () => {
    const onOpen = vi.fn();
    const onToggle = vi.fn();
    await using screen = await render(
      <DiffHeaderHostFixture onOpen={onOpen} onToggle={onToggle} />,
    );

    const host = screen.container.querySelector("[data-testid='diff-host']");
    const title = host?.shadowRoot?.querySelector<HTMLElement>("[data-title]");
    expect(title).not.toBeNull();

    title!.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, button: 0 }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();

    title!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, button: 0, ctrlKey: true }),
    );
    expect(onOpen).toHaveBeenCalledWith("src/app.ts");
    expect(onToggle).toHaveBeenCalledTimes(1);

    title!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, button: 0, metaKey: true }),
    );
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("returns Open in tab context menu item only when feature is active and callback is provided", () => {
    const onOpenInTab = vi.fn();
    expect(getCustomDiffOpenInTabMenuItem(onOpenInTab)).toEqual([
      { id: "open-in-tab", label: "Open in tab" },
    ]);
    expect(getCustomDiffOpenInTabMenuItem(undefined)).toEqual([]);

    useCustomFeaturesStore.getState().setFeatureEnabled("diff-filename-collapse", false);
    expect(getCustomDiffOpenInTabMenuItem(onOpenInTab)).toEqual([]);

    useCustomFeaturesStore.getState().setFeatureEnabled("diff-filename-collapse", true);
    useCustomFeaturesStore.getState().setStockMode(true);
    expect(getCustomDiffOpenInTabMenuItem(onOpenInTab)).toEqual([]);
  });
});
