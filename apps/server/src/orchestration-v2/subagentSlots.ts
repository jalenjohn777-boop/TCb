import { isOrchestrationV2WorkActive, type OrchestrationV2Subagent } from "@t3tools/contracts";

type SubagentState = Pick<
  OrchestrationV2Subagent,
  "id" | "childThreadId" | "origin" | "remoteChild" | "status"
>;

/** A delegated task that waits for another subagent to finish. */
export const isQueuedSubagent = (task: SubagentState): boolean =>
  task.origin === "app_owned" &&
  task.childThreadId !== null &&
  task.remoteChild === undefined &&
  task.status === "pending";

/** How many subagents work for one main agent now. One with several tasks counts once. */
export const runningSubagentCount = (subagents: ReadonlyArray<SubagentState>): number =>
  new Set(
    subagents
      .filter(
        (task) =>
          task.remoteChild === undefined &&
          isOrchestrationV2WorkActive(task.status) &&
          !isQueuedSubagent(task),
      )
      .map((task) => task.childThreadId ?? task.id),
  ).size;

/** Whether a new subagent waits: no place is free, or another one was here first. */
export const subagentMustQueue = (
  subagents: ReadonlyArray<SubagentState>,
  limit: number,
): boolean => subagents.some(isQueuedSubagent) || runningSubagentCount(subagents) >= limit;
