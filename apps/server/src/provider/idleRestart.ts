import type { ProviderInstanceId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import * as Semaphore from "effect/Semaphore";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ProviderInstanceRegistryMutator from "./ProviderInstanceRegistryMutator.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";

/**
 * TCb: rebuilds provider instances without cutting work off. A requested instance closes its idle
 * sessions at once and is rebuilt when none are left running; one still working stays pending
 * until `restartIdle` runs again after its work ends.
 */
export const makeIdleRestarter = Effect.fn("makeIdleRestarter")(function* (options: {
  /** Recorded on the idle sessions closed for the restart. */
  readonly detail: string;
  /** Logged for each instance rebuilt. */
  readonly logMessage: string;
  /** Told the instances still waiting, after each pass. */
  readonly onPendingChanged?: (pending: ReadonlySet<ProviderInstanceId>) => Effect.Effect<void>;
}) {
  const sessions = yield* ProviderSessionManager.ProviderSessionManagerV2;
  const instances = yield* ProviderInstanceRegistryMutator.ProviderInstanceRegistryMutator;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const pendingRef = yield* Ref.make<ReadonlySet<ProviderInstanceId>>(new Set());
  const lock = yield* Semaphore.make(1);
  const scope = yield* Effect.scope;

  const restartIdle = lock.withPermit(
    Effect.gen(function* () {
      const pending = yield* Ref.get(pendingRef);
      if (pending.size === 0) return;
      const remaining = new Set(pending);
      for (const instanceId of pending) {
        // A failed look keeps the instance waiting rather than cutting work off unseen.
        const kept = yield* sessions
          .releaseInstanceUnlessBusy({ instanceId, detail: options.detail })
          .pipe(Effect.orElseSucceed(() => 1));
        if (kept > 0) continue;
        yield* instances.rebuild([instanceId]);
        remaining.delete(instanceId);
        yield* Effect.logInfo(options.logMessage, { instanceId });
        // A status check can take many seconds; the next agent's restart does not wait for it.
        yield* providers.refreshInstance(instanceId).pipe(Effect.asVoid, Effect.forkIn(scope));
      }
      yield* Ref.set(pendingRef, remaining);
      if (options.onPendingChanged) yield* options.onPendingChanged(remaining);
    }),
  );

  /** Marks these instances for a restart and restarts the idle ones now. */
  const request = (instanceIds: Iterable<ProviderInstanceId>) =>
    Ref.update(pendingRef, (pending) => new Set([...pending, ...instanceIds])).pipe(
      Effect.andThen(restartIdle),
    );

  return { request, restartIdle } as const;
});
