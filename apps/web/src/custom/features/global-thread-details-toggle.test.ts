import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { selectThreadPanelOpen, useRightPanelStore } from "../../rightPanelStore";
import { useCustomFeaturesStore } from "../features";
import { resetGlobalThreadDetailsInlineForTests } from "./global-thread-details-toggle";

const envId = EnvironmentId.make("env-1");
const threadA = scopeThreadRef(envId, ThreadId.make("thread-a"));
const threadB = scopeThreadRef(envId, ThreadId.make("thread-b"));
const threadC = scopeThreadRef(envId, ThreadId.make("thread-c"));

describe("global-thread-details-toggle", () => {
  beforeEach(() => {
    resetGlobalThreadDetailsInlineForTests();
    useRightPanelStore.setState({ byThreadKey: {}, threadPanelVisibilityByThreadKey: {} });
    useCustomFeaturesStore.setState({ stockMode: false, overrides: {} });
  });

  afterEach(() => {
    resetGlobalThreadDetailsInlineForTests();
    useRightPanelStore.setState({ byThreadKey: {}, threadPanelVisibilityByThreadKey: {} });
    useCustomFeaturesStore.setState({ stockMode: true, overrides: {} });
  });

  it("shares inline Thread Details visibility across all threads", () => {
    const store = useRightPanelStore.getState();

    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadA,
        "inline",
      ),
    ).toBe(true);
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadB,
        "inline",
      ),
    ).toBe(true);

    // Turning it off in thread A turns it off for thread B and any unseen thread C.
    store.toggleThreadPanel(threadA, "inline");
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadA,
        "inline",
      ),
    ).toBe(false);
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadB,
        "inline",
      ),
    ).toBe(false);
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadC,
        "inline",
      ),
    ).toBe(false);

    // Turning it back on in thread B turns it on for thread A too.
    store.toggleThreadPanel(threadB, "inline");
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadA,
        "inline",
      ),
    ).toBe(true);
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadC,
        "inline",
      ),
    ).toBe(true);
  });

  it("toggles cleanly even when a thread has a stale opposite per-thread entry", () => {
    const store = useRightPanelStore.getState();

    // Thread A closes inline (records threadA: false + global: false).
    store.toggleThreadPanel(threadA, "inline");
    // Thread B re-opens inline (records threadB: true + global: true; threadA still has false in map).
    store.toggleThreadPanel(threadB, "inline");

    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadA,
        "inline",
      ),
    ).toBe(true);

    // Toggling on thread A must turn global OFF (not get stuck on true).
    store.toggleThreadPanel(threadA, "inline");
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadA,
        "inline",
      ),
    ).toBe(false);
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadB,
        "inline",
      ),
    ).toBe(false);
  });

  it("keeps popover presentation per-thread", () => {
    const store = useRightPanelStore.getState();

    store.setThreadPanelOpen(threadA, "popover", true);
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadA,
        "popover",
      ),
    ).toBe(true);
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadB,
        "popover",
      ),
    ).toBe(false);
  });

  it("falls back to per-thread visibility in Stock mode", () => {
    useCustomFeaturesStore.setState({ stockMode: true, overrides: {} });
    const store = useRightPanelStore.getState();

    store.toggleThreadPanel(threadA, "inline");
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadA,
        "inline",
      ),
    ).toBe(false);
    expect(
      selectThreadPanelOpen(
        useRightPanelStore.getState().threadPanelVisibilityByThreadKey,
        threadB,
        "inline",
      ),
    ).toBe(true);
  });
});
