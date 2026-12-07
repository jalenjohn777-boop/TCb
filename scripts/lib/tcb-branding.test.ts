import { describe, expect, it } from "vite-plus/test";

import {
  rebrandText,
  tcbBuiltChunkPlugin,
  tcbDesktopCatalogPlugin,
  tcbTranslationCatalogPlugin,
} from "./tcb-branding.ts";

describe("rebrandText", () => {
  it("replaces every product mention", () => {
    expect(rebrandText("Manage T3 Code updates. T3 Code signs out.")).toBe(
      "Manage TCb updates. TCb signs out.",
    );
    expect(rebrandText("请在系统设置中授予 T3 Code 完全磁盘访问权限")).toBe(
      "请在系统设置中授予 TCb 完全磁盘访问权限",
    );
  });

  it("keeps attribution to the upstream project", () => {
    expect(rebrandText("an unofficial fork of T3 Code")).toBe("an unofficial fork of T3 Code");
    expect(rebrandText("基于 T3 Code 源码")).toBe("基于 T3 Code 源码");
  });

  it("leaves identifiers and unrelated text alone", () => {
    const text = 'const T3Code = "t3code"; fetch("https://t3.codes")';
    expect(rebrandText(text)).toBe(text);
  });
});

describe("tcbTranslationCatalogPlugin", () => {
  const plugin = tcbTranslationCatalogPlugin();

  it("rewrites catalog values but not keys", () => {
    const catalog =
      '{"58340a699c9ec941":"管理 T3 Code 更新。","e059497cb4d3306a":[["machine"]," 上的 T3 Code"]}';
    const result = plugin.transform?.(
      catalog,
      "C:\\repo\\apps\\web\\src\\i18n\\translations\\zh.json",
    );
    expect(result?.code).toBe(
      '{"58340a699c9ec941":"管理 TCb 更新。","e059497cb4d3306a":[["machine"]," 上的 TCb"]}',
    );
    expect(JSON.parse(result?.code ?? "")).toBeTruthy();
  });

  it("ignores source modules, whose English text GT hashes at runtime in dev", () => {
    expect(plugin.transform?.("<T>T3 Code</T>", "/repo/apps/web/src/App.tsx")).toBeNull();
  });

  it("rewrites the HTML shell", () => {
    expect(plugin.transformIndexHtml?.handler("<title>T3 Code</title>")).toBe("<title>TCb</title>");
  });
});

describe("tcbBuiltChunkPlugin", () => {
  it("only runs in builds, after the GT compiler", () => {
    const plugin = tcbBuiltChunkPlugin();
    expect(plugin.apply).toBe("build");
    expect(plugin.enforce).toBe("post");
    expect(plugin.renderChunk?.('"T3 Code"')?.code).toBe('"TCb"');
    expect(plugin.renderChunk?.('"other"')).toBeNull();
  });
});

describe("tcbDesktopCatalogPlugin", () => {
  it("rewrites desktop catalogs only, as a plain Rolldown plugin", () => {
    const plugin = tcbDesktopCatalogPlugin();
    expect(Object.keys(plugin).sort()).toEqual(["name", "transform"]);
    expect(
      plugin.transform('{"a1":"退出 T3 Code"}', "/repo/apps/desktop/src/i18n/translations/zh.json")
        ?.code,
    ).toBe('{"a1":"退出 TCb"}');
    expect(plugin.transform('m("Quit T3 Code")', "/repo/apps/desktop/src/main.ts")).toBeNull();
  });
});
