/* oxlint-disable t3code/no-untranslated-copy -- custom fork settings stay English-only to avoid churning all 11 upstream i18n catalogs */
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ChevronRightIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";
import { SettingsGroup } from "../components/settings/SettingsGroup";
import { SettingsSection } from "../components/settings/settingsLayout";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../components/ui/collapsible";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "../components/ui/combobox";
import { Input } from "../components/ui/input";
import { Switch } from "../components/ui/switch";
import { toastManager } from "../components/ui/toast";
import { useProjects } from "../state/entities";
import { useEnvironments } from "../state/environments";
import { projectEnvironment } from "../state/projects";
import { readEnvironmentScope } from "../state/session";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import {
  buildProjectRepoLinks,
  planMakeAllMutual,
  planRepoLinkChange,
  type PlannedRepoLinkUpdate,
} from "./repositoryLinks";

function RepoLinkCombobox(props: {
  readonly projectTitle: string;
  readonly candidates: readonly EnvironmentProject[];
  readonly mutualMode: boolean;
  readonly disabled: boolean;
  readonly onSelect: (candidate: EnvironmentProject) => void;
}) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const filteredCandidates = normalizedQuery
    ? props.candidates.filter(
        (candidate) =>
          candidate.title.toLowerCase().includes(normalizedQuery) ||
          candidate.workspaceRoot.toLowerCase().includes(normalizedQuery),
      )
    : props.candidates;

  return (
    <Combobox
      items={props.candidates}
      filteredItems={filteredCandidates}
      autoHighlight
      itemToStringLabel={(candidate) => candidate.title}
      isItemEqualToValue={(a, b) => a.id === b.id}
      value={null}
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
      onValueChange={(candidate) => {
        if (candidate) {
          props.onSelect(candidate);
          setQuery("");
        }
      }}
    >
      <ComboboxTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={props.disabled}
            aria-label={`Link repository to ${props.projectTitle}`}
          />
        }
      >
        <PlusIcon className="size-3.5" />
        <span>{props.mutualMode ? "Link ↔" : "Link →"}</span>
      </ComboboxTrigger>
      <ComboboxPopup align="end" className="w-72">
        <ComboboxSearchInput
          aria-label={`Search repositories to link to ${props.projectTitle}`}
          placeholder="Search projects by name or path…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ComboboxEmpty>No matching projects.</ComboboxEmpty>
        <ComboboxList>
          {(candidate: EnvironmentProject) => (
            <ComboboxItem key={candidate.id} value={candidate}>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-foreground">{candidate.title}</div>
                <div className="truncate font-mono text-2xs text-muted-foreground">
                  {candidate.workspaceRoot}
                </div>
              </div>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

export function RepositoryLinksSection({ disabled }: { readonly disabled: boolean }) {
  const projects = useProjects();
  const { environments } = useEnvironments();
  const updateProject = useOrchestrationCommand(projectEnvironment.update, {
    reportFailure: false,
  });

  const [mutualMode, setMutualMode] = useState(true);
  const [filter, setFilter] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const connectedEnvIds = new Set(
    environments
      .filter((environment) => environment.connection.phase === "connected")
      .map((environment) => environment.environmentId),
  );

  const { entries, oneWayLinks } = buildProjectRepoLinks(projects);
  const sortedEntries = [...entries].toSorted((a, b) =>
    a.project.title.localeCompare(b.project.title),
  );

  const normalizedFilter = filter.trim().toLowerCase();
  const visibleEntries = normalizedFilter
    ? sortedEntries.filter(
        ({ project, links }) =>
          project.title.toLowerCase().includes(normalizedFilter) ||
          project.workspaceRoot.toLowerCase().includes(normalizedFilter) ||
          links.some((link) => link.target.title.toLowerCase().includes(normalizedFilter)),
      )
    : sortedEntries;

  const visibleProjectIds = new Set(
    visibleEntries.map(({ project }) => `${project.environmentId}:${project.id}`),
  );
  const visibleOneWayLinks = oneWayLinks.filter(({ source }) =>
    visibleProjectIds.has(`${source.environmentId}:${source.id}`),
  );

  const applyUpdates = async (
    key: string,
    updates: readonly PlannedRepoLinkUpdate[],
    successTitle: string,
  ) => {
    if (disabled || updates.length === 0) return;

    for (const update of updates) {
      if (!connectedEnvIds.has(update.environmentId)) {
        toastManager.add({
          type: "error",
          title: "Repository link failed",
          description: "Target environment is not connected.",
        });
        return;
      }
      if (!readEnvironmentScope(update.environmentId, AuthOrchestrationOperateScope)) {
        toastManager.add({
          type: "error",
          title: "Repository link failed",
          description: "This connection lacks permission to edit projects.",
        });
        return;
      }
    }

    setBusyKey(key);
    let failed = 0;
    for (const update of updates) {
      const result = await updateProject({
        environmentId: update.environmentId,
        input: {
          projectId: update.projectId,
          ...(update.trackFolders ? { trackFolders: update.trackFolders } : {}),
          ...(update.untrackFolders ? { untrackFolders: update.untrackFolders } : {}),
        },
      });
      if (result._tag === "Failure") {
        failed += 1;
      }
    }
    setBusyKey(null);

    if (failed > 0) {
      toastManager.add({
        type: "error",
        title: "Could not update all repository links",
        description: `${failed} of ${updates.length} project updates failed.`,
      });
    } else {
      toastManager.add({
        type: "success",
        title: successTitle,
      });
    }
  };

  const handleLink = (source: EnvironmentProject, target: EnvironmentProject) => {
    const updates = planRepoLinkChange({
      source,
      target,
      action: "link",
      mutual: mutualMode,
    });
    const label = mutualMode
      ? `Linked ${source.title} ↔ ${target.title}`
      : `Linked ${source.title} → ${target.title}`;
    void applyUpdates(`link:${source.id}:${target.id}`, updates, label);
  };

  const handleUnlink = (source: EnvironmentProject, target: EnvironmentProject) => {
    const updates = planRepoLinkChange({
      source,
      target,
      action: "unlink",
      mutual: mutualMode,
    });
    const label = mutualMode
      ? `Unlinked ${source.title} ↔ ${target.title}`
      : `Removed ${target.title} from ${source.title}`;
    void applyUpdates(`unlink:${source.id}:${target.id}`, updates, label);
  };

  const handleMakeSingleMutual = (source: EnvironmentProject, target: EnvironmentProject) => {
    const updates = planRepoLinkChange({
      source: target,
      target: source,
      action: "link",
      mutual: false,
    });
    void applyUpdates(
      `mutual:${source.id}:${target.id}`,
      updates,
      `Made ${source.title} ↔ ${target.title} mutual`,
    );
  };

  const handleMakeAllMutual = () => {
    const updates = planMakeAllMutual(visibleOneWayLinks);
    void applyUpdates(
      "make-all-mutual",
      updates,
      `Made ${visibleOneWayLinks.length} ${visibleOneWayLinks.length === 1 ? "link" : "links"} mutual`,
    );
  };

  const isBusy = busyKey !== null;
  const [open, setOpen] = useState(false);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <SettingsSection
        id="custom-repository-links"
        variant="plain"
        title={
          <CollapsibleTrigger className="flex items-center gap-1.5 text-left">
            <ChevronRightIcon
              aria-hidden
              className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
            />
            <span>Repository links</span>
            <Badge size="sm" variant="outline" className="ms-1">
              {entries.length}
            </Badge>
          </CollapsibleTrigger>
        }
        description="Manage pairwise tracked-folder links between projects."
        headerAction={
          visibleOneWayLinks.length > 0 ? (
            <Button
              size="xs"
              variant="outline"
              disabled={disabled || isBusy}
              onClick={handleMakeAllMutual}
            >
              <ArrowLeftRightIcon className="size-3.5" />
              Make all mutual ({visibleOneWayLinks.length})
            </Button>
          ) : null
        }
      >
        <CollapsiblePanel>
          <SettingsGroup variant="grouped">
            <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 sm:px-4">
              <Input
                size="sm"
                value={filter}
                disabled={disabled}
                placeholder="Filter projects by name or path…"
                aria-label="Filter repository links"
                onChange={(event) => setFilter(event.target.value)}
                className="max-w-72"
              />
              <div className="flex flex-col items-end gap-0.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                  <span>Two-way linking (A ↔ B)</span>
                  <Switch
                    checked={mutualMode}
                    disabled={disabled}
                    aria-label="Two-way linking mode"
                    onCheckedChange={(checked) => setMutualMode(Boolean(checked))}
                  />
                </label>
                <span className="text-2xs text-muted-foreground">
                  {mutualMode
                    ? "Adding or removing a link updates both projects."
                    : "Adding or removing a link updates only this project."}
                </span>
              </div>
            </div>

            {visibleEntries.length === 0 ? (
              <p className="px-3 py-3 text-xs text-muted-foreground sm:px-4">
                {entries.length === 0
                  ? "Add projects in the sidebar to link repositories between them."
                  : "No projects match the current filter."}
              </p>
            ) : (
              visibleEntries.map(({ project, links, externalFolders }) => {
                const linkedTargetIds = new Set(links.map((link) => link.target.id));
                const candidates = sortedEntries
                  .map((entry) => entry.project)
                  .filter(
                    (candidate) =>
                      candidate.environmentId === project.environmentId &&
                      candidate.id !== project.id &&
                      !linkedTargetIds.has(candidate.id),
                  );

                return (
                  <div
                    key={`${project.environmentId}:${project.id}`}
                    className="flex flex-col gap-2 px-3 py-2.5 sm:px-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-foreground">
                            {project.title}
                          </span>
                          {externalFolders.length > 0 ? (
                            <Badge size="sm" variant="outline">
                              +{externalFolders.length} external
                            </Badge>
                          ) : null}
                        </div>
                        <div className="truncate font-mono text-2xs text-muted-foreground">
                          {project.workspaceRoot}
                        </div>
                      </div>

                      {candidates.length > 0 ? (
                        <RepoLinkCombobox
                          projectTitle={project.title}
                          candidates={candidates}
                          mutualMode={mutualMode}
                          disabled={disabled || isBusy}
                          onSelect={(target) => handleLink(project, target)}
                        />
                      ) : null}
                    </div>

                    {links.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {links.map((link) => (
                          <span
                            key={link.target.id}
                            className={
                              link.mutual
                                ? "inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-xs text-foreground"
                                : "inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2 py-0.5 text-xs text-foreground"
                            }
                          >
                            {link.mutual ? (
                              <ArrowLeftRightIcon className="size-3 text-muted-foreground" />
                            ) : (
                              <ArrowRightIcon className="size-3 text-warning" />
                            )}
                            <span>{link.target.title}</span>
                            {link.discovered ? (
                              <span className="text-3xs text-muted-foreground">(nested)</span>
                            ) : (
                              <>
                                {!link.mutual ? (
                                  <button
                                    type="button"
                                    disabled={disabled || isBusy}
                                    aria-label={`Make ${project.title} and ${link.target.title} mutual`}
                                    onClick={() => handleMakeSingleMutual(project, link.target)}
                                    className="rounded px-1 text-3xs font-medium text-warning-foreground hover:bg-warning/20 disabled:opacity-50"
                                  >
                                    Make ↔
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={disabled || isBusy}
                                  aria-label={`Unlink ${link.target.title} from ${project.title}`}
                                  onClick={() => handleUnlink(project, link.target)}
                                  className="text-muted-foreground hover:text-foreground disabled:opacity-50"
                                >
                                  <XIcon className="size-3" />
                                </button>
                              </>
                            )}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="text-2xs text-muted-foreground">No linked projects</div>
                    )}
                  </div>
                );
              })
            )}
          </SettingsGroup>
        </CollapsiblePanel>
      </SettingsSection>
    </Collapsible>
  );
}
