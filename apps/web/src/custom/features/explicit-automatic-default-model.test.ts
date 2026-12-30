import { describe, expect, it } from "vite-plus/test";

import {
  EXPLICIT_AUTOMATIC_DEFAULT_MODEL_LABEL,
  resolveExplicitAutomaticDefaultModelDisplay,
} from "./explicit-automatic-default-model";

describe("resolveExplicitAutomaticDefaultModelDisplay", () => {
  it("shows Automatic (last used) and hides effort picker when default model is null", () => {
    expect(
      resolveExplicitAutomaticDefaultModelDisplay({
        featureActive: true,
        automaticModel: true,
        mixedModel: false,
      }),
    ).toEqual({
      triggerLabel: EXPLICIT_AUTOMATIC_DEFAULT_MODEL_LABEL,
      hideTraitsPicker: true,
    });
  });

  it("defers mixed automatic label to stock while still hiding effort picker", () => {
    expect(
      resolveExplicitAutomaticDefaultModelDisplay({
        featureActive: true,
        automaticModel: true,
        mixedModel: true,
      }),
    ).toEqual({
      triggerLabel: undefined,
      hideTraitsPicker: true,
    });
  });

  it("leaves pinned models and stock mode untouched", () => {
    expect(
      resolveExplicitAutomaticDefaultModelDisplay({
        featureActive: true,
        automaticModel: false,
        mixedModel: false,
      }),
    ).toEqual({
      triggerLabel: undefined,
      hideTraitsPicker: false,
    });

    expect(
      resolveExplicitAutomaticDefaultModelDisplay({
        featureActive: false,
        automaticModel: true,
        mixedModel: false,
      }),
    ).toEqual({
      triggerLabel: undefined,
      hideTraitsPicker: false,
    });
  });
});
