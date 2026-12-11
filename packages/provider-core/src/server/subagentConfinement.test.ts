// @effect-diagnostics nodeBuiltinImport:off
import { assert, describe, it } from "@effect/vitest";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { refusedSubagentCommand, subagentMayWrite } from "./subagentConfinement.ts";

// Both are outside the temporary folder, where a subagent may always write.
const home = NodeOS.homedir();
const worktree = NodePath.join(home, ".tcb-test", "worktrees", "project", "child");
const project = NodePath.join(home, "code-test", "project");
const confinement = { roots: [worktree], protectedRoot: project };

describe("subagentMayWrite", () => {
  it("covers the worktree and the temporary folder, and nothing else", () => {
    assert.isTrue(subagentMayWrite(confinement, NodePath.join(worktree, "src", "a.ts")));
    assert.isTrue(subagentMayWrite(confinement, "src/a.ts"));
    assert.isTrue(subagentMayWrite(confinement, NodePath.join(NodeOS.tmpdir(), "a.txt")));
    assert.isFalse(subagentMayWrite(confinement, NodePath.join(project, "src", "a.ts")));
    assert.isFalse(subagentMayWrite(confinement, "../other/a.ts"));
    assert.isFalse(subagentMayWrite(confinement, `${worktree}-2/a.ts`));
  });
});

describe("refusedSubagentCommand", () => {
  const refused = (command: string) => refusedSubagentCommand(confinement, command) !== undefined;

  it.each([
    "git push",
    "git push origin HEAD:main",
    `git -C "${project}" commit -am x`,
    `git --git-dir="${project}/.git" reset --hard`,
    "git branch -f main HEAD",
    "git branch -D main",
    "git update-ref refs/heads/main HEAD",
    "git worktree remove ../x",
    "gh pr merge 3",
    `cd "${project}" && git merge x`,
    `cd ${project}; rm -rf src`,
    `rm -rf "${project}/src"`,
    `echo hi > ${project}/a.txt`,
    `cp a.txt "${project}/a.txt"`,
    `Set-Content -Path '${project}\\a.txt' -Value hi`,
    `Copy-Item a.txt -Destination ${project}`,
  ])("refuses %s", (command) => {
    assert.isTrue(refused(command));
  });

  it.each([
    "git status && git add -A && git commit -m 'push the fix'",
    "git stash push -m x",
    "git switch -c feature",
    "git branch feature",
    "git worktree list",
    `git -C "${project}" log --oneline`,
    `git -C "${worktree}" commit -am x`,
    `cat "${project}/README.md"`,
    `cd "${project}" && ls`,
    `cp "${project}/.env" .env`,
    `ls "${project}" 2>&1 | head`,
    `rm -rf "${worktree}/dist"`,
    "echo hi > a.txt",
    `rm -rf ${project}-old/dist`,
    "pnpm test",
  ])("allows %s", (command) => {
    assert.isFalse(refused(command), refusedSubagentCommand(confinement, command));
  });
});
