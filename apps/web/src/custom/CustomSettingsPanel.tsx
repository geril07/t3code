/* oxlint-disable t3code/no-untranslated-copy -- custom fork settings stay English-only to avoid churning all 11 upstream i18n catalogs */
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import { CUSTOM_FEATURES, isCustomFeatureEnabled, useCustomFeaturesStore } from "./features";

export function CustomSettingsPanel() {
  const stockMode = useCustomFeaturesStore((state) => state.stockMode);
  const overrides = useCustomFeaturesStore((state) => state.overrides);
  const setStockMode = useCustomFeaturesStore((state) => state.setStockMode);
  const setFeatureEnabled = useCustomFeaturesStore((state) => state.setFeatureEnabled);
  const resetAll = useCustomFeaturesStore((state) => state.resetAll);

  const hasCustomState = stockMode || Object.keys(overrides).length > 0;

  return (
    <SettingsPageContainer>
      <SettingsSection id="custom-frontend" title="Custom frontend">
        <SettingsRow
          id="custom-stock-mode"
          title="Stock mode"
          description="Temporarily disable all custom features and custom CSS without switching back to the bundled frontend."
          devicePreference
          control={
            <Switch
              checked={stockMode}
              onCheckedChange={(checked) => setStockMode(Boolean(checked))}
              aria-label="Stock mode"
            />
          }
        />
        {hasCustomState ? (
          <SettingsRow
            id="custom-reset"
            title="Reset custom toggles"
            description="Restore Stock mode and all custom feature toggles to their defaults on this device."
            devicePreference
            control={
              <Button size="sm" variant="outline" onClick={resetAll}>
                Reset
              </Button>
            }
          />
        ) : null}
      </SettingsSection>

      <SettingsSection id="custom-features" title="Features">
        {CUSTOM_FEATURES.length === 0 ? (
          <SettingsRow
            id="custom-features-empty"
            title="No custom features registered yet"
            description="Add a feature under apps/web/src/custom/features/ and register it in apps/web/src/custom/features.ts."
            devicePreference
          />
        ) : (
          CUSTOM_FEATURES.map((feature) => {
            const enabled = isCustomFeatureEnabled(overrides, feature);
            return (
              <SettingsRow
                key={feature.id}
                id={`custom-feature-${feature.id}`}
                title={feature.title}
                description={feature.description}
                devicePreference
                control={
                  <Switch
                    checked={enabled}
                    disabled={stockMode}
                    onCheckedChange={(checked) => setFeatureEnabled(feature.id, Boolean(checked))}
                    aria-label={feature.title}
                  />
                }
              />
            );
          })
        )}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
