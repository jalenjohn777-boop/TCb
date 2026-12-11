import {
  AuthProvidersManageScope,
  type EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageWindow,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { useEffect, useState, type ReactNode } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { limitWindowName, mainLimitWindows } from "./ThreadDetailsAgentLimits.logic";
import { useLimitDetails } from "./ThreadDetailsUsage";
import { resolveThreadDetailsLimits } from "./ThreadDetailsUsage.logic";

/** TCb: reads every agent's limits again when this shows or the user comes back to it. */
export function useFreshAgentLimits(environmentId: EnvironmentId) {
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for the window coming to the front, and asks the server to read limits again
  useEffect(() => {
    // Automatic refreshes run at most every few minutes.
    const refresh = () =>
      void refreshUsageLimits(
        environmentId,
        () => refreshProviders({ environmentId, input: { limitsOnly: true } }),
        true,
      );
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [environmentId, refreshProviders]);
}

/** TCb: how much of one agent's 5-hour and weekly limits is used up. */
export function ThreadDetailsAgentLimits({
  environmentId,
  instanceId,
  providers,
  sources,
  empty = null,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  /** Shown when the agent reports no limits. */
  readonly empty?: ReactNode;
}) {
  const m = useMessages();
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const limits = resolveThreadDetailsLimits(instanceId, null, providers, sources, now);
  if (limits === null) return empty;
  if (limits.kind === "pool") {
    return mainLimitWindows(limits.windows).map((window) => (
      <LimitBar key={window.id} window={window} details={[]} />
    ));
  }
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  if (limits.limits.needsUsageAccess && provider !== undefined) {
    return <LimitsPermission environmentId={environmentId} provider={provider} />;
  }
  const notice = limitsNotice(limits.limits, m);
  if (notice !== null) return <p className="text-xs text-muted-foreground">{notice}</p>;
  return mainLimitWindows(limits.limits.windows).map((window) => (
    <AgentLimitBar key={window.id} window={window} now={now} />
  ));
}

/** An agent whose limits can only be read with its sign-in, which takes the user's permission. */
function LimitsPermission({
  environmentId,
  provider,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider;
}) {
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
      <span className="truncate">
        <T>Limits need your permission</T>
      </span>
      {canAnswer ? (
        <Button size="xs" variant="outline" onClick={() => setOpen(true)}>
          <T context="allow reading an agent's usage limits">Review</T>
        </Button>
      ) : null}
      {open ? (
        <UsageAccessDialog
          prompts={[
            {
              environmentId,
              environmentLabel: "",
              instanceId: provider.instanceId,
              driver: provider.driver,
            },
          ]}
          onOpenChange={setOpen}
        />
      ) : null}
    </div>
  );
}

function AgentLimitBar({
  window,
  now,
}: {
  readonly window: ServerProviderUsageWindow;
  readonly now: number;
}) {
  return <LimitBar window={window} details={useLimitDetails(window, now)} />;
}

function LimitBar({
  window,
  details,
}: {
  readonly window: Pick<ServerProviderUsageWindow, "kind" | "label" | "usedPercent">;
  readonly details: ReadonlyArray<string>;
}) {
  const gt = useGT();
  const { period, scope } = limitWindowName(window);
  const name =
    period === "fiveHour" ? gt`5-hour limit` : period === "weekly" ? gt`Weekly limit` : null;
  const label = [name, scope].filter((part) => part !== null).join(" · ");
  const used = Math.round(Math.max(0, Math.min(100, window.usedPercent)));
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to="/usage"
            className="group -mx-1.5 flex cursor-pointer flex-col gap-1 rounded-sm px-1.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        <span className="flex min-w-0 items-baseline justify-between gap-2 text-xs text-muted-foreground group-hover:text-foreground">
          <span className="truncate">{label}</span>
          <span className="shrink-0 tabular-nums">{gt`${{ used }}% used`}</span>
        </span>
        <span className="relative h-1 overflow-hidden rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20">
          <span
            className={cn(
              "absolute inset-y-0 left-0 rounded-full",
              used >= 90 ? "bg-error" : used >= 80 ? "bg-warning" : "bg-info",
            )}
            style={{ width: `${used}%` }}
          />
        </span>
      </TooltipTrigger>
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5">
          <span className="text-foreground">
            {label}: {gt`${{ used }}% used`}
          </span>
          {details.map((detail) => (
            <span key={detail} className="text-muted-foreground">
              {detail}
            </span>
          ))}
          <span className="text-muted-foreground">{gt`Open usage`}</span>
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
