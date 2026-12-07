import type { ImportPathMapping } from "@t3tools/contracts";

export interface ImportPathMappingOptions {
  /** Turns a stored or recorded path into an absolute one, the way the scanner resolves session cwds. */
  readonly resolve: (input: string) => string;
  readonly separator: string;
  /** Windows paths compare without case. */
  readonly caseFold: boolean;
}

export const samePathMappings = (
  left: ReadonlyArray<ImportPathMapping>,
  right: ReadonlyArray<ImportPathMapping>,
) =>
  left.length === right.length &&
  left.every(
    (mapping, index) => mapping.from === right[index]?.from && mapping.to === right[index]?.to,
  );

const trimSeparators = (value: string, separator: string) => {
  let end = value.length;
  // Keep a root such as `C:\` or `/` whole.
  while (end > 1 && value[end - 1] === separator && value[end - 2] !== ":") end -= 1;
  return value.slice(0, end);
};

const isWithin = (target: string, folder: string, options: ImportPathMappingOptions) => {
  const fold = (value: string) => (options.caseFold ? value.toLowerCase() : value);
  if (fold(target.slice(0, folder.length)) !== fold(folder)) return false;
  return (
    target.length === folder.length ||
    folder.endsWith(options.separator) ||
    target[folder.length] === options.separator
  );
};

/**
 * TCb: rewrites a chat's folder when a project has moved. `cwd` inside a mapping's `from` keeps its
 * place under `to`; the longest matching `from` wins. Mappings whose `to` sits inside their `from`
 * are ignored, since applying them twice would nest the path again. Returns null when none match.
 */
export function mapImportPath(
  cwd: string,
  mappings: ReadonlyArray<ImportPathMapping>,
  options: ImportPathMappingOptions,
): string | null {
  const target = trimSeparators(options.resolve(cwd), options.separator);
  let best: { readonly from: string; readonly to: string } | null = null;
  for (const mapping of mappings) {
    if (mapping.from.length === 0 || mapping.to.length === 0) continue;
    const from = trimSeparators(options.resolve(mapping.from), options.separator);
    const to = trimSeparators(options.resolve(mapping.to), options.separator);
    if (isWithin(to, from, options)) continue;
    if (!isWithin(target, from, options)) continue;
    if (best === null || from.length > best.from.length) best = { from, to };
  }
  if (best === null) return null;
  const rest = target.slice(best.from.length).replace(/^[\\/]+/, "");
  return rest.length === 0
    ? best.to
    : `${trimSeparators(best.to, options.separator)}${options.separator}${rest}`;
}
