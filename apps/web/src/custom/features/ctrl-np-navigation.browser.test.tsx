import "~/index.css";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { Command, CommandInput, CommandItem, CommandList } from "../../components/ui/command";
import { render } from "../../../test/render";
import { enableCustomModeInTests } from "../testing";
import { CtrlNpNavigationFeature } from "./ctrl-np-navigation";

interface CommandOption {
  readonly value: string;
  readonly label: string;
}

const COMMAND_ITEMS: readonly CommandOption[] = [
  { value: "alpha", label: "Alpha" },
  { value: "beta", label: "Beta" },
  { value: "gamma", label: "Gamma" },
];

function dispatchKey(
  target: EventTarget,
  init: KeyboardEventInit & { readonly key: string; readonly code?: string },
): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    composed: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

function CommandFixture() {
  const [highlighted, setHighlighted] = useState<string | null>(null);
  return (
    <div data-slot="command-dialog-popup">
      <CtrlNpNavigationFeature />
      <Command
        autoHighlight="always"
        items={COMMAND_ITEMS}
        onItemHighlighted={(item) =>
          setHighlighted((item as CommandOption | undefined)?.value ?? null)
        }
      >
        <CommandInput data-testid="command-input" placeholder="Search" />
        <CommandList>
          {(item: CommandOption) => (
            <CommandItem key={item.value} value={item}>
              {item.label}
            </CommandItem>
          )}
        </CommandList>
      </Command>
      <output data-testid="highlighted-value">{highlighted ?? "none"}</output>
    </div>
  );
}

describe("CtrlNpNavigationFeature", () => {
  enableCustomModeInTests();

  it("navigates a Base UI Command list with Ctrl+N / Ctrl+P including non-Latin key layouts", async () => {
    const bubbleCtrl = vi.fn();
    window.addEventListener("keydown", bubbleCtrl);
    try {
      await using screen = await render(<CommandFixture />);
      const input = screen.getByTestId("command-input").element() as HTMLInputElement;
      const output = screen.getByTestId("highlighted-value");
      input.focus();

      // Move down with Latin Ctrl+N
      dispatchKey(input, { key: "n", code: "KeyN", ctrlKey: true });
      await expect.element(output).toHaveTextContent("beta");

      // Move down again with non-Latin layout (Cyrillic "т" on KeyN)
      dispatchKey(input, { key: "т", code: "KeyN", ctrlKey: true });
      await expect.element(output).toHaveTextContent("gamma");

      // Move up with non-Latin layout (Cyrillic "з" on KeyP)
      dispatchKey(input, { key: "з", code: "KeyP", ctrlKey: true });
      await expect.element(output).toHaveTextContent("beta");

      // Bubble listener never received the intercepted Ctrl+N / Ctrl+P events
      expect(
        bubbleCtrl.mock.calls.some(([event]) => (event as KeyboardEvent).ctrlKey === true),
      ).toBe(false);
    } finally {
      window.removeEventListener("keydown", bubbleCtrl);
    }
  });

  it("translates in composer only while completion menu is open and leaves closed composer untouched", async () => {
    const received: Array<{ key: string; ctrlKey: boolean; repeat: boolean }> = [];
    const globalBubble = vi.fn();

    function ComposerFixture(props: { readonly menuOpen: boolean }) {
      return (
        <div>
          <CtrlNpNavigationFeature />
          <div
            contentEditable
            suppressContentEditableWarning
            data-testid="composer-editor"
            role="textbox"
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-controls={props.menuOpen ? "composer-suggestions" : undefined}
            aria-activedescendant={props.menuOpen ? "composer-item-1" : undefined}
            onKeyDown={(event) => {
              received.push({
                key: event.key,
                ctrlKey: event.ctrlKey,
                repeat: event.repeat,
              });
            }}
          />
          {props.menuOpen ? (
            <div id="composer-suggestions" role="listbox">
              <div id="composer-item-1" role="option">
                /plan
              </div>
            </div>
          ) : null}
        </div>
      );
    }

    window.addEventListener("keydown", globalBubble);
    try {
      await using screen = await render(<ComposerFixture menuOpen={true} />);
      const editor = screen.getByTestId("composer-editor").element() as HTMLElement;
      editor.focus();

      dispatchKey(editor, { key: "n", code: "KeyN", ctrlKey: true, repeat: true });
      expect(received).toEqual([{ key: "ArrowDown", ctrlKey: false, repeat: true }]);
      expect(
        globalBubble.mock.calls.some(([event]) => (event as KeyboardEvent).ctrlKey === true),
      ).toBe(false);

      received.length = 0;
      globalBubble.mockClear();

      await screen.rerender(<ComposerFixture menuOpen={false} />);
      dispatchKey(editor, { key: "n", code: "KeyN", ctrlKey: true });
      expect(received).toEqual([{ key: "n", ctrlKey: true, repeat: false }]);
      expect(
        globalBubble.mock.calls.some(([event]) => (event as KeyboardEvent).ctrlKey === true),
      ).toBe(true);
    } finally {
      window.removeEventListener("keydown", globalBubble);
    }
  });

  it("handles expanded comboboxes and menus, but skips collapsed comboboxes, plain dialogs, terminals, and keybinding capture", async () => {
    const received: Array<{ id: string; key: string; ctrlKey: boolean }> = [];
    const onKeyDown = (id: string) => (event: React.KeyboardEvent) => {
      received.push({ id, key: event.key, ctrlKey: event.ctrlKey });
    };

    await using screen = await render(
      <div>
        <CtrlNpNavigationFeature />

        <input
          data-testid="expanded-combobox"
          role="combobox"
          aria-expanded="true"
          onKeyDown={onKeyDown("expanded-combobox")}
        />
        <input
          data-testid="collapsed-combobox"
          role="combobox"
          aria-expanded="false"
          aria-controls="detached-listbox"
          onKeyDown={onKeyDown("collapsed-combobox")}
        />
        <div id="detached-listbox" role="listbox" />

        <div role="menu" data-slot="menu-popup">
          <button type="button" data-testid="menu-item" onKeyDown={onKeyDown("menu-item")}>
            Item
          </button>
        </div>

        <div role="dialog" data-slot="dialog-popup">
          <input data-testid="plain-dialog-input" onKeyDown={onKeyDown("plain-dialog-input")} />
        </div>

        <div data-terminal-owner="true" role="listbox">
          <textarea data-testid="terminal-input" onKeyDown={onKeyDown("terminal-input")} />
        </div>

        <div data-keybinding-capture="true" role="listbox">
          <input data-testid="capture-input" onKeyDown={onKeyDown("capture-input")} />
        </div>
      </div>,
    );

    const fire = (testId: string, init: KeyboardEventInit & { key: string; code?: string }) => {
      const el = screen.getByTestId(testId).element() as HTMLElement;
      el.focus();
      dispatchKey(el, init);
    };

    fire("expanded-combobox", { key: "n", code: "KeyN", ctrlKey: true });
    fire("menu-item", { key: "p", code: "KeyP", ctrlKey: true });
    fire("collapsed-combobox", { key: "n", code: "KeyN", ctrlKey: true });
    fire("plain-dialog-input", { key: "n", code: "KeyN", ctrlKey: true });
    fire("terminal-input", { key: "n", code: "KeyN", ctrlKey: true });
    fire("capture-input", { key: "n", code: "KeyN", ctrlKey: true });
    // Extra modifiers and IME composition must pass through untouched even inside a menu
    fire("menu-item", { key: "n", code: "KeyN", ctrlKey: true, shiftKey: true });
    fire("menu-item", { key: "n", code: "KeyN", ctrlKey: true, altKey: true });
    fire("menu-item", { key: "n", code: "KeyN", ctrlKey: true, isComposing: true });

    expect(received).toEqual([
      { id: "expanded-combobox", key: "ArrowDown", ctrlKey: false },
      { id: "menu-item", key: "ArrowUp", ctrlKey: false },
      { id: "collapsed-combobox", key: "n", ctrlKey: true },
      { id: "plain-dialog-input", key: "n", ctrlKey: true },
      { id: "terminal-input", key: "n", ctrlKey: true },
      { id: "capture-input", key: "n", ctrlKey: true },
      { id: "menu-item", key: "n", ctrlKey: true },
      { id: "menu-item", key: "n", ctrlKey: true },
      { id: "menu-item", key: "n", ctrlKey: true },
    ]);
  });

  it("cleans up the capture listener when unmounted", async () => {
    const received: Array<{ key: string; ctrlKey: boolean }> = [];

    function ToggleFixture(props: { readonly enabled: boolean }) {
      return (
        <div role="menu">
          {props.enabled ? <CtrlNpNavigationFeature /> : null}
          <button
            type="button"
            data-testid="menu-btn"
            onKeyDown={(event) => received.push({ key: event.key, ctrlKey: event.ctrlKey })}
          >
            Item
          </button>
        </div>
      );
    }

    await using screen = await render(<ToggleFixture enabled={true} />);
    const btn = screen.getByTestId("menu-btn").element() as HTMLElement;
    btn.focus();

    dispatchKey(btn, { key: "n", code: "KeyN", ctrlKey: true });
    await screen.rerender(<ToggleFixture enabled={false} />);
    dispatchKey(btn, { key: "n", code: "KeyN", ctrlKey: true });

    expect(received).toEqual([
      { key: "ArrowDown", ctrlKey: false },
      { key: "n", ctrlKey: true },
    ]);
  });
});
