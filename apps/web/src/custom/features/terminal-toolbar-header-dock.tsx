import {
  ChevronDown,
  Plus,
  SquareSplitHorizontal,
  SquareSplitVertical,
  Trash2,
  X,
} from "lucide-react";
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { closeOpenPopups } from "~/components/ui/open-popups";
import { Tooltip, TooltipPopup, TooltipTrigger } from "~/components/ui/tooltip";

const DOCK_SLOT_ATTR = "data-custom-terminal-header-dock";
const FLOATING_TOOLBAR_SELECTOR = ":scope > .pointer-events-none.absolute.right-2.top-2";

type TerminalActionIconKind =
  | "split-horizontal"
  | "split-vertical"
  | "new"
  | "close"
  | "hide"
  | "dismiss";

interface DockedTerminalAction {
  readonly key: string;
  readonly label: string;
  readonly disabled: boolean;
  readonly icon: TerminalActionIconKind;
  readonly sourceButton: HTMLButtonElement;
}

interface DockedTerminalTarget {
  readonly slot: HTMLDivElement;
  readonly actions: readonly DockedTerminalAction[];
}

function classifyButtonIcon(button: HTMLButtonElement): TerminalActionIconKind {
  const svg = button.querySelector("svg");
  const cls = svg?.getAttribute("class") ?? "";
  if (cls.includes("square-split-horizontal")) return "split-horizontal";
  if (cls.includes("square-split-vertical")) return "split-vertical";
  if (cls.includes("lucide-plus")) return "new";
  if (cls.includes("lucide-trash")) return "close";
  if (cls.includes("chevron-down")) return "hide";
  return "dismiss";
}

function renderActionIcon(icon: TerminalActionIconKind) {
  switch (icon) {
    case "split-horizontal":
      return <SquareSplitHorizontal className="size-3.25" aria-hidden="true" />;
    case "split-vertical":
      return <SquareSplitVertical className="size-3.25" aria-hidden="true" />;
    case "new":
      return <Plus className="size-3.25" aria-hidden="true" />;
    case "close":
      return <Trash2 className="size-3.25" aria-hidden="true" />;
    case "hide":
      return <ChevronDown className="size-3.25" aria-hidden="true" />;
    case "dismiss":
      return <X className="size-3.25" aria-hidden="true" />;
  }
}

function isDrawerVisible(drawer: HTMLElement): boolean {
  if (!drawer.isConnected) return false;
  if (drawer.closest("[inert], [hidden]")) return false;
  const style = getComputedStyle(drawer);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = drawer.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findRightPanelTabbar(drawer: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = drawer.parentElement;
  while (node) {
    const tabbar = node.querySelector<HTMLElement>(":scope > [data-right-panel-tabbar]");
    if (tabbar) return tabbar;
    node = node.parentElement;
  }
  return null;
}

function targetsEqual(
  a: readonly DockedTerminalTarget[],
  b: readonly DockedTerminalTarget[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const ta = a[i]!;
    const tb = b[i]!;
    if (ta.slot !== tb.slot || ta.actions.length !== tb.actions.length) return false;
    for (let j = 0; j < ta.actions.length; j += 1) {
      const aa = ta.actions[j]!;
      const ab = tb.actions[j]!;
      if (
        aa.key !== ab.key ||
        aa.label !== ab.label ||
        aa.disabled !== ab.disabled ||
        aa.icon !== ab.icon ||
        aa.sourceButton !== ab.sourceButton
      ) {
        return false;
      }
    }
  }
  return true;
}

class TerminalHeaderDockStore {
  #slotsByTabbar = new Map<HTMLElement, HTMLDivElement>();
  #targets: readonly DockedTerminalTarget[] = [];
  #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): readonly DockedTerminalTarget[] => this.#targets;

  #emit() {
    for (const listener of this.#listeners) listener();
  }

  reconcile(doc: Document) {
    const drawers = doc.querySelectorAll<HTMLElement>(
      '[data-thread-terminal-drawer][data-terminal-owner="right-panel"]',
    );

    const activeTabbars = new Map<HTMLElement, readonly DockedTerminalAction[]>();

    for (const drawer of drawers) {
      if (!isDrawerVisible(drawer)) continue;
      const floating = drawer.querySelector<HTMLElement>(FLOATING_TOOLBAR_SELECTOR);
      if (!floating) continue;
      const buttons = Array.from(floating.querySelectorAll<HTMLButtonElement>("button"));
      if (buttons.length === 0) continue;

      const tabbar = findRightPanelTabbar(drawer);
      if (!tabbar) continue;

      const actions: DockedTerminalAction[] = buttons.map((button, index) => ({
        key: `${index}:${button.getAttribute("aria-label") ?? ""}`,
        label: button.getAttribute("aria-label") ?? "",
        disabled: button.disabled,
        icon: classifyButtonIcon(button),
        sourceButton: button,
      }));
      activeTabbars.set(tabbar, actions);
    }

    for (const [tabbar, slot] of this.#slotsByTabbar.entries()) {
      if (!activeTabbars.has(tabbar) || !tabbar.isConnected) {
        slot.remove();
        this.#slotsByTabbar.delete(tabbar);
      }
    }

    const nextTargets: DockedTerminalTarget[] = [];
    for (const [tabbar, actions] of activeTabbars.entries()) {
      let slot = this.#slotsByTabbar.get(tabbar);
      if (!slot) {
        slot = doc.createElement("div");
        slot.setAttribute(DOCK_SLOT_ATTR, "");
        slot.className = "no-drag ml-1 flex shrink-0 items-center";
        this.#slotsByTabbar.set(tabbar, slot);
      }
      const tabStrip = tabbar.firstElementChild;
      if (tabStrip && tabStrip.nextElementSibling !== slot) {
        tabStrip.after(slot);
      } else if (!tabStrip && slot.parentElement !== tabbar) {
        tabbar.append(slot);
      }
      nextTargets.push({ slot, actions });
    }

    if (targetsEqual(this.#targets, nextTargets)) return;
    this.#targets = nextTargets;
    this.#emit();
  }

  dispose() {
    for (const slot of this.#slotsByTabbar.values()) slot.remove();
    this.#slotsByTabbar.clear();
    this.#targets = [];
  }
}

export function TerminalToolbarHeaderDockFeature() {
  const [store] = useState(() => new TerminalHeaderDockStore());
  const targets = useSyncExternalStore(store.subscribe, store.getSnapshot);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes right-panel terminal drawer DOM to dock single-terminal toolbar into tabbar
  useEffect(() => {
    const doc = document;
    let frameId: number | null = null;
    const schedule = () => {
      if (frameId !== null) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        store.reconcile(doc);
      });
    };

    store.reconcile(doc);

    const observer = new MutationObserver((records) => {
      const relevant = records.some((record) => {
        const el = record.target instanceof Element ? record.target : record.target.parentElement;
        if (el?.closest(`[${DOCK_SLOT_ATTR}], [data-custom-xterm-host], .xterm, canvas`)) {
          return false;
        }
        return true;
      });
      if (relevant) schedule();
    });

    observer.observe(doc.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["inert", "hidden", "class", "disabled", "aria-label"],
    });

    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      observer.disconnect();
      store.dispose();
    };
  }, [store]);

  return (
    <>
      {targets.map((target, targetIndex) =>
        createPortal(
          <div
            data-custom-terminal-header-toolbar=""
            className="inline-flex items-center overflow-hidden rounded-md border border-border/80 bg-background/80 shadow-xs"
          >
            {target.actions.map((action, index) => (
              <Fragment key={action.key}>
                {index > 0 ? <div className="h-3.5 w-px bg-border/80" /> : null}
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        disabled={action.disabled}
                        aria-label={action.label}
                        className={`inline-flex items-center justify-center p-1 text-foreground/85 transition-colors ${
                          action.disabled
                            ? "cursor-not-allowed opacity-50"
                            : "hover:bg-accent hover:text-foreground"
                        }`}
                        onClick={() => {
                          action.sourceButton.click();
                          // Stock TerminalActionButton wraps its button in Base UI's <Popover>,
                          // which opens its tooltip-styled popup on click; dismiss that ghost popup.
                          queueMicrotask(closeOpenPopups);
                          window.requestAnimationFrame(closeOpenPopups);
                        }}
                      >
                        {renderActionIcon(action.icon)}
                      </button>
                    }
                  />
                  <TooltipPopup side="bottom">{action.label}</TooltipPopup>
                </Tooltip>
              </Fragment>
            ))}
          </div>,
          target.slot,
          `terminal-dock-${targetIndex}`,
        ),
      )}
    </>
  );
}
