import type { EnvironmentId } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { T, useGT, useMessages, Var } from "gt-react";
import { GlobeIcon } from "lucide-react";
import { useEffect } from "react";

import { cn } from "~/lib/utils";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { NetworkProxyStatusText } from "../settings/NetworkProxySettings";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";

const hostOf = (url: string) => {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
};

/** How often the header asks the computer to read its proxy again. */
const RECHECK_INTERVAL_MS = 30_000;

/**
 * The proxy last shown per computer. Kept outside the component, because a settings change
 * re-creates the header and a ref inside it would forget the proxy it showed before.
 */
const shownProxyByEnvironment = new Map<EnvironmentId, string | null>();

/** TCb: the proxy the thread's computer hands its agents; opens the network settings. */
export function NetworkProxyIndicator({
  environmentId,
}: {
  readonly environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const m = useMessages();
  // Same query as the settings page, so a check there updates this too.
  const { data, refresh } = useEnvironmentQuery(
    serverEnvironment.networkProxy({ environmentId, input: { refresh: true } }),
    m,
  );

  // A proxy app can switch the system proxy at any time; asking again picks that up.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer that re-reads the computer's proxy while the header is shown.
  useEffect(() => {
    const timer = window.setInterval(() => refresh(), RECHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const proxyUrl = data === null ? undefined : data.proxyUrl;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the user once when the computer's proxy changes, which happens outside TCb.
  useEffect(() => {
    if (proxyUrl === undefined) return;
    const previous = shownProxyByEnvironment.get(environmentId);
    shownProxyByEnvironment.set(environmentId, proxyUrl);
    if (previous === undefined || previous === proxyUrl) return;
    toastManager.add({
      type: "info",
      title:
        proxyUrl === null
          ? gt`The network proxy is off now`
          : gt`The network proxy is now ${{ proxy: hostOf(proxyUrl) }}`,
      description: gt`New tasks use it. Agents still working switch to it when their current task ends.`,
    });
  }, [environmentId, proxyUrl, gt]);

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
      {data.restartPending.length > 0 ? (
        <span aria-hidden className="size-1.5 rounded-full bg-warning" />
      ) : null}
    </SharedTooltipTrigger>
  );
}
