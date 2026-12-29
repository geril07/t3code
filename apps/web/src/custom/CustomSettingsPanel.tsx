/* oxlint-disable t3code/no-untranslated-copy -- custom fork settings stay English-only to avoid churning all 11 upstream i18n catalogs */
import {
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import { Switch } from "../components/ui/switch";
import {
  CUSTOM_FEATURES,
  CUSTOM_SLIDERS,
  getCustomSliderValue,
  isCustomFeatureEnabled,
  useCustomFeaturesStore,
} from "./features";
import { ProjectProfilesSection } from "./ProjectProfilesSection";
import { RepositoryLinksSection } from "./RepositoryLinksSection";

export function CustomSettingsPanel() {
  const stockMode = useCustomFeaturesStore((state) => state.stockMode);
  const overrides = useCustomFeaturesStore((state) => state.overrides);
  const sliders = useCustomFeaturesStore((state) => state.sliders);
  const setStockMode = useCustomFeaturesStore((state) => state.setStockMode);
  const setFeatureEnabled = useCustomFeaturesStore((state) => state.setFeatureEnabled);
  const setSliderValue = useCustomFeaturesStore((state) => state.setSliderValue);
  const resetSliderValue = useCustomFeaturesStore((state) => state.resetSliderValue);
  const resetAll = useCustomFeaturesStore((state) => state.resetAll);

  const hasCustomState =
    stockMode || Object.keys(overrides).length > 0 || Object.keys(sliders).length > 0;

  return (
    <SettingsPageContainer>
      <SettingsSection id="custom-frontend" title="Custom frontend">
        <SettingsRow
          id="custom-stock-mode"
          title="Stock mode"
          description="Temporarily disable all custom features, custom CSS, and custom timing overrides without switching back to the bundled frontend."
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
            title="Reset all custom settings"
            description="Restore Stock mode, all custom feature toggles, and all timing sliders to their defaults on this device."
            devicePreference
            control={
              <Button size="sm" variant="outline" onClick={resetAll}>
                Reset all
              </Button>
            }
          />
        ) : null}
      </SettingsSection>

      <ProjectProfilesSection disabled={stockMode} />

      <RepositoryLinksSection disabled={stockMode} />

      <SettingsSection id="custom-timings" title="Timings">
        {CUSTOM_SLIDERS.map((slider) => {
          const value = getCustomSliderValue(sliders, slider);
          const isModified = value !== slider.defaultValue;
          return (
            <SettingsRow
              key={slider.id}
              id={`custom-slider-${slider.id}`}
              title={slider.title}
              description={slider.description}
              devicePreference
              control={
                <div className="flex items-center gap-2.5">
                  <input
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    step={slider.step}
                    value={value}
                    disabled={stockMode}
                    aria-label={slider.title}
                    onChange={(event) => setSliderValue(slider.id, Number(event.target.value))}
                    className="h-1.5 w-28 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <span className="w-16 text-right font-mono text-xs text-muted-foreground tabular-nums">
                    {value} {slider.unit}
                  </span>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={stockMode || !isModified}
                    onClick={() => resetSliderValue(slider.id)}
                  >
                    Reset
                  </Button>
                </div>
              }
            />
          );
        })}
      </SettingsSection>

      <SettingsSection id="custom-features" title="Features">
        {CUSTOM_FEATURES.map((feature) => {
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
        })}
      </SettingsSection>
    </SettingsPageContainer>
  );
}
