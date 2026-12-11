import { createFileRoute } from "@tanstack/react-router";

import { SubagentsSettings } from "../components/settings/SubagentsSettings";

export const Route = createFileRoute("/_chat/settings/subagents")({
  component: SubagentsSettings,
});
