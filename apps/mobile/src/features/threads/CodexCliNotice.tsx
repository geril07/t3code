import { useAtomValue } from "@effect/atom-react";
import { useNavigation } from "@react-navigation/native";
import {
  CODEX_CLI_NOTICE,
  hideCodexCliNotice,
  showsCodexCliNotice,
} from "@t3tools/client-runtime/codex-cli-switch";
import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerConfig } from "@t3tools/contracts/server";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useMessages } from "gt-react-native";
import { useState } from "react";
import { View } from "react-native";

import { Notice } from "../../components/ui/Notice";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";

/** Points a thread on a ChatGPT connection to its provider's page, where it can be switched. */
export function CodexCliNotice(props: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly config: ServerConfig | null;
}) {
  const m = useMessages();
  const navigation = useNavigation();
  const { environmentId, instanceId, config } = props;
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const preferences = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const [now] = useState(() => Date.now());
  // Until preferences load it is unknown what was dismissed, so nothing shows rather than flashing.
  if (
    !canManage ||
    !AsyncResult.isSuccess(preferences) ||
    !showsCodexCliNotice({
      environmentId,
      provider: config?.providers.find((provider) => provider.instanceId === instanceId),
      config,
      dismissals: preferences.value.codexCliNoticeDismissals ?? {},
      now,
    })
  ) {
    return null;
  }
  return (
    <View className="px-4 pb-3">
      <Notice
        tone="warning"
        icon="exclamationmark.triangle"
        title={m(CODEX_CLI_NOTICE.title)}
        message={m(CODEX_CLI_NOTICE.body)}
        action={{
          label: m(CODEX_CLI_NOTICE.action),
          onPress: () => navigation.navigate("SettingsProvider", { environmentId, instanceId }),
        }}
        dismissLabel={m(CODEX_CLI_NOTICE.dismiss)}
        onDismiss={() =>
          void savePreferences({
            transform: (current) => ({
              codexCliNoticeDismissals: hideCodexCliNotice(
                current.codexCliNoticeDismissals ?? {},
                environmentId,
                instanceId,
                Date.now(),
              ),
            }),
          })
        }
      />
    </View>
  );
}
