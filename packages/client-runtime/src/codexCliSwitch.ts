import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isManagedSettingPath, type ManagedPolicySummary } from "@t3tools/contracts/managedPolicy";
import type {
  ProviderInstanceConfig,
  ProviderInstanceId,
} from "@t3tools/contracts/providerInstance";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { usesChatGptSharing } from "@t3tools/shared/usageLimits";
import * as Schema from "effect/Schema";
import { type M, mSource, msg } from "gt-i18n";

import {
  managedInstanceLocks,
  readCodexSetupMode,
  readProviderConfigText,
} from "./providerInstanceSettings.ts";

/**
 * Moving a Codex instance from its ChatGPT connection, where T3 Code runs its own Codex, to the
 * Codex CLI and that CLI's sign-in, and back.
 */

const configOf = (instance: ProviderInstanceConfig): Readonly<Record<string, unknown>> =>
  instance.config !== null && typeof instance.config === "object"
    ? (instance.config as Record<string, unknown>)
    : {};

const isChatGptConnection = (instance: ProviderInstanceConfig): boolean =>
  instance.driver === "codex" && readCodexSetupMode(instance.config) === "managed";

/**
 * The instance on the Codex CLI, in the folders it already uses. Null on an older server, which
 * doesn't report them: another account would then take over the sign-in of the default Codex and of
 * the user's terminal.
 */
function withCodexCli(
  instance: ProviderInstanceConfig,
  provider: ServerProvider,
): ProviderInstanceConfig | null {
  const config = configOf(instance);
  const paths = provider.runtimePaths;
  if (paths === undefined) return null;
  // The CLI follows CODEX_HOME where the ChatGPT connection does not, so both folders are written.
  const homePath = readProviderConfigText(config, "homePath") ?? paths.homePath;
  const shadowHomePath = readProviderConfigText(config, "shadowHomePath") ?? paths.shadowHomePath;
  return {
    ...instance,
    config: {
      ...config,
      setupMode: "existing",
      switchedFromChatGpt: true,
      homePath,
      ...(shadowHomePath === null ? {} : { shadowHomePath }),
    },
  };
}

function withChatGptConnection(instance: ProviderInstanceConfig): ProviderInstanceConfig {
  const { switchedFromChatGpt: _, ...config } = configOf(instance);
  return { ...instance, config: { ...config, setupMode: "managed" } };
}

interface SwitchInput {
  readonly instanceId: ProviderInstanceId;
  readonly instance: ProviderInstanceConfig;
  readonly provider: ServerProvider | undefined;
  readonly policy: ManagedPolicySummary | undefined;
}

const SWITCHED_FIELDS = ["setupMode", "homePath", "shadowHomePath"] as const;

function policyRefuses(
  { instanceId, instance, policy }: SwitchInput,
  next: ProviderInstanceConfig,
) {
  if (policy === undefined) return false;
  if (isManagedSettingPath(policy, `providerInstances.${instanceId}`)) return true;
  const locked = managedInstanceLocks(policy, instance.driver)?.configKeys;
  return SWITCHED_FIELDS.some(
    (field) => locked?.has(field) && configOf(instance)[field] !== configOf(next)[field],
  );
}

/**
 * What a ChatGPT connection can do about the Codex CLI. Null for every other instance, and where
 * its status or a managed policy leaves the user nothing to do.
 */
export function codexCliSwitch(
  input: SwitchInput,
):
  | { readonly kind: "ready"; readonly next: ProviderInstanceConfig }
  | { readonly kind: "updateServer" }
  | null {
  const { instance, provider } = input;
  if (!isChatGptConnection(instance) || provider === undefined || !isProviderAvailable(provider)) {
    return null;
  }
  const next = withCodexCli(instance, provider);
  if (next === null) return { kind: "updateServer" };
  return policyRefuses(input, next) ? null : { kind: "ready", next };
}

/** The way back for an instance that was switched. Null when it was not, or a policy holds it. */
export function chatGptSwitchBack(input: SwitchInput): ProviderInstanceConfig | null {
  const { instance } = input;
  if (configOf(instance).switchedFromChatGpt !== true || isChatGptConnection(instance)) return null;
  const next = withChatGptConnection(instance);
  return policyRefuses(input, next) ? null : next;
}

/** In a thread. Its action opens the provider's page, which has `CODEX_CLI_SWITCH`. */
export const CODEX_CLI_NOTICE = {
  title: msg("Switch to the Codex CLI"),
  body: msg(
    "Faster responses, image generation, audio input, and subagents. See your usage limits and use the same ChatGPT plan.",
  ),
  action: msg("Switch in settings"),
  dismiss: msg("Dismiss Codex CLI notice"),
} as const;

export const CODEX_CLI_SWITCH = {
  title: msg("Switch to the Codex CLI for a better experience"),
  body: msg(
    "Get Fast and Ultrafast speeds, image generation, audio input, and Codex subagents. See your 5-hour and weekly usage limits in T3 Code. Sign in with the same ChatGPT plan at no extra cost.",
  ),
  action: msg("Switch to Codex CLI"),
  updateServer: msg("Update T3 Code on this environment to switch to the Codex CLI."),
} as const;

export const CHATGPT_SWITCH_BACK = {
  title: msg("ChatGPT connection"),
  reason: msg("Switch back if Codex CLI sign-in fails or uses the wrong account."),
  action: msg("Switch back"),
} as const;

const THREADS_STOP = msg(
  "Threads running now stop. Thread history is kept, and Codex continues each thread from a summary.",
);

export const codexCliSwitchPrompt = (
  {
    name,
    environment,
    email,
  }: {
    readonly name: string;
    readonly environment: string;
    readonly email: string | undefined;
  },
  resolve: M = mSource,
) => ({
  question: resolve(msg`Switch ${{ provider: name }} to the CLI?`),
  consequence: [
    THREADS_STOP,
    email
      ? msg`Codex will use the Codex CLI sign-in on ${{ environment }}, which may not be ${{ email }} or may be an API key. Check the account after switching and sign in if needed.`
      : msg`Codex will use the Codex CLI sign-in on ${{ environment }}, which may be a different account or an API key. Check the account after switching and sign in if needed.`,
    msg("You can switch back from this page."),
  ]
    .map((sentence) => resolve(sentence))
    .join("\n\n"),
  confirm: resolve(msg({ context: "verb, changes how Codex signs in" })`Switch`),
});

export const chatGptSwitchBackPrompt = (name: string, resolve: M = mSource) => ({
  question: resolve(msg`Switch ${{ provider: name }} back to the ChatGPT connection?`),
  consequence: resolve(THREADS_STOP),
  confirm: resolve(CHATGPT_SWITCH_BACK.action),
});

/** Per connection, until when its notice in threads stays closed on this device, in epoch ms. */
export const CodexCliNoticeDismissals = Schema.Record(Schema.String, Schema.Number);
export type CodexCliNoticeDismissals = typeof CodexCliNoticeDismissals.Type;

const NOTICE_HIDE_MS = 14 * 24 * 60 * 60 * 1000;

const noticeKey = (environmentId: EnvironmentId, instanceId: ProviderInstanceId) =>
  `${environmentId}:${instanceId}`;

export const hideCodexCliNotice = (
  dismissals: CodexCliNoticeDismissals,
  environmentId: EnvironmentId,
  instanceId: ProviderInstanceId,
  now: number,
): CodexCliNoticeDismissals => ({
  ...dismissals,
  [noticeKey(environmentId, instanceId)]: now + NOTICE_HIDE_MS,
});

/** Whether a thread on `provider` should point out that its connection can be switched. */
export function showsCodexCliNotice({
  environmentId,
  provider,
  config,
  dismissals,
  now,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider | null | undefined;
  readonly config:
    | {
        readonly settings: Pick<ServerSettings, "providerInstances">;
        readonly managedPolicy?: ManagedPolicySummary | undefined;
      }
    | null
    | undefined;
  readonly dismissals: CodexCliNoticeDismissals;
  readonly now: number;
}): boolean {
  if (!provider || !config || !usesChatGptSharing(provider)) return false;
  const { instanceId } = provider;
  const instance = config.settings.providerInstances[instanceId];
  return (
    instance !== undefined &&
    now >= (dismissals[noticeKey(environmentId, instanceId)] ?? 0) &&
    codexCliSwitch({ instanceId, instance, provider, policy: config.managedPolicy })?.kind ===
      "ready"
  );
}
