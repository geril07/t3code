import "~/index.css";
import { Plus, SquareSplitHorizontal, SquareSplitVertical, Trash2 } from "lucide-react";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { render } from "../../../test/render";
import { enableCustomModeInTests } from "../testing";
import { TerminalToolbarHeaderDockFeature } from "./terminal-toolbar-header-dock";

function RightPanelTerminalFixture({
  onSplitH,
  onSplitV,
  onNew,
  onClose,
}: {
  readonly onSplitH: () => void;
  readonly onSplitV: () => void;
  readonly onNew: () => void;
  readonly onClose: () => void;
}) {
  const [hasSplits, setHasSplits] = useState(false);
  const [hiddenSurface, setHiddenSurface] = useState(false);

  return (
    <div>
      <TerminalToolbarHeaderDockFeature />
      <button type="button" data-testid="toggle-splits" onClick={() => setHasSplits((v) => !v)}>
        Toggle splits
      </button>
      <button type="button" data-testid="toggle-hidden" onClick={() => setHiddenSurface((v) => !v)}>
        Toggle hidden
      </button>
      <div className="flex h-80 w-[520px] flex-col">
        <div data-right-panel-tabbar className="flex h-10 items-center gap-1 pr-28">
          <div data-testid="tab-strip" className="flex min-w-0 flex-1 items-center">
            <span>Terminal</span>
          </div>
        </div>
        <div
          className={
            hiddenSurface
              ? "pointer-events-none invisible flex flex-1 flex-col"
              : "flex flex-1 flex-col"
          }
          inert={hiddenSurface}
        >
          <aside
            data-thread-terminal-drawer
            data-terminal-owner="right-panel"
            className="relative flex flex-1 flex-col"
          >
            {!hasSplits ? (
              <div className="pointer-events-none absolute right-2 top-2 z-20">
                <div className="pointer-events-auto inline-flex items-center">
                  <button type="button" aria-label="Split terminal right" onClick={onSplitH}>
                    <SquareSplitHorizontal className="size-3.25" />
                  </button>
                  <button type="button" aria-label="Split terminal down" onClick={onSplitV}>
                    <SquareSplitVertical className="size-3.25" />
                  </button>
                  <Popover>
                    <PopoverTrigger
                      openOnHover
                      render={
                        <button type="button" aria-label="New terminal" onClick={onNew}>
                          <Plus className="size-3.25" />
                        </button>
                      }
                    />
                    <PopoverPopup tooltipStyle side="bottom">
                      New Terminal (Ctrl+Alt+N)
                    </PopoverPopup>
                  </Popover>
                  <button type="button" aria-label="Close terminal" onClick={onClose}>
                    <Trash2 className="size-3.25" />
                  </button>
                </div>
              </div>
            ) : null}
            <div className="flex-1">Terminal canvas</div>
          </aside>
        </div>
      </div>
    </div>
  );
}

describe("terminal-toolbar-header-dock (browser)", () => {
  enableCustomModeInTests();

  it("docks single-terminal buttons into right-panel tabbar and forwards clicks", async () => {
    const onSplitH = vi.fn();
    const onSplitV = vi.fn();
    const onNew = vi.fn();
    const onClose = vi.fn();

    await using screen = await render(
      <RightPanelTerminalFixture
        onSplitH={onSplitH}
        onSplitV={onSplitV}
        onNew={onNew}
        onClose={onClose}
      />,
    );

    const tabbar = screen.container.querySelector<HTMLElement>("[data-right-panel-tabbar]")!;
    await vi.waitFor(() => {
      const dock = tabbar.querySelector("[data-custom-terminal-header-dock]");
      expect(dock).not.toBeNull();
      expect(dock?.querySelectorAll("button")).toHaveLength(4);
    });

    const dockButtons = Array.from(
      tabbar.querySelectorAll<HTMLButtonElement>("[data-custom-terminal-header-dock] button"),
    );
    expect(dockButtons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Split terminal right",
      "Split terminal down",
      "New terminal",
      "Close terminal",
    ]);

    dockButtons[0]!.click();
    dockButtons[1]!.click();
    dockButtons[2]!.click();
    dockButtons[3]!.click();
    expect(onSplitH).toHaveBeenCalledTimes(1);
    expect(onSplitV).toHaveBeenCalledTimes(1);
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Ghost PopoverPopup from the hidden TerminalActionButton must not stay open.
    await vi.waitFor(() => {
      expect(document.querySelector('[data-slot="popover-popup"]')).toBeNull();
    });
  });

  it("removes docked buttons when splits open or when terminal surface is inactive", async () => {
    await using screen = await render(
      <RightPanelTerminalFixture
        onSplitH={vi.fn()}
        onSplitV={vi.fn()}
        onNew={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    const tabbar = screen.container.querySelector<HTMLElement>("[data-right-panel-tabbar]")!;
    await vi.waitFor(() => {
      expect(tabbar.querySelector("[data-custom-terminal-header-dock]")).not.toBeNull();
    });

    // Opening splits removes the floating toolbar -> dock disappears.
    screen.container.querySelector<HTMLButtonElement>('[data-testid="toggle-splits"]')!.click();
    await vi.waitFor(() => {
      expect(tabbar.querySelector("[data-custom-terminal-header-dock]")).toBeNull();
    });

    // Returning to single terminal restores the dock.
    screen.container.querySelector<HTMLButtonElement>('[data-testid="toggle-splits"]')!.click();
    await vi.waitFor(() => {
      expect(tabbar.querySelector("[data-custom-terminal-header-dock]")).not.toBeNull();
    });

    // Hiding the terminal tab (inert + invisible) removes the dock.
    screen.container.querySelector<HTMLButtonElement>('[data-testid="toggle-hidden"]')!.click();
    await vi.waitFor(() => {
      expect(tabbar.querySelector("[data-custom-terminal-header-dock]")).toBeNull();
    });
  });
});
