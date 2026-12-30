/* oxlint-disable t3code/no-untranslated-copy -- custom fork settings stay English-only to avoid churning all 11 upstream i18n catalogs */
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { DEFAULT_SERVER_SETTINGS, type ServerSettings } from "@t3tools/contracts/settings";
import { createModelSelection, pickModelSelection } from "@t3tools/shared/model";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useState } from "react";
import { ProviderModelPicker } from "../components/chat/ProviderModelPicker";
import { TraitsPicker } from "../components/chat/TraitsPicker";
import { SettingsGroup } from "../components/settings/SettingsGroup";
import {
  SETTINGS_PICKER_TRIGGER_CLASSNAME,
  SettingsRow,
  SettingsSection,
} from "../components/settings/settingsLayout";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../components/ui/collapsible";
import { Input } from "../components/ui/input";
import { toastManager } from "../components/ui/toast";
import { useMergedSettings } from "../hooks/useSettings";
import { getCustomModelOptionsByInstance } from "../modelSelection";
import { providerInstanceEntriesFor } from "../providerInstances";
import { useProjects } from "../state/entities";
import {
  useEnvironmentProvidersIgnoringCheckedAt,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "../state/environments";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { useAtomCommand } from "../state/use-atom-command";
import {
  buildProfileSyncPatches,
  computeProfileDrift,
  isEligibleProfileProject,
  matchesProfilePathPrefix,
  projectScopedKey,
  useProjectProfilesStore,
  type ProjectProfile,
} from "./projectProfiles";

function formatModelSummary(selection: ModelSelection | null | undefined): string {
  if (!selection) return "Inherited";
  const options = selection.options ?? [];
  if (options.length === 0) return selection.model;
  const optionText = options.map((option) => String(option.value)).join(", ");
  return `${selection.model} (${optionText})`;
}

export function ProjectProfilesSection({ disabled }: { readonly disabled: boolean }) {
  const profiles = useProjectProfilesStore((state) => state.profiles);
  const createProfile = useProjectProfilesStore((state) => state.createProfile);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const [open, setOpen] = useState(false);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <SettingsSection
        id="custom-project-profiles"
        variant="plain"
        title={
          <CollapsibleTrigger className="flex items-center gap-1.5 text-left">
            <ChevronRightIcon
              aria-hidden
              className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
            />
            <span>Project profiles</span>
            <Badge size="sm" variant="outline" className="ms-1">
              {profiles.length}
            </Badge>
          </CollapsibleTrigger>
        }
        description="Group projects manually or by path prefix and sync their default model and reasoning settings in one click."
        headerAction={
          <Button
            size="xs"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              setOpen(true);
              createProfile(undefined, primaryEnvironmentId);
            }}
          >
            <PlusIcon className="size-3.5" />
            New profile
          </Button>
        }
      >
        <CollapsiblePanel>
          <SettingsGroup variant="grouped">
            {profiles.length === 0 ? (
              <SettingsRow
                title="No project profiles yet"
                description="Create a profile (for example, Work or Personal) to sync a default model and reasoning effort across selected projects."
                control={
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={disabled}
                    onClick={() => createProfile("Work", primaryEnvironmentId)}
                  >
                    <PlusIcon className="size-3.5" />
                    Create Work profile
                  </Button>
                }
              />
            ) : (
              profiles.map((profile) => (
                <ProjectProfileCard key={profile.id} profile={profile} disabled={disabled} />
              ))
            )}
          </SettingsGroup>
        </CollapsiblePanel>
      </SettingsSection>
    </Collapsible>
  );
}

function ProjectProfileCard({
  profile,
  disabled,
}: {
  readonly profile: ProjectProfile;
  readonly disabled: boolean;
}) {
  const updateProfile = useProjectProfilesStore((state) => state.updateProfile);
  const deleteProfile = useProjectProfilesStore((state) => state.deleteProfile);
  const toggleProjectMembership = useProjectProfilesStore((state) => state.toggleProjectMembership);

  const projects = useProjects();
  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const persistServerSettings = useAtomCommand(serverEnvironment.updateSettings, {
    reportFailure: false,
  });

  const [prefixInput, setPrefixInput] = useState("");
  const [projectsExpanded, setProjectsExpanded] = useState(false);
  const [projectFilter, setProjectFilter] = useState("");
  const [isSyncing, setIsSyncing] = useState(false);

  const settingsByEnvironment = new Map<EnvironmentId, ServerSettings>();
  for (const environment of environments) {
    if (environment.connection.phase === "connected" && environment.serverConfig) {
      settingsByEnvironment.set(environment.environmentId, environment.serverConfig.settings);
    }
  }

  const representativeEnv =
    environments.find(
      (environment) =>
        environment.environmentId === (profile.environmentId ?? primaryEnvironmentId) &&
        environment.serverConfig != null,
    ) ?? environments.find((environment) => environment.serverConfig != null);

  const representativeServerSettings =
    representativeEnv?.serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS;
  const mergedSettings = useMergedSettings(representativeServerSettings);
  const providers =
    (representativeEnv ? providersByEnvironment.get(representativeEnv.environmentId) : undefined) ??
    EMPTY_SERVER_PROVIDERS;
  const entries = providerInstanceEntriesFor(providers, mergedSettings, null);
  const fallbackEntry = entries.find((entry) => entry.enabled && entry.isAvailable) ?? entries[0];
  const fallbackModel = fallbackEntry?.models[0]?.slug ?? "";

  const selection = profile.defaultModelSelection;
  const pickerInstanceId = selection?.instanceId ?? fallbackEntry?.instanceId ?? null;
  const pickerModel = selection?.model ?? fallbackModel;
  const activeEntry = entries.find((entry) => entry.instanceId === selection?.instanceId);
  const modelOptions = getCustomModelOptionsByInstance(
    mergedSettings,
    providers,
    pickerInstanceId ?? undefined,
    pickerModel || undefined,
  );

  const eligibleProjects = projects
    .filter(
      (project) =>
        isEligibleProfileProject(project) &&
        (profile.environmentId === null || project.environmentId === profile.environmentId),
    )
    .toSorted((a, b) => a.title.localeCompare(b.title));

  const drift = computeProfileDrift(profile, eligibleProjects, settingsByEnvironment);
  const memberKeySet = new Set(drift.entries.map((entry) => projectScopedKey(entry.project)));
  const driftByProjectKey = new Map(
    drift.entries.map((entry) => [projectScopedKey(entry.project), entry]),
  );

  const normalizedFilter = projectFilter.trim().toLowerCase();
  const visibleProjects = normalizedFilter
    ? eligibleProjects.filter(
        (project) =>
          project.title.toLowerCase().includes(normalizedFilter) ||
          project.workspaceRoot.toLowerCase().includes(normalizedFilter),
      )
    : eligibleProjects;

  const canSync =
    !disabled && !isSyncing && selection !== null && drift.totalCount > 0 && drift.driftCount > 0;

  const handleAddPrefix = () => {
    const trimmed = prefixInput.trim();
    if (!trimmed) return;
    updateProfile(profile.id, { pathPrefixes: [...profile.pathPrefixes, trimmed] });
    setPrefixInput("");
  };

  const handleSync = async () => {
    if (!canSync) return;
    const patches = buildProfileSyncPatches(profile, eligibleProjects, settingsByEnvironment);
    if (patches.length === 0) return;

    setIsSyncing(true);
    let updatedProjects = 0;
    const errors: string[] = [];

    for (const item of patches) {
      if (!readEnvironmentScope(item.environmentId, AuthSettingsWriteScope)) {
        errors.push(`Missing settings write permission on environment ${item.environmentId}.`);
        continue;
      }
      const result = await persistServerSettings({
        environmentId: item.environmentId,
        input: { patch: item.patch },
      });
      if (result._tag === "Success") {
        updatedProjects += item.projectIds.length;
      } else {
        errors.push(`Failed to update settings on environment ${item.environmentId}.`);
      }
    }

    setIsSyncing(false);

    if (errors.length > 0) {
      toastManager.add({
        type: "error",
        title: `Profile "${profile.name}" sync failed`,
        description: errors.join(" "),
      });
    } else if (updatedProjects > 0) {
      toastManager.add({
        type: "success",
        title: `Synced "${profile.name}"`,
        description: `Updated default model on ${updatedProjects} ${updatedProjects === 1 ? "project" : "projects"}.`,
      });
    }
  };

  return (
    <div className="flex flex-col gap-3 px-3 py-3 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Input
            size="sm"
            value={profile.name}
            disabled={disabled}
            aria-label="Profile name"
            onChange={(event) => updateProfile(profile.id, { name: event.target.value })}
            className="max-w-52"
          />
          {selection === null ? (
            <Badge size="sm" variant="outline">
              No model selected
            </Badge>
          ) : drift.totalCount === 0 ? (
            <Badge size="sm" variant="outline">
              No projects
            </Badge>
          ) : drift.driftCount === 0 ? (
            <Badge size="sm" variant="success">
              In sync ({drift.totalCount})
            </Badge>
          ) : (
            <Badge size="sm" variant="warning">
              {drift.driftCount} of {drift.totalCount} differ
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="xs"
            variant={canSync ? "default" : "outline"}
            disabled={!canSync}
            onClick={() => void handleSync()}
          >
            <RefreshCwIcon className={isSyncing ? "size-3.5 animate-spin" : "size-3.5"} />
            Sync
          </Button>
          <Button
            size="icon-xs"
            variant="ghost-destructive"
            disabled={disabled}
            aria-label={`Delete profile ${profile.name}`}
            onClick={() => deleteProfile(profile.id)}
          >
            <Trash2Icon className="size-3.5" />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">Default model &amp; reasoning</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {pickerInstanceId !== null && entries.length > 0 ? (
            <>
              <ProviderModelPicker
                environmentId={representativeEnv?.environmentId ?? null}
                activeInstanceId={pickerInstanceId}
                model={pickerModel}
                lockedProvider={null}
                instanceEntries={entries}
                modelOptionsByInstance={modelOptions}
                triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                {...(selection === null ? { triggerLabel: "Choose model…" } : {})}
                onInstanceModelChange={(instanceId, model) => {
                  if (disabled) return;
                  updateProfile(profile.id, {
                    defaultModelSelection: pickModelSelection(selection, instanceId, model),
                  });
                }}
              />
              {selection !== null && activeEntry ? (
                <TraitsPicker
                  provider={activeEntry.driverKind}
                  models={activeEntry.models}
                  model={selection.model}
                  modelOptions={selection.options ?? []}
                  closeOnClick={false}
                  allowPromptInjectedEffort={false}
                  triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                  onModelOptionsChange={(options) => {
                    if (disabled) return;
                    updateProfile(profile.id, {
                      defaultModelSelection: createModelSelection(
                        selection.instanceId,
                        selection.model,
                        options,
                      ),
                    });
                  }}
                />
              ) : null}
              {selection !== null ? (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={disabled}
                  onClick={() => updateProfile(profile.id, { defaultModelSelection: null })}
                >
                  Clear
                </Button>
              ) : null}
            </>
          ) : (
            <span className="text-xs text-muted-foreground">No providers available</span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Auto-match path prefixes</span>
          <div className="flex items-center gap-1.5">
            <Input
              size="sm"
              value={prefixInput}
              disabled={disabled}
              placeholder="/path/to/work"
              aria-label={`Add path prefix for ${profile.name}`}
              onChange={(event) => setPrefixInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleAddPrefix();
                }
              }}
              className="w-56"
            />
            <Button
              size="xs"
              variant="outline"
              disabled={disabled || prefixInput.trim().length === 0}
              onClick={handleAddPrefix}
            >
              Add
            </Button>
          </div>
        </div>
        {profile.pathPrefixes.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {profile.pathPrefixes.map((prefix) => (
              <span
                key={prefix}
                className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-xs text-foreground"
              >
                <span className="max-w-72 truncate">{prefix}</span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Remove prefix ${prefix}`}
                  onClick={() =>
                    updateProfile(profile.id, {
                      pathPrefixes: profile.pathPrefixes.filter((item) => item !== prefix),
                    })
                  }
                  className="text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  <XIcon className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setProjectsExpanded((open) => !open)}
          className="flex w-fit items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {projectsExpanded ? (
            <ChevronDownIcon className="size-3.5" />
          ) : (
            <ChevronRightIcon className="size-3.5" />
          )}
          Projects ({drift.totalCount} selected of {eligibleProjects.length})
        </button>

        {projectsExpanded ? (
          <div className="flex flex-col gap-2 rounded-md border border-border/60 bg-muted/20 p-2">
            {eligibleProjects.length > 5 ? (
              <Input
                size="sm"
                value={projectFilter}
                placeholder="Filter projects…"
                aria-label={`Filter projects for ${profile.name}`}
                onChange={(event) => setProjectFilter(event.target.value)}
              />
            ) : null}
            {visibleProjects.length === 0 ? (
              <p className="px-1 py-2 text-xs text-muted-foreground">No matching projects.</p>
            ) : (
              <div className="flex max-h-56 flex-col divide-y divide-border/40 overflow-y-auto">
                {visibleProjects.map((project) => {
                  const key = projectScopedKey(project);
                  const checked = memberKeySet.has(key);
                  const matchedByPrefix = matchesProfilePathPrefix(
                    project.workspaceRoot,
                    profile.pathPrefixes,
                  );
                  const projectDrift = driftByProjectKey.get(key);
                  return (
                    <label
                      key={key}
                      className="flex cursor-pointer items-center justify-between gap-2 px-1 py-1.5 text-xs hover:bg-muted/40"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <Checkbox
                          checked={checked}
                          disabled={disabled}
                          onCheckedChange={() => toggleProjectMembership(profile.id, project)}
                        />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-foreground">
                              {project.title}
                            </span>
                            {matchedByPrefix && checked ? (
                              <Badge size="sm" variant="outline">
                                path
                              </Badge>
                            ) : null}
                          </span>
                          <span className="block truncate font-mono text-2xs text-muted-foreground">
                            {project.workspaceRoot}
                          </span>
                        </span>
                      </span>
                      {checked && selection !== null && projectDrift ? (
                        projectDrift.inSync ? (
                          <Badge size="sm" variant="success">
                            Synced
                          </Badge>
                        ) : (
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="max-w-36 truncate font-mono text-2xs text-muted-foreground">
                              {formatModelSummary(projectDrift.currentOverride)}
                            </span>
                            <Badge size="sm" variant="warning">
                              Differs
                            </Badge>
                          </span>
                        )
                      ) : null}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
