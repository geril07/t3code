import { projectPanelPath } from "@t3tools/client-runtime/project-entry-path";
import { msg, useGT, useMessages } from "gt-react";
import { memo, type ReactNode, useEffect, useRef, useState } from "react";
import { useStore } from "zustand";

import type { ActiveProjectTarget } from "~/hooks/useActiveProjectTarget";
import { useDelayedStatus } from "~/hooks/useDelayedStatus";
import { useTheme } from "~/hooks/useTheme";
import type { MessageResolver } from "~/i18n/messages";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";

import { CommandPaletteContent } from "../../components/CommandPaletteContent";
import { createPaletteHighlight } from "../../components/CommandPaletteResults";
import { PierreEntryIcon } from "../../components/chat/PierreEntryIcon";
import {
  getProjectFilePickerMatches,
  groupMatchRanges,
  PROJECT_FILE_PICKER_RESULT_LIMIT,
  type ProjectFilePickerMatch,
} from "../../components/files/ProjectFilePicker.logic";
import { useProjectFilePickerQuery } from "../../components/files/projectFilesQueryState";
import { CommandListHeading, CommandListVirtualized } from "../../components/ui/command";
import { PickerRowContent } from "../../components/ui/picker-row-content";
import { Spinner } from "../../components/ui/spinner";

const ROW_HEIGHT = 32;
const HEADER_HEIGHT = 28;
const LIST_PADDING_Y = 8;
const OVERSCAN_ROWS = 6;
const DEFAULT_VIEWPORT_HEIGHT = 420;

type PaletteHighlightStore = ReturnType<typeof createPaletteHighlight>;

function HighlightedFuzzyText(props: {
  readonly active: boolean;
  readonly indices: ReadonlyArray<number>;
  readonly value: string;
}) {
  if (!props.active) return props.value;

  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const [start, end] of groupMatchRanges(props.indices)) {
    if (cursor < start) parts.push(props.value.slice(cursor, start));
    parts.push(
      <strong className="font-semibold text-foreground" key={start}>
        {props.value.slice(start, end)}
      </strong>,
    );
    cursor = end;
  }
  if (cursor < props.value.length) parts.push(props.value.slice(cursor));

  return <span className="text-muted-foreground">{parts}</span>;
}

function getPendingMessage(query: string, resolve: MessageResolver): string {
  return query.trim().length > 0
    ? resolve(msg("Searching workspace files…"))
    : resolve(msg("Indexing workspace files…"));
}

function getEmptyStateMessage(
  query: string,
  error: string | null,
  isPending: boolean,
  resolve: MessageResolver,
): string {
  if (error) return error;
  if (isPending) return getPendingMessage(query, resolve);
  return query.trim().length > 0
    ? resolve(msg("No matching files."))
    : resolve(msg("No files found."));
}

const VirtualizedFileRow = memo(function VirtualizedFileRow(props: {
  readonly match: ProjectFilePickerMatch;
  readonly itemValue: string;
  readonly hasMatchedQuery: boolean;
  readonly isFirst: boolean;
  readonly highlightsFirstRow: boolean;
  readonly theme: "light" | "dark";
  readonly highlight: PaletteHighlightStore;
  readonly onHover: (value: string) => void;
  readonly onSelect: (path: string) => void;
}) {
  const isActive = useStore(props.highlight, (state) =>
    state.value !== null
      ? state.value === props.itemValue
      : props.highlightsFirstRow && props.isFirst,
  );

  return (
    <div
      role="option"
      aria-selected={isActive}
      data-slot="command-item"
      data-active={isActive || undefined}
      onMouseMove={() => props.onHover(props.itemValue)}
      onClick={() => props.onSelect(props.match.path)}
      className={cn(
        "flex h-8 cursor-pointer items-center rounded-lg px-2 py-1.5 text-sm select-none",
        isActive &&
          "bg-accent text-accent-foreground dark:not-forced-colors:bg-foreground/8 dark:not-forced-colors:text-foreground",
      )}
    >
      <PickerRowContent
        variant="palette"
        icon={<PierreEntryIcon pathValue={props.match.path} kind="file" theme={props.theme} />}
        title={
          <>
            <span className="max-w-[55%] shrink-0 truncate">
              <HighlightedFuzzyText
                active={props.hasMatchedQuery}
                value={props.match.name}
                indices={props.match.nameMatchIndices}
              />
            </span>
            <span
              data-custom-file-picker-path=""
              className="min-w-0 flex-1 truncate text-xs text-muted-foreground/70"
            >
              <HighlightedFuzzyText
                active={props.hasMatchedQuery}
                value={props.match.path}
                indices={props.match.pathMatchIndices}
              />
            </span>
          </>
        }
      />
    </div>
  );
});

export type VirtualizedFilePickerQueryResult = ReturnType<typeof useProjectFilePickerQuery>;

export function VirtualizedFilePickerView(props: {
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly result: VirtualizedFilePickerQueryResult;
  readonly setOpen: (open: boolean) => void;
  readonly target: ActiveProjectTarget;
}) {
  const { query, onQueryChange, result, target } = props;
  const gt = useGT();
  const messages = useMessages();
  const [highlight] = useState(createPaletteHighlight);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);
  const viewportHeightRef = useRef(DEFAULT_VIEWPORT_HEIGHT);
  const { resolvedTheme } = useTheme();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks virtual scroll container height without reading layout during keydown
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const syncHeight = () => {
      const next = el.clientHeight;
      if (next > 0 && next !== viewportHeightRef.current) {
        viewportHeightRef.current = next;
        setViewportHeight(next);
      }
    };
    syncHeight();
    return observeResize(el, syncHeight);
  }, [result.entries.length > 0]);

  const matches = getProjectFilePickerMatches(result.entries, result.matchedQuery);
  const hasMatchedQuery = /\S/.test(result.matchedQuery);
  const itemValues = matches.map((match) => `file:${match.path}`);

  const hasPendingKeptRows = result.isPending && matches.length > 0;
  const shownPendingKeptRows = useDelayedStatus(
    "project-file-picker",
    hasPendingKeptRows ? true : null,
    150,
  );
  const isSearchingKeptRows = hasPendingKeptRows && shownPendingKeptRows !== null;
  const highlightsFirstRow = !isSearchingKeptRows && matches.length > 0;

  const setHighlight = (value: string | null) => {
    if (highlight.getState().value !== value) highlight.setState({ value });
  };

  const openFilePath = (path: string) => {
    if (result.isPending) return;
    props.setOpen(false);
    useRightPanelStore.getState().openFile(target.threadRef, projectPanelPath(path));
  };

  const scrollIndexIntoView = (index: number) => {
    const el = scrollRef.current;
    if (!el) return;
    if (index === 0) {
      el.scrollTop = 0;
      setScrollTop(0);
      return;
    }
    const itemTop = LIST_PADDING_Y + HEADER_HEIGHT + index * ROW_HEIGHT;
    const itemBottom = itemTop + ROW_HEIGHT;
    const viewTop = el.scrollTop;
    const viewHeight = viewportHeightRef.current;
    const viewBottom = viewTop + viewHeight;
    if (itemTop < viewTop + LIST_PADDING_Y) {
      const nextTop = Math.max(0, itemTop - LIST_PADDING_Y);
      el.scrollTop = nextTop;
      setScrollTop(nextTop);
    } else if (itemBottom > viewBottom - LIST_PADDING_Y) {
      const nextTop = Math.max(0, itemBottom - viewHeight + LIST_PADDING_Y);
      el.scrollTop = nextTop;
      setScrollTop(nextTop);
    }
  };

  const totalHeight = matches.length * ROW_HEIGHT;
  const listScrollTop = Math.max(0, scrollTop - HEADER_HEIGHT);
  const startIndex = Math.max(0, Math.floor(listScrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN_ROWS * 2;
  const endIndex = Math.min(matches.length, startIndex + visibleCount);
  const visibleMatches = matches.slice(startIndex, endIndex);

  const emptyStateMessage = getEmptyStateMessage(query, result.error, result.isPending, messages);

  return (
    <CommandPaletteContent
      aria-label={gt`File picker`}
      autoHighlight={highlightsFirstRow ? "always" : false}
      escapeLabel={gt({ context: "button, leaves the file picker" })`Back`}
      footerActionLabel={isSearchingKeptRows ? undefined : gt`Open file`}
      footerTrailing={
        isSearchingKeptRows ? (
          <span className="flex items-center gap-1.5 text-xs">
            <Spinner size="xs" tone="muted" />
            {getPendingMessage(query, messages)}
          </span>
        ) : null
      }
      inputProps={{
        dir: "ltr",
        placeholder: gt`Search files…`,
        onKeyDown: (event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229) {
            return;
          }
          if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
          const currentValue =
            highlight.getState().value ?? (highlightsFirstRow ? (itemValues[0] ?? null) : null);
          if (!currentValue) return;
          const matchIndex = itemValues.indexOf(currentValue);
          const match = matchIndex >= 0 ? matches[matchIndex] : undefined;
          if (match) {
            (
              event as typeof event & { preventBaseUIHandler?: () => void }
            ).preventBaseUIHandler?.();
            event.preventDefault();
            openFilePath(match.path);
          }
        },
      }}
      mode="none"
      items={itemValues}
      virtualized
      onItemHighlighted={(value, eventDetails) => {
        const nextValue = typeof value === "string" ? value : null;
        setHighlight(nextValue);
        if (eventDetails.reason === "keyboard" && eventDetails.index >= 0) {
          scrollIndexIntoView(eventDetails.index);
        }
      }}
      onValueChange={(value) => {
        setHighlight(null);
        onQueryChange(value);
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
        setScrollTop(0);
      }}
      panelSize="tall-list"
      testId="project-file-picker"
      value={query}
    >
      {matches.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted-foreground">{emptyStateMessage}</div>
      ) : (
        <CommandListVirtualized>
          <div
            ref={scrollRef}
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain px-2 py-2"
          >
            <CommandListHeading>{target.projectName}</CommandListHeading>
            <div className="relative" style={{ height: totalHeight }}>
              <div
                className="absolute inset-x-0 top-0"
                style={{ transform: `translateY(${startIndex * ROW_HEIGHT}px)` }}
              >
                {visibleMatches.map((match, offset) => {
                  const index = startIndex + offset;
                  const itemValue = itemValues[index] ?? `file:${match.path}`;
                  return (
                    <VirtualizedFileRow
                      key={itemValue}
                      match={match}
                      itemValue={itemValue}
                      hasMatchedQuery={hasMatchedQuery}
                      isFirst={index === 0}
                      highlightsFirstRow={highlightsFirstRow}
                      theme={resolvedTheme}
                      highlight={highlight}
                      onHover={setHighlight}
                      onSelect={openFilePath}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </CommandListVirtualized>
      )}
    </CommandPaletteContent>
  );
}

/**
 * Fixed-height virtualized drop-in replacement for OpenProjectFilePicker.
 * Avoids LegendList per-row getBoundingClientRect measurements and Base UI
 * scrollIntoView thrash, and lets file paths fill the full row width.
 */
export function VirtualizedOpenProjectFilePicker(props: {
  readonly setOpen: (open: boolean) => void;
  readonly target: ActiveProjectTarget;
}) {
  const { target } = props;
  const messages = useMessages();
  const [query, setQuery] = useState("");
  const result = useProjectFilePickerQuery(
    target.environmentId,
    target.cwd,
    query,
    PROJECT_FILE_PICKER_RESULT_LIMIT,
    undefined,
    messages,
  );
  return (
    <VirtualizedFilePickerView
      query={query}
      onQueryChange={setQuery}
      result={result}
      setOpen={props.setOpen}
      target={target}
    />
  );
}
