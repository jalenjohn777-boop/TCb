/**
 * Shows "TCb" for upstream's "T3 Code" without editing upstream sources or catalogs. GT hashes
 * English source text at runtime in dev, so dev rewrites only catalog values; builds embed the
 * hashes first, so finished chunks can be rewritten too.
 */

export const UPSTREAM_BRAND_NAME = "T3 Code";
export const TCB_BRAND_NAME = "TCb";

const TRANSLATION_CATALOG = /[\\/]i18n[\\/]translations[\\/][^\\/]+\.json$/;

// Attribution such as "fork of T3 Code" or "基于 T3 Code" must keep naming the upstream project.
const UPSTREAM_BRAND_MENTION = /(?<!fork of |基于 )T3 Code/g;

export function rebrandText(text: string): string {
  return text.includes(UPSTREAM_BRAND_NAME)
    ? text.replace(UPSTREAM_BRAND_MENTION, TCB_BRAND_NAME)
    : text;
}

interface BrandPlugin {
  readonly name: string;
  readonly enforce?: "pre" | "post";
  readonly apply?: "build" | "serve";
  transform?: (code: string, id: string) => { code: string; map: null } | null;
  renderChunk?: (code: string) => { code: string; map: null } | null;
  transformIndexHtml?: { order: "post"; handler: (html: string) => string };
}

/**
 * Rewrites translation catalog values and the HTML shell (title, splash text) in dev and build.
 * Catalog keys are hashes, so they never match.
 */
export function tcbTranslationCatalogPlugin(): BrandPlugin {
  return {
    name: "tcb:translation-catalog-brand",
    enforce: "pre",
    transform(code, id) {
      const path = id.split("?")[0] ?? id;
      if (!TRANSLATION_CATALOG.test(path)) return null;
      const next = rebrandText(code);
      return next === code ? null : { code: next, map: null };
    },
    transformIndexHtml: { order: "post", handler: rebrandText },
  };
}

/**
 * The desktop main process bundle (`vp pack`, Rolldown): rewrites only its translation catalogs.
 * Its English source text stays, because GT hashes that text at runtime.
 */
export function tcbDesktopCatalogPlugin(): {
  readonly name: string;
  transform: (code: string, id: string) => { code: string; map: null } | null;
} {
  const { transform } = tcbTranslationCatalogPlugin();
  return { name: "tcb:desktop-catalog-brand", transform: transform! };
}

/** Rewrites finished build chunks, after the GT compiler has hashed the English source text. */
export function tcbBuiltChunkPlugin(): BrandPlugin {
  return {
    name: "tcb:built-chunk-brand",
    enforce: "post",
    apply: "build",
    renderChunk(code) {
      const next = rebrandText(code);
      return next === code ? null : { code: next, map: null };
    },
  };
}
