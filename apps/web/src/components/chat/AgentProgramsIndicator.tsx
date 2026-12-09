import type { EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T } from "gt-react";
import { TerminalSquareIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { agentProgramProviders, agentProgramsAttention } from "../../lib/agentPrograms";
import { formatProviderDriverKindLabel } from "../../providerModels";
import { useEnvironmentProviders } from "../../state/environments";
import { AgentProgramDescription } from "../settings/AgentProgramsSettings";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/**
 * TCb: whether the thread's computer found each agent's program, which one it runs and whether
 * it passed its self-check; opens the agent programs settings.
 */
export function AgentProgramsIndicator({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const providersByEnvironment = useEnvironmentProviders();
  const providers = agentProgramProviders(providersByEnvironment.get(environmentId) ?? []);
  if (providers.length === 0) return null;
  const attention = agentProgramsAttention(providers);
  return (
    <SharedTooltipTrigger
      side="bottom"
      label={
        <span className="flex max-w-96 flex-col gap-2">
          {providers.map((provider) => (
            <span key={provider.instanceId} className="flex flex-col gap-0.5">
              <span className="font-medium">
                {provider.displayName?.trim() || formatProviderDriverKindLabel(provider.driver)}
              </span>
              <AgentProgramDescription provider={provider} />
            </span>
          ))}
        </span>
      }
      render={
        <Link
          to="/settings/agent-programs"
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-sm px-1 text-xs [-webkit-app-region:no-drag] transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            attention !== null ? "text-warning-foreground" : "text-muted-foreground",
          )}
        />
      }
    >
      <TerminalSquareIcon aria-hidden className="size-3.5" />
      {attention === "missing" ? (
        <T>Program missing</T>
      ) : attention === "selfCheckFailed" ? (
        <T>Program self-check failed</T>
      ) : attention === "fallback" ? (
        <T>Program fell back</T>
      ) : (
        <T>Programs</T>
      )}
    </SharedTooltipTrigger>
  );
}
