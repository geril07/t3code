/* oxlint-disable t3code/no-untranslated-copy -- custom fork UI stays English-only to avoid i18n catalog churn */
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { QuoteIcon } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { dismissChatOverlaysIn } from "~/components/chat/dismissChatOverlaysIn";
import { DiffCommentAnnotation } from "~/components/diffs/DiffCommentAnnotation";
import {
  formatFileCommentRange,
  nextFileCommentId,
  type FileCommentAnnotationEntry,
} from "~/components/files/fileCommentAnnotations";
import {
  FileSelectionToolbar,
  resolveVisibleSelectionPlacement,
  type FileLineSelectionRange,
  type ResolvedFileSelection,
} from "~/components/files/FileSelectionToolbar";
import { countLineBreaks } from "~/components/files/fullFileText";
import { markdownPieces, type MarkdownPiece } from "~/components/files/markdownPieces";
import { useComposerDraftStore, type DraftId } from "~/composerDraftStore";
import { useOwnerWindow } from "~/lib/ownerWindow";
import {
  buildFileReviewComment,
  fileReviewCommentMatches,
  type ReviewCommentContext,
} from "~/reviewCommentContext";
import { useCustomFeatureActive } from "../features";

const EMPTY_REVIEW_COMMENTS: ReadonlyArray<ReviewCommentContext> = [];
const BLOCK_SELECTOR = "h1, h2, h3, h4, h5, h6, p, li, pre, blockquote, table, hr";
const ANNOTATION_SLOT_ATTR = "data-custom-md-annotation-slot";

export interface PieceLineBounds {
  readonly startLine: number;
  readonly endLine: number;
}

export function computePieceLineBounds(
  contents: string,
  pieces: ReadonlyArray<Pick<MarkdownPiece, "start" | "source">>,
): readonly PieceLineBounds[] {
  const totalLines = countLineBreaks(contents) + 1;
  return pieces.map((piece) => {
    const startLine = Math.min(totalLines, countLineBreaks(contents.slice(0, piece.start)) + 1);
    const endLine = Math.min(totalLines, startLine + countLineBreaks(piece.source));
    return { startLine, endLine };
  });
}

export function findPieceIndexForLine(
  bounds: ReadonlyArray<PieceLineBounds>,
  line: number,
): number {
  if (bounds.length === 0) return 0;
  for (let index = 0; index < bounds.length; index += 1) {
    const item = bounds[index]!;
    if (line >= item.startLine && line <= item.endLine) return index;
  }
  let candidate = 0;
  for (let index = 0; index < bounds.length; index += 1) {
    if (bounds[index]!.startLine <= line) candidate = index;
    else break;
  }
  return candidate;
}

function stripMarkdownLine(line: string): string {
  return line
    .replace(/^(?:\s*>\s*)+/, "")
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/\s+#+\s*$/, "")
    .replace(/^\s*(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`+([^`]*)`+/g, "$1")
    .replace(/(\*\*|__|~~)(.*?)\1/g, "$2")
    .replace(/(^|[\s(])([*_])(?=\S)(.*?)(?<=\S)\2(?=[\s).,!?;:]|$)/g, "$1$3")
    .replace(/\s+/g, " ")
    .trim();
}

function findSpanInNormalizedLines(
  normLines: readonly string[],
  needle: string,
  fromIndex: number,
): { readonly startOffset: number; readonly endOffset: number } | null {
  if (!needle) return null;
  for (let i = fromIndex; i < normLines.length; i += 1) {
    if (normLines[i]!.includes(needle)) {
      return { startOffset: i, endOffset: i };
    }
  }
  // Soft-wrapped markdown paragraphs render as a single line in HTML, so join contiguous
  // non-empty lines when the needle spans a wrap boundary.
  for (let i = fromIndex; i < normLines.length; i += 1) {
    if (!normLines[i]) continue;
    let combined = normLines[i]!;
    for (let j = i + 1; j < normLines.length; j += 1) {
      if (!normLines[j]) break;
      combined = `${combined} ${normLines[j]!}`;
      if (combined.includes(needle)) {
        return { startOffset: i, endOffset: j };
      }
      if (combined.length > needle.length * 3 + 200) break;
    }
  }
  return null;
}

export function resolveMarkdownSelectionRange(input: {
  readonly selectedText: string;
  readonly contents: string;
  readonly pieces: ReadonlyArray<Pick<MarkdownPiece, "start" | "source">>;
  readonly firstRowIndex: number;
  readonly lastRowIndex: number;
}): FileLineSelectionRange {
  const totalLines = countLineBreaks(input.contents) + 1;
  const bounds = computePieceLineBounds(input.contents, input.pieces);
  const firstIdx = Math.max(0, Math.min(input.firstRowIndex, input.pieces.length - 1));
  const lastIdx = Math.max(firstIdx, Math.min(input.lastRowIndex, input.pieces.length - 1));
  const firstPiece = input.pieces[firstIdx];
  const lastPiece = input.pieces[lastIdx];
  if (!firstPiece || !lastPiece) {
    return { startLine: 1, endLine: 1 };
  }

  const sliceStart = firstPiece.start;
  const sliceEnd = Math.min(input.contents.length, lastPiece.start + lastPiece.source.length);
  const sliceSource = input.contents.slice(sliceStart, sliceEnd);
  const sliceStartLine = bounds[firstIdx]!.startLine;
  const sliceEndLine = bounds[lastIdx]!.endLine;
  const trimmed = input.selectedText.trim();

  if (!trimmed) {
    return { startLine: sliceStartLine, endLine: sliceEndLine };
  }

  // Pass 1: exact substring match within the selected chunk(s).
  const exactIndex = sliceSource.indexOf(trimmed);
  if (exactIndex >= 0) {
    const startLine = sliceStartLine + countLineBreaks(sliceSource.slice(0, exactIndex));
    const endLine =
      sliceStartLine + countLineBreaks(sliceSource.slice(0, exactIndex + trimmed.length));
    return {
      startLine: Math.max(1, Math.min(totalLines, startLine)),
      endLine: Math.max(1, Math.min(totalLines, endLine)),
    };
  }

  // Pass 2: match stripped markdown lines against normalized selection lines.
  const rawLines = sliceSource.split(/\r\n|\r|\n/);
  const normLines = rawLines.map(stripMarkdownLine);
  const queryLines = trimmed
    .split(/\r\n|\r|\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);

  if (queryLines.length === 1) {
    const match = findSpanInNormalizedLines(normLines, queryLines[0]!, 0);
    if (match) {
      return {
        startLine: Math.max(1, Math.min(totalLines, sliceStartLine + match.startOffset)),
        endLine: Math.max(1, Math.min(totalLines, sliceStartLine + match.endOffset)),
      };
    }
  } else if (queryLines.length > 1) {
    const firstMatch = findSpanInNormalizedLines(normLines, queryLines[0]!, 0);
    if (firstMatch) {
      const lastMatch = findSpanInNormalizedLines(
        normLines,
        queryLines.at(-1)!,
        firstMatch.startOffset,
      );
      if (lastMatch) {
        return {
          startLine: Math.max(1, Math.min(totalLines, sliceStartLine + firstMatch.startOffset)),
          endLine: Math.max(1, Math.min(totalLines, sliceStartLine + lastMatch.endOffset)),
        };
      }
    }
  }

  // Pass 3: fall back to the full selected chunk range.
  return {
    startLine: Math.max(1, Math.min(totalLines, sliceStartLine)),
    endLine: Math.max(1, Math.min(totalLines, sliceEndLine)),
  };
}

function isNodeInsideAnnotationOrToolbar(node: Node | null): boolean {
  const element = node instanceof Element ? node : node?.parentElement;
  if (!element) return false;
  return Boolean(
    element.closest(
      `[data-diff-comment-annotation], [data-file-selection-toolbar], [${ANNOTATION_SLOT_ATTR}]`,
    ),
  );
}

function listRowBlocks(row: HTMLElement): HTMLElement[] {
  const result: HTMLElement[] = [];
  for (const el of row.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)) {
    if (el.closest(`[${ANNOTATION_SLOT_ATTR}]`)) continue;
    // Skip elements nested inside a table or code block so annotations anchor after the whole block.
    const parentBlock = el.parentElement?.closest("table, pre");
    if (parentBlock && row.contains(parentBlock)) continue;
    result.push(el);
  }
  return result;
}

function resolveRangeEndBlockIndex(row: HTMLElement, range: Range): number | null {
  const blocks = listRowBlocks(row);
  if (blocks.length === 0) return null;

  let endNode: Node = range.endContainer;
  if (endNode instanceof Element && range.endOffset > 0) {
    endNode = endNode.childNodes[range.endOffset - 1] ?? endNode;
  }
  const endElement = endNode instanceof Element ? endNode : endNode.parentElement;
  const closest = endElement?.closest<HTMLElement>(BLOCK_SELECTOR);
  if (closest && row.contains(closest)) {
    const idx = blocks.indexOf(closest);
    if (idx >= 0) return idx;
  }

  let lastIntersecting: number | null = null;
  for (let i = 0; i < blocks.length; i += 1) {
    if (range.intersectsNode(blocks[i]!)) {
      lastIntersecting = i;
    }
  }
  return lastIntersecting;
}

function findBlockIndexByDiffText(row: HTMLElement, diffText: string): number | null {
  const blocks = listRowBlocks(row);
  if (blocks.length === 0) return null;
  const lines = diffText
    .split(/\r\n|\r|\n/)
    .map(stripMarkdownLine)
    .filter((line) => line.length > 0);
  const needle = lines.at(-1);
  if (!needle) return null;
  for (let i = 0; i < blocks.length; i += 1) {
    const text = (blocks[i]!.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text.includes(needle)) return i;
  }
  return null;
}

interface BlockAnchor {
  readonly rowIndex: number;
  readonly blockIndex: number | null;
}

interface DraftMarkdownComment extends BlockAnchor {
  readonly id: string;
  readonly startLine: number;
  readonly endLine: number;
}

interface AnchoredAnnotationEntry extends FileCommentAnnotationEntry {
  readonly rowIndex: number;
  readonly blockIndex: number | null;
  readonly diffText: string;
}

interface MountedSlotGroup {
  readonly slotKey: string;
  readonly slot: HTMLDivElement;
  readonly entries: readonly AnchoredAnnotationEntry[];
}

function slotKeyOf(rowIndex: number, blockIndex: number | null): string {
  return blockIndex === null ? `${rowIndex}:end` : `${rowIndex}:${blockIndex}`;
}

function mountSlotAtAnchor(
  slot: HTMLDivElement,
  row: HTMLElement,
  blockIndex: number | null,
): void {
  const blocks = blockIndex === null ? [] : listRowBlocks(row);
  const block = blockIndex !== null ? blocks[blockIndex] : undefined;
  if (!block) {
    slot.className = "mx-auto mt-3 flex max-w-4xl flex-col gap-1.5 px-6";
    if (slot.parentElement !== row || row.lastElementChild !== slot) {
      row.append(slot);
    }
    return;
  }

  slot.className = "my-2 flex flex-col gap-1.5 not-prose";
  if (block.tagName === "LI") {
    if (slot.parentElement !== block || block.lastElementChild !== slot) {
      block.append(slot);
    }
    return;
  }
  if (block.nextElementSibling !== slot) {
    block.after(slot);
  }
}

export interface RenderedMarkdownAnnotationsHostProps {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId | undefined;
  readonly relativePath: string;
  readonly composerDraftTarget: ScopedThreadRef | DraftId;
  readonly contents: string;
  readonly math: boolean;
  /** Optional pre-computed pieces (used by tests); defaults to lazy `markdownPieces(contents, math)`. */
  readonly pieces?: ReadonlyArray<Pick<MarkdownPiece, "start" | "source">> | undefined;
  readonly children: ReactNode;
}

export function RenderedMarkdownAnnotationsHost({
  environmentId,
  projectId,
  relativePath,
  composerDraftTarget,
  contents,
  math,
  pieces: providedPieces,
  children,
}: RenderedMarkdownAnnotationsHostProps) {
  const active = useCustomFeatureActive("rendered-markdown-annotations");
  if (!active) return <>{children}</>;

  return (
    <RenderedMarkdownAnnotationsActive
      environmentId={environmentId}
      projectId={projectId}
      relativePath={relativePath}
      composerDraftTarget={composerDraftTarget}
      contents={contents}
      math={math}
      pieces={providedPieces}
    >
      {children}
    </RenderedMarkdownAnnotationsActive>
  );
}

function groupsEqual(a: readonly MountedSlotGroup[], b: readonly MountedSlotGroup[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const ga = a[i]!;
    const gb = b[i]!;
    if (
      ga.slotKey !== gb.slotKey ||
      ga.slot !== gb.slot ||
      ga.entries.length !== gb.entries.length
    ) {
      return false;
    }
    for (let j = 0; j < ga.entries.length; j += 1) {
      const ea = ga.entries[j]!;
      const eb = gb.entries[j]!;
      if (
        ea.id !== eb.id ||
        ea.kind !== eb.kind ||
        ea.text !== eb.text ||
        ea.startLine !== eb.startLine ||
        ea.endLine !== eb.endLine
      ) {
        return false;
      }
    }
  }
  return true;
}

class AnnotationSlotStore {
  #slots = new Map<string, HTMLDivElement>();
  #groups: readonly MountedSlotGroup[] = [];
  #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): readonly MountedSlotGroup[] => this.#groups;

  #emit() {
    for (const listener of this.#listeners) listener();
  }

  reconcile(container: HTMLDivElement | null, entries: readonly AnchoredAnnotationEntry[]) {
    if (!container || entries.length === 0) {
      if (this.#slots.size > 0) {
        for (const slot of this.#slots.values()) slot.remove();
        this.#slots.clear();
      }
      if (this.#groups.length > 0) {
        this.#groups = [];
        this.#emit();
      }
      return;
    }

    const rowMap = new Map<number, HTMLElement>();
    for (const row of container.querySelectorAll<HTMLElement>("[data-markdown-find-row]")) {
      const idx = Number(row.dataset.markdownFindRow);
      if (!Number.isNaN(idx)) rowMap.set(idx, row);
    }

    const grouped = new Map<
      string,
      {
        readonly row: HTMLElement;
        readonly blockIndex: number | null;
        readonly items: AnchoredAnnotationEntry[];
      }
    >();

    for (const entry of entries) {
      const row = rowMap.get(entry.rowIndex);
      if (!row) continue;
      const resolvedBlock =
        entry.blockIndex !== null
          ? entry.blockIndex
          : findBlockIndexByDiffText(row, entry.diffText);
      const key = slotKeyOf(entry.rowIndex, resolvedBlock);
      const existing = grouped.get(key);
      if (existing) existing.items.push(entry);
      else grouped.set(key, { row, blockIndex: resolvedBlock, items: [entry] });
    }

    for (const [key, slot] of this.#slots.entries()) {
      if (!grouped.has(key)) {
        slot.remove();
        this.#slots.delete(key);
      }
    }

    const nextGroups: MountedSlotGroup[] = [];
    for (const [key, group] of grouped.entries()) {
      let slot = this.#slots.get(key);
      if (!slot) {
        slot = container.ownerDocument.createElement("div");
        slot.setAttribute(ANNOTATION_SLOT_ATTR, key);
        this.#slots.set(key, slot);
      }
      mountSlotAtAnchor(slot, group.row, group.blockIndex);
      nextGroups.push({ slotKey: key, slot, entries: group.items });
    }

    if (groupsEqual(this.#groups, nextGroups)) return;
    this.#groups = nextGroups;
    this.#emit();
  }

  dispose() {
    for (const slot of this.#slots.values()) slot.remove();
    this.#slots.clear();
    this.#groups = [];
  }
}

function RenderedMarkdownAnnotationsActive({
  environmentId,
  projectId,
  relativePath,
  composerDraftTarget,
  contents,
  math,
  pieces: providedPieces,
  children,
}: RenderedMarkdownAnnotationsHostProps) {
  const view = useOwnerWindow();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [draft, setDraft] = useState<DraftMarkdownComment | null>(null);
  const [anchorsByCommentId, setAnchorsByCommentId] = useState<
    Readonly<Record<string, BlockAnchor>>
  >({});
  const [slotStore] = useState(() => new AnnotationSlotStore());
  const mountedGroups = useSyncExternalStore(slotStore.subscribe, slotStore.getSnapshot);

  const pendingSelectionAnchorRef = useRef<BlockAnchor | null>(null);

  const addReviewComment = useComposerDraftStore((store) => store.addReviewComment);
  const removeReviewComment = useComposerDraftStore((store) => store.removeReviewComment);
  const reviewComments = useComposerDraftStore(
    (store) => store.getComposerDraft(composerDraftTarget)?.reviewComments ?? EMPTY_REVIEW_COMMENTS,
  );

  const pieces = providedPieces ?? markdownPieces(contents, math);
  const pieceBounds = computePieceLineBounds(contents, pieces);

  const entries: AnchoredAnnotationEntry[] = [];
  for (const comment of reviewComments) {
    if (comment.sectionId !== `file:${relativePath}` || comment.text.length === 0) continue;
    if (!fileReviewCommentMatches(comment, contents)) continue;
    const startLine = comment.startIndex + 1;
    const endLine = comment.endIndex + 1;
    const remembered = anchorsByCommentId[comment.id];
    const rowIndex = remembered?.rowIndex ?? findPieceIndexForLine(pieceBounds, endLine);
    entries.push({
      id: comment.id,
      kind: "comment",
      startLine,
      endLine,
      text: comment.text,
      rowIndex,
      blockIndex: remembered?.blockIndex ?? null,
      diffText: comment.diff,
    });
  }

  if (draft) {
    entries.push({
      id: draft.id,
      kind: "draft",
      startLine: draft.startLine,
      endLine: draft.endLine,
      text: "",
      rowIndex: Math.min(draft.rowIndex, Math.max(0, pieces.length - 1)),
      blockIndex: draft.blockIndex,
      diffText: "",
    });
  }

  // Reconcile imperative portal host divs directly after anchored markdown blocks.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reconciles external DOM portal slots and observes virtualized row mounts
  useLayoutEffect(() => {
    slotStore.reconcile(container, entries);
    if (!container || entries.length === 0) return;
    const observer = new MutationObserver((records) => {
      const affectsRows = records.some((record) => {
        const target = record.target;
        if (target instanceof Element && target.closest(`[${ANNOTATION_SLOT_ATTR}]`)) {
          return false;
        }
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node instanceof Element && node.hasAttribute(ANNOTATION_SLOT_ATTR)) {
            continue;
          }
          return true;
        }
        return false;
      });
      if (affectsRows) {
        slotStore.reconcile(container, entries);
      }
    });
    observer.observe(container, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [container, entries, slotStore]);

  // Clean up all injected DOM slots on unmount.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- removes imperative portal host divs on unmount
  useEffect(() => () => slotStore.dispose(), [slotStore]);

  const clearSelection = () => {
    container?.ownerDocument.defaultView?.getSelection()?.removeAllRanges();
  };

  const resolveSelection = (): ResolvedFileSelection | null => {
    if (!container) return null;
    const selection = container.ownerDocument.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    if (
      isNodeInsideAnnotationOrToolbar(range.startContainer) ||
      isNodeInsideAnnotationOrToolbar(range.endContainer)
    ) {
      return null;
    }
    if (!range.intersectsNode(container)) return null;

    let firstRow = Number.POSITIVE_INFINITY;
    let lastRow = Number.NEGATIVE_INFINITY;
    let lastRowEl: HTMLElement | null = null;
    for (const row of container.querySelectorAll<HTMLElement>("[data-markdown-find-row]")) {
      if (!range.intersectsNode(row)) continue;
      const index = Number(row.dataset.markdownFindRow);
      if (Number.isNaN(index)) continue;
      firstRow = Math.min(firstRow, index);
      if (index >= lastRow) {
        lastRow = index;
        lastRowEl = row;
      }
    }
    if (firstRow > lastRow || !lastRowEl) return null;

    const selectedText = selection.toString().trim();
    if (!selectedText) return null;

    const bounds = container.getBoundingClientRect();
    const rects = Array.from(range.getClientRects());
    const placement = resolveVisibleSelectionPlacement(bounds, rects);
    if (!placement) return null;

    const lineRange = resolveMarkdownSelectionRange({
      selectedText,
      contents,
      pieces,
      firstRowIndex: firstRow,
      lastRowIndex: lastRow,
    });
    pendingSelectionAnchorRef.current = {
      rowIndex: lastRow,
      blockIndex: resolveRangeEndBlockIndex(lastRowEl, range),
    };
    return { range: lineRange, placement };
  };

  const quoteRange = ({ startLine, endLine }: FileLineSelectionRange) => {
    addReviewComment(
      composerDraftTarget,
      buildFileReviewComment({
        id: nextFileCommentId(),
        filePath: relativePath,
        startLine,
        endLine,
        text: "",
        contents,
      }),
    );
    clearSelection();
  };

  const openDraftForRange = ({ startLine, endLine }: FileLineSelectionRange) => {
    const anchor = pendingSelectionAnchorRef.current ?? {
      rowIndex: findPieceIndexForLine(pieceBounds, endLine),
      blockIndex: null,
    };
    pendingSelectionAnchorRef.current = null;
    clearSelection();
    setDraft({
      id: nextFileCommentId(),
      rowIndex: anchor.rowIndex,
      blockIndex: anchor.blockIndex,
      startLine,
      endLine,
    });
  };

  const handleCancel = (entryId: string) => {
    if (draft?.id === entryId) setDraft(null);
  };

  const handleDelete = (entryId: string) => {
    if (draft?.id === entryId) setDraft(null);
    setAnchorsByCommentId((current) => {
      if (!(entryId in current)) return current;
      const next = { ...current };
      delete next[entryId];
      return next;
    });
    removeReviewComment(composerDraftTarget, entryId);
  };

  const handleComment = (entryId: string, text: string) => {
    if (draft?.id !== entryId) return;
    const anchor: BlockAnchor = { rowIndex: draft.rowIndex, blockIndex: draft.blockIndex };
    setAnchorsByCommentId((current) => ({ ...current, [draft.id]: anchor }));
    addReviewComment(
      composerDraftTarget,
      buildFileReviewComment({
        id: draft.id,
        filePath: relativePath,
        startLine: draft.startLine,
        endLine: draft.endLine,
        text,
        contents,
      }),
    );
    setDraft(null);
  };

  const handleQuoteFromDraft = (entryId: string, text: string) => {
    if (text.trim().length > 0) {
      handleComment(entryId, text);
      return;
    }
    if (draft?.id !== entryId) return;
    addReviewComment(
      composerDraftTarget,
      buildFileReviewComment({
        id: draft.id,
        filePath: relativePath,
        startLine: draft.startLine,
        endLine: draft.endLine,
        text: "",
        contents,
      }),
    );
    setDraft(null);
    dismissChatOverlaysIn(view);
  };

  return (
    <>
      <div ref={setContainer} className="flex min-h-0 flex-1 flex-col">
        {children}
      </div>
      <FileSelectionToolbar
        container={container}
        disabled={draft !== null}
        resetKey={`${relativePath}:${pieces.length}`}
        resolveSelection={resolveSelection}
        onQuote={quoteRange}
        onComment={openDraftForRange}
      />
      {mountedGroups.map((group) =>
        createPortal(
          <div data-custom-markdown-annotations="" className="flex flex-col gap-1.5">
            {group.entries.map((entry) => {
              const rangeLabel = formatFileCommentRange(entry.startLine, entry.endLine);
              return (
                <div key={entry.id} className="overflow-hidden rounded-md border border-border/60">
                  {entry.kind === "comment" ? (
                    <div className="border-b border-border/40 bg-muted/40 px-3 py-1 font-mono text-2xs text-muted-foreground">
                      {rangeLabel}
                    </div>
                  ) : null}
                  <DiffCommentAnnotation
                    environmentId={environmentId}
                    projectId={projectId}
                    ownerKey={JSON.stringify([
                      environmentId,
                      composerDraftTarget,
                      relativePath,
                      entry.id,
                    ])}
                    kind={entry.kind}
                    rangeLabel={rangeLabel}
                    text={entry.text}
                    onCancel={() => handleCancel(entry.id)}
                    onComment={(text) => handleComment(entry.id, text)}
                    onDelete={() => handleDelete(entry.id)}
                    {...(entry.kind === "draft"
                      ? {
                          secondaryAction: {
                            label: "Quote",
                            icon: <QuoteIcon className="size-3" aria-hidden="true" />,
                            allowEmpty: true,
                            onAction: (text: string) => handleQuoteFromDraft(entry.id, text),
                          },
                        }
                      : {})}
                  />
                </div>
              );
            })}
          </div>,
          group.slot,
          group.slotKey,
        ),
      )}
    </>
  );
}
