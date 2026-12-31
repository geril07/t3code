import { describe, expect, it, vi } from "vite-plus/test";
import { XtermTerminalSurface } from "./XtermTerminalSurface";

const THEME = {
  foreground: { r: 230, g: 230, b: 235 },
  background: { r: 20, g: 20, b: 24 },
  cursor: { r: 230, g: 230, b: 235 },
} as const;

function createMount(): { mount: HTMLDivElement } & Disposable {
  const mount = document.createElement("div");
  mount.style.cssText = "position:relative;width:640px;height:360px;";
  document.body.append(mount);
  return {
    mount,
    [Symbol.dispose]() {
      mount.remove();
    },
  };
}

describe("XtermTerminalSurface", () => {
  it("writes output, finds and reveals matches, and clears selection", async () => {
    using container = createMount();
    const onResize = vi.fn();
    const onData = vi.fn();
    const surface = await XtermTerminalSurface.create(container.mount, {
      theme: THEME,
      font: { family: "monospace", size: 13 },
      visible: true,
      onData,
      onBinary: vi.fn(),
      onReply: vi.fn(),
      onResize,
      onSelectionChange: vi.fn(),
      beforeKey: () => false,
      onLinkActivate: vi.fn(),
    });
    using _cleanup = {
      [Symbol.dispose]() {
        surface.dispose();
      },
    };

    expect(container.mount.querySelector("[data-custom-xterm-host='true']")).not.toBeNull();
    expect(onResize).toHaveBeenCalled();

    surface.write("hello world\r\nsecond hello line\r\n");
    await vi.waitFor(() => {
      const matches = surface.findMatches("hello");
      expect(matches).toHaveLength(2);
    });

    const matches = surface.findMatches("hello");
    surface.revealMatch(matches[1]!, "hello");
    expect(surface.hasSelection()).toBe(true);
    expect(surface.getSelection()).toBe("hello");
    expect(surface.getSelectionPosition()).not.toBeNull();
    expect(surface.getSelectionCellCount()).toBeGreaterThan(0);

    surface.clearSelection();
    expect(surface.hasSelection()).toBe(false);
  });

  it("supports shared grid clamping, pasteFromClipboard, and theme/font updates", async () => {
    using container = createMount();
    const onData = vi.fn();
    const surface = await XtermTerminalSurface.create(container.mount, {
      theme: THEME,
      font: { family: "monospace", size: 13 },
      visible: true,
      onData,
      onBinary: vi.fn(),
      onReply: vi.fn(),
      onResize: vi.fn(),
      onSelectionChange: vi.fn(),
      beforeKey: () => false,
      onLinkActivate: vi.fn(),
    });
    using _cleanup = {
      [Symbol.dispose]() {
        surface.dispose();
      },
    };

    surface.setSharedGrid({ cols: 40, rows: 10 });
    expect(surface.cols).toBeLessThanOrEqual(40);
    expect(surface.rows).toBeLessThanOrEqual(10);

    await surface.pasteFromClipboard(async () => "echo hi");
    expect(onData).toHaveBeenCalledWith("echo hi");

    surface.setTheme({
      foreground: { r: 255, g: 255, b: 255 },
      background: { r: 0, g: 0, b: 0 },
      cursor: { r: 0, g: 255, b: 0 },
    });
    await surface.setFont({ family: "monospace", size: 15 });
    expect(surface.isAlternateScreen()).toBe(false);
  });

  it("forwards Backspace and Ctrl+C to onData when beforeKey returns true, and blocks when false", async () => {
    using container = createMount();
    const onData = vi.fn();
    let allowTerminalKey = true;
    const surface = await XtermTerminalSurface.create(container.mount, {
      theme: THEME,
      font: { family: "monospace", size: 13 },
      visible: true,
      onData,
      onBinary: vi.fn(),
      onReply: vi.fn(),
      onResize: vi.fn(),
      onSelectionChange: vi.fn(),
      beforeKey: () => allowTerminalKey,
      onLinkActivate: vi.fn(),
    });
    using _cleanup = {
      [Symbol.dispose]() {
        surface.dispose();
      },
    };

    surface.focus();
    surface.input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Backspace",
        code: "Backspace",
        keyCode: 8,
        bubbles: true,
      }),
    );
    surface.input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "c",
        code: "KeyC",
        keyCode: 67,
        ctrlKey: true,
        bubbles: true,
      }),
    );
    expect(onData).toHaveBeenCalledWith("\x7f");
    expect(onData).toHaveBeenCalledWith("\x03");

    onData.mockClear();
    allowTerminalKey = false;
    surface.input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Backspace",
        code: "Backspace",
        keyCode: 8,
        bubbles: true,
      }),
    );
    expect(onData).not.toHaveBeenCalled();
  });

  it("copies and clears selection on Ctrl+C, sends SIGINT on second Ctrl+C, and swallows Ctrl+Shift+C without selection", async () => {
    using container = createMount();
    const onData = vi.fn();
    const surface = await XtermTerminalSurface.create(container.mount, {
      theme: THEME,
      font: { family: "monospace", size: 13 },
      visible: true,
      onData,
      onBinary: vi.fn(),
      onReply: vi.fn(),
      onResize: vi.fn(),
      onSelectionChange: vi.fn(),
      beforeKey: () => true,
      onLinkActivate: vi.fn(),
    });
    using _cleanup = {
      [Symbol.dispose]() {
        surface.dispose();
      },
    };

    surface.write("copy me\r\n");
    await vi.waitFor(() => {
      expect(surface.findMatches("copy me").length).toBe(1);
    });

    surface.selectAll();
    expect(surface.hasSelection()).toBe(true);

    // First Ctrl+C copies and clears selection without sending SIGINT.
    surface.input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "c",
        code: "KeyC",
        keyCode: 67,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onData).not.toHaveBeenCalled();
    expect(surface.hasSelection()).toBe(false);

    // Ctrl+Shift+C with no selection must be swallowed (no SIGINT).
    surface.input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "C",
        code: "KeyC",
        keyCode: 67,
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onData).not.toHaveBeenCalled();

    // Plain Ctrl+C with no selection sends SIGINT.
    surface.input.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "c",
        code: "KeyC",
        keyCode: 67,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(onData).toHaveBeenCalledWith("\x03");
  });
});
