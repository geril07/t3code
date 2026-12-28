import { createFileRoute } from "@tanstack/react-router";
import { CustomSettingsPanel } from "../custom/CustomSettingsPanel";

export const Route = createFileRoute("/_chat/settings/custom")({ component: CustomSettingsPanel });
