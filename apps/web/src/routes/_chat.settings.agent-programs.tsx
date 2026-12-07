import { createFileRoute } from "@tanstack/react-router";

import { AgentProgramsSettings } from "../components/settings/AgentProgramsSettings";

export const Route = createFileRoute("/_chat/settings/agent-programs")({
  component: AgentProgramsSettings,
});
