import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as ProcessRunner from "../processRunner.ts";
import * as ServerSettingsModule from "../serverSettings.ts";
import * as NetworkProxy from "./NetworkProxy.ts";

const reading = (url: string): NetworkProxy.SystemProxyReading => ({
  _tag: "Proxy",
  url,
  noProxy: "localhost,127.0.0.1,::1",
  pac: false,
  setting: url.replace("http://", ""),
});

/** A service following a system proxy the test can switch, with its own environment object. */
const makeService = (initial: NetworkProxy.SystemProxyReading) =>
  Effect.gen(function* () {
    let system = initial;
    const environment: NodeJS.ProcessEnv = { PATH: "/bin" };
    const service = yield* NetworkProxy.make({
      readSystem: Effect.sync(() => system),
      applyFetchProxy: () => {},
    }).pipe(Effect.provideService(HostProcess.Environment, environment));
    return {
      service,
      environment,
      switchSystem: (next: NetworkProxy.SystemProxyReading) => {
        system = next;
      },
    };
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        ServerSettingsModule.ServerSettingsService.layerTest(),
        Layer.mock(ProcessRunner.ProcessRunner)({}),
      ),
    ),
  );

describe("NetworkProxy", () => {
  it.effect("applies the system proxy when built and reports a later change", () =>
    Effect.gen(function* () {
      const { service, environment, switchSystem } = yield* makeService(
        reading("http://127.0.0.1:7897"),
      );
      expect(environment.HTTPS_PROXY).toBe("http://127.0.0.1:7897");

      const changed = yield* service.changes.pipe(
        Stream.take(1),
        Stream.runHead,
        Effect.forkScoped,
      );
      yield* Effect.yieldNow;
      // The same proxy read again is no change.
      yield* service.status({ refresh: true });
      switchSystem(reading("http://127.0.0.1:7890"));
      const status = yield* service.status({ refresh: true });

      expect(status.proxyUrl).toBe("http://127.0.0.1:7890");
      expect(environment.HTTPS_PROXY).toBe("http://127.0.0.1:7890");
      const first = yield* Fiber.join(changed);
      expect(Option.map(first, (next) => next.proxyUrl)).toEqual(
        Option.some("http://127.0.0.1:7890"),
      );
    }).pipe(Effect.scoped),
  );

  it.effect("notices the system proxy switching off on its own, without a status request", () =>
    Effect.gen(function* () {
      const { service, environment, switchSystem } = yield* makeService(
        reading("http://127.0.0.1:7897"),
      );
      const changed = yield* service.changes.pipe(
        Stream.take(1),
        Stream.runHead,
        Effect.forkScoped,
      );
      yield* Effect.yieldNow;
      switchSystem({ _tag: "Direct", setting: null });
      yield* TestClock.adjust(NetworkProxy.SYSTEM_PROXY_POLL_INTERVAL);

      const first = yield* Fiber.join(changed);
      expect(Option.map(first, (next) => next.source)).toEqual(Option.some("none"));
      expect(environment.HTTPS_PROXY).toBeUndefined();
    }).pipe(Effect.scoped),
  );

  it.effect("reports the agents still waiting to restart", () =>
    Effect.gen(function* () {
      const { service } = yield* makeService(reading("http://127.0.0.1:7897"));
      expect((yield* service.status({})).restartPending).toEqual([]);
      yield* service.setRestartPending(["Codex", "Claude"]);
      expect((yield* service.status({})).restartPending).toEqual(["Codex", "Claude"]);
      expect((yield* service.status({ refresh: true })).restartPending).toEqual([
        "Codex",
        "Claude",
      ]);
    }).pipe(Effect.scoped),
  );
});
