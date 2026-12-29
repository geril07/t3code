import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ProjectTrackedFolder } from "@t3tools/contracts/project";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";

export interface RepoLinkProjectLike {
  readonly id: ProjectId;
  readonly environmentId: EnvironmentId;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly trackedFolders?: ReadonlyArray<ProjectTrackedFolder> | undefined;
  readonly isScratch?: true | undefined;
  readonly archivedAt?: string | null | undefined;
}

export interface ProjectRepoLink<TProject extends RepoLinkProjectLike = RepoLinkProjectLike> {
  readonly target: TProject;
  readonly storedPath: string;
  readonly discovered: boolean;
  readonly mutual: boolean;
}

export interface ProjectRepoLinksEntry<TProject extends RepoLinkProjectLike = RepoLinkProjectLike> {
  readonly project: TProject;
  readonly links: readonly ProjectRepoLink<TProject>[];
  readonly externalFolders: readonly ProjectTrackedFolder[];
}

export interface OneWayRepoLink<TProject extends RepoLinkProjectLike = RepoLinkProjectLike> {
  readonly source: TProject;
  readonly target: TProject;
}

export interface PlannedRepoLinkUpdate {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly trackFolders?: ReadonlyArray<{ readonly path: string; readonly name: string }>;
  readonly untrackFolders?: ReadonlyArray<string>;
}

export function folderPathMatchesRoot(folderPath: string, workspaceRoot: string): boolean {
  return (
    normalizeProjectPathForComparison(folderPath) ===
    normalizeProjectPathForComparison(workspaceRoot)
  );
}

function findTrackedFolderEntry(
  project: RepoLinkProjectLike,
  targetWorkspaceRoot: string,
): ProjectTrackedFolder | undefined {
  return (project.trackedFolders ?? []).find((folder) =>
    folderPathMatchesRoot(folder.path, targetWorkspaceRoot),
  );
}

export function buildProjectRepoLinks<TProject extends RepoLinkProjectLike>(
  projects: readonly TProject[],
): {
  readonly entries: readonly ProjectRepoLinksEntry<TProject>[];
  readonly oneWayLinks: readonly OneWayRepoLink<TProject>[];
} {
  const eligible = projects.filter((project) => !project.isScratch && project.archivedAt == null);
  const byEnvironmentAndRoot = new Map<string, TProject>();
  for (const project of eligible) {
    const key = `${project.environmentId}:${normalizeProjectPathForComparison(project.workspaceRoot)}`;
    if (!byEnvironmentAndRoot.has(key)) {
      byEnvironmentAndRoot.set(key, project);
    }
  }

  const oneWayLinks: OneWayRepoLink<TProject>[] = [];

  const entries: ProjectRepoLinksEntry<TProject>[] = eligible.map((project) => {
    const links: ProjectRepoLink<TProject>[] = [];
    const externalFolders: ProjectTrackedFolder[] = [];
    const seenTargets = new Set<string>();

    for (const folder of project.trackedFolders ?? []) {
      const normalized = normalizeProjectPathForComparison(folder.path);
      const target = byEnvironmentAndRoot.get(`${project.environmentId}:${normalized}`);
      if (!target || target.id === project.id) {
        externalFolders.push(folder);
        continue;
      }
      if (seenTargets.has(target.id)) continue;
      seenTargets.add(target.id);

      const reverse = findTrackedFolderEntry(target, project.workspaceRoot);
      const mutual = reverse !== undefined;
      const discovered = folder.discovered === true;

      links.push({
        target,
        storedPath: folder.path,
        discovered,
        mutual,
      });

      if (!mutual && !discovered) {
        oneWayLinks.push({ source: project, target });
      }
    }

    return { project, links, externalFolders };
  });

  return { entries, oneWayLinks };
}

export function planRepoLinkChange<TProject extends RepoLinkProjectLike>(input: {
  readonly source: TProject;
  readonly target: TProject;
  readonly action: "link" | "unlink";
  readonly mutual: boolean;
}): readonly PlannedRepoLinkUpdate[] {
  const { source, target, action, mutual } = input;
  if (source.environmentId !== target.environmentId || source.id === target.id) {
    return [];
  }
  if (folderPathMatchesRoot(source.workspaceRoot, target.workspaceRoot)) {
    return [];
  }

  const updates: PlannedRepoLinkUpdate[] = [];

  if (action === "link") {
    if (!findTrackedFolderEntry(source, target.workspaceRoot)) {
      updates.push({
        environmentId: source.environmentId,
        projectId: source.id,
        trackFolders: [{ path: target.workspaceRoot, name: target.title }],
      });
    }
    if (mutual && !findTrackedFolderEntry(target, source.workspaceRoot)) {
      updates.push({
        environmentId: target.environmentId,
        projectId: target.id,
        trackFolders: [{ path: source.workspaceRoot, name: source.title }],
      });
    }
    return updates;
  }

  const forward = findTrackedFolderEntry(source, target.workspaceRoot);
  if (forward && forward.discovered !== true) {
    updates.push({
      environmentId: source.environmentId,
      projectId: source.id,
      untrackFolders: [forward.path],
    });
  }
  if (mutual) {
    const reverse = findTrackedFolderEntry(target, source.workspaceRoot);
    if (reverse && reverse.discovered !== true) {
      updates.push({
        environmentId: target.environmentId,
        projectId: target.id,
        untrackFolders: [reverse.path],
      });
    }
  }

  return updates;
}

export function planMakeAllMutual<TProject extends RepoLinkProjectLike>(
  oneWayLinks: readonly OneWayRepoLink<TProject>[],
): readonly PlannedRepoLinkUpdate[] {
  const byTargetProject = new Map<
    string,
    {
      readonly environmentId: EnvironmentId;
      readonly projectId: ProjectId;
      readonly folders: Map<string, { readonly path: string; readonly name: string }>;
    }
  >();

  for (const { source, target } of oneWayLinks) {
    if (source.environmentId !== target.environmentId || source.id === target.id) continue;
    if (findTrackedFolderEntry(target, source.workspaceRoot)) continue;

    const key = `${target.environmentId}:${target.id}`;
    const bucket = byTargetProject.get(key) ?? {
      environmentId: target.environmentId,
      projectId: target.id,
      folders: new Map<string, { readonly path: string; readonly name: string }>(),
    };
    const normalizedPath = normalizeProjectPathForComparison(source.workspaceRoot);
    if (!bucket.folders.has(normalizedPath)) {
      bucket.folders.set(normalizedPath, { path: source.workspaceRoot, name: source.title });
    }
    byTargetProject.set(key, bucket);
  }

  return [...byTargetProject.values()].map((bucket) => ({
    environmentId: bucket.environmentId,
    projectId: bucket.projectId,
    trackFolders: [...bucket.folders.values()],
  }));
}
