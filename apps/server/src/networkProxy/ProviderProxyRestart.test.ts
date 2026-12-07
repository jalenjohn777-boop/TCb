import type {
  NetworkProxyStatus,
  ProviderInstanceId,
  ProviderSessionId,
  ServerProvider,
} from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ProviderInstanceRegistryMutator from "../provider/ProviderInstanceRegistryMutator.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as NetworkProxy from "./NetworkProxy.ts";
import * as ProviderProxyRestart from "./ProviderProxyRestart.ts";

const codex = "codex" as ProviderInstanceId;
const claude = "claudeAgent" as ProviderInstanceId;
const providerList = [
  { instanceId: codex, displayName: "Codex", enabled: true },
  { instanceId: claude, displayName: "Claude", enabled: true },
  { instanceId: "off" as ProviderInstanceId, displayName: "Off", enabled: false },
] as unknown as ReadonlyArray<ServerProvider>;

const changed = { proxyUrl: "http://127.0.0.1:7897" } as NetworkProxyStatus;

/** The restart layer over fakes: `busy` lists instances whose work is still running. */
const setup = Effect.gen(function* () {
  const changes = yield* PubSub.unbounded<NetworkProxyStatus>();
  const busy = new Set<ProviderInstanceId>([claude]);
  const unreadable = new Set<ProviderInstanceId>();
  const rebuilt: Array<ProviderInstanceId> = [];
  const refreshed: Array<ProviderInstanceId> = [];
  const pendingShown: Array<ReadonlyArray<string>> = [];
  const released: Array<{ instanceId: ProviderInstanceId; detail: string }> = [];
  yield* Layer.build(
    ProviderProxyRestart.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.mock(NetworkProxy.NetworkProxy)({
            changes: Stream.fromPubSub(changes),
            setRestartPending: (names) => Effect.sync(() => void pendingShown.push(names)),
          }),
          Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({
            releaseInstanceUnlessBusy: (input) =>
              unreadable.has(input.instanceId)
                ? Effect.fail(
                    new ProviderSessionManager.ProviderSessionLookupError({
                      providerSessionId: "session" as ProviderSessionId,
                    }),
                  )
                : Effect.sync(() => {
                    released.push(input);
                    return busy.has(input.instanceId) ? 1 : 0;
                  }),
          }),
          Layer.mock(ProviderInstanceRegistryMutator.ProviderInstanceRegistryMutator)({
            rebuild: (ids) => Effect.sync(() => void rebuilt.push(...ids)),
          }),
          Layer.mock(ProviderRegistry.ProviderRegistry)({
            getProviders: Effect.succeed(providerList),
            refreshInstance: (id) =>
              Effect.sync(() => {
                refreshed.push(id);
                return providerList;
              }),
          }),
        ),
      ),
    ),
  );
  // Let the layer's forked listeners subscribe before anything is published.
  yield* Effect.yieldNow;
  const publish = (status: NetworkProxyStatus) =>
    PubSub.publish(changes, status).pipe(Effect.andThen(Effect.yieldNow));
  return { busy, unreadable, rebuilt, refreshed, pendingShown, released, publish };
});

describe("ProviderProxyRestart", () => {
  it.effect("restarts idle agents at once and a busy one when its work ends", () =>
    Effect.gen(function* () {
      const state = yield* setup;
      yield* state.publish(changed);
      yield* Effect.yieldNow;

      // The disabled instance is left alone; the busy one waits.
      expect(state.rebuilt).toEqual([codex]);
      expect(state.refreshed).toEqual([codex]);
      expect(state.released.map((entry) => entry.instanceId)).toEqual([codex, claude]);
      expect(state.released[0]?.detail).toBe(ProviderProxyRestart.RESTART_DETAIL);
      expect(state.pendingShown.at(-1)).toEqual(["Claude"]);

      // Still busy at the next look: nothing more happens.
      yield* TestClock.adjust(ProviderProxyRestart.RESTART_RETRY_INTERVAL);
      expect(state.rebuilt).toEqual([codex]);

      state.busy.delete(claude);
      yield* TestClock.adjust(ProviderProxyRestart.RESTART_RETRY_INTERVAL);
      expect(state.rebuilt).toEqual([codex, claude]);
      expect(state.pendingShown.at(-1)).toEqual([]);

      // With nothing pending, later looks release nothing.
      const releasedSoFar = state.released.length;
      yield* TestClock.adjust(ProviderProxyRestart.RESTART_RETRY_INTERVAL);
      expect(state.released.length).toBe(releasedSoFar);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps an agent waiting when its sessions cannot be looked at", () =>
    Effect.gen(function* () {
      const state = yield* setup;
      state.busy.clear();
      state.unreadable.add(claude);
      yield* state.publish(changed);
      yield* Effect.yieldNow;
      expect(state.rebuilt).toEqual([codex]);
      expect(state.pendingShown.at(-1)).toEqual(["Claude"]);

      state.unreadable.clear();
      yield* TestClock.adjust(ProviderProxyRestart.RESTART_RETRY_INTERVAL);
      expect(state.rebuilt).toEqual([codex, claude]);
    }).pipe(Effect.scoped),
  );
});
