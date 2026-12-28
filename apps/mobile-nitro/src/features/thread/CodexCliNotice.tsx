import { useAtomValue } from "@effect/atom-react";
import {
  CODEX_CLI_NOTICE,
  hideCodexCliNotice,
  showsCodexCliNotice,
} from "@t3tools/client-runtime/codex-cli-switch";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { useState } from "react";
import { Text, View } from "nitro-ui-renderer";

import { useMessages } from "../../i18n/messages.ts";
import { openTabDetail } from "../../navigation/rootNavigation.ts";
import {
  preferencesAtom,
  preferencesLoadedAtom,
  readPreferences,
  savePreferences,
} from "../../state/preferences.ts";
import { serverEnvironment, useEnvironmentScope } from "../../state/server.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";
import { selectSettingsProject } from "../settings/EnvironmentPicker.tsx";

/**
 * apps/mobile's CodexCliNotice: points a thread on a ChatGPT connection to its provider's page,
 * where it can be switched.
 */
export function CodexCliNotice(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
}) {
  const m = useMessages();
  const { environmentId, instanceId } = props;
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const loaded = useAtomValue(preferencesLoadedAtom);
  const dismissals = useAtomValue(preferencesAtom, (prefs) => prefs.codexCliNoticeDismissals);
  const [now] = useState(() => Date.now());
  if (
    !canManage ||
    !loaded ||
    !showsCodexCliNotice({
      environmentId,
      provider: config?.providers.find((provider) => provider.instanceId === instanceId),
      config,
      dismissals,
      now,
    })
  ) {
    return null;
  }
  return (
    <CodexCliCard
      title={m(CODEX_CLI_NOTICE.title)}
      body={m(CODEX_CLI_NOTICE.body)}
      action={{
        label: m(CODEX_CLI_NOTICE.action),
        onPress: () => {
          // A project left selected in Settings would lock the page.
          selectSettingsProject(null);
          openTabDetail("SettingsTab", "Provider", { environmentId, instanceId });
        },
      }}
      onDismiss={() =>
        void savePreferences({
          codexCliNoticeDismissals: hideCodexCliNotice(
            readPreferences().codexCliNoticeDismissals,
            environmentId,
            instanceId,
            Date.now(),
          ),
        })
      }
    />
  );
}

/** Asks to move Codex to its CLI, in a thread and on the provider's page. */
export function CodexCliCard(props: {
  readonly title: string;
  readonly body: string;
  readonly action?: { readonly label: string; readonly onPress: () => void } | undefined;
  readonly onDismiss?: () => void;
}) {
  const theme = useTheme();
  const m = useMessages();
  return (
    <View
      layout={{ flexDirection: "row", gap: 8, padding: 12, borderWidth: 1 }}
      style={{
        background: theme.warningBackground,
        borderColor: theme.warningBorder,
        cornerRadius: 12,
      }}
    >
      <View layout={{ paddingTop: 2 }}>
        <Icon name="exclamationmark.triangle" size={16} color={theme.warningForeground} />
      </View>
      <View layout={{ flex: 1, gap: 4 }}>
        <Text fontSize={14} fontWeight="semibold" color={theme.warningForeground} numberOfLines={0}>
          {props.title}
        </Text>
        <Text fontSize={14} color={theme.warningForeground} numberOfLines={0}>
          {props.body}
        </Text>
        {props.action === undefined ? null : (
          <Pressable
            onPress={props.action.onPress}
            layout={{ minHeight: 44, justifyContent: "center", marginTop: -8, marginBottom: -12 }}
          >
            <Text fontSize={14} fontWeight="semibold" color={theme.warningForeground}>
              {props.action.label}
            </Text>
          </Pressable>
        )}
      </View>
      {props.onDismiss === undefined ? null : (
        <Pressable
          accessibilityTitle={m(CODEX_CLI_NOTICE.dismiss)}
          onPress={props.onDismiss}
          layout={{
            width: 44,
            height: 44,
            alignItems: "center",
            justifyContent: "center",
            marginTop: -12,
            marginRight: -12,
          }}
        >
          <Icon name="xmark" size={14} color={theme.warningForeground} />
        </Pressable>
      )}
    </View>
  );
}
