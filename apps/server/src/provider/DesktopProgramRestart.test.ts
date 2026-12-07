import type { ProviderInstanceId, ServerProvider } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";

import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as DesktopProgramRestart from "./DesktopProgramRestart.ts";
import { DesktopProgramProbe } from "./desktopPrograms.ts";
import * as ProviderInstanceRegistryMutator from "./ProviderInstanceRegistryMutator.ts";
import * as ProviderRegistry from "./ProviderRegistry.ts";

const APPDATA = "C:\\Users\\me\\AppData\\Roaming";
const claudeRoot = `${APPDATA}\\Claude\\claude-code`;
const claudeAt = (version: string) => `${claudeRoot}\\${version}\\b1\\claude.exe`;

const codex = "codex" as ProviderInstanceId;
const claude = "claudeAgent" as ProviderInstanceId;
const claudeCustom = "claudeCustom" as ProviderInstanceId;
const claudeOff = "claudeOff" as ProviderInstanceId;

/** The restart layer over fakes; `claudeVersions` are the Claude desktop versions installed. */
const setup = Effect.gen(function* () {
  const machine = { claudeVersions: ["2.1.335"] as Array<string> };
  const busy = new Set<ProviderInstanceId>();
  const rebuilt: Array<ProviderInstanceId> = [];
  const released: Array<{ instanceId: ProviderInstanceId; detail: string }> = [];
  const providers: Array<ServerProvider> = [
    // Codex desktop is not installed, so Codex runs the program on PATH.
    {
      instanceId: codex,
      driver: "codex",
      enabled: true,
      program: { source: "default", path: "C:\\bin\\codex.exe" },
    },
    {
      instanceId: claude,
      driver: "claudeAgent",
      enabled: true,
      program: { source: "desktop", path: claudeAt("2.1.335") },
    },
    {
      instanceId: claudeCustom,
      driver: "claudeAgent",
      enabled: true,
      program: { source: "custom", path: "D:\\tools\\claude.exe" },
    },
    {
      instanceId: claudeOff,
      driver: "claudeAgent",
      enabled: false,
      program: { source: "desktop", path: claudeAt("2.1.335") },
    },
  ] as unknown as Array<ServerProvider>;
  const probe: DesktopProgramProbe = {
    queryRegistry: async () => undefined,
    listDirectory: (directory) =>
      directory === claudeRoot
        ? machine.claudeVersions
        : machine.claudeVersions.some((version) => directory === `${claudeRoot}\\${version}`)
          ? ["b1"]
          : [],
    isFile: (filePath) => machine.claudeVersions.some((version) => filePath === claudeAt(version)),
  };
  yield* Layer.build(
    DesktopProgramRestart.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.mock(ProviderSessionManager.ProviderSessionManagerV2)({
            releaseInstanceUnlessBusy: (input) =>
              Effect.sync(() => {
                released.push(input);
                return busy.has(input.instanceId) ? 1 : 0;
              }),
          }),
          Layer.mock(ProviderInstanceRegistryMutator.ProviderInstanceRegistryMutator)({
            rebuild: (ids) =>
              Effect.sync(() => {
                rebuilt.push(...ids);
                // A rebuilt Claude instance picks up the newest desktop program.
                for (const provider of providers) {
                  if (ids.includes(provider.instanceId) && provider.driver === "claudeAgent") {
                    const newest = machine.claudeVersions.at(-1);
                    Object.assign(provider, {
                      program: { source: "desktop", path: claudeAt(newest!) },
                    });
                  }
                }
              }),
          }),
          Layer.mock(ProviderRegistry.ProviderRegistry)({
            getProviders: Effect.sync(() => providers),
            refreshInstance: () => Effect.succeed(providers),
          }),
        ),
      ),
    ),
  ).pipe(
    Effect.provideService(DesktopProgramProbe, probe),
    Effect.provideService(HostProcess.Platform, "win32"),
    Effect.provideService(HostProcess.Environment, { APPDATA }),
  );
  yield* Effect.yieldNow;
  return { machine, busy, rebuilt, released };
});

/** Moves the test clock on, then lets the registry lookups (already-settled promises) finish. */
const advance = (duration: Parameters<typeof TestClock.adjust>[0]) =>
  TestClock.adjust(duration).pipe(
    Effect.andThen(Effect.yieldNow.pipe(Effect.repeat({ times: 10 }))),
  );

describe("DesktopProgramRestart", () => {
  it.effect("moves agents to the desktop app's updated program, waiting for busy ones", () =>
    Effect.gen(function* () {
      const state = yield* setup;

      // Nothing changed: the first look restarts nothing.
      yield* advance(DesktopProgramRestart.DESKTOP_PROGRAM_CHECK_INTERVAL);
      expect(state.rebuilt).toEqual([]);

      // Claude desktop updates while Claude is working.
      state.machine.claudeVersions.push("2.1.340");
      state.busy.add(claude);
      yield* advance(DesktopProgramRestart.DESKTOP_PROGRAM_CHECK_INTERVAL);
      // Only the enabled instance on the desktop program is asked; the custom path is kept.
      // (The 15-second retry can land on the same tick, so Claude may be asked twice.)
      expect(new Set(state.released.map((entry) => entry.instanceId))).toEqual(new Set([claude]));
      expect(state.released[0]?.detail).toBe(DesktopProgramRestart.RESTART_DETAIL);
      expect(state.rebuilt).toEqual([]);

      state.busy.delete(claude);
      yield* advance(DesktopProgramRestart.RESTART_RETRY_INTERVAL);
      expect(state.rebuilt).toEqual([claude]);

      // Rebuilt on 2.1.340, it is not restarted again at the next look.
      yield* advance(DesktopProgramRestart.DESKTOP_PROGRAM_CHECK_INTERVAL);
      expect(state.rebuilt).toEqual([claude]);
    }).pipe(Effect.scoped),
  );
});
