import type { ComponentType } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { resolveStorage } from "../lib/storage";

export interface CustomFeatureDefinition {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly defaultEnabled: boolean;
  readonly Component: ComponentType;
}

/**
 * Register every custom frontend feature here.
 * Each entry appears automatically in Settings -> Custom and mounts inside
 * CustomRoot when enabled (and when Stock mode is off).
 */
export const CUSTOM_FEATURES: readonly CustomFeatureDefinition[] = [];

const CUSTOM_FEATURES_STORAGE_KEY = "t3code:custom-features:v1";

interface CustomFeaturesState {
  readonly stockMode: boolean;
  readonly overrides: Readonly<Record<string, boolean>>;
  readonly setStockMode: (stockMode: boolean) => void;
  readonly setFeatureEnabled: (id: string, enabled: boolean) => void;
  readonly resetAll: () => void;
}

function createCustomFeaturesStorage() {
  return resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined);
}

export const useCustomFeaturesStore = create<CustomFeaturesState>()(
  persist(
    (set) => ({
      stockMode: false,
      overrides: {},
      setStockMode: (stockMode) => set({ stockMode }),
      setFeatureEnabled: (id, enabled) =>
        set((state) => ({
          overrides: {
            ...state.overrides,
            [id]: enabled,
          },
        })),
      resetAll: () => set({ stockMode: false, overrides: {} }),
    }),
    {
      name: CUSTOM_FEATURES_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(createCustomFeaturesStorage),
      partialize: (state) => ({
        stockMode: state.stockMode,
        overrides: state.overrides,
      }),
    },
  ),
);

export function isCustomFeatureEnabled(
  overrides: Readonly<Record<string, boolean>>,
  feature: CustomFeatureDefinition,
): boolean {
  return overrides[feature.id] ?? feature.defaultEnabled;
}
