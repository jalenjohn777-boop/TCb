// @effect-diagnostics nodeBuiltinImport:off - The tests need Windows and POSIX path rules on any host.
import * as NodePath from "node:path";

import { describe, expect, it } from "@effect/vitest";

import { mapImportPath, type ImportPathMappingOptions } from "./importPathMappings.ts";

const windows: ImportPathMappingOptions = {
  resolve: (input) => NodePath.win32.resolve(input),
  separator: "\\",
  caseFold: true,
};
const posix: ImportPathMappingOptions = {
  resolve: (input) => NodePath.posix.resolve("/", input),
  separator: "/",
  caseFold: false,
};

describe("mapImportPath", () => {
  const moved = [
    {
      from: "C:\\Users\\me\\Documents\\Codex\\2026-10-11\\old-chat",
      to: "C:\\Users\\me\\Documents\\ChatGPT\\新项目",
    },
  ];

  it("maps the old folder itself and folders inside it", () => {
    expect(
      mapImportPath("C:\\Users\\me\\Documents\\Codex\\2026-10-11\\old-chat", moved, windows),
    ).toBe("C:\\Users\\me\\Documents\\ChatGPT\\新项目");
    expect(
      mapImportPath(
        "C:\\Users\\me\\Documents\\Codex\\2026-10-11\\old-chat\\client",
        moved,
        windows,
      ),
    ).toBe("C:\\Users\\me\\Documents\\ChatGPT\\新项目\\client");
  });

  it("ignores case, slash style and trailing separators on Windows", () => {
    expect(mapImportPath("c:/users/ME/documents/codex/2026-10-11/OLD-CHAT/", moved, windows)).toBe(
      "C:\\Users\\me\\Documents\\ChatGPT\\新项目",
    );
  });

  it("leaves sibling folders that only share a name prefix alone", () => {
    expect(
      mapImportPath("C:\\Users\\me\\Documents\\Codex\\2026-10-11\\old-chat2", moved, windows),
    ).toBeNull();
    expect(mapImportPath("C:\\Users\\me\\Documents\\Codex", moved, windows)).toBeNull();
  });

  it("prefers the longest matching old folder", () => {
    const mappings = [
      { from: "/old", to: "/new" },
      { from: "/old/app", to: "/apps/app" },
    ];
    expect(mapImportPath("/old/app/src", mappings, posix)).toBe("/apps/app/src");
    expect(mapImportPath("/old/lib", mappings, posix)).toBe("/new/lib");
  });

  it("keeps case on POSIX", () => {
    expect(mapImportPath("/Old/app", [{ from: "/old", to: "/new" }], posix)).toBeNull();
  });

  it("skips blank mappings and ones whose new folder sits inside the old one", () => {
    const mappings = [
      { from: "", to: "/new" },
      { from: "/old", to: "" },
      { from: "/old", to: "/old/nested" },
      { from: "/old", to: "/old" },
    ];
    expect(mapImportPath("/old/app", mappings, posix)).toBeNull();
  });

  it("does not map an already mapped path again", () => {
    const once = mapImportPath("/old/app", [{ from: "/old", to: "/new" }], posix);
    expect(once).toBe("/new/app");
    expect(mapImportPath(once!, [{ from: "/old", to: "/new" }], posix)).toBeNull();
  });
});
