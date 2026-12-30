import "~/index.css";

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
import { redirectSettingsEntry } from "~/components/settings/settingsScopeNavigation";
import { useCustomFeaturesStore } from "../features";
import {
  resetRememberedSettingsStateForTests,
  SettingsRememberStateFeature,
} from "./settings-remember-state";

function createTestRouter(initialPath: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <SettingsRememberStateFeature />
        <Outlet />
      </>
    ),
  });
  const homeRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <div data-testid="home">Home</div>,
  });
  const settingsEntryRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings",
    beforeLoad: redirectSettingsEntry,
  });
  const settingsGeneralRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings/general",
    component: () => (
      <div data-settings-page-scroll className="h-40 overflow-y-auto">
        <div className="h-[1000px]">General</div>
      </div>
    ),
  });
  const settingsAppearanceRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/settings/appearance",
    component: () => (
      <div data-settings-page-scroll className="h-40 overflow-y-auto">
        <div className="h-[1000px]">Appearance</div>
      </div>
    ),
  });
  const routeTree = rootRoute.addChildren([
    homeRoute,
    settingsEntryRoute,
    settingsGeneralRoute,
    settingsAppearanceRoute,
  ]);
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
}

describe("SettingsRememberStateFeature", () => {
  it("restores last visited Settings tab and scroll position when reopening Settings", async () => {
    resetRememberedSettingsStateForTests();
    useCustomFeaturesStore.getState().setStockMode(false);
    using _cleanup = {
      [Symbol.dispose]() {
        resetRememberedSettingsStateForTests();
        useCustomFeaturesStore.getState().resetAll();
      },
    };

    const router = createTestRouter("/");
    await router.load();
    await using _screen = await render(<RouterProvider router={router} />);

    // Open Settings -> Appearance and scroll down.
    await router.navigate({ to: "/settings/appearance" });
    const scrollEl = document.querySelector<HTMLElement>("[data-settings-page-scroll]");
    expect(scrollEl).not.toBeNull();
    scrollEl!.scrollTop = 240;
    scrollEl!.dispatchEvent(new Event("scroll"));

    // Close Settings (go back to "/").
    await router.navigate({ to: "/" });
    expect(router.state.location.pathname).toBe("/");

    // Reopen Settings via "/settings" entry (which redirects to "/settings/general" in beforeLoad).
    await router.navigate({ to: "/settings" });
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe("/settings/appearance");
    });

    await vi.waitFor(() => {
      const restored = document.querySelector<HTMLElement>("[data-settings-page-scroll]");
      expect(restored?.scrollTop).toBe(240);
    });
  });

  it("does not override explicit hash deep-links into Settings", async () => {
    resetRememberedSettingsStateForTests();
    useCustomFeaturesStore.getState().setStockMode(false);
    using _cleanup = {
      [Symbol.dispose]() {
        resetRememberedSettingsStateForTests();
        useCustomFeaturesStore.getState().resetAll();
      },
    };

    const router = createTestRouter("/");
    await router.load();
    await using _screen = await render(<RouterProvider router={router} />);

    await router.navigate({ to: "/settings/appearance" });
    await router.navigate({ to: "/" });
    await router.navigate({ to: "/settings/general", hash: "some-setting" });

    expect(router.state.location.pathname).toBe("/settings/general");
    expect(router.state.location.hash).toBe("some-setting");
  });
});
