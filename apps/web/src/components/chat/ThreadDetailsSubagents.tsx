import type {
  EnvironmentId,
  ProviderInstanceId,
  ServerProvider,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";

import { SubagentModelControl, useSubagentProviderEntries } from "../SubagentModelControl";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ThreadDetailsAgentLimits, useFreshAgentLimits } from "./ThreadDetailsAgentLimits";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

/** TCb: each agent's limits, and the model it uses when this thread's main agent hands it work. */
export function ThreadDetailsSubagents({
  environmentId,
  mainInstanceId,
  providers,
  sources,
}: {
  readonly environmentId: EnvironmentId;
  readonly mainInstanceId: ProviderInstanceId | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
}) {
  const gt = useGT();
  const entries = useSubagentProviderEntries(environmentId);
  useFreshAgentLimits(environmentId);
  if (entries.length === 0) return null;
  return (
    <ThreadDetailsSection
      headingId="thread-details-subagents-heading"
      title={gt({ context: "thread details: Claude, Codex and the like" })`Agents`}
    >
      <div className="flex flex-col gap-3">
        {entries.map((entry) => (
          <div key={entry.instanceId} className="flex min-w-0 flex-col gap-1.5 px-2.5">
            <span className="flex min-w-0 items-center gap-2.5">
              <ProviderInstanceIcon
                driverKind={entry.driverKind}
                displayName={entry.displayName}
                acpRegistryAgentId={entry.acpRegistryAgentId}
                acpRegistryIconUrl={entry.acpRegistryIconUrl}
                iconClassName="size-4"
              />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground/80">
                {entry.displayName}
              </span>
              {entry.instanceId === mainInstanceId ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  <T>Main agent</T>
                </span>
              ) : null}
            </span>
            <ThreadDetailsAgentLimits
              environmentId={environmentId}
              instanceId={entry.instanceId}
              providers={providers}
              sources={sources}
            />
            {entry.instanceId === mainInstanceId ? null : (
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <span className="text-xs text-muted-foreground">
                  <T>When delegated to</T>
                </span>
                <SubagentModelControl environmentId={environmentId} entry={entry} size="xs" />
              </div>
            )}
          </div>
        ))}
      </div>
    </ThreadDetailsSection>
  );
}
