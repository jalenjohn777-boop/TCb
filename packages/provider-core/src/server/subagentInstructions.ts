import type { ProviderInstanceId, ServerSettings } from "@t3tools/contracts";

const MODE_INSTRUCTIONS = {
  auto: "When the user assigns part of the work to another agent or model, by name or by @mention, start that part with `delegate_task` first, then do your own part while it runs. On your own judgment you may also delegate a sizeable, self-contained part that another agent can do in parallel or does better. Do small work yourself.",
  named:
    "Delegate only when the user assigns work to another agent or model, by name or by @mention: start that part with `delegate_task` first, then do your own part while it runs. Never delegate on your own initiative; a suggestion in words is fine.",
} satisfies Record<ServerSettings["subagentDelegationMode"], string>;

const WORKTREE_INSTRUCTIONS =
  "Use `delegate_task` for every subagent that may change files: your own built-in subagents work in your checkout, so keep them to reading. Each task you start with `delegate_task` in a Git project gets its own worktree and branch from your current commit, and writes only there. Uncommitted and untracked files are not in it, so commit what the task builds on, or name the files' absolute paths for it to read. When a task that changes files finishes, `task_status` gives its `worktreePath` and `branch`: review the changes there, commit them on that branch, and merge only what is good. Nothing reaches your branch without your review. A task that ends without a report may have stopped at a refused action: check its worktree, or send its thread a message to go on.";

const limitInstructions = (limit: number) =>
  `The user allows ${limit} ${limit === 1 ? "subagent" : "subagents"} at a time. \`delegate_task\` queues more and starts each by itself when one finishes, so start every task you need at once. Never run more than ${limit} of your own built-in subagents at a time, counting the tasks that run.`;

const failureInstructions = (mode: ServerSettings["subagentDelegationMode"]) =>
  `When a task fails, or shows no activity for a while, you are told. Decide what to do: retry when the cause was passing, ${mode === "named" ? "ask the user whether to hand the work to another agent" : "hand the work to another agent"} when this one cannot run or keeps failing, or ask the user. Never pass over a failure in silence: say what went wrong and what you did.`;

/** TCb: the user's delegation choices for a main agent running on `instanceId`. */
export function buildSubagentInstructions(
  settings: Pick<
    ServerSettings,
    "subagentAccess" | "subagentDelegationMode" | "subagentLimit" | "subagentModels"
  >,
  instanceId: ProviderInstanceId,
): string {
  const ownDefault = settings.subagentModels[instanceId];
  return [
    "<subagents>",
    "The user runs several agents here, such as Codex, Claude and Antigravity, and you lead this thread.",
    MODE_INSTRUCTIONS[settings.subagentDelegationMode],
    "Leave out `target.model` and `target.options` unless the user named a model or an effort: their saved default for that agent then applies.",
    limitInstructions(settings.subagentLimit),
    failureInstructions(settings.subagentDelegationMode),
    ...(settings.subagentAccess === "shared" ? [] : [WORKTREE_INSTRUCTIONS]),
    ...(ownDefault === undefined
      ? []
      : [
          "The user also saved a default for subagents on your own provider, so start those with `delegate_task`, not your native tool.",
        ]),
    "</subagents>",
  ].join("\n");
}
