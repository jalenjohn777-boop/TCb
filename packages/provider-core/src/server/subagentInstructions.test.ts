import { DEFAULT_SERVER_SETTINGS, ProviderInstanceId } from "@t3tools/contracts";
import { assert, describe, it } from "@effect/vitest";

import { buildSubagentInstructions } from "./subagentInstructions.ts";

const codex = ProviderInstanceId.make("codex");
const claude = ProviderInstanceId.make("claudeAgent");

describe("buildSubagentInstructions", () => {
  it("lets the main agent decide by itself unless the user wants to name each one", () => {
    const auto = buildSubagentInstructions(DEFAULT_SERVER_SETTINGS, codex);
    const named = buildSubagentInstructions(
      { ...DEFAULT_SERVER_SETTINGS, subagentDelegationMode: "named" },
      codex,
    );
    assert.include(auto, "On your own judgment");
    assert.notInclude(named, "On your own judgment");
    assert.include(named, "Never delegate on your own initiative");
  });

  it("explains worktrees unless subagents share the main agent's checkout", () => {
    const shared = { ...DEFAULT_SERVER_SETTINGS, subagentAccess: "shared" as const };
    assert.include(buildSubagentInstructions(DEFAULT_SERVER_SETTINGS, codex), "worktreePath");
    assert.notInclude(buildSubagentInstructions(shared, codex), "worktreePath");
  });

  it("sends subagents on the main agent's own provider through delegate_task once it has a default", () => {
    const settings = {
      ...DEFAULT_SERVER_SETTINGS,
      subagentModels: { [claude]: { model: "claude-opus-5-5" } },
    };
    assert.notInclude(buildSubagentInstructions(settings, codex), "native tool");
    assert.include(buildSubagentInstructions(settings, claude), "native tool");
  });
});
