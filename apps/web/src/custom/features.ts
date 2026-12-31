/* oxlint-disable t3code/no-untranslated-copy -- custom fork feature metadata stays English-only to avoid churning all 11 upstream i18n catalogs */
import type { ComponentType } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { resolveStorage } from "../lib/storage";
import { CommandPaletteDirectEscapeFeature } from "./features/command-palette-direct-escape";
import { ComposerContextCircleFeature } from "./features/composer-context-circle";
import { CtrlNpNavigationFeature } from "./features/ctrl-np-navigation";
import { DiffFilenameCollapseFeature } from "./features/diff-filename-collapse";
import { SettingsRememberStateFeature } from "./features/settings-remember-state";
import { SidebarHoverFreezeFeature } from "./features/sidebar-hover-freeze";
import { TerminalNerdFontOverflowFeature } from "./features/terminal-nerd-font-overflow";
import { TerminalToolbarHeaderDockFeature } from "./features/terminal-toolbar-header-dock";

export interface CustomFeatureDefinition {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly defaultEnabled: boolean;
  /** Optional React component mounted in CustomRoot when enabled. Omit for CSS-only or upstream-hooked features. */
  readonly Component?: ComponentType;
  /** Optional `document.documentElement.dataset` camelCase key mirrored as `"on"` while enabled. */
  readonly cssDatasetKey?: string;
}

const STOCK_JUMP_HINT_DELAY_MS = 200;
const STOCK_WORKING_EXIT_GRACE_MS = 2_000;
const DEFAULT_SMART_READ_SHORT_DWELL_MS = 2_500;
const DEFAULT_SMART_READ_LONG_DWELL_MS = 10_000;

export interface CustomSliderDefinition {
  readonly id: CustomSliderId;
  readonly title: string;
  readonly description: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly defaultValue: number;
  readonly unit: string;
}

export type CustomSliderId =
  | "jumpHintDelayMs"
  | "workingExitGraceMs"
  | "smartReadShortDwellMs"
  | "smartReadLongDwellMs";

/**
 * Register every custom frontend feature toggle here.
 * Each entry appears automatically in Settings -> Custom and is disabled
 * immediately whenever Stock mode is enabled.
 */
export const CUSTOM_FEATURES: readonly CustomFeatureDefinition[] = [
  {
    id: "hide-wrapped-icon",
    title: "Hide Wrapped 2026 sidebar icon",
    description: "Hide the Wrapped 2026 gift button in the sidebar footer.",
    defaultEnabled: true,
    cssDatasetKey: "customHideWrapped",
  },
  {
    id: "diff-filename-collapse",
    title: "Diff filename click toggles collapse",
    description:
      "Left-clicking a filename in the Changes diff viewer expands or collapses the file instead of opening it. Use Ctrl/Cmd+Click to open in a preview dialog, middle-click or Ctrl/Cmd+Shift+Click to open in a tab, or right-click for both.",
    defaultEnabled: true,
    Component: DiffFilenameCollapseFeature,
  },
  {
    id: "diff-tree-left",
    title: "Diff viewer file tree on the left",
    description:
      "Place the Changes and PR Code file tree on the left side of the diff viewer with its resize handle on the inner right edge.",
    defaultEnabled: true,
  },
  {
    id: "composer-context-circle",
    title: "Composer context usage circle",
    description:
      "Restore the circular context-window meter in the chat composer footer with a token breakdown popover.",
    defaultEnabled: true,
    Component: ComposerContextCircleFeature,
  },
  {
    id: "sidebar-hover-freeze",
    title: "Freeze hovered thread on status updates",
    description:
      "Keep sidebar rows visually in place while your mouse hovers over a thread card so automatic status updates do not move cards under your cursor.",
    defaultEnabled: true,
    Component: SidebarHoverFreezeFeature,
  },
  {
    id: "multi-project-filter",
    title: "Multi-project sidebar filter on plain click",
    description:
      "Toggle multiple projects in the sidebar project picker with plain click or Enter instead of requiring Shift.",
    defaultEnabled: true,
  },
  {
    id: "activity-sort-without-working-shelf",
    title: "Status + activity sort when Working shelf is off",
    description:
      "When the Working section is disabled, sort Active threads by Done / Needs attention > Working > Idle, then by latest activity.",
    defaultEnabled: true,
  },
  {
    id: "docked-sidebar-shelves",
    title: "Docked bottom sidebar shelves",
    description:
      "Pin Working, Snoozed, and Settled shelves to the bottom of the sidebar with independent scroll containers, 55% default split, drag resize, and 1-click maximize.",
    defaultEnabled: true,
  },
  {
    id: "ctrl-np-navigation",
    title: "Ctrl+N / Ctrl+P menu and list navigation",
    description:
      "Translate Ctrl+N and Ctrl+P to ArrowDown and ArrowUp in menus, listboxes, expanded comboboxes, command palettes, and composer completions (including non-Latin layouts), leaving terminals and normal typing untouched.",
    defaultEnabled: true,
    Component: CtrlNpNavigationFeature,
  },
  {
    id: "command-palette-direct-escape",
    title: "Direct Escape close for standalone pickers",
    description:
      "Close direct-opened dialogs (Ctrl+P file search, Ctrl+Shift+F content search, New Thread project picker, Add Project entry, Change Theme) directly on Escape instead of falling back to the root Command Palette. Submenus opened from Ctrl+K still step back.",
    defaultEnabled: true,
    Component: CommandPaletteDirectEscapeFeature,
  },
  {
    id: "selection-toolbar-above-cursor",
    title: "Place selection actions above cursor",
    description:
      "Position the chat selection toolbar (Cite / Ask in side chat) slightly above the mouse cursor instead of directly under it, so clicking again stays on the text.",
    defaultEnabled: true,
  },
  {
    id: "rendered-markdown-annotations",
    title: "Inline annotations in rendered Markdown",
    description:
      "Select text in rendered Markdown file previews to quote or add inline review comments synced with source view and the composer.",
    defaultEnabled: true,
  },
  {
    id: "terminal-toolbar-header-dock",
    title: "Dock terminal toolbar into panel header",
    description:
      "Move the floating single-terminal actions (split, new, close) into the right-panel header bar so they never overlap terminal output, and hover-reveal them in the bottom drawer.",
    defaultEnabled: true,
    Component: TerminalToolbarHeaderDockFeature,
    cssDatasetKey: "customTerminalToolbarDock",
  },
  {
    id: "terminal-nerd-font-overflow",
    title: "Nerd Font icon overflow in terminal",
    description:
      "Allow Nerd Font (PUA) icons in the Ghostty terminal renderer to span a following blank cell instead of squishing into one cell or shifting same-color text runs.",
    defaultEnabled: true,
    Component: TerminalNerdFontOverflowFeature,
  },
  {
    id: "terminal-xterm-renderer",
    title: "Use xterm.js (WebGL) terminal renderer",
    description:
      "Replace the built-in Ghostty Canvas terminal renderer with xterm.js + WebGL (with automatic DOM fallback) for live comparison. Toggle switches open terminals immediately.",
    defaultEnabled: false,
  },
  {
    id: "terminal-ctrl-v-paste",
    title: "Paste in terminal with Ctrl+V",
    description:
      "Allow plain Ctrl+V on Linux/Windows to paste from the clipboard in both Ghostty and xterm.js terminals instead of requiring Ctrl+Shift+V.",
    defaultEnabled: true,
  },
  {
    id: "virtualized-file-picker",
    title: "Virtualized file search picker (Ctrl+P)",
    description:
      "Render Ctrl+P file search results with LegendList virtualization and an external highlight store to avoid 200-row re-renders and synchronous scrollIntoView layout thrash.",
    defaultEnabled: true,
  },
  {
    id: "settings-remember-state",
    title: "Remember last Settings tab and scroll position",
    description:
      "Reopening Settings returns to the last visited Settings section and restores its scroll offset instead of resetting to the top of General.",
    defaultEnabled: true,
    Component: SettingsRememberStateFeature,
  },
  {
    id: "global-thread-details-toggle",
    title: "Global Thread Details visibility",
    description:
      "Share the inline Thread Details toggle across all threads so turning it off in one thread hides it everywhere (including new threads). Popover mode stays per-thread.",
    defaultEnabled: true,
  },
  {
    id: "selection-annotation-ux",
    title: "Consistent selection actions & file modal quoting",
    description:
      "Put Comment first with a consistent icon in chat and files, move the secondary Quote button to the left of diff/gutter comment boxes, and keep the file modal open on Quote (Shift+Click to jump to chat).",
    defaultEnabled: true,
  },
  {
    id: "explicit-automatic-default-model",
    title: "Show Automatic (last used) when default model is unset",
    description:
      "When no default model is pinned in Settings, show 'Automatic (last used)' and hide the effort picker instead of displaying an auto-selected fallback model name.",
    defaultEnabled: true,
  },
  {
    id: "smart-thread-read",
    title: "Smart thread read delay",
    description:
      "Keep finished threads unread on quick peeks. Short replies mark read after a brief dwell; long replies require scrolling to see the start and end or staying active longer; typing or acting in the thread marks read immediately.",
    defaultEnabled: true,
  },
];

export const CUSTOM_SLIDERS: readonly CustomSliderDefinition[] = [
  {
    id: "jumpHintDelayMs",
    title: "Ctrl 1–9 jump hint delay",
    description:
      "How long to hold the jump modifier before 1–9 numbers appear on sidebar cards. Stock default is 200 ms.",
    min: 0,
    max: 200,
    step: 10,
    defaultValue: STOCK_JUMP_HINT_DELAY_MS,
    unit: "ms",
  },
  {
    id: "workingExitGraceMs",
    title: "Working shelf exit grace",
    description:
      "How long a finished thread stays in Working before moving back to Active (prevents flicker between continuation runs). Stock default is 2000 ms.",
    min: 0,
    max: 2_000,
    step: 100,
    defaultValue: STOCK_WORKING_EXIT_GRACE_MS,
    unit: "ms",
  },
  {
    id: "smartReadShortDwellMs",
    title: "Smart read short dwell",
    description:
      "Minimum focused viewing time before marking a fitting reply as read (and before scroll-covered long replies mark read).",
    min: 0,
    max: 10_000,
    step: 500,
    defaultValue: DEFAULT_SMART_READ_SHORT_DWELL_MS,
    unit: "ms",
  },
  {
    id: "smartReadLongDwellMs",
    title: "Smart read long reply fallback",
    description:
      "Fallback active viewing time for long replies taller than the viewport when you do not scroll up to their start.",
    min: 2_000,
    max: 30_000,
    step: 1_000,
    defaultValue: DEFAULT_SMART_READ_LONG_DWELL_MS,
    unit: "ms",
  },
];

const FEATURE_BY_ID: ReadonlyMap<string, CustomFeatureDefinition> = new Map(
  CUSTOM_FEATURES.map((feature) => [feature.id, feature]),
);

const SLIDER_BY_ID: ReadonlyMap<CustomSliderId, CustomSliderDefinition> = new Map(
  CUSTOM_SLIDERS.map((slider) => [slider.id, slider]),
);

const CUSTOM_FEATURES_STORAGE_KEY = "t3code:custom-features:v1";
// Upstream browser tests assert stock T3 Code behavior; keep custom overrides off by default in Vitest
// while leaving them enabled in dev/production builds (custom tests opt in via stockMode: false).
const DEFAULT_STOCK_MODE = import.meta.env.MODE === "test";

interface CustomFeaturesState {
  readonly stockMode: boolean;
  readonly overrides: Readonly<Record<string, boolean>>;
  readonly sliders: Readonly<Partial<Record<CustomSliderId, number>>>;
  readonly setStockMode: (stockMode: boolean) => void;
  readonly setFeatureEnabled: (id: string, enabled: boolean) => void;
  readonly setSliderValue: (id: CustomSliderId, value: number) => void;
  readonly resetSliderValue: (id: CustomSliderId) => void;
  readonly resetAll: () => void;
}

function createCustomFeaturesStorage() {
  return resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined);
}

function clampSliderValue(id: CustomSliderId, value: number): number {
  const def = SLIDER_BY_ID.get(id);
  if (!def || !Number.isFinite(value)) return def?.defaultValue ?? 0;
  return Math.max(def.min, Math.min(def.max, Math.round(value)));
}

export const useCustomFeaturesStore = create<CustomFeaturesState>()(
  persist(
    (set) => ({
      stockMode: DEFAULT_STOCK_MODE,
      overrides: {},
      sliders: {},
      setStockMode: (stockMode) => set({ stockMode }),
      setFeatureEnabled: (id, enabled) =>
        set((state) => ({
          overrides: {
            ...state.overrides,
            [id]: enabled,
          },
        })),
      setSliderValue: (id, value) =>
        set((state) => ({
          sliders: {
            ...state.sliders,
            [id]: clampSliderValue(id, value),
          },
        })),
      resetSliderValue: (id) =>
        set((state) => {
          const next = { ...state.sliders };
          delete next[id];
          return { sliders: next };
        }),
      resetAll: () => set({ stockMode: DEFAULT_STOCK_MODE, overrides: {}, sliders: {} }),
    }),
    {
      name: CUSTOM_FEATURES_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(createCustomFeaturesStorage),
      partialize: (state) => ({
        stockMode: state.stockMode,
        overrides: state.overrides,
        sliders: state.sliders,
      }),
    },
  ),
);

export function isCustomFeatureEnabled(
  overrides: Readonly<Record<string, boolean>>,
  feature: CustomFeatureDefinition,
): boolean {
  return overrides[feature.id] ?? feature.defaultEnabled;
}

export function isCustomFeatureActive(id: string): boolean {
  const state = useCustomFeaturesStore.getState();
  if (state.stockMode) return false;
  const feature = FEATURE_BY_ID.get(id);
  if (!feature) return false;
  return isCustomFeatureEnabled(state.overrides, feature);
}

export function useCustomFeatureActive(id: string): boolean {
  return useCustomFeaturesStore((state) => {
    if (state.stockMode) return false;
    const feature = FEATURE_BY_ID.get(id);
    if (!feature) return false;
    return isCustomFeatureEnabled(state.overrides, feature);
  });
}

export function getCustomSliderValue(
  sliders: Readonly<Partial<Record<CustomSliderId, number>>>,
  slider: CustomSliderDefinition,
): number {
  const value = sliders[slider.id];
  return value === undefined ? slider.defaultValue : clampSliderValue(slider.id, value);
}

export function getCustomJumpHintDelayMs(): number {
  const state = useCustomFeaturesStore.getState();
  if (state.stockMode) return STOCK_JUMP_HINT_DELAY_MS;
  const def = SLIDER_BY_ID.get("jumpHintDelayMs");
  if (!def) return STOCK_JUMP_HINT_DELAY_MS;
  return getCustomSliderValue(state.sliders, def);
}

export function getCustomWorkingExitGraceMs(): number {
  const state = useCustomFeaturesStore.getState();
  if (state.stockMode) return STOCK_WORKING_EXIT_GRACE_MS;
  const def = SLIDER_BY_ID.get("workingExitGraceMs");
  if (!def) return STOCK_WORKING_EXIT_GRACE_MS;
  return getCustomSliderValue(state.sliders, def);
}

export function getCustomSmartReadShortDwellMs(): number {
  const state = useCustomFeaturesStore.getState();
  if (state.stockMode) return 0;
  const def = SLIDER_BY_ID.get("smartReadShortDwellMs");
  if (!def) return DEFAULT_SMART_READ_SHORT_DWELL_MS;
  return getCustomSliderValue(state.sliders, def);
}

export function getCustomSmartReadLongDwellMs(): number {
  const state = useCustomFeaturesStore.getState();
  if (state.stockMode) return 0;
  const def = SLIDER_BY_ID.get("smartReadLongDwellMs");
  if (!def) return DEFAULT_SMART_READ_LONG_DWELL_MS;
  return getCustomSliderValue(state.sliders, def);
}
