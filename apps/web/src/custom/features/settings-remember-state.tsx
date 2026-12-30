import { useLocation } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { isCustomFeatureActive } from "../features";

const STORAGE_KEY = "t3code:custom-settings-remember-state:v1";

interface SavedSettingsState {
  lastPathname: string | null;
  scrollTopByPath: Record<string, number>;
}

const memoryState: SavedSettingsState = loadInitialState();

function loadInitialState(): SavedSettingsState {
  try {
    const raw = typeof window !== "undefined" ? window.sessionStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return { lastPathname: null, scrollTopByPath: {} };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return { lastPathname: null, scrollTopByPath: {} };
    }
    const record = parsed as Record<string, unknown>;
    const lastPathname =
      typeof record.lastPathname === "string" && record.lastPathname.startsWith("/settings/")
        ? record.lastPathname
        : null;
    const scrollTopByPath: Record<string, number> = {};
    if (typeof record.scrollTopByPath === "object" && record.scrollTopByPath !== null) {
      for (const [key, value] of Object.entries(
        record.scrollTopByPath as Record<string, unknown>,
      )) {
        if (key.startsWith("/settings/") && typeof value === "number" && Number.isFinite(value)) {
          scrollTopByPath[key] = Math.max(0, value);
        }
      }
    }
    return { lastPathname, scrollTopByPath };
  } catch {
    return { lastPathname: null, scrollTopByPath: {} };
  }
}

function persistState(): void {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memoryState));
    }
  } catch {}
}

export function getRememberedSettingsPath(): string | null {
  if (!isCustomFeatureActive("settings-remember-state")) return null;
  const saved = memoryState.lastPathname;
  return saved && saved.startsWith("/settings/") ? saved : null;
}

export function resetRememberedSettingsStateForTests(): void {
  memoryState.lastPathname = null;
  memoryState.scrollTopByPath = {};
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {}
}

function normalizePathname(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed.length > 0 ? trimmed : "/";
}

/**
 * Remembers the last active Settings tab and per-tab scroll position so
 * closing Settings to inspect a change (e.g. theme) and reopening Settings
 * returns directly to the same tab and scroll offset.
 */
export function SettingsRememberStateFeature() {
  const pathname = useLocation({ select: (location) => normalizePathname(location.pathname) });
  const hash = useLocation({ select: (location) => location.hash });
  const activePathRef = useRef<string>(pathname);
  const restoringScrollRef = useRef(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- saves active Settings tab and restores its scroll offset on mount
  useEffect(() => {
    activePathRef.current = pathname;

    if (!pathname.startsWith("/settings/")) return;

    memoryState.lastPathname = pathname;
    persistState();

    if (hash.length > 0) return;
    const savedScrollTop = memoryState.scrollTopByPath[pathname];
    if (!savedScrollTop || savedScrollTop <= 0) return;

    restoringScrollRef.current = true;
    let raf1 = 0;
    let raf2 = 0;
    const applyScroll = () => {
      const container = document.querySelector<HTMLElement>("[data-settings-page-scroll]");
      if (container) {
        container.scrollTop = savedScrollTop;
      }
    };
    raf1 = window.requestAnimationFrame(() => {
      applyScroll();
      raf2 = window.requestAnimationFrame(() => {
        applyScroll();
        restoringScrollRef.current = false;
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      restoringScrollRef.current = false;
    };
  }, [pathname, hash]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- captures Settings scroll offset passively on [data-settings-page-scroll]
  useEffect(() => {
    const onScrollCapture = (event: Event) => {
      if (restoringScrollRef.current) return;
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.hasAttribute("data-settings-page-scroll")) {
        return;
      }
      const currentPath = activePathRef.current;
      if (!currentPath.startsWith("/settings/")) return;
      memoryState.scrollTopByPath[currentPath] = target.scrollTop;
      persistState();
    };

    document.addEventListener("scroll", onScrollCapture, { capture: true, passive: true });
    return () => {
      document.removeEventListener("scroll", onScrollCapture, true);
    };
  }, []);

  return null;
}
