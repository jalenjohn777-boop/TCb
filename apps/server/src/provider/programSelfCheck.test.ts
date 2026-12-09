// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import type { ServerProvider } from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";

import {
  chooseProgram,
  FALLBACK_HOLD,
  ProgramGuard,
  ProgramGuardState,
  programGuardWantsRestart,
  type ProgramSelfCheck,
  withProgramSelfCheck,
} from "./programSelfCheck.ts";

/** Two program files in a fresh folder: the preferred desktop copy and the one on PATH. */
const makePrograms = () => {
  const folder = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "tcb-self-check-"));
  const desktop = NodePath.join(folder, "desktop", "codex.exe");
  const onPath = NodePath.join(folder, "bin", "codex.exe");
  for (const file of [desktop, onPath]) {
    NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
    NodeFS.writeFileSync(file, "program");
  }
  return { folder, desktop, onPath };
};

const passed: ProgramSelfCheck = { status: "passed", version: "1.0" };
const failed: ProgramSelfCheck = {
  status: "failed",
  version: "2.0",
  reason: "noSession",
  detail: "thread/start failed",
};

/** A self-check that answers per program path and counts how often each was run. */
const fakeSelfCheck = (answers: Readonly<Record<string, ProgramSelfCheck>>) => {
  const runs: Array<string> = [];
  const selfCheck = (binaryPath: string) =>
    Effect.sync(() => {
      runs.push(binaryPath);
      return answers[binaryPath] ?? passed;
    });
  return { runs, selfCheck };
};

const draftOn = (program: NonNullable<ServerProvider["program"]>, enabled = true) => ({
  enabled,
  program,
});

/** Lets the forked stand-in search finish. */
const settle = Effect.yieldNow.pipe(Effect.repeat({ times: 10 }));

describe("agent program self-check", () => {
  it.effect("checks a program file once and remembers a pass", () =>
    Effect.gen(function* () {
      const { folder, desktop } = makePrograms();
      const { runs, selfCheck } = fakeSelfCheck({});
      const draft = draftOn({ source: "desktop", path: desktop });
      const first = yield* withProgramSelfCheck(draft, {
        driver: "codex",
        pathProgram: undefined,
        selfCheck,
      });
      const second = yield* withProgramSelfCheck(draft, {
        driver: "codex",
        pathProgram: undefined,
        selfCheck,
      });
      expect(first.program?.selfCheck).toEqual({ status: "passed" });
      expect(second.program?.selfCheck).toEqual({ status: "passed" });
      expect(runs).toEqual([desktop]);
      // A disabled agent is left alone.
      yield* withProgramSelfCheck(draftOn({ source: "desktop", path: desktop }, false), {
        driver: "codex",
        pathProgram: undefined,
        selfCheck,
      });
      expect(runs).toEqual([desktop]);
      NodeFS.rmSync(folder, { recursive: true, force: true });
    }).pipe(Effect.provideService(ProgramGuard, new ProgramGuardState())),
  );

  it.effect("runs the PATH program when the desktop copy fails and the PATH one passes", () =>
    Effect.gen(function* () {
      const { folder, desktop, onPath } = makePrograms();
      const { selfCheck } = fakeSelfCheck({ [desktop]: failed });
      const checked = yield* withProgramSelfCheck(draftOn({ source: "desktop", path: desktop }), {
        driver: "codex",
        pathProgram: onPath,
        selfCheck,
      });
      expect(checked.program?.selfCheck).toEqual({
        status: "failed",
        reason: "noSession",
        detail: "thread/start failed",
      });
      yield* settle;

      const chosen = yield* chooseProgram(
        "codex",
        { binaryPath: desktop, source: "desktop" },
        desktop,
      );
      expect(chosen.program).toEqual({ binaryPath: onPath, source: "default" });
      expect(chosen.fallbackFrom).toEqual({ path: desktop, version: "2.0", reason: "noSession" });

      const state = yield* ProgramGuard;
      // The instance still on the failed copy moves; the one on the stand-in stays.
      expect(
        programGuardWantsRestart(state, "codex", { source: "desktop", path: desktop }, 0),
      ).toBe(true);
      const standIn = {
        source: "default" as const,
        path: onPath,
        fallbackFrom: { path: desktop, reason: "noSession" as const },
      };
      expect(programGuardWantsRestart(state, "codex", standIn, 0)).toBe(false);
      // Claude is not affected by a Codex rejection.
      expect(
        programGuardWantsRestart(state, "claude", { source: "desktop", path: desktop }, 0),
      ).toBe(false);

      // After the hold the stand-in goes back to the preferred copy, which is checked again.
      yield* TestClock.adjust(FALLBACK_HOLD);
      const now = Duration.toMillis(FALLBACK_HOLD);
      expect(programGuardWantsRestart(state, "codex", standIn, now)).toBe(true);
      const after = yield* chooseProgram(
        "codex",
        { binaryPath: desktop, source: "desktop" },
        desktop,
      );
      expect(after.fallbackFrom).toBeUndefined();
      NodeFS.rmSync(folder, { recursive: true, force: true });
    }).pipe(Effect.provideService(ProgramGuard, new ProgramGuardState())),
  );

  it.effect(
    "keeps a failed program when nothing else passes, and never replaces a custom path",
    () =>
      Effect.gen(function* () {
        const { folder, desktop, onPath } = makePrograms();
        const { runs, selfCheck } = fakeSelfCheck({ [desktop]: failed, [onPath]: failed });
        yield* withProgramSelfCheck(draftOn({ source: "desktop", path: desktop }), {
          driver: "codex",
          pathProgram: onPath,
          selfCheck,
        });
        yield* settle;
        expect(runs).toEqual([desktop, onPath]);
        const chosen = yield* chooseProgram(
          "codex",
          { binaryPath: desktop, source: "desktop" },
          desktop,
        );
        expect(chosen.fallbackFrom).toBeUndefined();

        const custom = fakeSelfCheck({ [onPath]: failed });
        const state = new ProgramGuardState();
        const checked = yield* withProgramSelfCheck(draftOn({ source: "custom", path: onPath }), {
          driver: "claude",
          pathProgram: desktop,
          selfCheck: custom.selfCheck,
        }).pipe(Effect.provideService(ProgramGuard, state));
        yield* settle;
        expect(checked.program?.selfCheck?.status).toBe("failed");
        expect(custom.runs).toEqual([onPath]);
        expect(state.rejections.size).toBe(0);
        NodeFS.rmSync(folder, { recursive: true, force: true });
      }).pipe(Effect.provideService(ProgramGuard, new ProgramGuardState())),
  );

  it.effect("drops a rejection once the preferred program changes", () =>
    Effect.gen(function* () {
      const { folder, desktop, onPath } = makePrograms();
      const { selfCheck } = fakeSelfCheck({ [desktop]: failed });
      yield* withProgramSelfCheck(draftOn({ source: "desktop", path: desktop }), {
        driver: "codex",
        pathProgram: onPath,
        selfCheck,
      });
      yield* settle;
      // An update in place gives the file a new size, so it is a new program to check.
      NodeFS.writeFileSync(desktop, "program, updated");
      const chosen = yield* chooseProgram(
        "codex",
        { binaryPath: desktop, source: "desktop" },
        desktop,
      );
      expect(chosen.program).toEqual({ binaryPath: desktop, source: "desktop" });
      expect(chosen.fallbackFrom).toBeUndefined();
      NodeFS.rmSync(folder, { recursive: true, force: true });
    }).pipe(Effect.provideService(ProgramGuard, new ProgramGuardState())),
  );

  it.effect("does not count a signed-out agent as a failed program", () =>
    Effect.gen(function* () {
      const { folder, desktop, onPath } = makePrograms();
      const { runs, selfCheck } = fakeSelfCheck({
        [desktop]: {
          status: "unverified",
          version: "2.0",
          reason: "signedOut",
          detail: "Codex is not signed in.",
        },
      });
      const checked = yield* withProgramSelfCheck(draftOn({ source: "desktop", path: desktop }), {
        driver: "codex",
        pathProgram: onPath,
        selfCheck,
      });
      yield* settle;
      expect(checked.program?.selfCheck?.status).toBe("unverified");
      expect(runs).toEqual([desktop]);
      NodeFS.rmSync(folder, { recursive: true, force: true });
    }).pipe(Effect.provideService(ProgramGuard, new ProgramGuardState())),
  );
});
