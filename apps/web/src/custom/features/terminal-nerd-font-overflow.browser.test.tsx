import type { GhosttyCell, GhosttyColor, GhosttySnapshot } from "@t3tools/terminal-ghostty/core";
import {
  renderGhosttySnapshot,
  setGhosttyPuaIconOverflow,
} from "@t3tools/terminal-ghostty/renderer";
import { describe, expect, it, vi } from "vite-plus/test";

const BG: GhosttyColor = { r: 20, g: 20, b: 24 };
const BLUE: GhosttyColor = { r: 100, g: 160, b: 255 };
const ORANGE: GhosttyColor = { r: 240, g: 160, b: 100 };
const WHITE: GhosttyColor = { r: 230, g: 230, b: 235 };
const PILL_BG: GhosttyColor = { r: 50, g: 60, b: 90 };

const FOLDER_BMP_PUA = "\ue5ff";
const FOLDER_SUPP_PUA = String.fromCodePoint(0xf024b);

function makeCell(
  text: string,
  overrides: Partial<Pick<GhosttyCell, "foreground" | "background" | "wide" | "selected">> = {},
): GhosttyCell {
  return {
    text,
    wide: overrides.wide ?? 0,
    foreground: overrides.foreground ?? WHITE,
    background: overrides.background ?? BG,
    bold: false,
    italic: false,
    invisible: false,
    strikethrough: false,
    overline: false,
    underline: false,
    selected: overrides.selected ?? false,
  };
}

function makeSnapshot(cells: readonly GhosttyCell[]): GhosttySnapshot {
  return {
    cols: cells.length,
    rows: 1,
    foreground: WHITE,
    background: BG,
    cursor: WHITE,
    cursorX: 0,
    cursorY: 0,
    cursorVisible: false,
    cursorBlinking: false,
    cursorStyle: 1,
    dirtyRows: new Set([0]),
    rowData: [
      {
        cells,
        text: cells.map((cell) => cell.text).join(""),
        isWrapContinuation: false,
        wrapsToNext: false,
      },
    ],
  };
}

function makeContext(): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 40;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas unavailable");
  return context;
}

const LAYOUT = {
  metrics: { width: 8, height: 18, baseline: 14 },
  fontSize: 13,
  fontFamily: "monospace",
  padding: 4,
  originY: 4,
} as const;

function withPuaOverflow(enabled: boolean): Disposable {
  setGhosttyPuaIconOverflow(enabled);
  return {
    [Symbol.dispose]() {
      setGhosttyPuaIconOverflow(false);
      vi.restoreAllMocks();
    },
  };
}

describe("terminal-nerd-font-overflow", () => {
  it("lets a standalone PUA icon span a trailing blank cell instead of squishing into 1 cell", () => {
    using _scope = withPuaOverflow(true);
    const context = makeContext();
    const fillText = vi.spyOn(context, "fillText");
    const rect = vi.spyOn(context, "rect");

    // Typical unselected NvimTree row: colored icon, empty/different-color space, then filename.
    const cells = [
      makeCell(FOLDER_BMP_PUA, { foreground: BLUE }),
      makeCell("", { foreground: WHITE }),
      makeCell("s", { foreground: WHITE }),
      makeCell("r", { foreground: WHITE }),
      makeCell("c", { foreground: WHITE }),
    ];

    renderGhosttySnapshot({
      ...LAYOUT,
      context,
      snapshot: makeSnapshot(cells),
      forceFull: true,
      cursorOn: false,
    });

    expect(fillText).toHaveBeenCalledWith(FOLDER_BMP_PUA, 4, 18, 16);
    expect(rect).toHaveBeenCalledWith(4, 4, 16, 18);
    expect(fillText).toHaveBeenCalledWith("src", 4 + 2 * 8, 18, 3 * 8);
  });

  it("splits a same-color PUA icon from trailing text so selected rows do not drift right", () => {
    using _scope = withPuaOverflow(true);
    const context = makeContext();
    const fillText = vi.spyOn(context, "fillText");

    // Typical highlighted/cursor NvimTree row: icon, space, and filename share one foreground color.
    const cells = [
      makeCell(FOLDER_SUPP_PUA, { foreground: ORANGE }),
      makeCell(" ", { foreground: ORANGE }),
      ..."patches".split("").map((ch) => makeCell(ch, { foreground: ORANGE })),
    ];

    renderGhosttySnapshot({
      ...LAYOUT,
      context,
      snapshot: makeSnapshot(cells),
      forceFull: true,
      cursorOn: false,
    });

    expect(fillText).toHaveBeenCalledWith(FOLDER_SUPP_PUA, 4, 18, 16);
    expect(fillText).toHaveBeenCalledWith("patches", 4 + 2 * 8, 18, 7 * 8);
  });

  it("keeps PUA icon within 1 cell when the next cell is non-blank or has a different background", () => {
    using _scope = withPuaOverflow(true);
    const context = makeContext();
    const fillText = vi.spyOn(context, "fillText");

    const cells = [
      makeCell(FOLDER_BMP_PUA, { foreground: BLUE, background: PILL_BG }),
      makeCell(" ", { foreground: WHITE, background: BG }),
      makeCell(FOLDER_BMP_PUA, { foreground: BLUE, background: BG }),
      makeCell("a", { foreground: BLUE, background: BG }),
    ];

    renderGhosttySnapshot({
      ...LAYOUT,
      context,
      snapshot: makeSnapshot(cells),
      forceFull: true,
      cursorOn: false,
    });

    expect(fillText).toHaveBeenCalledWith(FOLDER_BMP_PUA, 4, 18, 8);
    expect(fillText).toHaveBeenCalledWith(FOLDER_BMP_PUA, 4 + 2 * 8, 18, 8);
    expect(fillText).toHaveBeenCalledWith("a", 4 + 3 * 8, 18, 8);
  });

  it("preserves stock rendering when disabled", () => {
    using _scope = withPuaOverflow(false);
    const context = makeContext();
    const fillText = vi.spyOn(context, "fillText");

    const cells = [
      makeCell(FOLDER_BMP_PUA, { foreground: ORANGE }),
      makeCell(" ", { foreground: ORANGE }),
      ..."hi".split("").map((ch) => makeCell(ch, { foreground: ORANGE })),
    ];

    renderGhosttySnapshot({
      ...LAYOUT,
      context,
      snapshot: makeSnapshot(cells),
      forceFull: true,
      cursorOn: false,
    });

    expect(fillText).toHaveBeenCalledWith(`${FOLDER_BMP_PUA} hi`, 4, 18, 4 * 8);
  });
});
