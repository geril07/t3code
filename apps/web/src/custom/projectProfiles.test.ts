import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";
import {
  buildProfileSyncPatches,
  computeProfileDrift,
  modelSelectionsEqual,
  projectScopedKey,
  resolveProfileProjects,
  type ProfileProjectLike,
  type ProjectProfile,
} from "./projectProfiles";

const ENV_A = EnvironmentId.make("env-a");
const ENV_B = EnvironmentId.make("env-b");

const makeProject = (
  id: string,
  workspaceRoot: string,
  extra: Partial<ProfileProjectLike> = {},
): ProfileProjectLike => ({
  id: ProjectId.make(id),
  environmentId: ENV_A,
  title: id,
  workspaceRoot,
  ...extra,
});

const makeModel = (
  model: string,
  options?: ModelSelection["options"],
  instanceId = "codex",
): ModelSelection => ({
  instanceId: instanceId as ProviderInstanceId,
  model,
  ...(options ? { options } : {}),
});

describe("projectProfiles", () => {
  it("matches projects by path prefix, explicit include, and exclusion precedence", () => {
    const workWeb = makeProject("work-web", "/home/user/code/work/web");
    const workApi = makeProject("work-api", "/home/user/code/work/api");
    const personal = makeProject("personal", "/home/user/code/my/app");
    const scratch = makeProject("scratch", "/home/user/code/work/scratch", { isScratch: true });
    const archived = makeProject("archived", "/home/user/code/work/old", {
      archivedAt: "2026-01-01T00:00:00.000Z",
    });

    const profile: ProjectProfile = {
      id: "p1",
      name: "Work",
      environmentId: ENV_A,
      defaultModelSelection: makeModel("gpt-5.4"),
      pathPrefixes: ["/home/user/code/work"],
      includedProjectKeys: [projectScopedKey(personal)],
      excludedProjectKeys: [projectScopedKey(workApi)],
    };

    const resolved = resolveProfileProjects(profile, [
      workWeb,
      workApi,
      personal,
      scratch,
      archived,
    ]);

    expect(resolved.map((project) => project.id)).toEqual([workWeb.id, personal.id]);
  });

  it("compares model selections including reasoning options regardless of order", () => {
    const a = makeModel("gpt-5.4", [
      { id: "reasoningEffort", value: "high" },
      { id: "fastMode", value: true },
    ]);
    const b = makeModel("gpt-5.4", [
      { id: "fastMode", value: true },
      { id: "reasoningEffort", value: "high" },
    ]);
    const c = makeModel("gpt-5.4", [
      { id: "reasoningEffort", value: "medium" },
      { id: "fastMode", value: true },
    ]);

    expect(modelSelectionsEqual(a, b)).toBe(true);
    expect(modelSelectionsEqual(a, c)).toBe(false);
    expect(modelSelectionsEqual(a, null)).toBe(false);
  });

  it("computes drift and builds batch patches preserving existing per-project overrides", () => {
    const workWeb = makeProject("work-web", "/home/user/code/work/web");
    const workApi = makeProject("work-api", "/home/user/code/work/api");
    const remote = makeProject("remote-api", "/srv/work/api", { environmentId: ENV_B });

    const targetModel = makeModel("claude-sonnet-4-6", [{ id: "effort", value: "high" }], "claude");
    const differentModel = makeModel(
      "claude-sonnet-4-6",
      [{ id: "effort", value: "low" }],
      "claude",
    );

    const envASettings: ServerSettings = {
      ...DEFAULT_SERVER_SETTINGS,
      projectSettingsOverrides: {
        [workWeb.id]: {
          defaultModelSelection: targetModel,
          branchNamePrefix: "feat/",
        },
        [workApi.id]: {
          defaultModelSelection: differentModel,
          branchNamePrefix: "work/",
        },
      },
    };
    const envBSettings: ServerSettings = {
      ...DEFAULT_SERVER_SETTINGS,
      projectSettingsOverrides: {},
    };
    const settingsByEnv = new Map<EnvironmentId, ServerSettings>([
      [ENV_A, envASettings],
      [ENV_B, envBSettings],
    ]);

    const profile: ProjectProfile = {
      id: "work",
      name: "Work",
      environmentId: null,
      defaultModelSelection: targetModel,
      pathPrefixes: ["/home/user/code/work"],
      includedProjectKeys: [projectScopedKey(remote)],
      excludedProjectKeys: [],
    };

    const drift = computeProfileDrift(profile, [workWeb, workApi, remote], settingsByEnv);
    expect(drift.totalCount).toBe(3);
    expect(drift.inSyncCount).toBe(1);
    expect(drift.driftCount).toBe(2);

    const patches = buildProfileSyncPatches(profile, [workWeb, workApi, remote], settingsByEnv);
    expect(patches).toHaveLength(2);

    const envAPatch = patches.find((item) => item.environmentId === ENV_A);
    expect(envAPatch?.projectIds).toEqual([workApi.id]);
    expect(envAPatch?.patch.projectSettingsOverrides?.[workApi.id]).toEqual({
      branchNamePrefix: "work/",
      defaultModelSelection: targetModel,
    });
    expect(envAPatch?.patch.projectSettingsOverrides?.[workWeb.id]).toBeUndefined();

    const envBPatch = patches.find((item) => item.environmentId === ENV_B);
    expect(envBPatch?.projectIds).toEqual([remote.id]);
    expect(envBPatch?.patch.projectSettingsOverrides?.[remote.id]).toEqual({
      defaultModelSelection: targetModel,
    });
  });
});
