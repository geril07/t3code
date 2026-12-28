/* oxlint-disable t3code/no-untranslated-copy -- custom fork composer widget stays English-only to avoid churning all 11 upstream i18n catalogs */
import {
  deriveLatestContextWindowSnapshot,
  keptProviderTurns,
  latestProviderTurnTokenUsage,
  type ContextWindowSnapshot,
} from "@t3tools/client-runtime/state/context-window";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { selectCompactionRows } from "../../components/chat/threadSelections";
import { Button } from "../../components/ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../../components/ui/popover";
import { useThreadRouteRef } from "../../hooks/useThreadRouteTarget";
import {
  useQuietThreadShell,
  useQuietThreadVisibleTurnItemsValue,
  useThreadOutline,
} from "../../state/entities";

const SLOT_ATTR = "data-custom-context-circle-slot";
const RING_RADIUS = 9.75;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatTokens(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(count >= 100_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  }
  return String(Math.round(count));
}

function findComposerMountParent(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[data-chat-composer-footer="true"] [data-chat-composer-actions="right"]',
  );
}

function attachSlotContainer(parent: HTMLElement): HTMLDivElement {
  const existing = parent.querySelector<HTMLDivElement>(`:scope > [${SLOT_ATTR}="true"]`);
  if (existing) return existing;
  const slot = document.createElement("div");
  slot.setAttribute(SLOT_ATTR, "true");
  slot.className = "flex shrink-0 items-center";
  const footerControls = parent.querySelector(':scope > [data-chat-composer-controls="footer"]');
  if (footerControls && footerControls.nextSibling) {
    parent.insertBefore(slot, footerControls.nextSibling);
  } else {
    parent.appendChild(slot);
  }
  return slot;
}

function ContextCircleWidget({ usage }: { readonly usage: ContextWindowSnapshot }) {
  const maxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const rawPct =
    maxTokens !== null && usage.usedPercentage !== null
      ? Math.max(0, Math.min(100, usage.usedPercentage))
      : null;
  const roundedPct = rawPct !== null ? Math.round(rawPct) : null;
  const dashOffset =
    rawPct !== null ? RING_CIRCUMFERENCE * (1 - rawPct / 100) : RING_CIRCUMFERENCE * 0.75;
  const strokeColor =
    rawPct === null
      ? "currentColor"
      : rawPct >= 90
        ? "var(--color-error)"
        : rawPct >= 80
          ? "var(--color-warning)"
          : "currentColor";

  const usedFormatted = formatTokens(usage.usedTokens);
  const maxFormatted = maxTokens !== null ? formatTokens(maxTokens) : null;
  const label =
    roundedPct !== null
      ? `Context window: ${roundedPct}% used (${usedFormatted} / ${maxFormatted})`
      : `Context window: ${usedFormatted} tokens used`;

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={100}
        closeDelay={120}
        render={
          <Button
            type="button"
            variant="ghost-muted"
            size="icon-xs"
            aria-label={label}
            className="relative size-7"
          >
            <svg viewBox="0 0 24 24" className="size-4.5 -rotate-90" aria-hidden>
              <circle
                cx="12"
                cy="12"
                r={RING_RADIUS}
                fill="none"
                className="stroke-muted-foreground/25"
                strokeWidth="3"
              />
              <circle
                cx="12"
                cy="12"
                r={RING_RADIUS}
                fill="none"
                stroke={strokeColor}
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={dashOffset}
              />
            </svg>
          </Button>
        }
      />
      <PopoverPopup side="top" align="end" width="sm" padding="compact">
        <div className="space-y-2 text-xs">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium text-foreground">Context window</span>
            <span className="font-mono text-muted-foreground tabular-nums">
              {roundedPct !== null ? `${roundedPct}%` : usedFormatted}
            </span>
          </div>
          {rawPct !== null ? (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={
                  rawPct >= 90
                    ? "h-full rounded-full bg-error"
                    : rawPct >= 80
                      ? "h-full rounded-full bg-warning"
                      : "h-full rounded-full bg-foreground/75"
                }
                style={{ width: `${rawPct}%` }}
              />
            </div>
          ) : null}
          <div className="space-y-1 text-muted-foreground">
            <div className="flex justify-between gap-2">
              <span>Used</span>
              <span className="font-mono text-foreground tabular-nums">
                {maxFormatted !== null ? `${usedFormatted} / ${maxFormatted}` : usedFormatted}
              </span>
            </div>
            {usage.inputTokens != null ? (
              <div className="flex justify-between gap-2">
                <span>Input</span>
                <span className="font-mono tabular-nums">{formatTokens(usage.inputTokens)}</span>
              </div>
            ) : null}
            {usage.cachedInputTokens != null && usage.cachedInputTokens > 0 ? (
              <div className="flex justify-between gap-2">
                <span>Cached</span>
                <span className="font-mono tabular-nums">
                  {formatTokens(usage.cachedInputTokens)}
                </span>
              </div>
            ) : null}
            {usage.outputTokens != null ? (
              <div className="flex justify-between gap-2">
                <span>Output</span>
                <span className="font-mono tabular-nums">{formatTokens(usage.outputTokens)}</span>
              </div>
            ) : null}
            {usage.autoCompactThreshold != null && usage.autoCompactThreshold > 0 ? (
              <div className="flex justify-between gap-2">
                <span>Auto-compact</span>
                <span className="font-mono tabular-nums">
                  {formatTokens(usage.autoCompactThreshold)}
                </span>
              </div>
            ) : null}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

/**
 * #9: Restores the circular context-window indicator in the chat composer footer
 * via a clean portal into `[data-chat-composer-actions="right"]`, using the live
 * Effect-atom thread projection data still streamed by the backend in v0.1.18.
 */
export function ComposerContextCircleFeature() {
  const routeThreadRef = useThreadRouteRef();
  const serverThreadShell = useQuietThreadShell(routeThreadRef);
  const detailRef = serverThreadShell !== null ? routeThreadRef : null;
  const serverThreadProjection = useThreadOutline(detailRef);
  const serverProjection = serverThreadProjection?.projection ?? null;
  const activeProviderThread = serverProjection?.providerThreads.find(
    (thread) => thread.id === serverProjection.thread.activeProviderThreadId,
  );
  const activeThreadLiveTokenUsage = latestProviderTurnTokenUsage(
    serverProjection ? keptProviderTurns(serverProjection) : [],
    serverProjection,
    activeProviderThread,
  );
  const serverCompactionRows = useQuietThreadVisibleTurnItemsValue(detailRef, selectCompactionRows);
  const activeContextWindow = deriveLatestContextWindowSnapshot(
    serverCompactionRows,
    activeThreadLiveTokenUsage,
    activeProviderThread,
  );

  const [slotEl, setSlotEl] = useState<HTMLDivElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks the composer footer DOM slot across thread navigation and remounts
  useEffect(() => {
    let currentSlot: HTMLDivElement | null = null;

    const syncSlot = () => {
      const parent = findComposerMountParent();
      if (!parent) {
        if (currentSlot) {
          currentSlot.remove();
          currentSlot = null;
          setSlotEl(null);
        }
        return;
      }
      if (currentSlot && currentSlot.parentElement === parent) return;
      currentSlot?.remove();
      currentSlot = attachSlotContainer(parent);
      setSlotEl(currentSlot);
    };

    syncSlot();
    const observer = new MutationObserver(syncSlot);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      currentSlot?.remove();
      setSlotEl(null);
    };
  }, []);

  if (!slotEl || !activeContextWindow) return null;
  return createPortal(<ContextCircleWidget usage={activeContextWindow} />, slotEl);
}
