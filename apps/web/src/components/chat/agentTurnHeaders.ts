import type { ProviderInstanceId } from "@t3tools/contracts";

import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import type { HandoffTimelineRun } from "./V2LifecycleRow";

/** Rows that are the app's or the user's rather than the agent's. */
const isAgentRow = (row: MessagesTimelineRow): boolean =>
  row.kind === "message"
    ? row.message.role === "assistant"
    : row.kind !== "worktree-setup" &&
      row.kind !== "context-compaction" &&
      row.kind !== "sent-message";

/** TCb: the first row of each agent turn, and the agent that runs the turn. */
export function deriveAgentTurnHeaders(
  rows: ReadonlyArray<MessagesTimelineRow>,
  runs: ReadonlyArray<HandoffTimelineRun>,
): ReadonlyMap<string, ProviderInstanceId> {
  const instanceByRunId = new Map<string, ProviderInstanceId>(
    runs.map((run) => [run.id, run.providerInstanceId]),
  );
  const latest = runs.reduce<HandoffTimelineRun | null>(
    (last, run) => (last === null || run.ordinal > last.ordinal ? run : last),
    null,
  );
  const headers = new Map<string, ProviderInstanceId>();
  let turnRunId: string | null = null;
  let awaitsAgent = false;
  for (const row of rows) {
    if (row.kind === "message" && row.message.role === "user") {
      turnRunId = row.message.runId;
      awaitsAgent = true;
      continue;
    }
    // A turn the app starts, such as a subagent's report, has no message of the user's.
    const runId =
      row.kind === "turn-fold" ? row.runId : row.kind === "message" ? row.message.runId : null;
    if (runId !== null && runId !== turnRunId && instanceByRunId.has(runId)) {
      awaitsAgent ||= turnRunId !== null || headers.size === 0;
      turnRunId = runId;
    }
    if (!awaitsAgent || !isAgentRow(row)) continue;
    awaitsAgent = false;
    const instanceId =
      (turnRunId === null ? undefined : instanceByRunId.get(turnRunId)) ??
      latest?.providerInstanceId;
    if (instanceId !== undefined) headers.set(row.id, instanceId);
  }
  return headers;
}
