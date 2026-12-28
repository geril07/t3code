import "~/index.css";
import { DndContext, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable } from "@dnd-kit/sortable";
import { useState } from "react";
import { createPortal } from "react-dom";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { CustomSidebarShelfDock, type DockedSidebarShelf } from "./CustomSidebarShelfDock";
import { SidebarHoverFreezeFeature } from "./features/sidebar-hover-freeze";
import { enableCustomModeInTests } from "./testing";

function FakeSortableRow(props: {
  readonly id: string;
  readonly label: string;
  readonly disabled?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform } = useSortable({
    id: props.id,
    disabled: props.disabled ? { draggable: true } : false,
  });
  return (
    <li
      ref={setNodeRef}
      data-thread-item={props.id}
      style={
        transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined
      }
      {...attributes}
      {...listeners}
      className="flex h-9 shrink-0 items-center px-2 text-sm"
    >
      {props.label}
    </li>
  );
}

function DockTestHarness(props: {
  readonly containerHeightPx?: number;
  readonly workingCount?: number;
  readonly settledCount?: number;
  readonly showMoreCount?: number;
  readonly onShowMore?: () => void;
  readonly onOuterDragStart?: () => void;
}) {
  const [splitHost, setSplitHost] = useState<HTMLDivElement | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const workingItems = Array.from({ length: props.workingCount ?? 0 }, (_, idx) => (
    <FakeSortableRow
      key={`working-${idx}`}
      id={`working-${idx}`}
      label={`Working ${idx}`}
      disabled
    />
  ));
  const settledItems = Array.from({ length: props.settledCount ?? 0 }, (_, idx) => (
    <FakeSortableRow
      key={`settled-${idx}`}
      id={`settled-${idx}`}
      label={`Settled ${idx}`}
      disabled
    />
  ));

  const shelves: DockedSidebarShelf[] = [
    ...(workingItems.length > 0
      ? [
          {
            id: "working" as const,
            label: "Working",
            count: workingItems.length,
            expanded: true,
            onToggle: () => {},
            items: workingItems,
          },
        ]
      : []),
    ...(settledItems.length > 0
      ? [
          {
            id: "settled" as const,
            label: "Settled",
            count: settledItems.length + (props.showMoreCount ?? 0),
            expanded: true,
            onToggle: () => {},
            items: settledItems,
            showMore:
              (props.showMoreCount ?? 0) > 0
                ? {
                    hiddenCount: props.showMoreCount ?? 0,
                    pageSize: 25,
                    loading: false,
                    failed: false,
                    onRetry: () => {},
                    onShowMore: props.onShowMore ?? (() => {}),
                  }
                : undefined,
          },
        ]
      : []),
  ];

  const heightPx = props.containerHeightPx ?? 600;
  return (
    <div
      ref={setSplitHost}
      className="flex w-72 flex-col overflow-hidden"
      style={{ height: `${heightPx}px` }}
    >
      <SidebarHoverFreezeFeature />
      <div className="min-h-0 flex-1 overflow-y-auto" data-slot="sidebar-content">
        <DndContext
          sensors={sensors}
          {...(props.onOuterDragStart ? { onDragStart: props.onOuterDragStart } : {})}
        >
          <SortableContext items={["active-0", "active-1"]}>
            <ul role="presentation" className="flex flex-col gap-px">
              <FakeSortableRow id="active-0" label="Active 0" />
              <FakeSortableRow id="active-1" label="Active 1" />
            </ul>
            {splitHost
              ? createPortal(
                  <CustomSidebarShelfDock containerEl={splitHost} shelves={shelves} />,
                  splitHost,
                )
              : null}
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );
}

describe("CustomSidebarShelfDock browser behavior", () => {
  enableCustomModeInTests();

  it("keeps 'Show 25 more' below the last settled row when hovering a row with hover-freeze active", async () => {
    window.localStorage.removeItem("t3code:custom-shelf-dock:v1");
    const onShowMore = vi.fn();
    await using screen = await render(
      <DockTestHarness settledCount={5} showMoreCount={25} onShowMore={onShowMore} />,
      { router: false },
    );

    const firstRow = await vi.waitFor(() => {
      const el = screen.container.querySelector<HTMLElement>('li[data-thread-item="settled-0"]');
      if (!el) throw new Error("settled-0 not mounted yet");
      return el;
    });
    const lastRow = screen.container.querySelector<HTMLElement>(
      'li[data-thread-item="settled-4"]',
    )!;
    const showMoreBtn = screen.container.querySelector<HTMLButtonElement>(
      'button[data-sidebar-row="settled:more"]',
    )!;

    await userEvent.hover(firstRow);

    await vi.waitFor(() => {
      expect(showMoreBtn.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        lastRow.getBoundingClientRect().bottom - 1,
      );
    });

    await userEvent.click(showMoreBtn);
    expect(onShowMore).toHaveBeenCalledTimes(1);
  });

  it("isolates docked shelf rows from the outer sidebar DndContext so dragging inside a shelf never activates sidebar DnD", async () => {
    window.localStorage.removeItem("t3code:custom-shelf-dock:v1");
    const onOuterDragStart = vi.fn();
    await using screen = await render(
      <DockTestHarness settledCount={4} onOuterDragStart={onOuterDragStart} />,
      { router: false },
    );

    const settledRow = await vi.waitFor(() => {
      const el = screen.container.querySelector<HTMLElement>('li[data-thread-item="settled-1"]');
      if (!el) throw new Error("settled-1 not mounted yet");
      return el;
    });
    const activeRow = screen.container.querySelector<HTMLElement>(
      'li[data-thread-item="active-0"]',
    )!;
    const rect = settledRow.getBoundingClientRect();

    settledRow.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: rect.left + 20,
        clientY: rect.top + 10,
      }),
    );
    window.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        button: 0,
        buttons: 1,
        pointerId: 1,
        pointerType: "mouse",
        clientX: rect.left + 20,
        clientY: rect.top - 50,
      }),
    );
    window.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: rect.left + 20,
        clientY: rect.top - 50,
      }),
    );

    expect(onOuterDragStart).not.toHaveBeenCalled();
    expect(activeRow.style.transform).toBe("");
  });

  it("resizes 1:1 with the cursor and zero initial jump when 2 shelves are open (1 short + 1 overflowing)", async () => {
    window.localStorage.removeItem("t3code:custom-shelf-dock:v1");
    await using screen = await render(
      <DockTestHarness containerHeightPx={600} workingCount={2} settledCount={25} />,
      { router: false },
    );

    const dock = await vi.waitFor(() => {
      const el = screen.container.querySelector<HTMLElement>('[data-custom-shelf-dock="true"]');
      if (!el || el.getBoundingClientRect().height < 300) {
        throw new Error("dock not sized yet");
      }
      return el;
    });
    const handle = screen.container.querySelector<HTMLElement>('[role="separator"]')!;

    const startHeight = dock.getBoundingClientRect().height;
    const handleRect = handle.getBoundingClientRect();
    const startY = handleRect.top + handleRect.height / 2;

    // Grabbing the handle with zero movement must not jump the dock height.
    handle.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: handleRect.left + 20,
        clientY: startY,
      }),
    );
    await vi.waitFor(() => {
      expect(Math.abs(dock.getBoundingClientRect().height - startHeight)).toBeLessThanOrEqual(1);
    });

    // Dragging upward by 60px must grow the dock by the full 60px (1:1), not 30px.
    window.dispatchEvent(
      new PointerEvent("pointermove", {
        bubbles: true,
        button: 0,
        buttons: 1,
        pointerId: 1,
        pointerType: "mouse",
        clientX: handleRect.left + 20,
        clientY: startY - 60,
      }),
    );
    await vi.waitFor(() => {
      expect(
        Math.abs(dock.getBoundingClientRect().height - (startHeight + 60)),
      ).toBeLessThanOrEqual(2);
    });

    window.dispatchEvent(
      new PointerEvent("pointerup", {
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: "mouse",
        clientX: handleRect.left + 20,
        clientY: startY - 60,
      }),
    );

    // Double-clicking the handle resets back to the 55% default split (~330px on a 600px container).
    await userEvent.dblClick(handle);
    await vi.waitFor(() => {
      expect(Math.abs(dock.getBoundingClientRect().height - 330)).toBeLessThanOrEqual(2);
    });
  });
});
