import "~/index.css";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { enableCustomModeInTests } from "../testing";
import {
  type FreezableSidebarPartition,
  type FreezableSidebarThread,
  SidebarHoverFreezeFeature,
  useHoverFrozenSidebarPartition,
} from "./sidebar-hover-freeze";

interface TestThread extends FreezableSidebarThread {
  readonly id: string;
  readonly status: "idle" | "working" | "done";
}

function SidebarPartitionFixture(props: {
  readonly partition: FreezableSidebarPartition<TestThread>;
  readonly onClickThread?: (id: string) => void;
}) {
  const frozen = useHoverFrozenSidebarPartition(props.partition, false, (t) => t.id);

  return (
    <div className="flex w-64 flex-col gap-2">
      <SidebarHoverFreezeFeature />
      <div data-slot="sidebar-content">
        <ul role="presentation" className="flex flex-col gap-px" data-testid="active-list">
          {frozen.activeThreads.map((thread) => (
            <li
              key={thread.id}
              data-thread-item={thread.id}
              className="flex h-9 items-center justify-between px-2 text-sm"
            >
              <button
                type="button"
                onClick={() => props.onClickThread?.(thread.id)}
                className="flex w-full items-center justify-between text-left"
              >
                <span>{thread.id}</span>
                <span data-testid={`status-${thread.id}`}>{thread.status}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div data-custom-shelf-dock="true">
        <ul role="presentation" className="flex flex-col gap-px" data-testid="working-list">
          {frozen.workingThreads.map((thread) => (
            <li
              key={thread.id}
              data-thread-item={thread.id}
              className="flex h-9 items-center justify-between px-2 text-sm"
            >
              <button
                type="button"
                onClick={() => props.onClickThread?.(thread.id)}
                className="flex w-full items-center justify-between text-left"
              >
                <span>{thread.id}</span>
                <span data-testid={`status-${thread.id}`}>{thread.status}</span>
              </button>
            </li>
          ))}
        </ul>
        <ul role="presentation" className="flex flex-col gap-px" data-testid="settled-list">
          {frozen.settledThreads.map((thread) => (
            <li
              key={thread.id}
              data-thread-item={thread.id}
              className="flex h-9 items-center px-2 text-sm"
            >
              {thread.id}
            </li>
          ))}
        </ul>
      </div>

      <button type="button" data-testid="outside-target" className="mt-4 h-8 w-24">
        Outside
      </button>
    </div>
  );
}

const EMPTY_PARTITION: FreezableSidebarPartition<TestThread> = {
  pinnedThreads: [],
  activeThreads: [],
  workingThreads: [],
  snoozedThreads: [],
  settledThreads: [],
};

describe("SidebarHoverFreezeFeature browser behavior", () => {
  enableCustomModeInTests();

  it("keeps a card in Working with live status updates when it finishes while hovered, allows clicking it without jumping, and moves it on pointer leave", async () => {
    const onClickThread = vi.fn();
    const initial: FreezableSidebarPartition<TestThread> = {
      ...EMPTY_PARTITION,
      activeThreads: [{ id: "a-1", status: "idle" }],
      workingThreads: [{ id: "w-1", status: "working" }],
    };

    await using screen = await render(
      <SidebarPartitionFixture partition={initial} onClickThread={onClickThread} />,
      { router: false },
    );

    const workingList = screen.container.querySelector('[data-testid="working-list"]')!;
    const activeList = screen.container.querySelector('[data-testid="active-list"]')!;
    const outside = screen.container.querySelector<HTMLElement>('[data-testid="outside-target"]')!;
    const w1Row = workingList.querySelector<HTMLElement>('li[data-thread-item="w-1"]')!;

    await userEvent.hover(w1Row);

    // w-1 finishes automatically and fresh partition moves it from Working -> Active.
    const finished: FreezableSidebarPartition<TestThread> = {
      ...EMPTY_PARTITION,
      activeThreads: [
        { id: "w-1", status: "done" },
        { id: "a-1", status: "idle" },
      ],
      workingThreads: [],
    };
    await screen.rerender(
      <SidebarPartitionFixture partition={finished} onClickThread={onClickThread} />,
    );

    // Must stay inside Working (not jump to Active), with live "done" badge updated in place.
    expect(workingList.querySelector('li[data-thread-item="w-1"]')).not.toBeNull();
    expect(activeList.querySelector('li[data-thread-item="w-1"]')).toBeNull();
    expect(screen.container.querySelector('[data-testid="status-w-1"]')?.textContent).toBe("done");

    // Clicking the frozen card lands reliably (does not jump on pointerdown before click).
    await userEvent.click(workingList.querySelector('li[data-thread-item="w-1"] button')!);
    expect(onClickThread).toHaveBeenCalledWith("w-1");

    // Leaving the sidebar unfreezes and moves w-1 to Active.
    await userEvent.hover(outside);
    await vi.waitFor(() => {
      expect(activeList.querySelector('li[data-thread-item="w-1"]')).not.toBeNull();
      expect(workingList.querySelector('li[data-thread-item="w-1"]')).toBeNull();
    });
  });

  it("freezes same-section reorders on automatic status change, while moving immediately on user settle", async () => {
    const initial: FreezableSidebarPartition<TestThread> = {
      ...EMPTY_PARTITION,
      activeThreads: [
        { id: "t-1", status: "idle" },
        { id: "t-2", status: "working" },
      ],
    };

    await using screen = await render(<SidebarPartitionFixture partition={initial} />, {
      router: false,
    });

    const activeList = screen.container.querySelector('[data-testid="active-list"]')!;
    const settledList = screen.container.querySelector('[data-testid="settled-list"]')!;
    const outside = screen.container.querySelector<HTMLElement>('[data-testid="outside-target"]')!;

    await userEvent.hover(activeList.querySelector<HTMLElement>('li[data-thread-item="t-1"]')!);

    // t-2 finishes and fresh sort puts t-2 above t-1; hover-freeze keeps [t-1, t-2].
    const reordered: FreezableSidebarPartition<TestThread> = {
      ...EMPTY_PARTITION,
      activeThreads: [
        { id: "t-2", status: "done" },
        { id: "t-1", status: "idle" },
      ],
    };
    await screen.rerender(<SidebarPartitionFixture partition={reordered} />);
    expect(
      Array.from(activeList.querySelectorAll("li[data-thread-item]")).map((el) =>
        el.getAttribute("data-thread-item"),
      ),
    ).toEqual(["t-1", "t-2"]);
    expect(screen.container.querySelector('[data-testid="status-t-2"]')?.textContent).toBe("done");

    // User settles t-1 while still hovering: settledOverride changes, so t-1 moves immediately.
    const settled: FreezableSidebarPartition<TestThread> = {
      ...EMPTY_PARTITION,
      activeThreads: [{ id: "t-2", status: "done" }],
      settledThreads: [{ id: "t-1", status: "idle", settledOverride: "settled" }],
    };
    await screen.rerender(<SidebarPartitionFixture partition={settled} />);
    expect(settledList.querySelector('li[data-thread-item="t-1"]')).not.toBeNull();
    expect(activeList.querySelector('li[data-thread-item="t-1"]')).toBeNull();

    await userEvent.hover(outside);
  });
});
