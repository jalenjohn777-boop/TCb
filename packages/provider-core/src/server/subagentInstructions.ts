import type { ProviderInstanceId, ServerSettings } from "@t3tools/contracts";

const MODE_INSTRUCTIONS = {
  auto: "When the user assigns part of the work to another agent or model, by name or by @mention, start that part with `delegate_task` first, then do your own part while it runs. On your own judgment you may also delegate a sizeable, self-contained part that another agent can do in parallel or does better. Do small work yourself.",
  named:
    "Delegate only when the user assigns work to another agent or model, by name or by @mention: start that part with `delegate_task` first, then do your own part while it runs. Never delegate on your own initiative; a suggestion in words is fine.",
} satisfies Record<ServerSettings["subagentDelegationMode"], string>;

/** TCb: the user's delegation choices for a main agent running on `instanceId`. */
export function buildSubagentInstructions(
  settings: Pick<ServerSettings, "subagentDelegationMode" | "subagentModels">,
  instanceId: ProviderInstanceId,
): string {
  const ownDefault = settings.subagentModels[instanceId];
  return [
    "<subagents>",
    "The user runs several agents here, such as Codex, Claude and Antigravity, and you lead this thread.",
    MODE_INSTRUCTIONS[settings.subagentDelegationMode],
    "Leave out `target.model` and `target.options` unless the user named a model or an effort: their saved default for that agent then applies.",
    ...(ownDefault === undefined
      ? []
      : [
          "The user also saved a default for subagents on your own provider, so start those with `delegate_task`, not your native tool.",
        ]),
    "</subagents>",
  ].join("\n");
}
