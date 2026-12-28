import { useEffect } from "react";

const NAVIGABLE_CONTAINER_SELECTOR = [
  '[role="menu"]',
  '[role="listbox"]',
  '[data-slot="menu-popup"]',
  '[data-slot="select-popup"]',
  '[data-slot="combobox-popup"]',
  '[data-slot="autocomplete-popup"]',
  '[data-slot="command-dialog-popup"]',
  '[data-slot="command-overlay-popup"]',
  "[data-model-picker-content]",
].join(", ");

const CONTROLLED_LIST_SELECTOR = [
  '[role="listbox"]',
  '[role="menu"]',
  '[data-slot="command-list"]',
  '[data-slot="autocomplete-list"]',
  '[data-slot="combobox-list"]',
  '[data-slot="select-list"]',
].join(", ");

const SKIP_CONTAINER_SELECTOR = "[data-terminal-owner], [data-keybinding-capture]";

type KeyLikeEvent = Pick<
  KeyboardEvent,
  "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing" | "keyCode" | "code" | "key"
>;

export function resolveCtrlNpArrowKey(event: KeyLikeEvent): "ArrowDown" | "ArrowUp" | null {
  if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  if (event.isComposing || event.keyCode === 229) return null;

  if (event.code === "KeyN") return "ArrowDown";
  if (event.code === "KeyP") return "ArrowUp";

  if (!event.code) {
    const key = event.key.toLowerCase();
    if (key === "n") return "ArrowDown";
    if (key === "p") return "ArrowUp";
  }

  return null;
}

function resolveEventElement(target: EventTarget | null, fallbackDoc: Document): Element | null {
  if (target instanceof Element) return target;
  if (target instanceof Node && target.parentElement) return target.parentElement;
  if (target === window || target === fallbackDoc) return fallbackDoc.activeElement;
  return null;
}

function controlsOpenList(element: Element): boolean {
  const controller = element.closest("[aria-controls]");
  if (!controller) return false;
  if (controller.getAttribute("aria-expanded") === "false") return false;

  const ids = controller.getAttribute("aria-controls")?.trim().split(/\s+/) ?? [];
  const doc = controller.ownerDocument;
  for (const id of ids) {
    if (!id) continue;
    const controlled = doc.getElementById(id);
    if (controlled && controlled.matches(CONTROLLED_LIST_SELECTOR)) {
      return true;
    }
  }
  return false;
}

export function isCtrlNpNavigableElement(element: Element | null): boolean {
  if (!element) return false;
  if (element.closest(SKIP_CONTAINER_SELECTOR) !== null) return false;
  if (element.closest(NAVIGABLE_CONTAINER_SELECTOR) !== null) return true;
  if (element.closest('[role="combobox"][aria-expanded="true"]') !== null) return true;
  if (element.closest("[aria-activedescendant]") !== null) return true;
  return controlsOpenList(element);
}

/**
 * Translates bare Ctrl+N / Ctrl+P into ArrowDown / ArrowUp inside menus,
 * listboxes, expanded comboboxes, command palettes, and composer completions
 * while leaving terminals, keybinding capture, and normal typing untouched.
 */
export function CtrlNpNavigationFeature() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- installs and tears down a capture-phase window keydown shim for Ctrl+N/P list navigation
  useEffect(() => {
    const onKeyDownCapture = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const arrowKey = resolveCtrlNpArrowKey(event);
      if (!arrowKey) return;

      const element = resolveEventElement(event.target, document);
      if (!isCtrlNpNavigableElement(element) || !element) return;

      event.preventDefault();
      event.stopImmediatePropagation();

      element.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: arrowKey,
          code: arrowKey,
          bubbles: true,
          cancelable: true,
          composed: true,
          repeat: event.repeat,
        }),
      );
    };

    window.addEventListener("keydown", onKeyDownCapture, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDownCapture, { capture: true });
    };
  }, []);

  return null;
}
