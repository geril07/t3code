import type { GhosttyColor, GhosttyTheme } from "@t3tools/terminal-ghostty/core";
import { extractTerminalLinks } from "@t3tools/terminal-ghostty/links";
import type {
  GhosttySelectionPosition,
  GhosttyTerminalFont,
  GhosttyTerminalSurface,
  GhosttyTerminalSurfaceOptions,
  TerminalFindMatch,
} from "@t3tools/terminal-ghostty/surface";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { type ILink, type ITheme, Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { observeResize } from "~/lib/observeResize";

const DEFAULT_FONT_SIZE = 12;
const MIN_FONT_SIZE = 6;
const MAX_FONT_SIZE = 32;
const TERMINAL_SCROLLBACK = 5000;

const XTERM_GLYPH_FALLBACKS =
  '"Symbols Nerd Font Mono", "Symbols Nerd Font", "JetBrainsMono Nerd Font", ' +
  '"JetBrainsMono NF", "FiraCode Nerd Font", "Hack Nerd Font", "MesloLGS NF", ' +
  '"CaskaydiaCove Nerd Font", "PowerlineSymbols", monospace';

const DEFAULT_FONT_FAMILY =
  '"SF Mono", "SFMono-Regular", Menlo, Consolas, "Liberation Mono", ' + XTERM_GLYPH_FALLBACKS;

const ANSI_PALETTE_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

export type TerminalSurfaceLike = Pick<
  GhosttyTerminalSurface,
  | "cols"
  | "rows"
  | "input"
  | "write"
  | "resetAndWrite"
  | "dispose"
  | "focus"
  | "fit"
  | "setVisible"
  | "setTheme"
  | "setFont"
  | "setSharedGrid"
  | "resendSize"
  | "isAlternateScreen"
  | "isAtBottom"
  | "scrollToBottom"
  | "hasSelection"
  | "getSelection"
  | "getSelectionRows"
  | "getSelectionPosition"
  | "getSelectionCellCount"
  | "clearSelection"
  | "selectAll"
  | "pasteFromClipboard"
  | "findMatches"
  | "revealMatch"
  | "clearFindCache"
  | "refreshLinkActivation"
>;

function rgb(color: GhosttyColor): string {
  return `rgb(${color.r}, ${color.g}, ${color.b})`;
}

function toXtermTheme(theme: GhosttyTheme): ITheme {
  const result: ITheme = {
    foreground: rgb(theme.foreground),
    background: rgb(theme.background),
    cursor: rgb(theme.cursor),
    cursorAccent: rgb(theme.background),
    ...(theme.selectionBackground ? { selectionBackground: theme.selectionBackground } : {}),
  };
  if (theme.palette) {
    for (let index = 0; index < ANSI_PALETTE_KEYS.length; index += 1) {
      const color = theme.palette[index];
      const key = ANSI_PALETTE_KEYS[index];
      if (color && key) result[key] = rgb(color);
    }
  }
  return result;
}

function quoteFontFamilies(list: string): string {
  return list
    .split(",")
    .map((name) => {
      const bare = name.trim();
      if (bare.length === 0) return "";
      if (/^(['"]).*\1$/.test(bare)) return bare;
      if (/^[a-zA-Z][a-zA-Z0-9-]*$/.test(bare)) return bare;
      return `"${bare.replaceAll('"', "")}"`;
    })
    .filter((name) => name.length > 0)
    .join(", ");
}

function resolveFontFamily(family?: string): string {
  const custom = family ? quoteFontFamilies(family) : "";
  return custom.length === 0 ? DEFAULT_FONT_FAMILY : `${custom}, ${XTERM_GLYPH_FALLBACKS}`;
}

function clampFontSize(size?: number): number {
  if (size === undefined || !Number.isFinite(size)) return DEFAULT_FONT_SIZE;
  return Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(size)));
}

/**
 * Optional xterm.js (+ WebGL) drop-in replacement for GhosttyTerminalSurface.
 * Matches the surface contract used by ThreadTerminalDrawer so users can toggle
 * between Ghostty and xterm.js in Settings -> Custom.
 */
export class XtermTerminalSurface implements TerminalSurfaceLike {
  readonly input: HTMLTextAreaElement;
  cols = 80;
  rows = 24;

  private readonly mount: HTMLElement;
  private readonly hostEl: HTMLDivElement;
  private readonly terminal: Terminal;
  private readonly fitAddon: FitAddon;
  private readonly options: GhosttyTerminalSurfaceOptions;
  private readonly cleanups: Array<() => void> = [];

  private webglAddon: WebglAddon | null = null;
  private visible: boolean;
  private disposed = false;
  private measuredCols = 0;
  private measuredRows = 0;
  private reportedCols = 0;
  private reportedRows = 0;
  private sharedGrid: { readonly cols: number; readonly rows: number } | null = null;
  private pasteToken = 0;
  private findCache: { query: string; matches: readonly TerminalFindMatch[] } | null = null;

  static async create(
    mount: HTMLElement,
    options: GhosttyTerminalSurfaceOptions,
  ): Promise<XtermTerminalSurface> {
    return new XtermTerminalSurface(mount, options);
  }

  private constructor(mount: HTMLElement, options: GhosttyTerminalSurfaceOptions) {
    this.mount = mount;
    this.options = options;
    this.visible = options.visible ?? true;

    const hostEl = mount.ownerDocument.createElement("div");
    hostEl.style.cssText = "position:absolute;inset:4px;overflow:hidden;";
    hostEl.dataset.customXtermHost = "true";
    mount.append(hostEl);
    this.hostEl = hostEl;

    const terminal = new Terminal({
      scrollback: TERMINAL_SCROLLBACK,
      cursorStyle: "block",
      cursorBlink: false,
      fontFamily: resolveFontFamily(options.font?.family),
      fontSize: clampFontSize(options.font?.size),
      theme: toXtermTheme(options.theme),
      allowProposedApi: false,
    });
    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);
    terminal.open(hostEl);

    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        webgl.dispose();
        if (this.webglAddon === webgl) this.webglAddon = null;
      });
      terminal.loadAddon(webgl);
      this.webglAddon = webgl;
    } catch {
      // WebGL unavailable (e.g. headless browser without GPU): keep xterm's DOM renderer.
    }

    this.terminal = terminal;
    this.fitAddon = fitAddon;
    this.cols = terminal.cols;
    this.rows = terminal.rows;

    const textarea =
      hostEl.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea") ??
      mount.ownerDocument.createElement("textarea");
    this.input = textarea;

    const dataDisposable = terminal.onData((data) => {
      if (!this.disposed) this.options.onData(data);
    });
    const binaryDisposable = terminal.onBinary((data) => {
      if (!this.disposed) this.options.onBinary(data);
    });
    const selectionDisposable = terminal.onSelectionChange(() => {
      if (!this.disposed) this.options.onSelectionChange();
    });
    const writeParsedDisposable = terminal.onWriteParsed(() => {
      this.findCache = null;
    });
    const linkDisposable = terminal.registerLinkProvider({
      provideLinks: (bufferLineNumber, callback) => {
        const line = terminal.buffer.active.getLine(bufferLineNumber - 1);
        if (!line) {
          callback(undefined);
          return;
        }
        const text = line.translateToString(true);
        const matches = extractTerminalLinks(text);
        if (matches.length === 0) {
          callback(undefined);
          return;
        }
        const links: ILink[] = matches.map((match) => ({
          range: {
            start: { x: match.start + 1, y: bufferLineNumber },
            end: { x: match.end, y: bufferLineNumber },
          },
          text: match.text,
          activate: (event, linkText) => {
            if (this.options.canActivateLink && !this.options.canActivateLink(linkText)) return;
            this.options.onLinkActivate(linkText, event);
          },
          hover: (_event, linkText) => {
            this.options.onLinkHover?.(linkText);
          },
          leave: () => {
            this.options.onLinkHover?.(null);
          },
        }));
        callback(links);
      },
    });

    terminal.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      if (!this.options.beforeKey(event)) return false;

      const platform = navigator.platform;
      const isMac = /mac/i.test(platform);
      const isWindows = /^win(dows)?/i.test(platform);
      const isCopyShortcut = isMac
        ? event.code === "KeyC" && event.metaKey && !event.ctrlKey && !event.altKey
        : (event.code === "KeyC" && event.ctrlKey && !event.metaKey && !event.altKey) ||
          (event.code === "Insert" &&
            event.ctrlKey &&
            !event.shiftKey &&
            !event.metaKey &&
            !event.altKey);

      if (isCopyShortcut) {
        const selection = this.terminal.getSelection();
        if (selection.length > 0) {
          event.preventDefault();
          event.stopPropagation();
          void navigator.clipboard?.writeText?.(selection).catch(() => {});
          // Clear after plain non-Mac Ctrl+C so the next press sends SIGINT.
          if (!isMac && event.code === "KeyC" && !event.shiftKey) {
            this.terminal.clearSelection();
          }
          return false;
        }
        // Swallow explicit copy chords (Ctrl+Shift+C / Ctrl+Insert / Cmd+C) when nothing is selected.
        if (isMac || event.shiftKey || event.code === "Insert") {
          event.preventDefault();
          event.stopPropagation();
          return false;
        }
        return true;
      }

      const isPasteShortcut = isMac
        ? event.code === "KeyV" &&
          event.metaKey &&
          !event.ctrlKey &&
          (!event.altKey || event.shiftKey)
        : (event.code === "Insert" &&
            event.shiftKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey) ||
          (event.code === "KeyV" &&
            event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            (isWindows || event.shiftKey));

      if (isPasteShortcut) {
        const clipboard = navigator.clipboard;
        if (typeof clipboard?.readText === "function") {
          event.preventDefault();
          event.stopPropagation();
          void this.pasteFromClipboard(() => clipboard.readText()).catch(() => {});
        }
        return false;
      }

      return true;
    });

    const onContextMenu = (event: MouseEvent) => {
      this.options.onContextMenu?.(event);
    };
    hostEl.addEventListener("contextmenu", onContextMenu);

    const stopResize = options.host?.observeResize
      ? options.host.observeResize(mount, () => this.fit())
      : observeResize(mount, () => this.fit());

    this.cleanups.push(
      () => dataDisposable.dispose(),
      () => binaryDisposable.dispose(),
      () => selectionDisposable.dispose(),
      () => writeParsedDisposable.dispose(),
      () => linkDisposable.dispose(),
      () => hostEl.removeEventListener("contextmenu", onContextMenu),
      stopResize,
    );

    if (this.visible) this.fit();
  }

  write(data: string): void {
    if (this.disposed || data.length === 0) return;
    this.findCache = null;
    this.terminal.write(data);
  }

  resetAndWrite(data: string): void {
    if (this.disposed) return;
    this.findCache = null;
    this.terminal.reset();
    if (data.length > 0) this.terminal.write(data);
  }

  focus(): void {
    if (this.disposed) return;
    this.terminal.focus();
  }

  setVisible(visible: boolean): void {
    if (this.disposed || this.visible === visible) return;
    this.visible = visible;
    if (visible) this.fit();
  }

  setTheme(theme: GhosttyTheme): void {
    if (this.disposed) return;
    this.terminal.options.theme = toXtermTheme(theme);
  }

  async setFont(font: GhosttyTerminalFont): Promise<void> {
    if (this.disposed) return;
    const nextFamily = resolveFontFamily(font.family);
    const nextSize = clampFontSize(font.size);
    let changed = false;
    if (this.terminal.options.fontFamily !== nextFamily) {
      this.terminal.options.fontFamily = nextFamily;
      changed = true;
    }
    if (this.terminal.options.fontSize !== nextSize) {
      this.terminal.options.fontSize = nextSize;
      changed = true;
    }
    if (changed && this.visible) this.fit();
  }

  setSharedGrid(grid: { readonly cols: number; readonly rows: number } | null): void {
    this.sharedGrid = grid;
    if (this.visible) this.applyEffectiveGrid();
  }

  fit(): boolean {
    if (this.disposed || !this.visible) return false;
    if (this.mount.clientWidth <= 0 || this.mount.clientHeight <= 0) return false;
    const proposed = this.fitAddon.proposeDimensions();
    if (!proposed || proposed.cols <= 0 || proposed.rows <= 0) return false;
    const changed = proposed.cols !== this.measuredCols || proposed.rows !== this.measuredRows;
    this.measuredCols = proposed.cols;
    this.measuredRows = proposed.rows;
    this.applyEffectiveGrid();
    if (this.measuredCols !== this.reportedCols || this.measuredRows !== this.reportedRows) {
      this.reportedCols = this.measuredCols;
      this.reportedRows = this.measuredRows;
      this.options.onResize(this.measuredCols, this.measuredRows);
    }
    return changed;
  }

  resendSize(): void {
    if (this.disposed) return;
    if (this.measuredCols > 0 && this.measuredRows > 0) {
      this.reportedCols = this.measuredCols;
      this.reportedRows = this.measuredRows;
      this.options.onResize(this.measuredCols, this.measuredRows);
    } else if (this.visible) {
      this.fit();
    }
  }

  private applyEffectiveGrid(): void {
    if (this.disposed || this.measuredCols <= 0 || this.measuredRows <= 0) return;
    const cols = this.sharedGrid
      ? Math.max(1, Math.min(this.measuredCols, this.sharedGrid.cols))
      : this.measuredCols;
    const rows = this.sharedGrid
      ? Math.max(1, Math.min(this.measuredRows, this.sharedGrid.rows))
      : this.measuredRows;
    if (cols !== this.terminal.cols || rows !== this.terminal.rows) {
      this.terminal.resize(cols, rows);
      this.cols = this.terminal.cols;
      this.rows = this.terminal.rows;
    }
  }

  isAlternateScreen(): boolean {
    return this.terminal.buffer.active.type === "alternate";
  }

  isAtBottom(): boolean {
    const buffer = this.terminal.buffer.active;
    return buffer.viewportY >= buffer.baseY;
  }

  scrollToBottom(): void {
    if (!this.disposed) this.terminal.scrollToBottom();
  }

  hasSelection(): boolean {
    return this.terminal.hasSelection();
  }

  getSelection(): string {
    return this.terminal.getSelection();
  }

  getSelectionRows(): string {
    return this.terminal.getSelection();
  }

  getSelectionPosition(): GhosttySelectionPosition | null {
    const pos = this.terminal.getSelectionPosition();
    if (!pos) return null;
    return {
      start: { x: pos.start.x, y: pos.start.y },
      end: { x: pos.end.x, y: pos.end.y },
    };
  }

  getSelectionCellCount(): number {
    const pos = this.terminal.getSelectionPosition();
    if (!pos) return 0;
    return (Math.abs(pos.end.y - pos.start.y) + 1) * this.cols;
  }

  clearSelection(_options?: { readonly source?: "output" | "user" }): void {
    if (!this.disposed) this.terminal.clearSelection();
  }

  selectAll(): void {
    if (!this.disposed) this.terminal.selectAll();
  }

  async pasteFromClipboard(
    readText: () => Promise<string>,
    isCurrent: () => boolean = () => true,
  ): Promise<void> {
    const token = ++this.pasteToken;
    const text = await readText();
    if (!this.visible || this.disposed || this.pasteToken !== token || !isCurrent()) return;
    this.pasteToken += 1;
    if (text.length === 0) return;
    this.terminal.paste(text);
  }

  clearFindCache(): void {
    this.findCache = null;
  }

  findMatches(query: string): readonly TerminalFindMatch[] {
    if (this.disposed || query.length === 0) return [];
    if (this.findCache && this.findCache.query === query) return this.findCache.matches;
    const needle = query.toLowerCase();
    const buffer = this.terminal.buffer.active;
    const matches: TerminalFindMatch[] = [];
    for (let row = 0; row < buffer.length; row += 1) {
      const line = buffer.getLine(row);
      if (!line) continue;
      const haystack = line.translateToString(true).toLowerCase();
      let offset = 0;
      let index = 0;
      while (offset <= haystack.length - needle.length) {
        const found = haystack.indexOf(needle, offset);
        if (found === -1) break;
        matches.push({ row, index });
        index += 1;
        offset = found + Math.max(1, needle.length);
      }
    }
    this.findCache = { query, matches };
    return matches;
  }

  revealMatch(match: TerminalFindMatch, query: string): void {
    if (this.disposed || query.length === 0) return;
    const line = this.terminal.buffer.active.getLine(match.row);
    if (!line) return;
    const haystack = line.translateToString(true).toLowerCase();
    const needle = query.toLowerCase();
    let offset = 0;
    let found = -1;
    for (let step = 0; step <= match.index; step += 1) {
      found = haystack.indexOf(needle, offset);
      if (found === -1) return;
      offset = found + Math.max(1, needle.length);
    }
    if (found < 0) return;
    this.terminal.select(found, match.row, query.length);
    this.terminal.scrollToLine(Math.max(0, match.row - Math.floor(this.terminal.rows / 2)));
  }

  refreshLinkActivation(): void {
    // xterm evaluates `canActivateLink` live inside each link's activate callback.
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.findCache = null;
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    this.webglAddon?.dispose();
    this.webglAddon = null;
    this.terminal.dispose();
    this.hostEl.remove();
  }
}
