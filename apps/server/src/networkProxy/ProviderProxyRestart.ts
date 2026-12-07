import type { ProviderInstanceId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";

import { makeIdleRestarter } from "../provider/idleRestart.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as NetworkProxy from "./NetworkProxy.ts";

/** How often agents still busy after a proxy change are looked at again. */
export const RESTART_RETRY_INTERVAL = "15 seconds";

export const RESTART_DETAIL =
  "The network proxy changed; the agent restarts with the new proxy on the next message.";

/**
 * TCb: provider instances copy the server's environment when built, so after the proxy changes
 * each one is rebuilt with the new proxy. An instance with work still running waits: its idle
 * sessions close at once, and it is rebuilt once the rest finish, so the next task starts on the
 * new proxy and nothing running is cut off.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const networkProxy = yield* NetworkProxy.NetworkProxy;
    const providers = yield* ProviderRegistry.ProviderRegistry;

    const publishPending = (pending: ReadonlySet<ProviderInstanceId>) =>
      providers.getProviders.pipe(
        Effect.map((list) =>
          list
            .filter((provider) => pending.has(provider.instanceId))
            .map((provider) => provider.displayName ?? provider.instanceId),
        ),
        Effect.flatMap(networkProxy.setRestartPending),
      );

    const restarter = yield* makeIdleRestarter({
      detail: RESTART_DETAIL,
      logMessage: "provider restarted for the new network proxy",
      onPendingChanged: publishPending,
    });

    yield* networkProxy.changes.pipe(
      Stream.runForEach((status) =>
        Effect.logInfo("network proxy changed; restarting agents when idle", {
          proxyUrl: status.proxyUrl,
        }).pipe(
          Effect.andThen(providers.getProviders),
          Effect.flatMap((list) =>
            restarter.request(
              list.filter((provider) => provider.enabled).map((provider) => provider.instanceId),
            ),
          ),
        ),
      ),
      Effect.forkScoped,
    );

    yield* restarter.restartIdle.pipe(
      Effect.repeat(Schedule.spaced(RESTART_RETRY_INTERVAL)),
      Effect.forkScoped,
    );
  }),
);
