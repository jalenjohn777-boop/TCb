import type {
  EnvironmentId,
  ProviderInstanceId,
  ServerProvider,
  UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { SubagentModelControl, useSubagentProviderEntries } from "../SubagentModelControl";
import { Badge } from "../ui/badge";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { ThreadDetailsAgentLimits, useFreshAgentLimits } from "./ThreadDetailsAgentLimits";
import { selectAgentsColumnVisible, useAgentsColumnStore } from "./agentsColumnStore";
import { agentTintClass } from "./agentTint";

/** The column's own width plus the least the chat needs beside it. */
const MIN_CHAT_AREA_WIDTH = 300 + 420;

interface AgentsColumnProps {
  readonly environmentId: EnvironmentId;
  readonly mainInstanceId: ProviderInstanceId | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
}

/** TCb: each agent's limits and subagent model, always beside the chat when there is room. */
export function AgentsColumn(props: AgentsColumnProps) {
  const visible = useAgentsColumnStore(selectAgentsColumnVisible);
  const setFits = useAgentsColumnStore((state) => state.setFits);
  // Spans the chat area, so its width says whether the column fits.
  const ruler = (element: HTMLDivElement | null) => {
    if (element === null) return;
    const measure = () => setFits(element.clientWidth >= MIN_CHAT_AREA_WIDTH);
    measure();
    const stop = observeResize(element, measure);
    return () => {
      stop();
      setFits(false);
    };
  };
  return (
    <>
      <div ref={ruler} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0" />
      {visible ? <AgentsColumnContent {...props} /> : null}
    </>
  );
}

function AgentsColumnContent({
  environmentId,
  mainInstanceId,
  providers,
  sources,
}: AgentsColumnProps) {
  const gt = useGT();
  const entries = useSubagentProviderEntries(environmentId);
  useFreshAgentLimits(environmentId);
  return (
    <aside
      aria-label={gt({ context: "thread details: Claude, Codex and the like" })`Agents`}
      className="flex w-75 shrink-0 flex-col gap-3 overflow-y-auto border-l border-sidebar-border bg-sidebar p-3"
    >
      <div className="flex items-baseline gap-2 px-1">
        <h2 className="text-sm font-semibold text-foreground">
          <T context="thread details: Claude, Codex and the like">Agents</T>
        </h2>
        <span className="truncate text-xs text-muted-foreground">
          <T>Limits and subagent settings</T>
        </span>
      </div>
      {entries.map((entry) => (
        <AgentCard
          key={entry.instanceId}
          environmentId={environmentId}
          entry={entry}
          main={entry.instanceId === mainInstanceId}
          providers={providers}
          sources={sources}
        />
      ))}
    </aside>
  );
}

function AgentCard({
  environmentId,
  entry,
  main,
  providers,
  sources,
}: {
  readonly environmentId: EnvironmentId;
  readonly entry: ProviderInstanceEntry;
  readonly main: boolean;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
}) {
  const status = providers.find(({ instanceId }) => instanceId === entry.instanceId)?.auth.status;
  return (
    <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3.5">
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden
          className={cn(
            "inline-flex size-6 shrink-0 items-center justify-center rounded-full",
            agentTintClass(entry.driverKind),
          )}
        >
          <ProviderInstanceIcon
            driverKind={entry.driverKind}
            displayName={entry.displayName}
            acpRegistryAgentId={entry.acpRegistryAgentId}
            acpRegistryIconUrl={entry.acpRegistryIconUrl}
            iconClassName="size-3.5"
          />
        </span>
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
          {entry.displayName}
        </h3>
        {main ? (
          <Badge variant="info" size="pill">
            <T>Main agent</T>
          </Badge>
        ) : status === "authenticated" ? (
          <Badge variant="secondary" size="pill">
            <T>Signed in</T>
          </Badge>
        ) : status === "unauthenticated" ? (
          <Badge variant="warning" size="pill">
            <T>Signed out</T>
          </Badge>
        ) : null}
      </div>
      <ThreadDetailsAgentLimits
        environmentId={environmentId}
        instanceId={entry.instanceId}
        providers={providers}
        sources={sources}
        empty={
          <p className="text-xs text-muted-foreground">
            <T>No limits reported yet</T>
          </p>
        }
      />
      <div className="border-t border-border pt-2.5">
        {main ? (
          <p className="text-xs text-muted-foreground">
            <T>Pick the main agent's model in the message box</T>
          </p>
        ) : (
          <>
            <p className="pb-1 text-xs text-muted-foreground">
              <T>As a subagent</T>
            </p>
            <SubagentModelControl
              environmentId={environmentId}
              entry={entry}
              size="xs"
              layout="rows"
            />
          </>
        )}
      </div>
    </section>
  );
}
