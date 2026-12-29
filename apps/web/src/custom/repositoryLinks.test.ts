import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";
import {
  buildProjectRepoLinks,
  planMakeAllMutual,
  planRepoLinkChange,
  type RepoLinkProjectLike,
} from "./repositoryLinks";

const ENV_A = EnvironmentId.make("env-a");

const makeProject = (
  id: string,
  workspaceRoot: string,
  trackedFolders: RepoLinkProjectLike["trackedFolders"] = [],
): RepoLinkProjectLike => ({
  id: ProjectId.make(id),
  environmentId: ENV_A,
  title: id,
  workspaceRoot,
  trackedFolders,
});

describe("repositoryLinks", () => {
  it("classifies mutual, one-way, discovered, and external tracked folders", () => {
    const front = makeProject("front", "/code/front", [
      { path: "/code/back", name: "back" },
      { path: "/code/shared", name: "shared" },
      { path: "/code/front/subrepo", name: "subrepo", discovered: true },
      { path: "/tmp/external-docs", name: "external-docs" },
    ]);
    const back = makeProject("back", "/code/back", [{ path: "/code/front", name: "front" }]);
    const shared = makeProject("shared", "/code/shared", []);

    const { entries, oneWayLinks } = buildProjectRepoLinks([front, back, shared]);

    const frontEntry = entries.find((entry) => entry.project.id === front.id)!;
    expect(frontEntry.links.map((link) => ({ id: link.target.id, mutual: link.mutual }))).toEqual([
      { id: back.id, mutual: true },
      { id: shared.id, mutual: false },
    ]);
    expect(frontEntry.externalFolders.map((folder) => folder.path)).toEqual([
      "/code/front/subrepo",
      "/tmp/external-docs",
    ]);

    expect(oneWayLinks).toEqual([{ source: front, target: shared }]);
  });

  it("plans mutual and one-way link/unlink updates without touching discovered folders", () => {
    const front = makeProject("front", "/code/front");
    const back = makeProject("back", "/code/back");

    expect(
      planRepoLinkChange({ source: front, target: back, action: "link", mutual: true }),
    ).toEqual([
      {
        environmentId: ENV_A,
        projectId: front.id,
        trackFolders: [{ path: "/code/back", name: "back" }],
      },
      {
        environmentId: ENV_A,
        projectId: back.id,
        trackFolders: [{ path: "/code/front", name: "front" }],
      },
    ]);

    expect(
      planRepoLinkChange({ source: front, target: back, action: "link", mutual: false }),
    ).toEqual([
      {
        environmentId: ENV_A,
        projectId: front.id,
        trackFolders: [{ path: "/code/back", name: "back" }],
      },
    ]);

    const linkedFront = makeProject("front", "/code/front", [{ path: "/code/back", name: "back" }]);
    const linkedBack = makeProject("back", "/code/back", [
      { path: "/code/front", name: "front", discovered: true },
    ]);

    expect(
      planRepoLinkChange({
        source: linkedFront,
        target: linkedBack,
        action: "unlink",
        mutual: true,
      }),
    ).toEqual([
      {
        environmentId: ENV_A,
        projectId: linkedFront.id,
        untrackFolders: ["/code/back"],
      },
    ]);
  });

  it("batches reverse links when making all one-way links mutual", () => {
    const front = makeProject("front", "/code/front", [{ path: "/code/shared", name: "shared" }]);
    const back = makeProject("back", "/code/back", [{ path: "/code/shared", name: "shared" }]);
    const shared = makeProject("shared", "/code/shared");

    const { oneWayLinks } = buildProjectRepoLinks([front, back, shared]);
    const updates = planMakeAllMutual(oneWayLinks);

    expect(updates).toEqual([
      {
        environmentId: ENV_A,
        projectId: shared.id,
        trackFolders: [
          { path: "/code/front", name: "front" },
          { path: "/code/back", name: "back" },
        ],
      },
    ]);
  });
});
