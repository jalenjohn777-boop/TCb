import type { EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useMessages, Var } from "gt-react";
import { GlobeIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { NetworkProxyStatusText } from "../settings/NetworkProxySettings";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const hostOf = (url: string) => {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
};

/** TCb: the proxy the thread's computer hands its agents; opens the network settings. */
export function NetworkProxyIndicator({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const m = useMessages();
  // Same query as the settings page, so a check there updates this too.
  const { data } = useEnvironmentQuery(
    serverEnvironment.networkProxy({ environmentId, input: { refresh: true } }),
    m,
  );
  // A server without the proxy service answers with an error; show nothing then.
  if (data === null) return null;
  const problem = data.problem !== null;
  return (
    <SharedTooltipTrigger
      side="bottom"
      label={<NetworkProxyStatusText status={data} />}
      render={
        <Link
          to="/settings/network"
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-sm px-1 text-xs [-webkit-app-region:no-drag] transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            problem ? "text-warning-foreground" : "text-muted-foreground",
          )}
        />
      }
    >
      <GlobeIcon aria-hidden className="size-3.5" />
      {data.proxyUrl !== null ? (
        <T>
          Proxy <Var>{hostOf(data.proxyUrl)}</Var>
        </T>
      ) : problem ? (
        <T>Proxy problem</T>
      ) : (
        <T>Direct</T>
      )}
    </SharedTooltipTrigger>
  );
}
