import { describe, expect, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";

import {
  codexPackageKeys,
  compareVersionsDescending,
  DesktopProgramProbe,
  desktopProgramChanged,
  findDesktopProgram,
  packageRootFolder,
  resolveDesktopProgram,
} from "./desktopPrograms.ts";

const REPOSITORY =
  "HKEY_CURRENT_USER\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages";
const OLD_PACKAGE = "OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0";
const NEW_PACKAGE = "OpenAI.Codex_26.1210.12.0_x64__2p2nqsd0c76g0";
const RUNTIME_PACKAGE = "OpenAI.CodexPrimaryRuntime.v26-1205-35-0_26.1205.35.0_x64__3k8sg7r9htsxt";
const WINDOWS_APPS = "C:\\Program Files\\WindowsApps";
const APPDATA = "C:\\Users\\me\\AppData\\Roaming";

const keyListing = [
  "",
  `${REPOSITORY}\\${OLD_PACKAGE}`,
  `${REPOSITORY}\\${RUNTIME_PACKAGE}`,
  `${REPOSITORY}\\${NEW_PACKAGE}`,
  "",
  "搜索结束: 找到 3 匹配。",
].join("\r\n");

const rootValue = (name: string) =>
  `\r\n${REPOSITORY}\\${name}\r\n    PackageRootFolder    REG_SZ    ${WINDOWS_APPS}\\${name}\r\n\r\n`;

/** A machine whose registry, folders and files are these. */
const fakeProbe = (machine: {
  readonly registry?: Readonly<Record<string, string>>;
  readonly directories?: Readonly<Record<string, ReadonlyArray<string>>>;
  readonly files?: ReadonlyArray<string>;
}): DesktopProgramProbe => ({
  queryRegistry: async (args) => {
    if (args[3] === "OpenAI.Codex_") return machine.registry?.keys;
    return machine.registry?.[args[1]!.split("\\").at(-1)!];
  },
  listDirectory: (directory) => machine.directories?.[directory] ?? [],
  isFile: (filePath) => machine.files?.includes(filePath) ?? false,
});

const onWindows = <A, E, R>(effect: Effect.Effect<A, E, R>, probe: DesktopProgramProbe) =>
  effect.pipe(
    Effect.provideService(DesktopProgramProbe, probe),
    Effect.provideService(HostProcess.Platform, "win32"),
    Effect.provideService(HostProcess.Environment, { APPDATA }),
  );

const codexProgram = (name: string) => `${WINDOWS_APPS}\\${name}\\app\\resources\\codex.exe`;
const claudeRoot = `${APPDATA}\\Claude\\claude-code`;

describe("desktop programs", () => {
  it("orders versions newest first", () => {
    expect(["2.1.99", "2.1.335", "2.2.0"].toSorted(compareVersionsDescending)).toEqual([
      "2.2.0",
      "2.1.335",
      "2.1.99",
    ]);
  });

  it("reads the Codex desktop packages from the registry, newest first", () => {
    expect(codexPackageKeys(keyListing)).toEqual([
      `${REPOSITORY}\\${NEW_PACKAGE}`,
      `${REPOSITORY}\\${OLD_PACKAGE}`,
    ]);
    expect(packageRootFolder(rootValue(OLD_PACKAGE))).toBe(`${WINDOWS_APPS}\\${OLD_PACKAGE}`);
  });

  it.effect("takes the newest Codex package whose program is still there", () =>
    Effect.gen(function* () {
      const registry = {
        keys: keyListing,
        [OLD_PACKAGE]: rootValue(OLD_PACKAGE),
        [NEW_PACKAGE]: rootValue(NEW_PACKAGE),
      };
      const both = fakeProbe({
        registry,
        files: [codexProgram(OLD_PACKAGE), codexProgram(NEW_PACKAGE)],
      });
      expect(yield* onWindows(findDesktopProgram("codex"), both)).toBe(codexProgram(NEW_PACKAGE));

      // An update still being installed: the new package is listed, its folder not ready yet.
      const oldOnly = fakeProbe({ registry, files: [codexProgram(OLD_PACKAGE)] });
      expect(yield* onWindows(findDesktopProgram("codex"), oldOnly)).toBe(
        codexProgram(OLD_PACKAGE),
      );

      const none = fakeProbe({});
      expect(yield* onWindows(findDesktopProgram("codex"), none)).toBeUndefined();
    }),
  );

  it.effect("takes the newest Claude desktop version that holds a program", () =>
    Effect.gen(function* () {
      const newest = `${claudeRoot}\\2.1.340\\a1\\claude.exe`;
      const current = `${claudeRoot}\\2.1.335\\b4d854cb6e07\\claude.exe`;
      const probe = fakeProbe({
        directories: {
          [claudeRoot]: ["2.1.99", "2.1.335", "2.1.340", "notes"],
          [`${claudeRoot}\\2.1.99`]: ["c3"],
          [`${claudeRoot}\\2.1.335`]: ["b4d854cb6e07"],
          [`${claudeRoot}\\2.1.340`]: ["a1"],
        },
        files: [`${claudeRoot}\\2.1.99\\c3\\claude.exe`, current],
      });
      // 2.1.340 is still being unpacked, so 2.1.335 is used.
      expect(yield* onWindows(findDesktopProgram("claude"), probe)).toBe(current);

      const updated = fakeProbe({
        directories: {
          [claudeRoot]: ["2.1.335", "2.1.340"],
          [`${claudeRoot}\\2.1.335`]: ["b4d854cb6e07"],
          [`${claudeRoot}\\2.1.340`]: ["a1"],
        },
        files: [current, newest],
      });
      expect(yield* onWindows(findDesktopProgram("claude"), updated)).toBe(newest);
    }),
  );

  it.effect("looks for nothing outside Windows", () =>
    Effect.gen(function* () {
      const probe = fakeProbe({ files: [codexProgram(NEW_PACKAGE)] });
      const found = yield* findDesktopProgram("codex").pipe(
        Effect.provideService(DesktopProgramProbe, probe),
        Effect.provideService(HostProcess.Platform, "darwin"),
      );
      expect(found).toBeUndefined();
    }),
  );

  it.effect("replaces only the default binary", () =>
    Effect.gen(function* () {
      const current = `${claudeRoot}\\2.1.335\\b4d854cb6e07\\claude.exe`;
      const probe = fakeProbe({
        directories: {
          [claudeRoot]: ["2.1.335"],
          [`${claudeRoot}\\2.1.335`]: ["b4d854cb6e07"],
        },
        files: [current],
      });
      for (const binaryPath of ["", "claude", " claude "]) {
        expect(yield* onWindows(resolveDesktopProgram("claude", binaryPath), probe)).toEqual({
          binaryPath: current,
          source: "desktop",
        });
      }
      expect(
        yield* onWindows(resolveDesktopProgram("claude", "D:\\tools\\claude.exe"), probe),
      ).toEqual({ binaryPath: "D:\\tools\\claude.exe", source: "custom" });
      expect(yield* onWindows(resolveDesktopProgram("claude", "claude"), fakeProbe({}))).toEqual({
        binaryPath: "claude",
        source: "default",
      });
    }),
  );

  it("rebuilds only for a desktop program that changed or appeared", () => {
    const old = codexProgram(OLD_PACKAGE);
    const next = codexProgram(NEW_PACKAGE);
    expect(desktopProgramChanged({ source: "desktop", path: old }, old)).toBe(false);
    expect(desktopProgramChanged({ source: "desktop", path: old }, next)).toBe(true);
    expect(desktopProgramChanged({ source: "desktop", path: old }, undefined)).toBe(true);
    expect(
      desktopProgramChanged({ source: "default", path: "C:\\bin\\codex.exe" }, undefined),
    ).toBe(false);
    expect(desktopProgramChanged({ source: "default", path: "C:\\bin\\codex.exe" }, next)).toBe(
      true,
    );
    expect(desktopProgramChanged({ source: "custom", path: "D:\\codex.exe" }, next)).toBe(false);
    expect(desktopProgramChanged(undefined, next)).toBe(false);
  });
});
