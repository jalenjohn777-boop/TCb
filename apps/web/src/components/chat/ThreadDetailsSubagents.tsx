import type { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";

import { SubagentModelControl, useSubagentProviderEntries } from "../SubagentModelControl";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

/** TCb: the model each other agent uses when this thread's main agent hands it work. */
export function ThreadDetailsSubagents({
  environmentId,
  mainInstanceId,
}: {
  readonly environmentId: EnvironmentId;
  readonly mainInstanceId: ProviderInstanceId | null;
}) {
  const gt = useGT();
  const entries = useSubagentProviderEntries(environmentId);
  if (entries.length === 0) return null;
  return (
    <ThreadDetailsSection
      headingId="thread-details-subagents-heading"
      title={gt`Agents when delegated to`}
    >
      <div className="flex flex-col gap-1">
        {entries.map((entry) => (
          <div
            key={entry.instanceId}
            className="flex min-h-8 min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 px-2.5"
          >
            <span className="flex max-w-full shrink-0 items-center gap-2.5 text-sm font-medium text-foreground/80">
              <ProviderInstanceIcon
                driverKind={entry.driverKind}
                displayName={entry.displayName}
                acpRegistryAgentId={entry.acpRegistryAgentId}
                acpRegistryIconUrl={entry.acpRegistryIconUrl}
                iconClassName="size-4"
              />
              <span className="truncate">{entry.displayName}</span>
            </span>
            {entry.instanceId === mainInstanceId ? (
              <span className="text-xs text-muted-foreground">
                <T>Main agent</T>
              </span>
            ) : (
              <SubagentModelControl environmentId={environmentId} entry={entry} size="xs" />
            )}
          </div>
        ))}
      </div>
    </ThreadDetailsSection>
  );
}
