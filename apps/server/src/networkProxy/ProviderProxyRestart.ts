import type { ProviderInstanceId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ProviderInstanceRegistryMutator from "../provider/ProviderInstanceRegistryMutator.ts";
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
    const sessions = yield* ProviderSessionManager.ProviderSessionManagerV2;
    const instances = yield* ProviderInstanceRegistryMutator.ProviderInstanceRegistryMutator;
    const providers = yield* ProviderRegistry.ProviderRegistry;
    const pendingRef = yield* Ref.make<ReadonlySet<ProviderInstanceId>>(new Set());
    const lock = yield* Semaphore.make(1);
    const scope = yield* Effect.scope;

    const publishPending = (pending: ReadonlySet<ProviderInstanceId>) =>
      providers.getProviders.pipe(
        Effect.map((list) =>
          list
            .filter((provider) => pending.has(provider.instanceId))
            .map((provider) => provider.displayName ?? provider.instanceId),
        ),
        Effect.flatMap(networkProxy.setRestartPending),
      );

    const restartIdle = lock.withPermit(
      Effect.gen(function* () {
        const pending = yield* Ref.get(pendingRef);
        if (pending.size === 0) return;
        const remaining = new Set(pending);
        for (const instanceId of pending) {
          // A failed look keeps the instance waiting rather than cutting work off unseen.
          const kept = yield* sessions
            .releaseInstanceUnlessBusy({ instanceId, detail: RESTART_DETAIL })
            .pipe(Effect.orElseSucceed(() => 1));
          if (kept > 0) continue;
          yield* instances.rebuild([instanceId]);
          remaining.delete(instanceId);
          yield* Effect.logInfo("provider restarted for the new network proxy", { instanceId });
          // A status check can take many seconds; the next agent's restart does not wait for it.
          yield* providers.refreshInstance(instanceId).pipe(Effect.asVoid, Effect.forkIn(scope));
        }
        yield* Ref.set(pendingRef, remaining);
        yield* publishPending(remaining);
      }),
    );

    yield* networkProxy.changes.pipe(
      Stream.runForEach((status) =>
        Effect.logInfo("network proxy changed; restarting agents when idle", {
          proxyUrl: status.proxyUrl,
        }).pipe(
          Effect.andThen(providers.getProviders),
          Effect.flatMap((list) =>
            Ref.set(
              pendingRef,
              new Set(
                list.filter((provider) => provider.enabled).map((provider) => provider.instanceId),
              ),
            ),
          ),
          Effect.andThen(restartIdle),
        ),
      ),
      Effect.forkScoped,
    );

    yield* restartIdle.pipe(
      Effect.repeat(Schedule.spaced(RESTART_RETRY_INTERVAL)),
      Effect.forkScoped,
    );
  }),
);
