// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

/** TCb: where a delegated subagent may write. It may read anything. */
export interface SubagentConfinement {
  readonly roots: ReadonlyArray<string>;
  /** The project's own checkout, when the subagent works in a worktree of it. */
  readonly protectedRoot: string | null;
}

const isWithin = (path: string, root: string): boolean => {
  const relative = NodePath.relative(root, path);
  return (
    relative === "" ||
    (relative !== ".." &&
      !relative.startsWith(`..${NodePath.sep}`) &&
      !NodePath.isAbsolute(relative))
  );
};

/** The path with symlinks in its existing part followed, so a link cannot lead a write outside. */
function followLinks(path: string): string {
  const missing: Array<string> = [];
  for (let candidate = path; ;) {
    try {
      return NodePath.join(NodeFS.realpathSync.native(candidate), ...missing);
    } catch {
      const parent = NodePath.dirname(candidate);
      if (parent === candidate) return path;
      missing.unshift(NodePath.basename(candidate));
      candidate = parent;
    }
  }
}

/** Git Bash writes `C:\x` as `/c/x`. */
const nativePath = (path: string): string =>
  NodePath.sep === "\\" ? path.replace(/^\/([a-z])(?=\/|$)/i, "$1:") : path;

export function subagentMayWrite(
  confinement: SubagentConfinement,
  path: string,
  cwd = confinement.roots[0] ?? "",
): boolean {
  const target = followLinks(NodePath.resolve(cwd, nativePath(path)));
  return [...confinement.roots, NodeOS.tmpdir()].some((root) =>
    isWithin(target, followLinks(NodePath.resolve(root))),
  );
}

const GIT_CALL =
  /(?:^|[\s;&|("'])git(?:\.exe)?(?<globals>(?:\s+(?:-C|-c|--git-dir|--work-tree)(?:\s+|=)(?:"[^"]*"|'[^']*'|\S+)|\s+--?[\w-]+(?:=\S+)?)*)\s+(?<command>[a-z][a-z-]*)(?<rest>[^\n;&|]*)/gi;
const GIT_ELSEWHERE =
  /(?:-C|--git-dir|--work-tree)(?:\s+|=)(?:"(?<double>[^"]*)"|'(?<single>[^']*)'|(?<bare>\S+))/g;
const GIT_READS = new Set(
  "blame cat-file describe diff for-each-ref grep log ls-files ls-tree merge-base rev-list rev-parse shortlog show status".split(
    " ",
  ),
);
const WRITES =
  /(?:^|[\s(])(?:rm|mv|del|erase|rd|rmdir|mkdir|md|touch|tee|ni|ri|mi|sc|ac|ren|move|truncate|unlink|ln|chmod|(?:new|remove|move|rename|clear)-item|(?:set|add|clear)-content|out-file|sed\s+-i\S*|npm|pnpm|yarn|npx)(?=\s|$)|(?<![0-9&=<-])>{1,2}(?!&)/i;
const COPIES = /(?:^|[\s(])(?:cp|copy|xcopy|robocopy|copy-item|cpi)(?=\s)/i;
const ENTERS = /(?:^|[\s(])(?:cd|chdir|pushd|sl|set-location|push-location)\s/i;

/**
 * Why a shell command would reach past the subagent's own worktree, or undefined. It reads the
 * command's text, so it stops mistakes, not a command that hides what it does.
 */
export function refusedSubagentCommand(
  confinement: SubagentConfinement,
  command: string,
): string | undefined {
  for (const match of command.matchAll(GIT_CALL)) {
    const { globals = "", command: verb = "", rest = "" } = match.groups ?? {};
    const git = verb.toLowerCase();
    if (git === "push") return "Pushing is up to the agent that started you.";
    if (
      git === "update-ref" ||
      (git === "worktree" && !/^\s+list\b/.test(rest)) ||
      (git === "branch" && /\s(?:-[a-z]*[fdDmMC]|--(?:force|delete|move))(?=\s|$)/.test(rest)) ||
      (git === "checkout" && /\s-B\s/.test(rest)) ||
      (git === "switch" && /\s-C\s/.test(rest))
    ) {
      return "Changing other branches or worktrees is up to the agent that started you.";
    }
    if (GIT_READS.has(git)) continue;
    for (const place of globals.matchAll(GIT_ELSEWHERE)) {
      const { double, single, bare } = place.groups ?? {};
      if (!subagentMayWrite(confinement, double ?? single ?? bare ?? "")) {
        return "Changing another checkout is up to the agent that started you.";
      }
    }
  }
  if (/(?:^|[\s;&|(])gh\s+pr\s+merge\b/i.test(command)) {
    return "Merging is up to the agent that started you.";
  }
  if (confinement.protectedRoot === null) return undefined;
  // One spelling for every path, with the subagent's own folders taken out.
  const spell = (text: string) =>
    text
      .replace(/(^|[\s"'=(])\/([a-z])(?=\/)/gi, "$1$2:")
      .replace(/[\\/]+/g, "/")
      .toLowerCase();
  const own = confinement.roots.map(spell);
  const protectedRoot = spell(confinement.protectedRoot).replace(/\/$/, "");
  let inside = false;
  for (const part of spell(command).split(/[;\n]|&&|\|\|?/)) {
    const text = own.reduce((rest, root) => rest.replaceAll(root, "."), part);
    const at = text.lastIndexOf(protectedRoot);
    const named = at >= 0 && !/[\w.-]/.test(text[at + protectedRoot.length] ?? "");
    if (named && ENTERS.test(text)) {
      inside = true;
      continue;
    }
    // A copy writes only to the path it names last.
    const copiesIn =
      named &&
      COPIES.test(text) &&
      (/-destination/.test(text.slice(0, at)) || !/["'\s]\s*\S/.test(text.slice(at)));
    if (
      (named || inside) &&
      (copiesIn ||
        WRITES.test(text) ||
        (inside && (COPIES.test(text) || /(?:^|\s)git\s/.test(text))))
    ) {
      return "That would change the project's own checkout.";
    }
  }
  return undefined;
}

export const subagentRefusal = (confinement: SubagentConfinement, reason: string): string =>
  `${reason} As a subagent you can read anything, but you only write in ${confinement.roots.join(", ")}. Make the change there and mention it in your report; the agent that started you reviews and merges your work.`;
