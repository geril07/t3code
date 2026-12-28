import { useEffect } from "react";

const STYLE_ELEMENT_ID = "t3code-custom-sidebar-hover-freeze";
const LIST_ITEM_SELECTOR = "li[data-thread-item]";
const FROZEN_LIST_ATTR = "data-custom-hover-frozen";
const FREEZE_CHILD_ATTR = "data-custom-freeze-id";

function getStableRowIdentity(
  element: Element,
): { readonly selector: string; readonly key: string } | null {
  const threadKey = element.getAttribute("data-thread-item");
  if (threadKey) {
    return {
      key: `thread:${threadKey}`,
      selector: `[data-thread-item="${CSS.escape(threadKey)}"]`,
    };
  }
  const testId = element.getAttribute("data-testid");
  if (testId) {
    return {
      key: `testid:${testId}`,
      selector: `[data-testid="${CSS.escape(testId)}"]`,
    };
  }
  const groupId = element.getAttribute("data-thread-group");
  if (groupId) {
    return {
      key: `group:${groupId}`,
      selector: `[data-thread-group="${CSS.escape(groupId)}"]`,
    };
  }
  return null;
}

/**
 * #2: Visually freeze sidebar row order while the pointer hovers over a thread
 * row so automatic status updates (e.g. working -> idle) update card badges in
 * place without moving rows under the cursor. Releases on pointerleave,
 * pointerdown (so user clicks/drags/snoozes move immediately), or blur.
 */
export function SidebarHoverFreezeFeature() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- manages pointer and MutationObserver listeners to freeze visual flex order on hover
  useEffect(() => {
    let frozenList: HTMLUListElement | null = null;
    let frozenOrderByKey = new Map<string, number>();
    let stampedChildren: Element[] = [];
    let nextStampId = 1;
    let styleEl: HTMLStyleElement | null = null;
    let observer: MutationObserver | null = null;

    const ensureStyleEl = (): HTMLStyleElement => {
      if (styleEl && styleEl.isConnected) return styleEl;
      const existing = document.getElementById(STYLE_ELEMENT_ID);
      if (existing instanceof HTMLStyleElement) {
        styleEl = existing;
        return existing;
      }
      const next = document.createElement("style");
      next.id = STYLE_ELEMENT_ID;
      document.head.appendChild(next);
      styleEl = next;
      return next;
    };

    const getChildIdentity = (
      child: Element,
    ): { readonly selector: string; readonly key: string } => {
      const stable = getStableRowIdentity(child);
      if (stable) return stable;
      let stamp = child.getAttribute(FREEZE_CHILD_ATTR);
      if (!stamp) {
        stamp = `f-${nextStampId++}`;
        child.setAttribute(FREEZE_CHILD_ATTR, stamp);
        stampedChildren.push(child);
      }
      return {
        key: `stamp:${stamp}`,
        selector: `[${FREEZE_CHILD_ATTR}="${CSS.escape(stamp)}"]`,
      };
    };

    const writeFreezeCss = () => {
      if (!frozenList) return;
      const rules: string[] = [];
      let fallbackOrder = frozenOrderByKey.size + 1;

      for (const child of frozenList.children) {
        // Assign an explicit order to every direct child (including non-thread
        // rows like "Show 25 more", dividers, and section headers) so none fall
        // back to CSS default `order: 0` and jump to the top on hover.
        const identity = getChildIdentity(child);
        let order = frozenOrderByKey.get(identity.key);
        if (order === undefined) {
          order = fallbackOrder++;
          frozenOrderByKey.set(identity.key, order);
        }
        rules.push(
          `:root[data-custom-frontend="on"] ul[${FROZEN_LIST_ATTR}="true"] > ${identity.selector} { order: ${order}; }`,
        );
      }

      ensureStyleEl().textContent = rules.join("\n");
    };

    const releaseFreeze = () => {
      observer?.disconnect();
      observer = null;
      if (frozenList) {
        frozenList.removeAttribute(FROZEN_LIST_ATTR);
      }
      for (const child of stampedChildren) {
        child.removeAttribute(FREEZE_CHILD_ATTR);
      }
      stampedChildren = [];
      frozenList = null;
      frozenOrderByKey = new Map();
      if (styleEl) {
        styleEl.textContent = "";
      }
    };

    const engageFreeze = (list: HTMLUListElement) => {
      if (frozenList === list) return;
      releaseFreeze();
      frozenList = list;
      frozenList.setAttribute(FROZEN_LIST_ATTR, "true");
      frozenOrderByKey = new Map();

      let index = 1;
      for (const child of list.children) {
        const identity = getChildIdentity(child);
        frozenOrderByKey.set(identity.key, index);
        index += 1;
      }

      writeFreezeCss();
      observer = new MutationObserver(() => {
        if (!frozenList || !frozenList.isConnected) {
          releaseFreeze();
          return;
        }
        writeFreezeCss();
      });
      observer.observe(list, { childList: true });
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.buttons !== 0) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const row = target.closest(LIST_ITEM_SELECTOR);
      if (!row) return;
      const list = row.parentElement;
      if (!(list instanceof HTMLUListElement)) return;
      if (!list.closest('[data-slot="sidebar-content"], [data-custom-shelf-dock="true"]')) return;
      engageFreeze(list);
    };

    const onPointerOut = (event: PointerEvent) => {
      if (!frozenList) return;
      const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (related && frozenList.contains(related)) return;
      releaseFreeze();
    };

    const onPointerDown = () => {
      if (frozenList) releaseFreeze();
    };

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", releaseFreeze);

    return () => {
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", releaseFreeze);
      releaseFreeze();
      styleEl?.remove();
      styleEl = null;
    };
  }, []);

  return null;
}
