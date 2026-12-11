import type { EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T } from "gt-react";

import { agentProgramProviders, agentProgramsAttention } from "../../lib/agentPrograms";
import { formatProviderDriverKindLabel } from "../../providerModels";
import { useEnvironmentProviders } from "../../state/environments";
import { AgentProgramDescription } from "../settings/AgentProgramsSettings";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { headerPillClass } from "./headerPill";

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
  const programs = providers.flatMap(({ program }) => (program === undefined ? [] : [program]));
  const fromDesktop = programs.some(({ source }) => source === "desktop");
  const selfChecks = programs.flatMap(({ selfCheck }) =>
    selfCheck === undefined ? [] : [selfCheck],
  );
  const checked = selfChecks.length > 0 && selfChecks.every(({ status }) => status === "passed");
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
          className={headerPillClass(attention !== null ? "warning" : "ok")}
        />
      }
    >
      {attention === "missing" ? (
        <T>Program missing</T>
      ) : attention === "selfCheckFailed" ? (
        <T>Program self-check failed</T>
      ) : attention === "fallback" ? (
        <T>Program fell back</T>
      ) : (
        <>
          <span className="@4xl/chat-header:hidden">
            <T context="chat header: the agents' programs">Programs</T>
          </span>
          <span className="hidden @4xl/chat-header:inline">
            {fromDesktop && checked ? (
              <T>Programs: from the desktop apps · self-check passed</T>
            ) : fromDesktop ? (
              <T>Programs: from the desktop apps</T>
            ) : checked ? (
              <T>Programs: self-check passed</T>
            ) : (
              <T>Programs: ready</T>
            )}
          </span>
        </>
      )}
    </SharedTooltipTrigger>
  );
}
