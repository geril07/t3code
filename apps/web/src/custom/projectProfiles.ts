import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type {
  ProjectSettingsOverrides,
  ServerSettings,
  ServerSettingsPatch,
} from "@t3tools/contracts/settings";
import { isSameOrInsideProjectPath } from "@t3tools/shared/path";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { resolveStorage } from "../lib/storage";

export interface ProjectProfile {
  readonly id: string;
  readonly name: string;
  readonly environmentId: EnvironmentId | null;
  readonly defaultModelSelection: ModelSelection | null;
  readonly pathPrefixes: readonly string[];
  readonly includedProjectKeys: readonly string[];
  readonly excludedProjectKeys: readonly string[];
}

export interface ProfileProjectLike {
  readonly id: ProjectId;
  readonly environmentId: EnvironmentId;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly isScratch?: true | undefined;
  readonly archivedAt?: string | null | undefined;
}

export interface ProfileProjectDrift<TProject extends ProfileProjectLike = ProfileProjectLike> {
  readonly project: TProject;
  readonly matchedByPrefix: boolean;
  readonly currentOverride: ModelSelection | null | undefined;
  readonly inSync: boolean;
}

export interface ProfileDriftSummary<TProject extends ProfileProjectLike = ProfileProjectLike> {
  readonly entries: readonly ProfileProjectDrift<TProject>[];
  readonly totalCount: number;
  readonly inSyncCount: number;
  readonly driftCount: number;
}

export interface ProfileEnvironmentPatch {
  readonly environmentId: EnvironmentId;
  readonly projectIds: readonly ProjectId[];
  readonly patch: ServerSettingsPatch;
}

const STORAGE_KEY = "t3code:custom-project-profiles:v1";

export function projectScopedKey(project: {
  readonly environmentId: EnvironmentId;
  readonly id: ProjectId;
}): string {
  return `${project.environmentId}:${project.id}`;
}

export function normalizePathPrefixes(prefixes: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of prefixes) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function matchesProfilePathPrefix(
  workspaceRoot: string,
  pathPrefixes: readonly string[],
): boolean {
  for (const raw of pathPrefixes) {
    const prefix = raw.trim();
    if (!prefix) continue;
    if (isSameOrInsideProjectPath(prefix, workspaceRoot)) {
      return true;
    }
  }
  return false;
}

export function isEligibleProfileProject(project: ProfileProjectLike): boolean {
  return !project.isScratch && project.archivedAt == null;
}

export function resolveProfileProjects<TProject extends ProfileProjectLike>(
  profile: ProjectProfile,
  projects: readonly TProject[],
): readonly TProject[] {
  const included = new Set(profile.includedProjectKeys);
  const excluded = new Set(profile.excludedProjectKeys);
  return projects.filter((project) => {
    if (!isEligibleProfileProject(project)) return false;
    if (profile.environmentId !== null && project.environmentId !== profile.environmentId) {
      return false;
    }
    const key = projectScopedKey(project);
    if (excluded.has(key)) return false;
    return (
      included.has(key) || matchesProfilePathPrefix(project.workspaceRoot, profile.pathPrefixes)
    );
  });
}

function normalizedModelOptions(
  selection: ModelSelection,
): ReadonlyArray<readonly [string, string]> {
  const options = selection.options ?? [];
  return [...options]
    .map((option) => [option.id, String(option.value)] as const)
    .toSorted(([aId, aVal], [bId, bVal]) =>
      aId === bId ? aVal.localeCompare(bVal) : aId.localeCompare(bId),
    );
}

export function modelSelectionsEqual(
  a: ModelSelection | null | undefined,
  b: ModelSelection | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.instanceId !== b.instanceId || a.model !== b.model) return false;
  const aOpts = normalizedModelOptions(a);
  const bOpts = normalizedModelOptions(b);
  if (aOpts.length !== bOpts.length) return false;
  return aOpts.every(([id, value], index) => {
    const other = bOpts[index];
    return other !== undefined && other[0] === id && other[1] === value;
  });
}

export function computeProfileDrift<TProject extends ProfileProjectLike>(
  profile: ProjectProfile,
  projects: readonly TProject[],
  settingsByEnvironment: ReadonlyMap<EnvironmentId, ServerSettings>,
): ProfileDriftSummary<TProject> {
  const targeted = resolveProfileProjects(profile, projects);
  const entries: ProfileProjectDrift<TProject>[] = targeted.map((project) => {
    const settings = settingsByEnvironment.get(project.environmentId);
    const currentOverride = settings?.projectSettingsOverrides[project.id]?.defaultModelSelection;
    const inSync =
      profile.defaultModelSelection === null
        ? true
        : modelSelectionsEqual(currentOverride, profile.defaultModelSelection);
    return {
      project,
      matchedByPrefix: matchesProfilePathPrefix(project.workspaceRoot, profile.pathPrefixes),
      currentOverride,
      inSync,
    };
  });
  const inSyncCount = entries.filter((entry) => entry.inSync).length;
  return {
    entries,
    totalCount: entries.length,
    inSyncCount,
    driftCount: entries.length - inSyncCount,
  };
}

export function buildProfileSyncPatches<TProject extends ProfileProjectLike>(
  profile: ProjectProfile,
  projects: readonly TProject[],
  settingsByEnvironment: ReadonlyMap<EnvironmentId, ServerSettings>,
): readonly ProfileEnvironmentPatch[] {
  if (profile.defaultModelSelection === null) return [];
  const drift = computeProfileDrift(profile, projects, settingsByEnvironment);
  const byEnvironment = new Map<
    EnvironmentId,
    {
      projectIds: ProjectId[];
      overrides: Record<ProjectId, ProjectSettingsOverrides>;
    }
  >();

  for (const entry of drift.entries) {
    if (entry.inSync) continue;
    const { project } = entry;
    const settings = settingsByEnvironment.get(project.environmentId);
    if (!settings) continue;
    const currentOverrides = settings.projectSettingsOverrides[project.id] ?? {};
    const nextOverrides: ProjectSettingsOverrides = {
      ...currentOverrides,
      defaultModelSelection: profile.defaultModelSelection,
    };
    const bucket = byEnvironment.get(project.environmentId) ?? {
      projectIds: [],
      overrides: {} as Record<ProjectId, ProjectSettingsOverrides>,
    };
    bucket.projectIds.push(project.id);
    bucket.overrides[project.id] = nextOverrides;
    byEnvironment.set(project.environmentId, bucket);
  }

  return [...byEnvironment.entries()].map(([environmentId, bucket]) => ({
    environmentId,
    projectIds: bucket.projectIds,
    patch: {
      projectSettingsOverrides: bucket.overrides,
    },
  }));
}

interface ProjectProfilesStoreState {
  readonly profiles: readonly ProjectProfile[];
  readonly createProfile: (name?: string, environmentId?: EnvironmentId | null) => string;
  readonly updateProfile: (id: string, patch: Partial<Omit<ProjectProfile, "id">>) => void;
  readonly deleteProfile: (id: string) => void;
  readonly toggleProjectMembership: (
    profileId: string,
    project: Pick<ProfileProjectLike, "environmentId" | "id" | "workspaceRoot">,
  ) => void;
}

function generateProfileId(): string {
  return `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function createProjectProfilesStorage() {
  return resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined);
}

export const useProjectProfilesStore = create<ProjectProfilesStoreState>()(
  persist(
    (set) => ({
      profiles: [],
      createProfile: (name, environmentId = null) => {
        const id = generateProfileId();
        set((state) => ({
          profiles: [
            ...state.profiles,
            {
              id,
              name: name?.trim() || `Profile ${state.profiles.length + 1}`,
              environmentId,
              defaultModelSelection: null,
              pathPrefixes: [],
              includedProjectKeys: [],
              excludedProjectKeys: [],
            },
          ],
        }));
        return id;
      },
      updateProfile: (id, patch) =>
        set((state) => ({
          profiles: state.profiles.map((profile) =>
            profile.id === id
              ? {
                  ...profile,
                  ...patch,
                  ...(patch.pathPrefixes !== undefined
                    ? { pathPrefixes: normalizePathPrefixes(patch.pathPrefixes) }
                    : {}),
                }
              : profile,
          ),
        })),
      deleteProfile: (id) =>
        set((state) => ({
          profiles: state.profiles.filter((profile) => profile.id !== id),
        })),
      toggleProjectMembership: (profileId, project) =>
        set((state) => ({
          profiles: state.profiles.map((profile) => {
            if (profile.id !== profileId) return profile;
            const key = projectScopedKey(project);
            const matchedByPrefix = matchesProfilePathPrefix(
              project.workspaceRoot,
              profile.pathPrefixes,
            );
            const isIncluded = profile.includedProjectKeys.includes(key);
            const isExcluded = profile.excludedProjectKeys.includes(key);
            const currentlyMember = (matchedByPrefix || isIncluded) && !isExcluded;

            if (currentlyMember) {
              return {
                ...profile,
                includedProjectKeys: profile.includedProjectKeys.filter((item) => item !== key),
                excludedProjectKeys: matchedByPrefix
                  ? [...profile.excludedProjectKeys, key]
                  : profile.excludedProjectKeys.filter((item) => item !== key),
              };
            }
            return {
              ...profile,
              includedProjectKeys: matchedByPrefix
                ? profile.includedProjectKeys.filter((item) => item !== key)
                : [...profile.includedProjectKeys, key],
              excludedProjectKeys: profile.excludedProjectKeys.filter((item) => item !== key),
            };
          }),
        })),
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(createProjectProfilesStorage),
    },
  ),
);
