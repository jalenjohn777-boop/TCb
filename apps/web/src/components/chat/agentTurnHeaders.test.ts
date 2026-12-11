import { ProviderInstanceId, RunId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { deriveAgentTurnHeaders } from "./agentTurnHeaders";

type Rows = Parameters<typeof deriveAgentTurnHeaders>[0];
type Runs = Parameters<typeof deriveAgentTurnHeaders>[1];

const claude = ProviderInstanceId.make("claudeAgent");
const codex = ProviderInstanceId.make("codex");
const runs = [
  { id: RunId.make("run-1"), ordinal: 1, providerInstanceId: claude },
  { id: RunId.make("run-2"), ordinal: 2, providerInstanceId: codex },
] as unknown as Runs;

const message = (id: string, role: string, runId: string | null) => ({
  kind: "message",
  id,
  message: { role, runId },
});
const row = (kind: string, id: string, runId?: string) => ({ kind, id, runId });
const headers = (rows: ReadonlyArray<object>) => [
  ...deriveAgentTurnHeaders(rows as unknown as Rows, runs),
];

describe("deriveAgentTurnHeaders", () => {
  it("names each turn's own agent on the first thing it does", () => {
    expect(
      headers([
        message("u1", "user", "run-1"),
        row("turn-fold", "fold-1", "run-1"),
        message("a1", "assistant", "run-1"),
        message("u2", "user", "run-2"),
        row("work", "work-2"),
        message("a2", "assistant", "run-2"),
      ]),
    ).toEqual([
      ["fold-1", claude],
      ["work-2", codex],
    ]);
  });

  it("names the agent of a turn nobody's message started", () => {
    expect(
      headers([
        message("u1", "user", "run-1"),
        message("a1", "assistant", "run-1"),
        row("turn-fold", "fold-2", "run-2"),
        message("a2", "assistant", "run-2"),
      ]),
    ).toEqual([
      ["a1", claude],
      ["fold-2", codex],
    ]);
  });

  it("uses the latest run's agent for a message with no run yet", () => {
    expect(headers([message("u1", "user", null), row("working", "working")])).toEqual([
      ["working", codex],
    ]);
  });

  it("skips rows that are not the agent's", () => {
    expect(
      headers([
        message("u1", "user", "run-1"),
        row("worktree-setup", "setup"),
        message("a1", "assistant", "run-1"),
      ]),
    ).toEqual([["a1", claude]]);
  });
});
