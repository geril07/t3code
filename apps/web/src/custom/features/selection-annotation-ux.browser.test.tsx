import "~/index.css";

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { QuoteIcon } from "lucide-react";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";

import { AssistantSelectionMenu } from "~/components/chat/AssistantSelectionMenu";
import { registerChatOverlay } from "~/components/chat/threadOverlayRetention";
import { DiffCommentAnnotation } from "~/components/diffs/DiffCommentAnnotation";
import {
  FileSelectionToolbar,
  resolveVisibleSelectionPlacement,
} from "~/components/files/FileSelectionToolbar";
import { toastManager } from "~/components/ui/toast";
import { FILE_PREVIEW_DIALOG_ID } from "~/lib/previewFocus";

import { render } from "../../../test/render";
import { useCustomFeaturesStore } from "../features";
import { enableCustomModeInTests } from "../testing";

const TEST_THREAD_KEY = scopedThreadKey({
  environmentId: EnvironmentId.make("env-selection-ux"),
  threadId: ThreadId.make("thread-selection-ux"),
});

function FileToolbarHarness({
  inDialog,
  onQuote,
  onComment,
}: {
  readonly inDialog: boolean;
  readonly onQuote: () => void;
  readonly onComment: () => void;
}) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const content = (
    <div ref={setContainer} data-testid="file-surface" className="p-4">
      <p data-testid="file-line">const answer = 42;</p>
      <FileSelectionToolbar
        container={container}
        resolveSelection={() => {
          const selection = window.getSelection();
          if (!selection || selection.isCollapsed || !container) return null;
          const rects = Array.from(selection.getRangeAt(0).getClientRects());
          const placement = resolveVisibleSelectionPlacement(
            container.getBoundingClientRect(),
            rects,
          );
          return placement ? { range: { startLine: 1, endLine: 1 }, placement } : null;
        }}
        onQuote={onQuote}
        onComment={onComment}
      />
    </div>
  );

  if (inDialog) {
    return (
      <div id={FILE_PREVIEW_DIALOG_ID} tabIndex={-1} data-testid="file-dialog">
        {content}
      </div>
    );
  }
  return content;
}

function selectElementText(element: HTMLElement) {
  const textNode = element.firstChild;
  if (!textNode) throw new Error("Expected text node");
  const rect = element.getBoundingClientRect();
  element.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      isPrimary: true,
      button: 0,
      clientX: rect.left + 4,
      clientY: rect.top + 4,
    }),
  );
  const range = document.createRange();
  range.selectNodeContents(textNode);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
  element.dispatchEvent(
    new PointerEvent("pointerup", {
      bubbles: true,
      isPrimary: true,
      button: 0,
      clientX: rect.right - 4,
      clientY: rect.bottom - 4,
    }),
  );
  element.dispatchEvent(
    new MouseEvent("mouseup", {
      bubbles: true,
      button: 0,
      clientX: rect.right - 4,
      clientY: rect.bottom - 4,
    }),
  );
}

describe("selection-annotation-ux", () => {
  enableCustomModeInTests();

  it("shows Comment in AssistantSelectionMenu in custom mode and Cite in stock mode", async () => {
    await using _screen = await render(
      <AssistantSelectionMenu
        tooLong={false}
        onCite={vi.fn()}
        onAskInSideChat={vi.fn()}
        dismiss={vi.fn()}
      />,
    );

    const buttons = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[role='toolbar'] button"),
    );
    expect(buttons[0]?.textContent?.trim()).toBe("Comment");
    expect(buttons[1]?.textContent?.trim()).toBe("Ask in side chat");

    useCustomFeaturesStore.getState().setStockMode(true);
    await vi.waitFor(() => {
      const stockButtons = Array.from(
        document.querySelectorAll<HTMLButtonElement>("[role='toolbar'] button"),
      );
      expect(stockButtons[0]?.textContent?.trim()).toBe("Cite");
    });
  });

  it("moves secondary Quote action to the left of the DiffCommentAnnotation footer", async () => {
    await using screen = await render(
      <DiffCommentAnnotation
        kind="draft"
        rangeLabel="L1"
        text=""
        onCancel={vi.fn()}
        onComment={vi.fn()}
        secondaryAction={{
          label: "Quote",
          icon: <QuoteIcon className="size-3" aria-hidden="true" />,
          allowEmpty: true,
          onAction: vi.fn(),
        }}
      />,
    );

    const footerButtons = Array.from(
      screen.container.querySelectorAll<HTMLButtonElement>("[data-diff-comment-annotation] button"),
    ).map((button) => button.textContent?.trim());

    expect(footerButtons).toEqual(["Quote", "Cancel", "Comment"]);
  });

  it("orders Comment before Quote, keeps file modal open on plain Quote, and closes on Shift+Click", async () => {
    let overlayDismissedCount = 0;
    registerChatOverlay((shown) => {
      if (!shown(TEST_THREAD_KEY)) overlayDismissedCount += 1;
    });
    const toastSpy = vi.spyOn(toastManager, "add");
    const onQuote = vi.fn();
    const onComment = vi.fn();

    await using screen = await render(
      <FileToolbarHarness inDialog onQuote={onQuote} onComment={onComment} />,
    );

    const line = screen.container.querySelector<HTMLElement>("[data-testid='file-line']")!;
    selectElementText(line);

    await vi.waitFor(() => {
      expect(document.querySelector("[data-file-selection-toolbar]")).not.toBeNull();
    });

    const toolbarButtons = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-file-selection-toolbar] button"),
    );
    expect(toolbarButtons.map((button) => button.textContent?.trim())).toEqual([
      "Comment",
      "Quote",
    ]);

    // Plain click inside file modal: quotes, keeps modal open, focuses modal, and toasts.
    toolbarButtons[1]!.click();
    expect(onQuote).toHaveBeenCalledTimes(1);
    expect(overlayDismissedCount).toBe(0);
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: "info", title: "Quoted in draft" }),
    );
    const dialog = screen.container.querySelector<HTMLElement>("[data-testid='file-dialog']")!;
    expect(document.activeElement).toBe(dialog);

    // Shift+Click inside file modal: quotes and closes the modal.
    await vi.waitFor(() => {
      expect(document.querySelector("[data-file-selection-toolbar]")).toBeNull();
    });
    selectElementText(line);
    await vi.waitFor(() => {
      expect(document.querySelectorAll("[data-file-selection-toolbar] button").length).toBe(2);
    });
    const quoteAgain = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-file-selection-toolbar] button"),
    )[1]!;
    quoteAgain.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
    expect(onQuote).toHaveBeenCalledTimes(2);
    expect(overlayDismissedCount).toBe(1);
    toastSpy.mockRestore();
  });
});
