import "~/index.css";

import { useAtomMount } from "@effect/atom-react";
import { createThreadVisitTracker } from "@t3tools/client-runtime/state/thread-visits";
import { EnvironmentId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import { describe, expect, it, vi } from "vite-plus/test";

import { fakeTimers, render } from "../../test/render";
import { AppAtomRegistryProvider, appAtomRegistry } from "../rpc/atomRegistry";
import { threadOpens } from "../state/threadOpens";
import { getSmartReadTrackerAtom, type SmartReadShell, useSmartReadThread } from "./smartRead";
import { enableCustomModeInTests } from "./testing";

interface FixtureShell extends SmartReadShell {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly updatedAt: string;
}

const shellKey = (ref: ScopedThreadRef) => `${ref.environmentId}:${ref.threadId}`;
const shellAtom = Atom.family((_key: string) =>
  Atom.make<FixtureShell | null>(null).pipe(Atom.keepAlive),
);
const sessionGenAtom = Atom.make(1).pipe(Atom.keepAlive);
const ENVIRONMENT = EnvironmentId.make("environment-smart-read");
const NOW = Date.parse("2026-01-04T00:00:00.000Z");

function setShell(
  ref: ScopedThreadRef,
  options: {
    readonly updatedAt: string;
    readonly lastVisitedAt: string;
    readonly completedAt: string | null;
  },
) {
  appAtomRegistry.set(shellAtom(shellKey(ref)), {
    environmentId: ref.environmentId,
    id: ref.threadId,
    updatedAt: options.updatedAt,
    lastVisitedAt: options.lastVisitedAt,
    latestRun: options.completedAt
      ? {
          runId: RunId.make("run-1"),
          status: "completed",
          requestedAt: options.lastVisitedAt,
          startedAt: options.lastVisitedAt,
          completedAt: options.completedAt,
          assistantMessageId: null,
        }
      : null,
  });
}

function SmartReadFixture(props: {
  readonly threadRef: ScopedThreadRef;
  readonly onVisit: (threadId: string) => void;
}) {
  const threadShellAtom = shellAtom(shellKey(props.threadRef));
  const trackerAtom = getSmartReadTrackerAtom(
    window,
    props.threadRef,
    threadShellAtom,
    (viewingAtom) =>
      createThreadVisitTracker({
        threadOpens,
        threadShellAtom: (ref) => shellAtom(shellKey(ref)),
        sessionGenerationAtom: () => sessionGenAtom,
        visit: {
          label: "visit",
          run: (_envId: unknown, input: { readonly input: { readonly threadId: string } }) => {
            props.onVisit(input.input.threadId);
            return Effect.void;
          },
        } as never,
        viewingAtom,
      }),
  );
  useSmartReadThread(window, props.threadRef, threadShellAtom);
  useAtomMount(trackerAtom);
  return null;
}

describe("smart-thread-read", () => {
  enableCustomModeInTests();

  it("keeps a short unread reply unread on quick peek and marks read after shortDwellMs", async () => {
    const visited: string[] = [];
    const threadA: ScopedThreadRef = {
      environmentId: ENVIRONMENT,
      threadId: ThreadId.make("short-a"),
    };
    setShell(threadA, {
      updatedAt: "2026-01-03T00:00:00.000Z",
      lastVisitedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-03T00:00:00.000Z",
    });

    using _focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    using _visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    using _timers = fakeTimers();
    vi.setSystemTime(NOW);

    await using screen = await render(
      <AppAtomRegistryProvider>
        <div className="h-[400px] overflow-y-auto">
          <div data-timeline-root="true">
            <div data-message-role="assistant" className="h-[80px]">
              Short reply
            </div>
          </div>
        </div>
        <SmartReadFixture threadRef={threadA} onVisit={(id) => visited.push(id)} />
      </AppAtomRegistryProvider>,
    );

    expect(visited).toEqual([]);
    vi.advanceTimersByTime(1_500);
    expect(visited).toEqual([]);

    vi.advanceTimersByTime(1_250);
    expect(visited).toEqual(["short-a"]);
    void screen;
  });

  it("does not mark unread thread read if user leaves during quick peek", async () => {
    const visited: string[] = [];
    const threadA: ScopedThreadRef = {
      environmentId: ENVIRONMENT,
      threadId: ThreadId.make("peek-a"),
    };
    const threadB: ScopedThreadRef = {
      environmentId: ENVIRONMENT,
      threadId: ThreadId.make("peek-b"),
    };
    setShell(threadA, {
      updatedAt: "2026-01-03T00:00:00.000Z",
      lastVisitedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-03T00:00:00.000Z",
    });
    setShell(threadB, {
      updatedAt: "2026-01-02T00:00:00.000Z",
      lastVisitedAt: "2026-01-02T00:00:00.000Z",
      completedAt: "2026-01-02T00:00:00.000Z",
    });

    using _focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    using _visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    using _timers = fakeTimers();
    vi.setSystemTime(NOW);

    await using screen = await render(
      <AppAtomRegistryProvider>
        <SmartReadFixture threadRef={threadA} onVisit={(id) => visited.push(id)} />
      </AppAtomRegistryProvider>,
    );

    vi.advanceTimersByTime(1_000);
    expect(visited).toEqual([]);

    await screen.rerender(
      <AppAtomRegistryProvider>
        <SmartReadFixture threadRef={threadB} onVisit={(id) => visited.push(id)} />
      </AppAtomRegistryProvider>,
    );
    expect(visited).toEqual(["peek-b"]);
  });

  it("gates overflowing replies until top and bottom edges are seen", async () => {
    const visited: string[] = [];
    const threadLong: ScopedThreadRef = {
      environmentId: ENVIRONMENT,
      threadId: ThreadId.make("long-a"),
    };
    setShell(threadLong, {
      updatedAt: "2026-01-03T00:00:00.000Z",
      lastVisitedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-03T00:00:00.000Z",
    });

    using _focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    using _visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    using _timers = fakeTimers();
    vi.setSystemTime(NOW);

    await using screen = await render(
      <AppAtomRegistryProvider>
        <main>
          <div data-testid="scroller" className="h-[240px] overflow-y-auto">
            <div data-timeline-root="true">
              <div data-message-role="assistant" className="h-[900px]">
                Long reply
              </div>
            </div>
          </div>
          <textarea aria-label="Composer" />
        </main>
        <SmartReadFixture threadRef={threadLong} onVisit={(id) => visited.push(id)} />
      </AppAtomRegistryProvider>,
    );

    const scroller = screen.container.querySelector<HTMLElement>("[data-testid='scroller']");
    expect(scroller).not.toBeNull();
    scroller!.scrollTop = scroller!.scrollHeight - scroller!.clientHeight;
    scroller!.dispatchEvent(new Event("scroll", { bubbles: true }));

    vi.advanceTimersByTime(3_000);
    expect(visited).toEqual([]);

    scroller!.scrollTop = 0;
    scroller!.dispatchEvent(new Event("scroll", { bubbles: true }));
    vi.advanceTimersByTime(750);
    expect(visited).toEqual(["long-a"]);
  });

  it("marks read immediately when user types in composer", async () => {
    const visited: string[] = [];
    const threadEngage: ScopedThreadRef = {
      environmentId: ENVIRONMENT,
      threadId: ThreadId.make("engage-a"),
    };
    setShell(threadEngage, {
      updatedAt: "2026-01-03T00:00:00.000Z",
      lastVisitedAt: "2026-01-01T00:00:00.000Z",
      completedAt: "2026-01-03T00:00:00.000Z",
    });

    using _focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    using _visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    using _timers = fakeTimers();
    vi.setSystemTime(NOW);

    await using screen = await render(
      <AppAtomRegistryProvider>
        <main>
          <textarea aria-label="Composer" />
        </main>
        <SmartReadFixture threadRef={threadEngage} onVisit={(id) => visited.push(id)} />
      </AppAtomRegistryProvider>,
    );

    expect(visited).toEqual([]);
    const textarea = screen.container.querySelector<HTMLTextAreaElement>("textarea");
    expect(textarea).not.toBeNull();
    textarea!.value = "Looks good";
    textarea!.dispatchEvent(new Event("input", { bubbles: true }));

    expect(visited).toEqual(["engage-a"]);
  });
});
