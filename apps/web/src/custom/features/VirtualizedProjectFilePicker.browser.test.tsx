import "~/index.css";

import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProjectEntry } from "@t3tools/contracts/project";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { CommandDialog, CommandDialogPopup } from "~/components/ui/command";
import { useRightPanelStore } from "~/rightPanelStore";
import { render } from "../../../test/render";
import { VirtualizedFilePickerView } from "./VirtualizedProjectFilePicker";

const ENTRIES: readonly ProjectEntry[] = Array.from({ length: 200 }, (_, index) => ({
  path: `src/module-${String(index).padStart(3, "0")}/file-${String(index).padStart(3, "0")}.ts`,
  kind: "file" as const,
  parentPath: `src/module-${String(index).padStart(3, "0")}`,
}));

const TARGET = {
  environmentId: "env-1" as EnvironmentId,
  cwd: "/workspace/demo",
  projectName: "demo",
  threadRef: {
    environmentId: "env-1" as EnvironmentId,
    threadId: "thread-1" as ThreadId,
  },
};

function TestPickerHarness(props: { readonly setOpen: (open: boolean) => void }) {
  const [query, setQuery] = useState("");
  const trimmed = query.trim().toLowerCase();
  const entries =
    trimmed.length === 0
      ? ENTRIES
      : ENTRIES.filter((entry) => entry.path.toLowerCase().includes(trimmed));

  return (
    <CommandDialog open>
      <CommandDialogPopup aria-label="File picker">
        <VirtualizedFilePickerView
          query={query}
          onQueryChange={setQuery}
          result={{
            entries,
            matchedQuery: query,
            isPending: false,
            error: null,
          }}
          setOpen={props.setOpen}
          target={TARGET}
        />
      </CommandDialogPopup>
    </CommandDialog>
  );
}

describe("VirtualizedFilePickerView", () => {
  it("virtualizes 200 file results and opens the highlighted item on ArrowDown + Enter", async () => {
    const setOpen = vi.fn();
    const openFile = vi.spyOn(useRightPanelStore.getState(), "openFile").mockImplementation(() => {
      return "surface-1";
    });
    using _restore = {
      [Symbol.dispose]() {
        openFile.mockRestore();
      },
    };

    await using _screen = await render(<TestPickerHarness setOpen={setOpen} />);

    await expect.element(page.getByText("file-000.ts")).toBeVisible();

    const renderedOptions = document.querySelectorAll('[role="option"]').length;
    expect(renderedOptions).toBeGreaterThan(0);
    expect(renderedOptions).toBeLessThan(40);

    const pathEl = document.querySelector("[data-custom-file-picker-path]");
    expect(pathEl?.className).toContain("flex-1");
    expect(pathEl?.className).not.toContain("max-w-[45%]");

    const input = page.getByPlaceholder("Search files…");
    await userEvent.click(input);
    await userEvent.keyboard("{ArrowDown}{Enter}");

    expect(setOpen).toHaveBeenCalledWith(false);
    expect(openFile).toHaveBeenCalledWith(TARGET.threadRef, "src/module-001/file-001.ts");
  });
});
