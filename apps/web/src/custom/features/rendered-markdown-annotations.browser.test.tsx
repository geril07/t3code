import "~/index.css";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { DraftId, useComposerDraftStore } from "~/composerDraftStore";
import type { MarkdownPiece } from "~/components/files/markdownPieces";
import { describe, expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { useCustomFeaturesStore } from "../features";
import { enableCustomModeInTests } from "../testing";
import { RenderedMarkdownAnnotationsHost } from "./rendered-markdown-annotations";

const ENV_ID = EnvironmentId.make("env-test");
const PROJECT_ID = ProjectId.make("proj-test");
const DRAFT_ID = DraftId.make("draft-md-annotations");
const RELATIVE_PATH = "README.md";

const SAMPLE_MD = [
  "## Contributing",
  "",
  "We have limited review capacity. Small, focused fixes are the most likely to be merged.",
  "",
  "- Read CONTRIBUTING.md before you report a bug.",
  "- Get help in Discord.",
].join("\n");

const SINGLE_PIECE: readonly Pick<MarkdownPiece, "start" | "source">[] = [
  { start: 0, source: SAMPLE_MD },
];

function RenderedMarkdownFixture({ onChildRender }: { readonly onChildRender?: () => void }) {
  onChildRender?.();
  return (
    <RenderedMarkdownAnnotationsHost
      environmentId={ENV_ID}
      projectId={PROJECT_ID}
      relativePath={RELATIVE_PATH}
      composerDraftTarget={DRAFT_ID}
      contents={SAMPLE_MD}
      math={false}
      pieces={SINGLE_PIECE}
    >
      <div className="h-96 w-[640px] overflow-auto p-4">
        <div data-markdown-find-row="0" className="pb-4">
          <div className="chat-markdown">
            <h2 data-testid="heading">Contributing</h2>
            <p data-testid="desc">
              We have limited review capacity. Small, focused fixes are the most likely to be
              merged.
            </p>
            <ul data-testid="list">
              <li data-testid="li-0">Read CONTRIBUTING.md before you report a bug.</li>
              <li data-testid="li-1">Get help in Discord.</li>
            </ul>
          </div>
        </div>
      </div>
    </RenderedMarkdownAnnotationsHost>
  );
}

function selectNodes(startEl: HTMLElement, endEl: HTMLElement = startEl) {
  const startNode = startEl.firstChild;
  const endNode = endEl.firstChild;
  if (!startNode || !endNode) throw new Error("Expected text nodes");
  const rect = endEl.getBoundingClientRect();
  startEl.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      button: 0,
      isPrimary: true,
      clientX: rect.left + 4,
      clientY: rect.top + 4,
    }),
  );
  const range = document.createRange();
  range.setStart(startNode, 0);
  range.setEnd(endNode, (endNode.textContent ?? "").length);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
  endEl.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      button: 0,
      isPrimary: true,
      clientX: rect.right - 4,
      clientY: rect.bottom - 4,
    }),
  );
  endEl.dispatchEvent(
    new MouseEvent("mouseup", {
      bubbles: true,
      button: 0,
      clientX: rect.right - 4,
      clientY: rect.bottom - 4,
    }),
  );
}

function disposableCleanup() {
  return {
    [Symbol.dispose]() {
      window.getSelection()?.removeAllRanges();
      useComposerDraftStore.getState().clearDraftThread(DRAFT_ID);
    },
  };
}

describe("rendered-markdown-annotations (browser)", () => {
  enableCustomModeInTests();

  it("places comment directly below the selected paragraph (before the list) without re-rendering children", async () => {
    using _cleanup = disposableCleanup();
    let childRenders = 0;
    await using screen = await render(
      <RenderedMarkdownFixture onChildRender={() => (childRenders += 1)} />,
    );
    expect(childRenders).toBe(1);

    const heading = screen.container.querySelector<HTMLElement>('[data-testid="heading"]')!;
    const desc = screen.container.querySelector<HTMLElement>('[data-testid="desc"]')!;
    const list = screen.container.querySelector<HTMLElement>('[data-testid="list"]')!;

    // Select heading + description paragraph only (NOT the list below it).
    selectNodes(heading, desc);

    await vi.waitFor(() => {
      expect(document.querySelector("[data-file-selection-toolbar]")).not.toBeNull();
    });

    const commentBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-file-selection-toolbar] button"),
    ).find((btn) => btn.textContent?.includes("Comment"));
    expect(commentBtn).toBeDefined();
    commentBtn!.click();

    // Draft comment slot must sit immediately after <p> and directly BEFORE <ul>.
    await vi.waitFor(() => {
      const slot = desc.nextElementSibling;
      expect(slot?.hasAttribute("data-custom-md-annotation-slot")).toBe(true);
      expect(slot?.nextElementSibling).toBe(list);
      expect(slot?.querySelector("[data-diff-comment-annotation]")).not.toBeNull();
    });

    // Host children never re-rendered when opening the draft (no LegendList flicker).
    expect(childRenders).toBe(1);

    const textarea = desc.nextElementSibling!.querySelector<HTMLTextAreaElement>("textarea")!;
    const nativeSetter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )?.set;
    nativeSetter?.call(textarea, "Tighten this intro");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));

    const submitBtn = Array.from(
      desc.nextElementSibling!.querySelectorAll<HTMLButtonElement>("button"),
    ).find((btn) => btn.textContent?.trim() === "Comment");
    expect(submitBtn).toBeDefined();
    submitBtn!.click();

    // Saved comment syncs to composer store with exact lines L1 to L3 and stays right after <p>.
    await vi.waitFor(() => {
      const comments =
        useComposerDraftStore.getState().getComposerDraft(DRAFT_ID)?.reviewComments ?? [];
      expect(comments).toHaveLength(1);
      expect(comments[0]?.text).toBe("Tighten this intro");
      expect(comments[0]?.rangeLabel).toBe("L1 to L3");
    });

    await vi.waitFor(() => {
      const slot = desc.nextElementSibling;
      expect(slot?.hasAttribute("data-custom-md-annotation-slot")).toBe(true);
      expect(slot?.nextElementSibling).toBe(list);
      expect(slot?.textContent).toContain("L1 to L3");
      expect(slot?.textContent).toContain("Tighten this intro");
    });

    expect(childRenders).toBe(1);

    // Deleting removes the comment from both DOM and composer store.
    const deleteBtn = desc.nextElementSibling!.querySelector<HTMLButtonElement>(
      'button[aria-label="Delete comment"]',
    );
    expect(deleteBtn).not.toBeNull();
    deleteBtn!.click();

    await vi.waitFor(() => {
      expect(
        useComposerDraftStore.getState().getComposerDraft(DRAFT_ID)?.reviewComments ?? [],
      ).toHaveLength(0);
      expect(desc.nextElementSibling).toBe(list);
    });
  });

  it("anchors list-item comments inside that exact <li> and supports Quote", async () => {
    using _cleanup = disposableCleanup();
    await using screen = await render(<RenderedMarkdownFixture />);

    const firstItem = screen.container.querySelector<HTMLElement>('[data-testid="li-0"]')!;
    selectNodes(firstItem);

    await vi.waitFor(() => {
      expect(document.querySelector("[data-file-selection-toolbar]")).not.toBeNull();
    });

    const quoteBtn = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-file-selection-toolbar] button"),
    ).find((btn) => btn.textContent?.includes("Quote"));
    expect(quoteBtn).toBeDefined();
    quoteBtn!.click();

    await vi.waitFor(() => {
      const comments =
        useComposerDraftStore.getState().getComposerDraft(DRAFT_ID)?.reviewComments ?? [];
      expect(comments).toHaveLength(1);
      expect(comments[0]?.text).toBe("");
      expect(comments[0]?.rangeLabel).toBe("L5");
    });
  });

  it("is completely inactive in Stock mode", async () => {
    using _cleanup = disposableCleanup();
    useCustomFeaturesStore.getState().setStockMode(true);
    await using screen = await render(<RenderedMarkdownFixture />);

    const desc = screen.container.querySelector<HTMLElement>('[data-testid="desc"]')!;
    selectNodes(desc);

    expect(document.querySelector("[data-file-selection-toolbar]")).toBeNull();
    expect(screen.container.querySelector("[data-custom-md-annotation-slot]")).toBeNull();
  });
});
