import "~/index.css";
import { useEffect, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import {
  dispatchCommandPalette,
  useCommandPaletteMount,
  useCommandPaletteStore,
} from "../../commandPaletteStore";
import { CommandDialog, CommandDialogPopup } from "../../components/ui/command";
import { installCommandPaletteCommands } from "../../shortcuts/commandPaletteCommands";
import { render } from "../../../test/render";
import { enableCustomModeInTests } from "../testing";
import { CommandPaletteDirectEscapeFeature } from "./command-palette-direct-escape";

const KEYBINDINGS = compileResolvedKeybindingsConfig([
  { key: "mod+k", command: "commandPalette.toggle" },
  { key: "mod+p", command: "filePicker.toggle" },
  { key: "mod+shift+f", command: "projectSearch.toggle" },
  { key: "mod+alt+a", command: "theme.select" },
]);

function UpstreamPaletteShortcuts() {
  const router = useRouter();
  useEffect(
    () => installCommandPaletteCommands(router, { keybindings: () => KEYBINDINGS }),
    [router],
  );
  return null;
}

function PaletteHostFixture(props: { readonly initialDepth?: number }) {
  useCommandPaletteMount();
  const state = useCommandPaletteStore();
  const [depth, setDepth] = useState(props.initialDepth ?? 0);

  return (
    <>
      <UpstreamPaletteShortcuts />
      <CommandDialog
        open={state.open}
        onOpenChange={(open, eventDetails) => {
          if (!open && eventDetails.reason === "escape-key" && eventDetails.event.repeat) {
            eventDetails.cancel();
            return;
          }
          if (!open && eventDetails.reason === "escape-key" && state.mode !== "command") {
            eventDetails.cancel();
            dispatchCommandPalette({ _tag: "BackToCommand" });
            return;
          }
          if (
            !open &&
            eventDetails.reason === "escape-key" &&
            state.mode === "command" &&
            depth > 0
          ) {
            eventDetails.cancel();
            setDepth((current) => Math.max(0, current - 1));
            return;
          }
          dispatchCommandPalette({ _tag: "SetOpen", open });
        }}
      >
        <CommandDialogPopup
          aria-label="Command palette"
          data-command-palette="true"
          data-palette-mode={state.mode}
        >
          <div data-slot="autocomplete-start-addon">
            {state.mode === "command" && depth > 0 ? (
              <button
                type="button"
                aria-label="Back"
                onClick={() => setDepth((d) => Math.max(0, d - 1))}
              >
                Back
              </button>
            ) : (
              <span>Search</span>
            )}
          </div>
          <input data-testid="palette-input" />
          <output data-testid="palette-depth">{depth}</output>
        </CommandDialogPopup>
      </CommandDialog>
      <CommandPaletteDirectEscapeFeature />
    </>
  );
}

function resetPaletteStore() {
  useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
}

describe("CommandPaletteDirectEscapeFeature", () => {
  enableCustomModeInTests();

  it("closes direct-opened file search and content search on Escape without falling back to command palette", async () => {
    resetPaletteStore();
    await using _screen = await render(<PaletteHostFixture />, { router: "/" });

    // Direct Ctrl+P (ToggleMode files, no parentSearch) -> Escape closes directly
    dispatchCommandPalette({ _tag: "ToggleMode", mode: "files" });
    expect(useCommandPaletteStore.getState()).toMatchObject({ open: true, mode: "files" });

    await userEvent.keyboard("{Escape}");
    expect(useCommandPaletteStore.getState().open).toBe(false);

    // Direct Ctrl+Shift+F (ToggleMode content, no parentSearch) -> Escape closes directly
    dispatchCommandPalette({ _tag: "ToggleMode", mode: "content" });
    expect(useCommandPaletteStore.getState()).toMatchObject({ open: true, mode: "content" });

    await userEvent.keyboard("{Escape}");
    expect(useCommandPaletteStore.getState().open).toBe(false);
  });

  it("keeps Escape stepping back to command palette when file/content search was opened from inside Ctrl+K", async () => {
    resetPaletteStore();
    await using _screen = await render(<PaletteHostFixture />, { router: "/" });

    dispatchCommandPalette({
      _tag: "OpenChildSearch",
      mode: "files",
      context: { query: "go to", linkedThreadSearch: null },
    });
    expect(useCommandPaletteStore.getState()).toMatchObject({ open: true, mode: "files" });

    await userEvent.keyboard("{Escape}");
    expect(useCommandPaletteStore.getState()).toMatchObject({
      open: true,
      mode: "command",
      restoredSearch: { query: "go to", linkedThreadSearch: null },
    });
  });

  it("closes direct-opened new-thread-in and change-theme pickers on Escape", async () => {
    resetPaletteStore();
    await using _screen = await render(<PaletteHostFixture initialDepth={1} />, { router: "/" });

    dispatchCommandPalette({ _tag: "OpenNewThreadIn" });
    expect(useCommandPaletteStore.getState()).toMatchObject({
      open: true,
      mode: "command",
      openIntent: { kind: "new-thread-in" },
    });

    await userEvent.keyboard("{Escape}");
    expect(useCommandPaletteStore.getState().open).toBe(false);

    dispatchCommandPalette({ _tag: "OpenChangeTheme" });
    expect(useCommandPaletteStore.getState()).toMatchObject({
      open: true,
      mode: "command",
      openIntent: { kind: "change-theme" },
    });

    await userEvent.keyboard("{Escape}");
    expect(useCommandPaletteStore.getState().open).toBe(false);
  });

  it("steps back through inner add-project views on Escape and closes when leaving the entry view", async () => {
    resetPaletteStore();
    await using _screen = await render(<PaletteHostFixture initialDepth={2} />, { router: "/" });

    dispatchCommandPalette({ _tag: "OpenAddProject" });
    await expect.element(page.getByTestId("palette-input")).toBeVisible();
    (page.getByTestId("palette-input").element() as HTMLInputElement).focus();

    // First Escape steps from depth 2 -> depth 1 and keeps the dialog open
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByTestId("palette-depth")).toHaveTextContent("1");
    expect(useCommandPaletteStore.getState().open).toBe(true);

    // Second Escape leaves the entry view (depth 1 -> 0) and closes directly
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => useCommandPaletteStore.getState().open).toBe(false);
  });

  it("keeps Escape stepping back to root command palette for submenus opened from Ctrl+K", async () => {
    resetPaletteStore();
    await using _screen = await render(<PaletteHostFixture initialDepth={1} />, { router: "/" });

    // Opened via Ctrl+K (openIntent is null)
    dispatchCommandPalette({ _tag: "SetOpen", open: true });
    await expect.element(page.getByTestId("palette-input")).toBeVisible();
    (page.getByTestId("palette-input").element() as HTMLInputElement).focus();

    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByTestId("palette-depth")).toHaveTextContent("0");
    expect(useCommandPaletteStore.getState().open).toBe(true);
  });
});
