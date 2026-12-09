// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";

import {
  type ClaudeSettings,
  type CodexSettings,
  ProgramSelfCheckReason,
  type ServerProvider,
} from "@t3tools/contracts";
import {
  parseCliVersionResult,
  providerProbeEnvironment,
  resolveProviderProbeTimeoutMs,
} from "@t3tools/provider-core/server/snapshotProbe";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as CodexErrors from "effect-codex-app-server/errors";
import * as Schema from "effect/Schema";

import { claudeAuthStatus, probeClaudeCapabilities, runClaudeCommand } from "./ClaudeProvider.ts";
import { requestAllCodexModels, withCodexAppServerClient } from "./CodexProvider.ts";
import { resolveCodexLaunchArgs } from "./codexLaunchArgs.ts";
import {
  describeProgram,
  type DesktopProgramDriver,
  findPathProgram,
  type ResolvedProgram,
  resolveDesktopProgram,
} from "./desktopPrograms.ts";

/**
 * TCb: a program file not seen before must start, list models and open a silent session. A
 * preferred one that fails gives way to another copy on this machine that passes; with none,
 * it stays, since the network or the account may be at fault. Nothing is copied or downloaded.
 */
export type ProgramSelfCheck =
  | { readonly status: "passed"; readonly version: string | undefined }
  | {
      readonly status: "failed" | "unverified";
      readonly version: string | undefined;
      readonly reason: ProgramSelfCheckReason;
      readonly detail: string;
    };

type FailedSelfCheck = Exclude<ProgramSelfCheck, { readonly status: "passed" }>;

/** How long a failed or unverified answer is trusted before the program is checked again. */
export const SELF_CHECK_RETRY_AFTER = Duration.minutes(30);
/** How long a program that failed is passed over before it is given another try. */
export const FALLBACK_HOLD = Duration.hours(6);

class SelfCheckStepError extends Schema.TaggedError<SelfCheckStepError>()("SelfCheckStepError", {
  reason: ProgramSelfCheckReason,
  detail: Schema.String,
}) {}

const describeCause = (cause: unknown): string => {
  const text =
    cause instanceof Error ? cause.message : typeof cause === "string" ? cause : String(cause);
  return text.trim().slice(0, 300) || "Unknown error.";
};

const step =
  (reason: ProgramSelfCheckReason) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.mapError((cause) =>
        Cause.isTimeoutError(cause)
          ? new SelfCheckStepError({ reason: "timedOut", detail: describeCause(cause) })
          : new SelfCheckStepError({ reason, detail: describeCause(cause) }),
      ),
    );

const failure = (
  version: string | undefined,
  reason: ProgramSelfCheckReason,
  detail: string,
): FailedSelfCheck =>
  reason === "signedOut"
    ? { status: "unverified", version, reason, detail }
    : { status: "failed", version, reason, detail };

const isSelfCheckStepError = Schema.is(SelfCheckStepError);

/** Turns what went wrong in a self-check into its answer. */
const settleSelfCheck =
  (seen: { version?: string | undefined }) =>
  <E, R>(
    effect: Effect.Effect<ProgramSelfCheck, E, R>,
  ): Effect.Effect<ProgramSelfCheck, never, R> =>
    effect.pipe(
      Effect.catch((error) =>
        Effect.succeed(
          isSelfCheckStepError(error)
            ? failure(seen.version, error.reason, error.detail)
            : failure(seen.version, "failed", describeCause(error)),
        ),
      ),
    );

const isCodexSpawnError = Schema.is(CodexErrors.CodexAppServerSpawnError);

/** Codex: start `app-server`, read the account, list models, open an ephemeral thread. */
export const selfCheckCodexProgram = Effect.fn("selfCheckCodexProgram")(function* (
  settings: CodexSettings,
  environment: NodeJS.ProcessEnv,
) {
  const probeEnvironment = providerProbeEnvironment(environment);
  const timeoutMs = resolveProviderProbeTimeoutMs("codex", 20_000, probeEnvironment);
  const seen: { version?: string | undefined } = {};
  const run = Effect.gen(function* () {
    const opened = yield* withCodexAppServerClient({
      binaryPath: settings.binaryPath,
      homePath: settings.homePath,
      launchArgs: resolveCodexLaunchArgs(settings.launchArgs, probeEnvironment),
      cwd: process.cwd(),
      environment: probeEnvironment,
    }).pipe(
      Effect.mapError((cause) =>
        isCodexSpawnError(cause)
          ? new SelfCheckStepError({ reason: "notStarted", detail: describeCause(cause) })
          : cause,
      ),
      step("notStarted"),
    );
    seen.version = opened.initialize.userAgent.match(/\/([^\s]+)/)?.[1];
    const account = yield* opened.client.request("account/read", {}).pipe(step("failed"));
    if (!account.account && account.requiresOpenaiAuth) {
      return failure(seen.version, "signedOut", "Codex is not signed in.");
    }
    const models = yield* requestAllCodexModels(opened.client).pipe(step("noModels"));
    if (models.length === 0) {
      return failure(seen.version, "noModels", "Codex listed no models.");
    }
    // Ephemeral: the thread lives in memory only, and no message is sent on it.
    const started = yield* opened.client
      .request("thread/start", { ephemeral: true, cwd: process.cwd() })
      .pipe(step("noSession"));
    if (!started.thread.id) return failure(seen.version, "noSession", "Codex opened no thread.");
    if (!started.thread.ephemeral) {
      yield* Effect.logWarning("Codex self-check thread was not ephemeral.", {
        threadId: started.thread.id,
      });
    }
    return { status: "passed", version: seen.version } satisfies ProgramSelfCheck;
  });
  return yield* run.pipe(
    Effect.scoped,
    Effect.timeoutOption(Duration.millis(timeoutMs)),
    Effect.map((result) =>
      Option.getOrElse(result, (): ProgramSelfCheck =>
        failure(seen.version, "timedOut", `No answer within ${timeoutMs / 1_000}s.`),
      ),
    ),
    settleSelfCheck(seen),
  );
});

/** Claude: run `--version`, then start a session whose prompt never sends anything. */
export const selfCheckClaudeProgram = Effect.fn("selfCheckClaudeProgram")(function* (
  settings: ClaudeSettings,
  environment: NodeJS.ProcessEnv,
) {
  const seen: { version?: string | undefined } = {};
  const run = Effect.gen(function* () {
    const result = yield* runClaudeCommand(
      settings,
      ["--version"],
      providerProbeEnvironment(environment),
    ).pipe(step("notStarted"));
    seen.version = parseCliVersionResult(result) ?? undefined;
    if (result.code !== 0) {
      return failure(seen.version, "notStarted", `\`--version\` exited with code ${result.code}.`);
    }
    const capabilities = yield* probeClaudeCapabilities(
      settings,
      environment,
      undefined,
      false,
    ).pipe(step("noSession"));
    if (claudeAuthStatus(capabilities) === "unauthenticated") {
      return failure(seen.version, "signedOut", "Claude is not signed in.");
    }
    if (!capabilities.models?.length) {
      return failure(seen.version, "noModels", "Claude listed no models.");
    }
    return { status: "passed", version: seen.version } satisfies ProgramSelfCheck;
  });
  return yield* run.pipe(settleSelfCheck(seen));
});

/** A program file's size and modification time: a new version changes it, even in place. */
export const programFileStamp = (filePath: string): string | undefined => {
  try {
    const stat = NodeFS.statSync(filePath);
    return stat.isFile() ? `${stat.size}:${stat.mtimeMs}` : undefined;
  } catch {
    return undefined;
  }
};

interface ProgramRejection {
  readonly path: string;
  readonly stamp: string;
  readonly version: string | undefined;
  readonly reason: ProgramSelfCheckReason;
  readonly fallback: {
    readonly path: string;
    readonly stamp: string;
    readonly source: "desktop" | "default";
  };
  readonly until: number;
}

/** What the self-checks found, shared by every instance and the restart loop. */
export class ProgramGuardState {
  readonly checks = new Map<string, { readonly check: ProgramSelfCheck; readonly until: number }>();
  readonly lastPassed = new Map<DesktopProgramDriver, string>();
  readonly rejections = new Map<DesktopProgramDriver, ProgramRejection>();
  readonly searching = new Set<DesktopProgramDriver>();
}

export const ProgramGuard = Context.Reference<ProgramGuardState>("t3/provider/ProgramGuard", {
  defaultValue: () => new ProgramGuardState(),
});

export interface GuardedProgram {
  readonly program: ResolvedProgram;
  readonly fallbackFrom?: NonNullable<ServerProvider["program"]>["fallbackFrom"];
}

/**
 * The program an instance runs: the preferred one, unless it failed its self-check and another
 * program passed. A rejection lapses once the preferred program changes, the stand-in changes or
 * goes away, or the hold runs out.
 */
export const chooseProgram = Effect.fn("chooseProgram")(function* (
  driver: DesktopProgramDriver,
  preferred: ResolvedProgram,
  preferredPath: string | undefined,
): Effect.fn.Return<GuardedProgram> {
  if (preferred.source === "custom" || preferredPath === undefined) return { program: preferred };
  const state = yield* ProgramGuard;
  const rejection = state.rejections.get(driver);
  if (rejection === undefined) return { program: preferred };
  const now = yield* Clock.currentTimeMillis;
  if (
    rejection.path !== preferredPath ||
    programFileStamp(preferredPath) !== rejection.stamp ||
    programFileStamp(rejection.fallback.path) !== rejection.fallback.stamp ||
    now >= rejection.until
  ) {
    state.rejections.delete(driver);
    return { program: preferred };
  }
  return {
    // The stand-in is an absolute path, so it is run as typed rather than looked up again.
    program: { binaryPath: rejection.fallback.path, source: rejection.fallback.source },
    fallbackFrom: {
      path: rejection.path,
      ...(rejection.version === undefined ? {} : { version: rejection.version }),
      reason: rejection.reason,
    },
  };
});

const checkOnce = Effect.fn("checkOnce")(function* (
  driver: DesktopProgramDriver,
  programPath: string,
  selfCheck: (binaryPath: string) => Effect.Effect<ProgramSelfCheck>,
): Effect.fn.Return<ProgramSelfCheck | undefined> {
  const stamp = programFileStamp(programPath);
  if (stamp === undefined) return undefined;
  const state = yield* ProgramGuard;
  const key = `${programPath}\0${stamp}`;
  const known = state.checks.get(key);
  const now = yield* Clock.currentTimeMillis;
  if (known !== undefined && now < known.until) return known.check;
  const check = yield* selfCheck(programPath);
  state.checks.set(key, {
    check,
    until:
      check.status === "passed"
        ? Number.POSITIVE_INFINITY
        : (yield* Clock.currentTimeMillis) + Duration.toMillis(SELF_CHECK_RETRY_AFTER),
  });
  if (check.status === "passed") state.lastPassed.set(driver, programPath);
  yield* Effect.logInfo("agent program self-check", {
    driver,
    program: programPath,
    status: check.status,
    version: check.version,
    ...(check.status === "passed" ? {} : { reason: check.reason, detail: check.detail }),
  });
  return check;
});

/** Looks for another program on this machine that passes, and runs it in the failed one's place. */
const findStandIn = Effect.fn("findStandIn")(function* (input: {
  readonly driver: DesktopProgramDriver;
  readonly failedPath: string;
  readonly failed: FailedSelfCheck;
  readonly pathProgram: string | undefined;
  readonly selfCheck: (binaryPath: string) => Effect.Effect<ProgramSelfCheck>;
}) {
  const state = yield* ProgramGuard;
  const candidates = [state.lastPassed.get(input.driver), input.pathProgram].filter(
    (candidate, index, all): candidate is string =>
      candidate !== undefined &&
      candidate !== input.failedPath &&
      all.indexOf(candidate) === index &&
      programFileStamp(candidate) !== undefined,
  );
  for (const candidate of candidates) {
    const check = yield* checkOnce(input.driver, candidate, input.selfCheck);
    const stamp = programFileStamp(candidate);
    const failedStamp = programFileStamp(input.failedPath);
    if (check?.status !== "passed" || stamp === undefined || failedStamp === undefined) continue;
    state.rejections.set(input.driver, {
      path: input.failedPath,
      stamp: failedStamp,
      version: input.failed.version,
      reason: input.failed.reason,
      fallback: {
        path: candidate,
        stamp,
        source: candidate === input.pathProgram ? "default" : "desktop",
      },
      until: (yield* Clock.currentTimeMillis) + Duration.toMillis(FALLBACK_HOLD),
    });
    yield* Effect.logWarning("agent program failed its self-check; switching to another copy", {
      driver: input.driver,
      failed: input.failedPath,
      reason: input.failed.reason,
      standIn: candidate,
    });
    return;
  }
  yield* Effect.logWarning("agent program failed its self-check; no other copy passed", {
    driver: input.driver,
    failed: input.failedPath,
    reason: input.failed.reason,
    tried: candidates,
  });
});

/**
 * Adds the self-check of the program in use to a status snapshot, checking it first when this
 * file was not checked yet. A preferred program that fails sends a search for a stand-in to the
 * background; the restart loop moves instances over once one is found. A stand-in that fails
 * lifts its rejection, so instances go back to the preferred program.
 */
export const withProgramSelfCheck = Effect.fn("withProgramSelfCheck")(function* <
  Draft extends { readonly enabled: boolean; readonly program?: ServerProvider["program"] },
>(
  draft: Draft,
  input: {
    readonly driver: DesktopProgramDriver;
    readonly pathProgram: string | undefined;
    readonly selfCheck: (binaryPath: string) => Effect.Effect<ProgramSelfCheck>;
  },
): Effect.fn.Return<Draft> {
  const program = draft.program;
  if (program === undefined || !draft.enabled) return draft;
  const check = yield* checkOnce(input.driver, program.path, input.selfCheck);
  if (check === undefined) return draft;
  const state = yield* ProgramGuard;
  if (check.status === "failed" && program.source !== "custom") {
    if (program.fallbackFrom !== undefined) {
      state.rejections.delete(input.driver);
    } else if (!state.searching.has(input.driver)) {
      state.searching.add(input.driver);
      yield* findStandIn({
        driver: input.driver,
        failedPath: program.path,
        failed: check,
        pathProgram: input.pathProgram,
        selfCheck: input.selfCheck,
      }).pipe(
        Effect.ensuring(Effect.sync(() => state.searching.delete(input.driver))),
        Effect.forkDetach,
      );
    }
  }
  return {
    ...draft,
    program: {
      ...program,
      selfCheck:
        check.status === "passed"
          ? { status: "passed" }
          : { status: check.status, reason: check.reason, detail: check.detail },
    },
  };
});

/**
 * Whether an instance should be rebuilt to follow the self-checks: its program was just rejected
 * and a stand-in found, or it runs a stand-in whose rejection has lapsed.
 */
export const programGuardWantsRestart = (
  state: ProgramGuardState,
  driver: DesktopProgramDriver,
  program: ServerProvider["program"],
  now: number,
): boolean => {
  if (program === undefined || program.source === "custom") return false;
  const rejection = state.rejections.get(driver);
  const active = rejection !== undefined && now < rejection.until;
  if (program.fallbackFrom !== undefined) {
    return !active || rejection.fallback.path !== program.path;
  }
  return active && rejection.path === program.path;
};

/**
 * The program an instance is built on, what settings show for it, and the PATH program a failed
 * preferred one may fall back to. `expand` turns a leading ~ into the home folder.
 */
export const resolveGuardedProgram = Effect.fn("resolveGuardedProgram")(function* (
  driver: DesktopProgramDriver,
  binaryPath: string,
  environment: NodeJS.ProcessEnv,
  expand: (binaryPath: string) => string,
) {
  const preferred = yield* resolveDesktopProgram(driver, binaryPath);
  const preferredInfo = yield* describeProgram(
    { ...preferred, binaryPath: expand(preferred.binaryPath) },
    environment,
  );
  const guarded = yield* chooseProgram(driver, preferred, preferredInfo?.path);
  const programInfo: ServerProvider["program"] =
    guarded.fallbackFrom === undefined
      ? preferredInfo
      : {
          source: guarded.program.source,
          path: guarded.program.binaryPath,
          fallbackFrom: guarded.fallbackFrom,
        };
  const pathProgram =
    preferred.source === "custom" ? undefined : yield* findPathProgram(driver, environment);
  return { program: guarded.program, programInfo, pathProgram };
});
