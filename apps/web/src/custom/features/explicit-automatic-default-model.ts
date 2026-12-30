import { useCustomFeatureActive } from "../features";

export const EXPLICIT_AUTOMATIC_DEFAULT_MODEL_FEATURE_ID = "explicit-automatic-default-model";
export const EXPLICIT_AUTOMATIC_DEFAULT_MODEL_LABEL = "Automatic (last used)";

export interface AutomaticDefaultModelDisplay {
  readonly triggerLabel: string | undefined;
  readonly hideTraitsPicker: boolean;
}

export function resolveExplicitAutomaticDefaultModelDisplay(input: {
  readonly featureActive: boolean;
  readonly automaticModel: boolean;
  readonly mixedModel: boolean;
}): AutomaticDefaultModelDisplay {
  if (!input.featureActive || !input.automaticModel) {
    return { triggerLabel: undefined, hideTraitsPicker: false };
  }
  return {
    triggerLabel: input.mixedModel ? undefined : EXPLICIT_AUTOMATIC_DEFAULT_MODEL_LABEL,
    hideTraitsPicker: true,
  };
}

export function useExplicitAutomaticDefaultModelDisplay(input: {
  readonly automaticModel: boolean;
  readonly mixedModel: boolean;
}): AutomaticDefaultModelDisplay {
  const featureActive = useCustomFeatureActive(EXPLICIT_AUTOMATIC_DEFAULT_MODEL_FEATURE_ID);
  return resolveExplicitAutomaticDefaultModelDisplay({
    featureActive,
    automaticModel: input.automaticModel,
    mixedModel: input.mixedModel,
  });
}
