import { RunId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  createSmartReadController,
  resolveSmartReadUnseenKey,
  SMART_READ_AFK_THRESHOLD_MS,
  SMART_READ_EDGE_DWELL_MS,
  type SmartReadConfig,
} from "./smartRead";

const BASE_CONFIG: SmartReadConfig = {
  shortDwellMs: 2_500,
  longDwellMs: 10_000,
  edgeDwellMs: SMART_READ_EDGE_DWELL_MS,
  afkThresholdMs: SMART_READ_AFK_THRESHOLD_MS,
};

function makeRun(completedAt: string, status: "completed" | "interrupted" = "completed") {
  return {
    runId: RunId.make("run-1"),
    status,
    requestedAt: "2026-01-01T00:00:00.000Z",
    startedAt: "2026-01-01T00:00:00.000Z",
    completedAt,
    assistantMessageId: null,
  };
}

describe("resolveSmartReadUnseenKey", () => {
  it("returns completed key when latestRun completed after lastVisitedAt", () => {
    expect(
      resolveSmartReadUnseenKey({
        lastVisitedAt: "2026-01-01T00:00:00.000Z",
        latestRun: makeRun("2026-01-02T00:00:00.000Z", "completed"),
      }),
    ).toBe("completed:2026-01-02T00:00:00.000Z");
  });

  it("returns null when already visited or run was interrupted", () => {
    expect(
      resolveSmartReadUnseenKey({
        lastVisitedAt: "2026-01-02T00:00:00.000Z",
        latestRun: makeRun("2026-01-02T00:00:00.000Z", "completed"),
      }),
    ).toBeNull();
    expect(
      resolveSmartReadUnseenKey({
        lastVisitedAt: "2026-01-01T00:00:00.000Z",
        latestRun: makeRun("2026-01-02T00:00:00.000Z", "interrupted"),
      }),
    ).toBeNull();
  });

  it("returns woke key when thread woke after lastVisitedAt and is not settled", () => {
    expect(
      resolveSmartReadUnseenKey({
        lastVisitedAt: "2026-01-01T00:00:00.000Z",
        latestRun: null,
        wokeAt: "2026-01-03T00:00:00.000Z",
      }),
    ).toBe("woke:2026-01-03T00:00:00.000Z");
    expect(
      resolveSmartReadUnseenKey({
        lastVisitedAt: "2026-01-01T00:00:00.000Z",
        latestRun: null,
        wokeAt: "2026-01-03T00:00:00.000Z",
        settledOverride: "settled",
      }),
    ).toBeNull();
  });
});

describe("createSmartReadController", () => {
  it("marks fitting replies read after shortDwellMs and pauses while unfocused", () => {
    let now = 1_000;
    const controller = createSmartReadController(BASE_CONFIG, now);

    // 2s focused is not enough yet.
    now += 2_000;
    expect(controller.tick(2_000, now, true, { kind: "fits" })).toBe(false);

    // 5s unfocused does not advance dwell.
    now += 5_000;
    expect(controller.tick(5_000, now, false, { kind: "fits" })).toBe(false);
    expect(controller.getState().focusedDwellMs).toBe(2_000);

    // Returning with focus + 500ms reaches 2500ms.
    now += 500;
    expect(controller.tick(500, now, true, { kind: "fits" })).toBe(true);
  });

  it("requires both top and bottom edge dwell for overflowing replies before longDwellMs", () => {
    let now = 1_000;
    const controller = createSmartReadController(BASE_CONFIG, now);

    // Sitting at bottom for 3s: bottom is seen, top is not.
    now += 3_000;
    expect(
      controller.tick(3_000, now, true, {
        kind: "overflows",
        topVisible: false,
        bottomVisible: true,
      }),
    ).toBe(false);

    // Brief 250ms scroll flick to top is not enough.
    now += 250;
    controller.recordActivity(now);
    expect(
      controller.tick(250, now, true, {
        kind: "overflows",
        topVisible: true,
        bottomVisible: false,
      }),
    ).toBe(false);

    // Holding at top another 250ms reaches edgeDwellMs (500ms) -> read.
    now += 250;
    expect(
      controller.tick(250, now, true, {
        kind: "overflows",
        topVisible: true,
        bottomVisible: false,
      }),
    ).toBe(true);
  });

  it("falls back to longDwellMs for overflowing replies only after in-thread reading activity, and blocks when AFK", () => {
    let now = 1_000;
    const controller = createSmartReadController(BASE_CONFIG, now);

    // Opening a long reply and doing nothing for 10s must NOT trigger longDwellMs fallback.
    now += 10_000;
    expect(
      controller.tick(10_000, now, true, {
        kind: "overflows",
        topVisible: false,
        bottomVisible: true,
      }),
    ).toBe(false);

    // Once real in-thread reading activity occurs (pointer/wheel/scroll), longDwellMs satisfies.
    controller.recordReadingActivity(now);
    expect(
      controller.tick(250, now + 250, true, {
        kind: "overflows",
        topVisible: false,
        bottomVisible: true,
      }),
    ).toBe(true);

    // AFK case: last activity was 20s ago -> never marks read until user interacts.
    let afkNow = 50_000;
    const afkController = createSmartReadController(BASE_CONFIG, afkNow - 20_000);
    afkNow += 12_000;
    expect(
      afkController.tick(12_000, afkNow, true, {
        kind: "overflows",
        topVisible: false,
        bottomVisible: true,
      }),
    ).toBe(false);
    expect(afkController.getState().focusedDwellMs).toBe(0);

    // User returns and interacts in the chat area; now dwell starts accumulating.
    afkController.recordReadingActivity(afkNow);
    afkNow += 10_000;
    expect(
      afkController.tick(10_000, afkNow, true, {
        kind: "overflows",
        topVisible: false,
        bottomVisible: true,
      }),
    ).toBe(true);
  });

  it("satisfies immediately on engagement regardless of layout or dwell", () => {
    const controller = createSmartReadController(BASE_CONFIG, 1_000);
    expect(controller.isSatisfied()).toBe(false);
    expect(controller.engage()).toBe(true);
    expect(controller.isSatisfied()).toBe(true);
  });
});
