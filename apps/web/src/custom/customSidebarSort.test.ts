import { describe, expect, it } from "vite-plus/test";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { CUSTOM_ACTIVE_SECTION_SORTERS } from "./customSidebarSort";
import {
  getCustomJumpHintDelayMs,
  getCustomWorkingExitGraceMs,
  useCustomFeaturesStore,
} from "./features";

function makeThread(
  id: string,
  overrides: Partial<EnvironmentThreadShell> = {},
): EnvironmentThreadShell {
  return {
    id,
    environmentId: "local",
    projectId: "proj-1",
    createdAt: "2026-12-28T10:00:00.000Z",
    updatedAt: "2026-12-28T10:00:00.000Z",
    lastVisitedAt: "2026-12-28T10:00:00.000Z",
    latestRun: null,
    latestUserMessageAt: null,
    latestUserAuthoredMessageAt: null,
    runtime: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    blockedOnThreadWait: false,
    connectionPhase: "connected",
    remoteWorking: false,
    settledOverride: null,
    snoozedAt: null,
    snoozedUntil: null,
    ...overrides,
  } as unknown as EnvironmentThreadShell;
}

describe("custom timing sliders", () => {
  it("falls back to stock defaults in Stock mode and clamps custom values", () => {
    const store = useCustomFeaturesStore.getState();
    store.setStockMode(false);
    store.setSliderValue("jumpHintDelayMs", 80);
    store.setSliderValue("workingExitGraceMs", 500);

    expect(getCustomJumpHintDelayMs()).toBe(80);
    expect(getCustomWorkingExitGraceMs()).toBe(500);

    store.setSliderValue("jumpHintDelayMs", 999);
    store.setSliderValue("workingExitGraceMs", -50);
    expect(getCustomJumpHintDelayMs()).toBe(200);
    expect(getCustomWorkingExitGraceMs()).toBe(0);

    store.setStockMode(true);
    expect(getCustomJumpHintDelayMs()).toBe(200);
    expect(getCustomWorkingExitGraceMs()).toBe(2_000);

    store.resetAll();
  });
});

describe("CUSTOM_ACTIVE_SECTION_SORTERS (#10 Done > Working > Idle + activity)", () => {
  it("orders Done/Actionable before Working before Idle, tie-breaking by latest activity", () => {
    const idleRecent = makeThread("idle-recent", {
      updatedAt: "2026-12-28T12:00:00.000Z",
      lastVisitedAt: "2026-12-28T12:05:00.000Z",
    });
    const workingOlder = makeThread("working-older", {
      updatedAt: "2026-12-28T11:00:00.000Z",
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
    });
    const workingNewer = makeThread("working-newer", {
      updatedAt: "2026-12-28T11:30:00.000Z",
      runtime: { status: "running" } as EnvironmentThreadShell["runtime"],
    });
    const doneUnread = makeThread("done-unread", {
      updatedAt: "2026-12-28T10:30:00.000Z",
      lastVisitedAt: "2026-12-28T10:00:00.000Z",
      latestRun: {
        status: "completed",
        completedAt: "2026-12-28T10:30:00.000Z",
      } as EnvironmentThreadShell["latestRun"],
    });
    const needsApproval = makeThread("needs-approval", {
      updatedAt: "2026-12-28T10:45:00.000Z",
      hasPendingApprovals: true,
    });

    const sorted = CUSTOM_ACTIVE_SECTION_SORTERS.active([
      idleRecent,
      workingOlder,
      doneUnread,
      workingNewer,
      needsApproval,
    ]);

    expect(sorted.map((t) => t.id)).toEqual([
      "needs-approval",
      "done-unread",
      "working-newer",
      "working-older",
      "idle-recent",
    ]);
  });
});
