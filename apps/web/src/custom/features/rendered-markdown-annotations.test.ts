import { describe, expect, it } from "vite-plus/test";

import {
  computePieceLineBounds,
  findPieceIndexForLine,
  resolveMarkdownSelectionRange,
} from "./rendered-markdown-annotations";

function makePiece(contents: string, snippet: string, fromOffset = 0) {
  const start = contents.indexOf(snippet, fromOffset);
  if (start < 0) throw new Error(`Snippet not found: ${snippet}`);
  return { start, source: snippet };
}

describe("rendered-markdown-annotations line mapping", () => {
  it("computes piece line bounds and maps lines back to owning piece", () => {
    const contents = [
      "# Intro",
      "",
      "First section body.",
      "",
      "## Details",
      "",
      "Second section body.",
    ].join("\n");
    const pieces = [
      makePiece(contents, "# Intro\n\nFirst section body."),
      makePiece(contents, "## Details\n\nSecond section body."),
    ];

    const bounds = computePieceLineBounds(contents, pieces);
    expect(bounds).toEqual([
      { startLine: 1, endLine: 3 },
      { startLine: 5, endLine: 7 },
    ]);
    expect(findPieceIndexForLine(bounds, 2)).toBe(0);
    expect(findPieceIndexForLine(bounds, 5)).toBe(1);
    expect(findPieceIndexForLine(bounds, 7)).toBe(1);
  });

  it("disambiguates repeated text using the selected chunk index", () => {
    const contents = [
      "# Section One",
      "",
      "Shared phrase here.",
      "",
      "# Section Two",
      "",
      "Shared phrase here.",
    ].join("\n");
    const piece0 = makePiece(contents, "# Section One\n\nShared phrase here.");
    const piece1 = makePiece(contents, "# Section Two\n\nShared phrase here.");

    expect(
      resolveMarkdownSelectionRange({
        selectedText: "Shared phrase here.",
        contents,
        pieces: [piece0, piece1],
        firstRowIndex: 0,
        lastRowIndex: 0,
      }),
    ).toEqual({ startLine: 3, endLine: 3 });

    expect(
      resolveMarkdownSelectionRange({
        selectedText: "Shared phrase here.",
        contents,
        pieces: [piece0, piece1],
        firstRowIndex: 1,
        lastRowIndex: 1,
      }),
    ).toEqual({ startLine: 7, endLine: 7 });
  });

  it("maps selections across formatted headings, links, bold, inline code, and lists", () => {
    const contents = [
      "## Architecture Overview",
      "",
      "- Uses **ChunkedMarkdown** with `LegendList` and [docs](https://example.com).",
      "- Supports > nested quotes.",
    ].join("\n");
    const pieces = [makePiece(contents, contents)];

    expect(
      resolveMarkdownSelectionRange({
        selectedText: "Architecture Overview",
        contents,
        pieces,
        firstRowIndex: 0,
        lastRowIndex: 0,
      }),
    ).toEqual({ startLine: 1, endLine: 1 });

    expect(
      resolveMarkdownSelectionRange({
        selectedText: "Uses ChunkedMarkdown with LegendList and docs.",
        contents,
        pieces,
        firstRowIndex: 0,
        lastRowIndex: 0,
      }),
    ).toEqual({ startLine: 3, endLine: 3 });
  });

  it("maps selections across soft-wrapped markdown paragraphs", () => {
    const contents = [
      "# Spec",
      "",
      "This is a long sentence that wraps",
      "across two source lines in markdown.",
      "",
      "Next paragraph.",
    ].join("\n");
    const pieces = [makePiece(contents, contents)];

    expect(
      resolveMarkdownSelectionRange({
        selectedText: "long sentence that wraps across two source lines",
        contents,
        pieces,
        firstRowIndex: 0,
        lastRowIndex: 0,
      }),
    ).toEqual({ startLine: 3, endLine: 4 });
  });

  it("maps multi-line selections spanning multiple blocks", () => {
    const contents = ["### Step 1", "", "First paragraph text.", "", "Second paragraph text."].join(
      "\n",
    );
    const pieces = [makePiece(contents, contents)];

    expect(
      resolveMarkdownSelectionRange({
        selectedText: "First paragraph text.\nSecond paragraph text.",
        contents,
        pieces,
        firstRowIndex: 0,
        lastRowIndex: 0,
      }),
    ).toEqual({ startLine: 3, endLine: 5 });
  });
});
