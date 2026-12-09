import type { ServerProvider } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";

import {
  type DesktopProgramDriver,
  desktopProgramChanged,
  findDesktopProgram,
} from "./desktopPrograms.ts";
import { makeIdleRestarter } from "./idleRestart.ts";
import { ProgramGuard, programGuardWantsRestart } from "./programSelfCheck.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";

/** How often the desktop apps' programs are looked up again. */
export const DESKTOP_PROGRAM_CHECK_INTERVAL = "5 minutes";
/** How often agents still busy after their program changed are looked at again. */
export const RESTART_RETRY_INTERVAL = "15 seconds";

export const RESTART_DETAIL =
  "The desktop app updated the agent's program; the agent restarts with it on the next message.";

export const SELF_CHECK_RESTART_DETAIL =
  "The agent program failed its self-check; the agent restarts on another copy on the next message.";

const DESKTOP_DRIVERS: Readonly<Record<string, DesktopProgramDriver>> = {
  codex: "codex",
  claudeAgent: "claude",
};

/**
 * TCb: a desktop app update moves its program to a new versioned folder and later deletes the
 * old one, so instances built on the old copy are rebuilt on the new one: idle ones at once,
 * busy ones once their work ends. An instance on the default binary also moves to a desktop app
 * installed later, and back to PATH when the desktop app is removed.
 */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const providers = yield* ProviderRegistry.ProviderRegistry;
    const restarter = yield* makeIdleRestarter({
      detail: RESTART_DETAIL,
      logMessage: "provider restarted on the desktop app's updated program",
    });

    const selfCheckRestarter = yield* makeIdleRestarter({
      detail: SELF_CHECK_RESTART_DETAIL,
      logMessage: "provider restarted to follow the agent program self-check",
    });

    const check = Effect.gen(function* () {
      const list = yield* providers.getProviders;
      const found = new Map<DesktopProgramDriver, string | undefined>();
      const changed: Array<ServerProvider> = [];
      for (const provider of list) {
        const driver = DESKTOP_DRIVERS[provider.driver];
        if (!provider.enabled || driver === undefined || provider.program === undefined) continue;
        if (!found.has(driver)) found.set(driver, yield* findDesktopProgram(driver));
        const desktopNow = found.get(driver);
        const fallbackFrom = provider.program.fallbackFrom;
        // An instance on a stand-in follows the desktop app only once it ships another copy.
        const changedNow =
          fallbackFrom === undefined
            ? desktopProgramChanged(provider.program, desktopNow)
            : desktopNow !== undefined && desktopNow !== fallbackFrom.path;
        if (changedNow) changed.push(provider);
      }
      if (changed.length === 0) return;
      yield* Effect.logInfo("desktop app program changed; restarting agents when idle", {
        instances: changed.map((provider) => provider.instanceId),
      });
      yield* restarter.request(changed.map((provider) => provider.instanceId));
    });

    yield* check.pipe(
      Effect.ignoreCause({ log: true }),
      Effect.repeat(Schedule.spaced(DESKTOP_PROGRAM_CHECK_INTERVAL)),
      Effect.delay(DESKTOP_PROGRAM_CHECK_INTERVAL),
      Effect.forkScoped,
    );
    // TCb: follows the self-checks: onto a stand-in once one passed, back when its hold lapses.
    const followSelfChecks = Effect.gen(function* () {
      const state = yield* ProgramGuard;
      const now = yield* Clock.currentTimeMillis;
      const list = yield* providers.getProviders;
      const moved = list.filter((provider) => {
        const driver = DESKTOP_DRIVERS[provider.driver];
        return (
          provider.enabled &&
          driver !== undefined &&
          programGuardWantsRestart(state, driver, provider.program, now)
        );
      });
      if (moved.length === 0) return;
      yield* Effect.logInfo("agent program self-check moved instances; restarting when idle", {
        instances: moved.map((provider) => provider.instanceId),
      });
      yield* selfCheckRestarter.request(moved.map((provider) => provider.instanceId));
    });

    yield* followSelfChecks.pipe(
      Effect.ignoreCause({ log: true }),
      Effect.andThen(restarter.restartIdle),
      Effect.andThen(selfCheckRestarter.restartIdle),
      Effect.repeat(Schedule.spaced(RESTART_RETRY_INTERVAL)),
      Effect.forkScoped,
    );
  }),
);
