// @effect-diagnostics nodeBuiltinImport:off
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import * as HostProcess from "@t3tools/shared/HostProcess";
import { SpawnExecutableResolution } from "@t3tools/shared/shell";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";

/**
 * TCb: Codex and Claude desktop each ship their own copy of the agent's command-line program,
 * kept current by the desktop app. An instance left on the default binary uses that copy when
 * the desktop app is installed, and the program found on PATH otherwise. A path the user typed
 * is always kept.
 */
export type DesktopProgramDriver = "codex" | "claude";

const DEFAULT_BINARY: Record<DesktopProgramDriver, string> = { codex: "codex", claude: "claude" };

export const usesDefaultBinary = (driver: DesktopProgramDriver, binaryPath: string): boolean =>
  ["", DEFAULT_BINARY[driver]].includes(binaryPath.trim());

/** Reads of the machine, swapped out in tests. */
export interface DesktopProgramProbe {
  /** Runs `reg.exe` with these arguments; undefined when it fails. */
  readonly queryRegistry: (args: ReadonlyArray<string>) => Promise<string | undefined>;
  readonly listDirectory: (directory: string) => ReadonlyArray<string>;
  readonly isFile: (filePath: string) => boolean;
}

const REGISTRY_TIMEOUT_MS = 5_000;

const nodeProbe: DesktopProgramProbe = {
  queryRegistry: (args) =>
    new Promise((resolve) => {
      NodeChildProcess.execFile(
        "reg.exe",
        [...args],
        { timeout: REGISTRY_TIMEOUT_MS, windowsHide: true },
        (error, stdout) => resolve(error ? undefined : stdout),
      );
    }),
  listDirectory: (directory) => {
    try {
      return NodeFS.readdirSync(directory);
    } catch {
      return [];
    }
  },
  isFile: (filePath) => {
    try {
      return NodeFS.statSync(filePath).isFile();
    } catch {
      return false;
    }
  },
};

export const DesktopProgramProbe = Context.Reference<DesktopProgramProbe>(
  "server/provider/DesktopProgramProbe",
  { defaultValue: () => nodeProbe },
);

/** Orders dotted versions such as `26.1201.5006.0` or `2.1.335`, newest first. */
export function compareVersionsDescending(left: string, right: string): number {
  const parts = (version: string) =>
    version.split(/[.-]/u).map((part) => Number.parseInt(part, 10));
  const a = parts(left);
  const b = parts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (b[index] || 0) - (a[index] || 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

const PACKAGE_REPOSITORY =
  "HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages";
/** The Codex desktop package, not its `OpenAI.CodexPrimaryRuntime…` companions. */
const CODEX_PACKAGE_KEY = /\\(OpenAI\.Codex_(\d+(?:\.\d+)*)_[^\\\s]+)\s*$/u;
const PACKAGE_ROOT_VALUE = /^\s*PackageRootFolder\s+REG_\w+\s+(.+?)\s*$/mu;
const CODEX_PROGRAM = ["app", "resources", "codex.exe"] as const;

/** Codex desktop package keys in `reg query … /f OpenAI.Codex_ /k` output, newest first. */
export function codexPackageKeys(output: string): ReadonlyArray<string> {
  return output
    .split(/\r?\n/u)
    .flatMap((line) => {
      const match = CODEX_PACKAGE_KEY.exec(line.trim());
      return match ? [{ key: line.trim(), version: match[2]! }] : [];
    })
    .toSorted((a, b) => compareVersionsDescending(a.version, b.version))
    .map((entry) => entry.key);
}

export const packageRootFolder = (output: string): string | undefined =>
  PACKAGE_ROOT_VALUE.exec(output)?.[1];

async function findCodexDesktopProgram(probe: DesktopProgramProbe): Promise<string | undefined> {
  const keys = await probe.queryRegistry([
    "query",
    PACKAGE_REPOSITORY,
    "/f",
    "OpenAI.Codex_",
    "/k",
  ]);
  if (keys === undefined) return undefined;
  // A package being replaced can be listed before its folder is gone; take the newest that exists.
  for (const key of codexPackageKeys(keys)) {
    const values = await probe.queryRegistry(["query", key, "/v", "PackageRootFolder"]);
    const root = values === undefined ? undefined : packageRootFolder(values);
    if (root === undefined) continue;
    const program = NodePath.win32.join(root, ...CODEX_PROGRAM);
    if (probe.isFile(program)) return program;
  }
  return undefined;
}

/** `%APPDATA%\Claude\claude-code\<version>\<build>\claude.exe`, newest version first. */
function findClaudeDesktopProgram(
  probe: DesktopProgramProbe,
  environment: NodeJS.ProcessEnv,
): string | undefined {
  const appData = environment.APPDATA?.trim();
  if (!appData) return undefined;
  const root = NodePath.win32.join(appData, "Claude", "claude-code");
  const versions = probe
    .listDirectory(root)
    .filter((name) => /^\d+(?:\.\d+)*$/u.test(name))
    .toSorted(compareVersionsDescending);
  for (const version of versions) {
    const versionDirectory = NodePath.win32.join(root, version);
    for (const build of probe.listDirectory(versionDirectory).toSorted()) {
      const program = NodePath.win32.join(versionDirectory, build, "claude.exe");
      if (probe.isFile(program)) return program;
    }
  }
  return undefined;
}

/** The program the desktop app ships, or undefined when it is not installed (or not Windows). */
export const findDesktopProgram = Effect.fn("findDesktopProgram")(function* (
  driver: DesktopProgramDriver,
): Effect.fn.Return<string | undefined> {
  if ((yield* HostProcess.Platform) !== "win32") return undefined;
  const probe = yield* DesktopProgramProbe;
  const environment = yield* HostProcess.Environment;
  return driver === "codex"
    ? yield* Effect.promise(() => findCodexDesktopProgram(probe))
    : findClaudeDesktopProgram(probe, environment);
});

export interface ResolvedProgram {
  readonly binaryPath: string;
  /**
   * "desktop": the desktop app's copy; "default": the default name, looked up on PATH because no
   * desktop app was found; "custom": a path typed in settings, never replaced.
   */
  readonly source: "desktop" | "default" | "custom";
}

/** The binary an instance runs: the desktop app's copy for a default binary, when present. */
export const resolveDesktopProgram = Effect.fn("resolveDesktopProgram")(function* (
  driver: DesktopProgramDriver,
  binaryPath: string,
): Effect.fn.Return<ResolvedProgram> {
  if (!usesDefaultBinary(driver, binaryPath)) return { binaryPath, source: "custom" };
  const desktop = yield* findDesktopProgram(driver);
  return desktop === undefined
    ? { binaryPath, source: "default" }
    : { binaryPath: desktop, source: "desktop" };
});

export interface ProgramDescription {
  readonly source: ResolvedProgram["source"];
  readonly path: string;
}

/** What settings show for the program: a bare name becomes the file PATH finds, when it does. */
export const describeProgram = Effect.fn("describeProgram")(function* (
  resolved: ResolvedProgram,
  environment: NodeJS.ProcessEnv,
): Effect.fn.Return<ProgramDescription | undefined> {
  const platform = yield* HostProcess.Platform;
  const resolveExecutable = yield* SpawnExecutableResolution;
  const found =
    resolved.source === "desktop"
      ? resolved.binaryPath
      : yield* Effect.promise(async () => {
          try {
            return await resolveExecutable(resolved.binaryPath, platform, environment);
          } catch {
            return undefined;
          }
        });
  const path = (found ?? resolved.binaryPath).trim();
  return path ? { source: resolved.source, path } : undefined;
});

/**
 * Whether an instance should be rebuilt for the desktop program found now: its desktop copy was
 * replaced or removed, or a desktop app appeared for an instance on the default binary.
 */
export const desktopProgramChanged = (
  program: ProgramDescription | undefined,
  desktopNow: string | undefined,
): boolean => {
  switch (program?.source) {
    case "desktop":
      return desktopNow !== program.path;
    case "default":
      return desktopNow !== undefined;
    default:
      return false;
  }
};

/** The program the default name finds on PATH, if any: where a failed desktop copy can fall back. */
export const findPathProgram = Effect.fn("findPathProgram")(function* (
  driver: DesktopProgramDriver,
  environment: NodeJS.ProcessEnv,
): Effect.fn.Return<string | undefined> {
  const found = yield* describeProgram(
    { binaryPath: DEFAULT_BINARY[driver], source: "default" },
    environment,
  );
  return found === undefined || found.path === DEFAULT_BINARY[driver] ? undefined : found.path;
});
