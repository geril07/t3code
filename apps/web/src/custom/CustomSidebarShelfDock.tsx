/* oxlint-disable t3code/no-untranslated-copy -- custom fork shelf dock controls stay English-only to avoid churning all 11 upstream i18n catalogs */
import { DndContext, type SensorDescriptor, type SensorOptions } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { ChevronDownIcon, Maximize2Icon, Minimize2Icon } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "../components/ui/button";
import { CollapsibleSectionHeader } from "../components/ui/collapsible-section-header";
import { observeResize } from "../lib/observeResize";
import { cn } from "../lib/utils";

const STORAGE_KEY = "t3code:custom-shelf-dock:v1";
const DEFAULT_SPLIT_RATIO = 0.55;
const MIN_SPLIT_RATIO = 0.1;
const MAX_SPLIT_RATIO = 1;
const SNAP_MAXIMIZE_RATIO = 0.96;
const MIN_SHELF_BODY_PX = 56;
const FALLBACK_HEADER_PX = 32;
const FALLBACK_CHROME_PX = 10;

// Inert dnd-kit contexts isolate portaled shelf rows from the outer sidebar
// DndContext so dragging or clicking inside docked shelves never triggers
// cross-container sorting or scrolls the Active list.
const INERT_DND_SENSORS: SensorDescriptor<SensorOptions>[] = [];
const INERT_SORTABLE_ITEMS: string[] = [];
const INERT_SORTING_STRATEGY = () => null;

export type DockedSidebarShelfId = "working" | "snoozed" | "settled";

export function isDockedShelfSection(section: string): section is DockedSidebarShelfId {
  return section === "working" || section === "snoozed" || section === "settled";
}

export function filterDockedSortableItems<
  T extends
    | { readonly kind: "marker"; readonly marker: string }
    | { readonly kind: "thread" | "group"; readonly section: string },
>(items: readonly T[]): readonly T[] {
  return items.filter((item) =>
    item.kind === "marker"
      ? item.marker === "pinned-header" ||
        item.marker === "pinned-divider" ||
        item.marker === "active-placeholder"
      : item.section === "pinned" || item.section === "active",
  );
}

export interface DockedSidebarShelf {
  readonly id: DockedSidebarShelfId;
  readonly label: string;
  readonly count: number;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly items: readonly ReactNode[];
  readonly showMore?:
    | {
        readonly hiddenCount: number;
        readonly pageSize: number;
        readonly loading: boolean;
        readonly failed: boolean;
        readonly onRetry: () => void;
        readonly onShowMore: () => void;
      }
    | undefined;
}

interface PersistedDockState {
  readonly splitRatio: number;
  readonly maximized: boolean;
}

interface DockMeasurements {
  readonly overheadPx: number;
  readonly bodyHeights: Readonly<Partial<Record<DockedSidebarShelfId, number>>>;
}

const EMPTY_MEASUREMENTS: DockMeasurements = {
  overheadPx: 0,
  bodyHeights: {},
};

function loadDockState(): PersistedDockState {
  if (typeof window === "undefined") {
    return { splitRatio: DEFAULT_SPLIT_RATIO, maximized: false };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { splitRatio: DEFAULT_SPLIT_RATIO, maximized: false };
    const parsed = JSON.parse(raw) as Partial<PersistedDockState>;
    const splitRatio =
      typeof parsed.splitRatio === "number" && Number.isFinite(parsed.splitRatio)
        ? Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, parsed.splitRatio))
        : DEFAULT_SPLIT_RATIO;
    return {
      splitRatio,
      maximized: parsed.maximized === true,
    };
  } catch {
    return { splitRatio: DEFAULT_SPLIT_RATIO, maximized: false };
  }
}

function saveDockState(state: PersistedDockState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

/**
 * Water-filling allocator for open shelf scroll bodies.
 * Short shelves take their exact natural height (shrink-to-fit, never crushed)
 * and donate unused budget to overflowing shelves so dragging the top splitter
 * moves the dock border 1:1 with the cursor regardless of how many shelves are open.
 */
export function allocateShelfBodyHeights(input: {
  readonly availableBodyPx: number;
  readonly naturalHeights: readonly { readonly id: string; readonly height: number }[];
  readonly minBodyPx: number;
}): ReadonlyMap<string, number> {
  const result = new Map<string, number>();
  const count = input.naturalHeights.length;
  if (count === 0) return result;

  const totalAvailable = Math.max(input.minBodyPx * count, Math.round(input.availableBodyPx));
  const sorted = [...input.naturalHeights].toSorted((a, b) => a.height - b.height);
  let remainingBudget = totalAvailable;

  for (let i = 0; i < sorted.length; i += 1) {
    const entry = sorted[i]!;
    const remainingCount = sorted.length - i;
    const fairShare = remainingBudget / remainingCount;
    if (entry.height <= fairShare) {
      result.set(entry.id, entry.height);
      remainingBudget -= entry.height;
    } else {
      const base = Math.floor(remainingBudget / remainingCount);
      let remainder = Math.round(remainingBudget) - base * remainingCount;
      for (let j = i; j < sorted.length; j += 1) {
        const extra = remainder > 0 ? 1 : 0;
        if (remainder > 0) remainder -= 1;
        result.set(sorted[j]!.id, Math.max(input.minBodyPx, base + extra));
      }
      break;
    }
  }

  return result;
}

function sameMeasurements(left: DockMeasurements, right: DockMeasurements): boolean {
  if (left.overheadPx !== right.overheadPx) return false;
  const ids: readonly DockedSidebarShelfId[] = ["working", "snoozed", "settled"];
  for (const id of ids) {
    if (left.bodyHeights[id] !== right.bodyHeights[id]) return false;
  }
  return true;
}

/**
 * #3 (Shape B2): Pinned bottom shelf dock with independent per-shelf scroll
 * areas, 55% default split cap, 1:1 draggable resize divider, and 1-click maximize.
 * Shrink-to-fit ensures short shelves never reserve unused blank space.
 */
export function CustomSidebarShelfDock(props: {
  readonly containerEl: HTMLDivElement;
  readonly shelves: readonly DockedSidebarShelf[];
}) {
  const [dockState, setDockState] = useState<PersistedDockState>(loadDockState);
  const [containerHeight, setContainerHeight] = useState<number>(
    () => props.containerEl.clientHeight,
  );
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);
  const [measurements, setMeasurements] = useState<DockMeasurements>(EMPTY_MEASUREMENTS);

  const dockRef = useRef<HTMLDivElement | null>(null);
  const headerRefs = useRef<Partial<Record<DockedSidebarShelfId, HTMLDivElement | null>>>({});
  const bodyContentRefs = useRef<Partial<Record<DockedSidebarShelfId, HTMLDivElement | null>>>({});

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks the sidebar split container height for pixel-exact dock caps
  useEffect(() => {
    const el = props.containerEl;
    const measure = () => setContainerHeight(el.clientHeight);
    measure();
    return observeResize(el, measure);
  }, [props.containerEl]);

  const visibleShelves = props.shelves.filter((shelf) => shelf.count > 0 || shelf.items.length > 0);
  const openShelves = visibleShelves.filter((shelf) => shelf.expanded);
  const shelfStructureKey = visibleShelves
    .map(
      (shelf) =>
        `${shelf.id}:${shelf.expanded ? 1 : 0}:${shelf.items.length}:${shelf.showMore ? 1 : 0}`,
    )
    .join("|");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures real header and inner body heights so water-filling allocation matches rendered dock pixels 1:1
  useLayoutEffect(() => {
    const entries = shelfStructureKey
      ? shelfStructureKey.split("|").map((part) => {
          const [id, expandedFlag] = part.split(":");
          return {
            id: id as DockedSidebarShelfId,
            expanded: expandedFlag === "1",
          };
        })
      : [];

    const measure = () => {
      const dockEl = dockRef.current;
      if (!dockEl) return;
      const dockStyle = getComputedStyle(dockEl);
      const chromePx =
        (Number.parseFloat(dockStyle.borderTopWidth) || 0) +
        (Number.parseFloat(dockStyle.paddingTop) || 0) +
        (Number.parseFloat(dockStyle.paddingBottom) || 0) +
        Math.max(0, entries.length - 1);

      let overheadPx = chromePx;
      const bodyHeights: Partial<Record<DockedSidebarShelfId, number>> = {};

      for (const entry of entries) {
        const headerEl = headerRefs.current[entry.id];
        overheadPx += headerEl ? headerEl.offsetHeight : FALLBACK_HEADER_PX;
        const contentEl = bodyContentRefs.current[entry.id];
        const contentHeight = contentEl ? contentEl.offsetHeight : 0;
        if (entry.expanded) {
          bodyHeights[entry.id] = contentHeight;
        } else {
          overheadPx += contentHeight;
        }
      }

      const next: DockMeasurements = {
        overheadPx: Math.round(overheadPx),
        bodyHeights,
      };
      setMeasurements((current) => (sameMeasurements(current, next) ? current : next));
    };

    measure();
    const cleanups: Array<() => void> = [];
    for (const entry of entries) {
      const headerEl = headerRefs.current[entry.id];
      if (headerEl) cleanups.push(observeResize(headerEl, measure));
      const contentEl = bodyContentRefs.current[entry.id];
      if (contentEl) cleanups.push(observeResize(contentEl, measure));
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [bodyContentRefs, dockRef, headerRefs, shelfStructureKey]);

  if (visibleShelves.length === 0) return null;

  const updateDockState = (next: PersistedDockState) => {
    setDockState(next);
    saveDockState(next);
  };

  const hasOpenShelf = openShelves.length > 0;
  const firstOpenShelfId = openShelves[0]?.id ?? null;
  const dragging = dragHeightPx !== null;

  const estimatedOverheadPx =
    measurements.overheadPx > 0
      ? measurements.overheadPx
      : visibleShelves.length * FALLBACK_HEADER_PX + FALLBACK_CHROME_PX;

  const minDockPx = Math.min(
    containerHeight > 0 ? containerHeight : Number.POSITIVE_INFINITY,
    estimatedOverheadPx + openShelves.length * MIN_SHELF_BODY_PX,
  );

  const effectiveRatio = dockState.maximized ? 1 : dockState.splitRatio;
  const dockMaxPx =
    hasOpenShelf && containerHeight > 0
      ? Math.max(
          minDockPx,
          Math.min(
            containerHeight,
            dragHeightPx !== null
              ? Math.round(dragHeightPx)
              : Math.round(containerHeight * effectiveRatio),
          ),
        )
      : undefined;

  const allocatedBodies =
    dockMaxPx !== undefined && openShelves.length > 0
      ? allocateShelfBodyHeights({
          availableBodyPx: dockMaxPx - estimatedOverheadPx,
          naturalHeights: openShelves.map((shelf) => ({
            id: shelf.id,
            height: measurements.bodyHeights[shelf.id] ?? dockMaxPx,
          })),
          minBodyPx: MIN_SHELF_BODY_PX,
        })
      : null;

  const handleResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !hasOpenShelf) return;
    const dockEl = dockRef.current;
    if (!dockEl) return;
    const containerRect = props.containerEl.getBoundingClientRect();
    if (containerRect.height <= 0) return;

    event.preventDefault();
    const handleEl = event.currentTarget;
    try {
      handleEl.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events without an active pointer.
    }

    const startClientY = event.clientY;
    const startDockHeight = dockEl.getBoundingClientRect().height;
    const minDragHeight = Math.min(
      containerRect.height,
      Math.max(Math.round(containerRect.height * MIN_SPLIT_RATIO), minDockPx),
    );
    const maxNaturalDockHeight =
      estimatedOverheadPx +
      openShelves.reduce((sum, shelf) => sum + (measurements.bodyHeights[shelf.id] ?? 0), 0);

    setDragHeightPx(startDockHeight);
    let latestState = dockState;

    const onPointerMove = (moveEvent: PointerEvent) => {
      // Delta from the exact grab point tracks cursor movement 1:1 with zero initial jump.
      const rawTargetHeight = startDockHeight + (startClientY - moveEvent.clientY);
      const clampedHeight = Math.max(
        minDragHeight,
        Math.min(containerRect.height, rawTargetHeight),
      );
      setDragHeightPx(clampedHeight);

      const rawRatio = clampedHeight / containerRect.height;
      if (
        rawTargetHeight >= containerRect.height * SNAP_MAXIMIZE_RATIO &&
        maxNaturalDockHeight >= containerRect.height * SNAP_MAXIMIZE_RATIO
      ) {
        latestState = { splitRatio: dockState.splitRatio, maximized: true };
      } else {
        latestState = {
          splitRatio: Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, rawRatio)),
          maximized: false,
        };
      }
      setDockState(latestState);
    };

    const onPointerUp = () => {
      setDragHeightPx(null);
      saveDockState(latestState);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const handleResizeDoubleClick = () => {
    updateDockState({ splitRatio: DEFAULT_SPLIT_RATIO, maximized: false });
  };

  const handleToggleMaximize = () => {
    updateDockState({
      splitRatio: dockState.splitRatio,
      maximized: !dockState.maximized,
    });
  };

  return (
    <DndContext sensors={INERT_DND_SENSORS} autoScroll={false}>
      <SortableContext items={INERT_SORTABLE_ITEMS} strategy={INERT_SORTING_STRATEGY}>
        <div
          ref={dockRef}
          data-custom-shelf-dock="true"
          className="relative flex w-full shrink-0 flex-col border-t border-sidebar-border/60 bg-sidebar px-2 py-1"
          style={dockMaxPx !== undefined ? { maxHeight: `${dockMaxPx}px` } : undefined}
        >
          {hasOpenShelf ? (
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize bottom shelves"
              onPointerDown={handleResizePointerDown}
              onDoubleClick={handleResizeDoubleClick}
              className="group absolute inset-x-0 -top-1 z-20 flex h-2.5 cursor-row-resize touch-none items-center justify-center select-none"
            >
              <span
                aria-hidden
                className={cn(
                  "h-0.5 w-10 rounded-full transition-colors duration-150",
                  dragging ? "bg-primary/70" : "bg-transparent group-hover:bg-sidebar-border",
                )}
              />
            </div>
          ) : null}

          {visibleShelves.map((shelf, index) => {
            const showMaximizeControl = hasOpenShelf && shelf.id === firstOpenShelfId;
            const hasBody = shelf.items.length > 0 || Boolean(shelf.showMore);
            const bodyMaxPx = shelf.expanded ? allocatedBodies?.get(shelf.id) : undefined;
            return (
              <section
                key={shelf.id}
                data-testid={`sidebar-${shelf.id}-header`}
                className={cn(
                  "flex min-h-0 flex-col",
                  index > 0 && "border-t border-sidebar-border/35",
                )}
              >
                <div
                  ref={(node) => {
                    headerRefs.current[shelf.id] = node;
                  }}
                  className="flex shrink-0 items-center gap-0.5 px-0.5"
                >
                  <div className="min-w-0 flex-1">
                    <CollapsibleSectionHeader
                      data-sidebar-row={shelf.count > 0 ? `shelf:${shelf.id}` : undefined}
                      data-testid={shelf.count > 0 ? `sidebar-${shelf.id}-shelf-toggle` : undefined}
                      onClick={shelf.count > 0 ? shelf.onToggle : undefined}
                      expanded={shelf.count > 0 ? shelf.expanded : undefined}
                      tone={shelf.expanded ? "emphasized" : "muted"}
                      accessory={<span className="font-normal tabular-nums">{shelf.count}</span>}
                    >
                      {shelf.label}
                    </CollapsibleSectionHeader>
                  </div>
                  {showMaximizeControl ? (
                    <Button
                      type="button"
                      variant="ghost-muted"
                      size="icon-xs"
                      aria-label={
                        dockState.maximized ? "Restore shelf height" : "Maximize shelf height"
                      }
                      onClick={handleToggleMaximize}
                      className="size-6 shrink-0"
                    >
                      {dockState.maximized ? (
                        <Minimize2Icon className="size-3" aria-hidden />
                      ) : (
                        <Maximize2Icon className="size-3" aria-hidden />
                      )}
                    </Button>
                  ) : null}
                </div>

                {hasBody ? (
                  <div
                    className={cn(
                      "min-h-0 overflow-x-clip",
                      shelf.expanded && "overflow-y-auto overscroll-contain",
                    )}
                    style={bodyMaxPx !== undefined ? { maxHeight: `${bodyMaxPx}px` } : undefined}
                  >
                    <div
                      ref={(node) => {
                        bodyContentRefs.current[shelf.id] = node;
                      }}
                      className="pb-1"
                    >
                      <ul role="presentation" className="flex flex-col gap-px">
                        {shelf.items}
                      </ul>
                      {shelf.showMore ? (
                        <button
                          type="button"
                          data-sidebar-row="settled:more"
                          data-sidebar-parent="shelf:settled"
                          aria-disabled={shelf.showMore.loading}
                          onClick={() => {
                            const more = shelf.showMore;
                            if (!more || more.loading) return;
                            more.onRetry();
                            if (!more.failed) more.onShowMore();
                          }}
                          className="flex h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground aria-disabled:cursor-default"
                        >
                          <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
                          {shelf.showMore.loading
                            ? "Loading"
                            : shelf.showMore.failed
                              ? "Could not load older threads. Retry"
                              : `Show ${Math.min(shelf.showMore.hiddenCount, shelf.showMore.pageSize)} more`}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      </SortableContext>
    </DndContext>
  );
}
