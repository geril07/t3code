import { RegistryContext } from "@effect/atom-react";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import {
  hasUnseenCompletion,
  type ThreadUnseenCompletionInput,
} from "@t3tools/client-runtime/state/thread-status";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { useContext, useEffect } from "react";

import { getDocumentActivity, subscribeDocumentActivity } from "../lib/documentActivity";
import {
  getCustomSmartReadLongDwellMs,
  getCustomSmartReadShortDwellMs,
  isCustomFeatureActive,
  useCustomFeaturesStore,
} from "./features";

export const SMART_READ_FEATURE_ID = "smart-thread-read";
export const SMART_READ_EDGE_DWELL_MS = 500;
export const SMART_READ_AFK_THRESHOLD_MS = 15_000;
const TICK_INTERVAL_MS = 250;
const VIEWPORT_EDGE_TOLERANCE_PX = 24;

export interface SmartReadShell extends ThreadUnseenCompletionInput {
  readonly wokeAt?: string | null | undefined;
  readonly settledOverride?: string | null | undefined;
}

export type SmartReadLayoutSnapshot =
  | { readonly kind: "loading" }
  | { readonly kind: "fits" }
  | {
      readonly kind: "overflows";
      readonly topVisible: boolean;
      readonly bottomVisible: boolean;
    };

export interface SmartReadConfig {
  readonly shortDwellMs: number;
  readonly longDwellMs: number;
  readonly edgeDwellMs: number;
  readonly afkThresholdMs: number;
}

export function resolveSmartReadUnseenKey(shell: SmartReadShell | null): string | null {
  if (shell === null) return null;
  if (hasUnseenCompletion(shell)) {
    const completedAt = shell.latestRun?.completedAt;
    if (completedAt) return `completed:${completedAt}`;
  }
  if (shell.wokeAt && shell.settledOverride !== "settled") {
    const wokeAtMs = Date.parse(shell.wokeAt);
    const lastVisitedMs = shell.lastVisitedAt ? Date.parse(shell.lastVisitedAt) : NaN;
    if (Number.isFinite(wokeAtMs) && (Number.isNaN(lastVisitedMs) || wokeAtMs > lastVisitedMs)) {
      return `woke:${shell.wokeAt}`;
    }
  }
  return null;
}

export interface SmartReadController {
  readonly tick: (
    deltaMs: number,
    nowMs: number,
    focused: boolean,
    layout: SmartReadLayoutSnapshot,
  ) => boolean;
  readonly recordActivity: (nowMs: number) => void;
  readonly recordReadingActivity: (nowMs: number) => void;
  readonly engage: () => boolean;
  readonly isSatisfied: () => boolean;
  readonly getState: () => {
    readonly focusedDwellMs: number;
    readonly topSeenMs: number;
    readonly bottomSeenMs: number;
    readonly hasReadingActivity: boolean;
    readonly satisfied: boolean;
  };
}

/**
 * Pure hybrid read-completion state machine for a single unseen thread completion:
 * immediate on engagement, `shortDwellMs` for fitting replies, and top+bottom edge dwell
 * (or active `longDwellMs` fallback) for overflowing replies.
 */
export function createSmartReadController(
  config: SmartReadConfig,
  initialActivityAtMs: number,
): SmartReadController {
  const shortDwellMs = Math.max(0, config.shortDwellMs);
  const longDwellMs = Math.max(shortDwellMs, config.longDwellMs);
  const edgeDwellMs = Math.max(0, config.edgeDwellMs);
  const afkThresholdMs = Math.max(0, config.afkThresholdMs);

  let focusedDwellMs = 0;
  let topSeenMs = 0;
  let bottomSeenMs = 0;
  let lastActivityAtMs = initialActivityAtMs;
  let hasReadingActivity = false;
  let satisfied = false;

  const isRecentlyActive = (nowMs: number) => nowMs - lastActivityAtMs <= afkThresholdMs;

  const evaluate = (nowMs: number, layout: SmartReadLayoutSnapshot): boolean => {
    if (satisfied) return true;
    if (layout.kind === "loading") return false;
    if (!isRecentlyActive(nowMs)) return false;

    if (layout.kind === "fits") {
      if (focusedDwellMs >= shortDwellMs) {
        satisfied = true;
      }
      return satisfied;
    }

    const coveredBothEdges =
      topSeenMs >= edgeDwellMs && bottomSeenMs >= edgeDwellMs && focusedDwellMs >= shortDwellMs;
    const hitLongFallback = hasReadingActivity && focusedDwellMs >= longDwellMs;
    if (coveredBothEdges || hitLongFallback) {
      satisfied = true;
    }
    return satisfied;
  };

  return {
    tick: (deltaMs, nowMs, focused, layout) => {
      if (satisfied) return true;
      const safeDelta = Math.max(0, deltaMs);
      if (focused && isRecentlyActive(nowMs) && layout.kind !== "loading") {
        focusedDwellMs += safeDelta;
        if (layout.kind === "overflows") {
          if (layout.topVisible) topSeenMs += safeDelta;
          if (layout.bottomVisible) bottomSeenMs += safeDelta;
        }
      }
      return evaluate(nowMs, layout);
    },
    recordActivity: (nowMs) => {
      if (nowMs > lastActivityAtMs) {
        lastActivityAtMs = nowMs;
      }
    },
    recordReadingActivity: (nowMs) => {
      hasReadingActivity = true;
      if (nowMs > lastActivityAtMs) {
        lastActivityAtMs = nowMs;
      }
    },
    engage: () => {
      satisfied = true;
      return true;
    },
    isSatisfied: () => satisfied,
    getState: () => ({
      focusedDwellMs,
      topSeenMs,
      bottomSeenMs,
      hasReadingActivity,
      satisfied,
    }),
  };
}

function findScrollContainer(element: HTMLElement, view: Window): HTMLElement | null {
  let current: HTMLElement | null = element.parentElement;
  while (current && current !== view.document.body && current !== view.document.documentElement) {
    const style = view.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") &&
      current.clientHeight > 0
    ) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

/**
 * Inspects the rendered chat timeline to classify whether the latest assistant message
 * fits completely within the scroll viewport or overflows above/below it.
 */
export function measureLatestAssistantLayout(view: Window): SmartReadLayoutSnapshot {
  const doc = view.document;
  const timelineRoot = doc.querySelector<HTMLElement>("[data-timeline-root='true']");
  if (!timelineRoot) {
    return { kind: "fits" };
  }
  if (
    timelineRoot.dataset.timelineLoading === "true" ||
    timelineRoot.closest("[data-timeline-loading='true']") !== null
  ) {
    return { kind: "loading" };
  }

  const assistantRows = timelineRoot.querySelectorAll<HTMLElement>(
    "[data-message-role='assistant']",
  );
  const latestAssistant = assistantRows.item(assistantRows.length - 1);
  if (!latestAssistant) {
    return { kind: "fits" };
  }

  const rect = latestAssistant.getBoundingClientRect();
  if (rect.height <= 0 && rect.width <= 0) {
    return { kind: "fits" };
  }

  const scrollContainer = findScrollContainer(timelineRoot, view);
  const viewportTop = scrollContainer ? scrollContainer.getBoundingClientRect().top : 0;
  const viewportBottom = scrollContainer
    ? scrollContainer.getBoundingClientRect().bottom
    : view.innerHeight;

  const fits =
    rect.top >= viewportTop - VIEWPORT_EDGE_TOLERANCE_PX &&
    rect.bottom <= viewportBottom + VIEWPORT_EDGE_TOLERANCE_PX;
  if (fits) {
    return { kind: "fits" };
  }

  const topVisible =
    rect.top >= viewportTop - VIEWPORT_EDGE_TOLERANCE_PX && rect.top <= viewportBottom;
  const bottomVisible =
    rect.bottom <= viewportBottom + VIEWPORT_EDGE_TOLERANCE_PX && rect.bottom >= viewportTop;

  return {
    kind: "overflows",
    topVisible,
    bottomVisible,
  };
}

function isInThreadReadingArea(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("[data-sidebar], aside, nav, [role='dialog'], [role='menu']")) return false;
  return target.closest("[data-timeline-root='true'], main, [data-panel-group]") !== null;
}

function isEngagementClickTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("[data-sidebar], aside, nav, [role='dialog'], [role='menu']")) return false;
  const interactive = target.closest(
    "button, [role='button'], a[href], input, textarea, [contenteditable='true']",
  );
  if (!interactive) return false;
  // Ignore plain sidebar/header chrome outside the active thread workspace.
  return (
    interactive.closest("[data-timeline-root='true'], main, [data-panel-group]") !== null ||
    interactive.matches("textarea, [contenteditable='true']")
  );
}

function isEngagementInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest("[data-sidebar], aside, nav, [role='dialog']")) return false;
  return target.closest("textarea, input, [contenteditable='true']") !== null;
}

interface ActiveThreadBinding {
  readonly key: string;
  readonly shellAtom: Atom.Atom<SmartReadShell | null>;
}

interface WindowSmartReadAtoms {
  readonly documentViewedAtom: Atom.Atom<boolean>;
  readonly enabledAtom: Atom.Atom<boolean>;
  readonly activeThreadAtom: Atom.Writable<ActiveThreadBinding | null, ActiveThreadBinding | null>;
  readonly satisfiedTokenAtom: Atom.Writable<string | null, string | null>;
  readonly trackersByKey: Map<string, Atom.Atom<void>>;
}

const windowSmartReadAtoms = new WeakMap<Window, WindowSmartReadAtoms>();

function getOrCreateWindowSmartReadAtoms(view: Window): WindowSmartReadAtoms {
  const existing = windowSmartReadAtoms.get(view);
  if (existing) return existing;

  const isViewed = () => {
    const activity = getDocumentActivity(view);
    return activity.visible && activity.focused;
  };
  const documentViewedAtom = Atom.make((get) => {
    get.addFinalizer(subscribeDocumentActivity(() => get.setSelf(isViewed()), view));
    return isViewed();
  }).pipe(Atom.withLabel("smart-read-document-viewed"));

  const enabledAtom = Atom.make((get) => {
    get.addFinalizer(
      useCustomFeaturesStore.subscribe(() => {
        get.setSelf(isCustomFeatureActive(SMART_READ_FEATURE_ID));
      }),
    );
    return isCustomFeatureActive(SMART_READ_FEATURE_ID);
  }).pipe(Atom.withLabel("smart-read-enabled"));

  const activeThreadAtom = Atom.make<ActiveThreadBinding | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel("smart-read-active-thread"),
  );
  const satisfiedTokenAtom = Atom.make<string | null>(null).pipe(
    Atom.keepAlive,
    Atom.withLabel("smart-read-satisfied-token"),
  );

  const atoms: WindowSmartReadAtoms = {
    documentViewedAtom,
    enabledAtom,
    activeThreadAtom,
    satisfiedTokenAtom,
    trackersByKey: new Map(),
  };
  windowSmartReadAtoms.set(view, atoms);
  return atoms;
}

/**
 * Returns a per-thread visit tracker atom whose `viewingAtom` is scoped to `threadRef`
 * so switching away from an unread thread can never leak the next thread's `true` state
 * into the outgoing tracker while Effect Atom finishes tearing it down.
 */
export function getSmartReadTrackerAtom(
  view: Window,
  threadRef: ScopedThreadRef,
  shellAtom: Atom.Atom<SmartReadShell | null>,
  createTracker: (viewingAtom: Atom.Atom<boolean>) => (ref: ScopedThreadRef) => Atom.Atom<void>,
): Atom.Atom<void> {
  const atoms = getOrCreateWindowSmartReadAtoms(view);
  const key = threadKey(threadRef);
  const existing = atoms.trackersByKey.get(key);
  if (existing) return existing;

  // Derived synchronously from shellAtom so read -> unread locks before the visit tracker reads viewing().
  const perThreadViewingAtom = Atom.make((get) => {
    if (!get(atoms.documentViewedAtom)) return false;
    if (!get(atoms.enabledAtom)) return true;
    const active = get(atoms.activeThreadAtom);
    if (active === null || active.key !== key) return false;
    const shell = get(shellAtom);
    const unseenKey = resolveSmartReadUnseenKey(shell);
    if (unseenKey === null) return true;
    return get(atoms.satisfiedTokenAtom) === `${key}:${unseenKey}`;
  }).pipe(Atom.withLabel(`smart-read-viewing:${key}`));

  const trackerAtom = createTracker(perThreadViewingAtom)(threadRef);
  atoms.trackersByKey.set(key, trackerAtom);
  return trackerAtom;
}

function isWindowFocusedAndVisible(view: Window): boolean {
  return view.document.visibilityState === "visible" && view.document.hasFocus();
}

/**
 * Tracks the currently mounted chat thread and drives the hybrid read heuristic.
 * Must be called BEFORE `useAtomMount(threadVisitTrackerFor(view)(threadRef))` so
 * `activeThreadAtom` is initialized before the visit tracker subscribes.
 */
export function useSmartReadThread(
  view: Window,
  threadRef: ScopedThreadRef,
  shellAtom: Atom.Atom<SmartReadShell | null>,
): void {
  const registry = useContext(RegistryContext);
  const key = threadKey(threadRef);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds DOM activity/scroll/engagement listeners and dwell interval to the mounted thread
  useEffect(() => {
    const atoms = windowSmartReadAtoms.get(view);
    if (!atoms) return;

    registry.set(atoms.activeThreadAtom, { key, shellAtom });

    let currentToken: string | null = null;
    let controller: SmartReadController | null = null;
    let lastTickAtMs = Date.now();
    let lastGlobalActivityAtMs = Date.now();
    let timerId: ReturnType<typeof setInterval> | null = null;

    const stopTimer = () => {
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
    };

    const markSatisfied = (token: string) => {
      stopTimer();
      registry.set(atoms.satisfiedTokenAtom, token);
    };

    const readConfig = (): SmartReadConfig => ({
      shortDwellMs: getCustomSmartReadShortDwellMs(),
      longDwellMs: getCustomSmartReadLongDwellMs(),
      edgeDwellMs: SMART_READ_EDGE_DWELL_MS,
      afkThresholdMs: SMART_READ_AFK_THRESHOLD_MS,
    });

    const step = () => {
      if (controller === null || currentToken === null) return;
      if (!isCustomFeatureActive(SMART_READ_FEATURE_ID)) return;
      const nowMs = Date.now();
      const deltaMs = nowMs - lastTickAtMs;
      lastTickAtMs = nowMs;
      const focused = isWindowFocusedAndVisible(view);
      const layout = measureLatestAssistantLayout(view);
      if (controller.tick(deltaMs, nowMs, focused, layout)) {
        markSatisfied(currentToken);
      }
    };

    const syncToShell = (shell: SmartReadShell | null, fromThreadOpen: boolean) => {
      if (!isCustomFeatureActive(SMART_READ_FEATURE_ID)) {
        currentToken = null;
        controller = null;
        stopTimer();
        return;
      }
      const unseenKey = resolveSmartReadUnseenKey(shell);
      if (unseenKey === null) {
        currentToken = null;
        controller = null;
        stopTimer();
        return;
      }
      const token = `${key}:${unseenKey}`;
      if (token === currentToken) return;
      if (registry.get(atoms.satisfiedTokenAtom) === token) {
        currentToken = token;
        controller = null;
        stopTimer();
        return;
      }

      const nowMs = Date.now();
      // Opening/switching to a thread is itself user activity; a completion arriving while
      // already on the thread inherits the last real input timestamp so AFK stays unread.
      const initialActivityAtMs = fromThreadOpen ? nowMs : lastGlobalActivityAtMs;
      currentToken = token;
      lastTickAtMs = nowMs;
      controller = createSmartReadController(readConfig(), initialActivityAtMs);

      const layout = measureLatestAssistantLayout(view);
      if (controller.tick(0, nowMs, isWindowFocusedAndVisible(view), layout)) {
        markSatisfied(token);
        return;
      }

      stopTimer();
      timerId = setInterval(step, TICK_INTERVAL_MS);
    };

    const onActivity = () => {
      const nowMs = Date.now();
      lastGlobalActivityAtMs = nowMs;
      controller?.recordActivity(nowMs);
    };

    const onReadingActivity = (event: Event) => {
      const nowMs = Date.now();
      lastGlobalActivityAtMs = nowMs;
      if (isInThreadReadingArea(event.target)) {
        controller?.recordReadingActivity(nowMs);
      } else {
        controller?.recordActivity(nowMs);
      }
    };

    const onWheel = (event: WheelEvent) => {
      const nowMs = Date.now();
      lastGlobalActivityAtMs = nowMs;
      if (isInThreadReadingArea(event.target)) {
        controller?.recordReadingActivity(nowMs);
      } else {
        controller?.recordActivity(nowMs);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      onActivity();
    };

    const onScroll = (event: Event) => {
      const nowMs = Date.now();
      lastGlobalActivityAtMs = nowMs;
      if (
        event.target instanceof Element &&
        !event.target.closest("[data-sidebar], aside, nav, [role='dialog']")
      ) {
        controller?.recordReadingActivity(nowMs);
      } else {
        controller?.recordActivity(nowMs);
      }
      step();
    };

    const onClick = (event: MouseEvent) => {
      onReadingActivity(event);
      if (controller !== null && currentToken !== null && isEngagementClickTarget(event.target)) {
        controller.engage();
        markSatisfied(currentToken);
      }
    };

    const onInput = (event: Event) => {
      onActivity();
      if (controller !== null && currentToken !== null && isEngagementInputTarget(event.target)) {
        controller.engage();
        markSatisfied(currentToken);
      }
    };

    const onFocusOrVisibility = () => {
      lastTickAtMs = Date.now();
      if (isWindowFocusedAndVisible(view)) {
        onActivity();
      }
    };

    const doc = view.document;
    view.addEventListener("pointermove", onReadingActivity, { passive: true, capture: true });
    view.addEventListener("pointerdown", onReadingActivity, { passive: true, capture: true });
    view.addEventListener("wheel", onWheel, { passive: true, capture: true });
    view.addEventListener("keydown", onKeyDown, { passive: true, capture: true });
    view.addEventListener("scroll", onScroll, { passive: true, capture: true });
    view.addEventListener("click", onClick, { capture: true });
    doc.addEventListener("input", onInput, { capture: true });
    view.addEventListener("focus", onFocusOrVisibility);
    doc.addEventListener("visibilitychange", onFocusOrVisibility);

    syncToShell(registry.get(shellAtom), true);

    const unsubscribeShell = registry.subscribe(shellAtom, (nextShell) => {
      syncToShell(nextShell, false);
    });
    const unsubscribeFeatures = useCustomFeaturesStore.subscribe(() => {
      syncToShell(registry.get(shellAtom), false);
    });

    return () => {
      stopTimer();
      unsubscribeShell();
      unsubscribeFeatures();
      view.removeEventListener("pointermove", onReadingActivity, true);
      view.removeEventListener("pointerdown", onReadingActivity, true);
      view.removeEventListener("wheel", onWheel, true);
      view.removeEventListener("keydown", onKeyDown, true);
      view.removeEventListener("scroll", onScroll, true);
      view.removeEventListener("click", onClick, true);
      doc.removeEventListener("input", onInput, true);
      view.removeEventListener("focus", onFocusOrVisibility);
      doc.removeEventListener("visibilitychange", onFocusOrVisibility);
      // Clear activeThreadAtom (making viewingAtom false, never true) before useAtomMount tears down.
      if (registry.get(atoms.activeThreadAtom)?.key === key) {
        registry.set(atoms.activeThreadAtom, null);
      }
    };
  }, [key, registry, shellAtom, view]);
}
