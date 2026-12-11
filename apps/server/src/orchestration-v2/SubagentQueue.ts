import {
  CommandId,
  isOrchestrationV2WorkActive,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2Subagent,
  type ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SqlClient from "effect/sql/SqlClient";

import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ThreadLaunchService from "./ThreadLaunchService.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";
import { isQueuedSubagent, runningSubagentCount } from "./subagentSlots.ts";

/** A stop of the main agent ends its tasks one by one: none may start in between. */
const START_DELAY = Duration.seconds(1);

/** TCb: starts queued subagents as the ones before them finish, up to the user's limit. */
export class SubagentQueue extends Context.Service<
  SubagentQueue,
  {
    /** Starts as many of this main agent's queued subagents as the limit allows. */
    readonly drain: (parentThreadId: ThreadId) => Effect.Effect<void>;
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/orchestration-v2/SubagentQueue") {}

/** The main agent whose queue this event may move. */
const queueOwner = (event: OrchestrationV2DomainEvent): ThreadId | null =>
  event.type === "subagent.updated" &&
  (isQueuedSubagent(event.payload) || !isOrchestrationV2WorkActive(event.payload.status))
    ? event.payload.threadId
    : null;

const make = Effect.gen(function* () {
  const engine = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const threadLaunch = yield* ThreadLaunchService.ThreadLaunchService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const sql = yield* SqlClient.SqlClient;

  /** False when the task can no longer start, such as one its user just stopped. */
  const startTask = Effect.fn("SubagentQueue.startTask")(function* (
    task: OrchestrationV2Subagent,
    childThreadId: ThreadId,
  ) {
    const child = yield* projections.getThreadRecords(childThreadId, ["runs"]);
    const run = child.runs.find((candidate) => candidate.status === "preparing");
    if (run === undefined || child.thread.archivedAt !== null || child.thread.deletedAt !== null) {
      return false;
    }
    const commandId = CommandId.make(`server:subagent-queue:${task.id}`);
    // A task marked running whose run nobody releases would hold its place forever.
    yield* threads
      .dispatch({
        type: "delegated_task.start",
        commandId,
        parentThreadId: task.threadId,
        taskId: task.id,
      })
      .pipe(
        Effect.andThen(
          run.workspacePreparation === undefined
            ? threads.dispatch({
                type: "prepared-run.release",
                commandId: CommandId.make(`${commandId}:release`),
                threadId: childThreadId,
                runId: run.id,
              })
            : threadLaunch.prepareRun({ commandId, threadId: childThreadId, runId: run.id }),
        ),
        Effect.uninterruptible,
      );
    return true;
  });

  const drain: SubagentQueue["Service"]["drain"] = Effect.fn("SubagentQueue.drain")(
    function* (parentThreadId) {
      const parent = yield* projections.getThreadRecords(parentThreadId, ["subagents"], {
        omitSettledSubagents: true,
      });
      if (parent.thread.archivedAt !== null || parent.thread.deletedAt !== null) return;
      const { subagentLimit } = yield* serverSettings.getSettings;
      let free = subagentLimit - runningSubagentCount(parent.subagents);
      for (const task of parent.subagents) {
        if (free <= 0) return;
        if (!isQueuedSubagent(task) || task.childThreadId === null) continue;
        const started = yield* startTask(task, task.childThreadId).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("starting a queued subagent failed", { taskId: task.id, cause }).pipe(
              Effect.as(false),
            ),
          ),
        );
        if (started) free--;
      }
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("reading a subagent queue failed", { threadId, cause }),
        ),
      ),
  );

  const queuedOwners = sql<{ readonly thread_id: ThreadId }>`
    SELECT DISTINCT thread_id FROM orchestration_v2_projection_subagents
    WHERE status = 'pending'
  `.pipe(
    Effect.map((rows) => rows.map((row) => row.thread_id)),
    Effect.catchCause((cause) =>
      Effect.logWarning("finding subagent queues failed", { cause }).pipe(Effect.as([])),
    ),
  );

  const start: SubagentQueue["Service"]["start"] = Effect.fn("SubagentQueue.start")(function* () {
    const scheduled = yield* Ref.make<ReadonlySet<ThreadId>>(new Set());
    const without = (owner: ThreadId) =>
      Ref.update(scheduled, (owners) => new Set([...owners].filter((other) => other !== owner)));
    const schedule = Effect.fnUntraced(function* (owner: ThreadId) {
      const isNew = yield* Ref.modify(scheduled, (owners) => [
        !owners.has(owner),
        owners.has(owner) ? owners : new Set([...owners, owner]),
      ]);
      if (!isNew) return;
      yield* Effect.sleep(START_DELAY).pipe(
        // Taken off first, so an event during the drain gets a drain of its own.
        Effect.andThen(without(owner)),
        Effect.andThen(drain(owner)),
        Effect.forkScoped,
      );
    });
    const scheduleAll = Effect.flatMap(queuedOwners, Effect.forEach(schedule, { discard: true }));

    yield* forkParked(
      Stream.runForEach(engine.streamDomainEvents, (event) => {
        const owner = queueOwner(event);
        return owner === null ? Effect.void : schedule(owner);
      }),
    );
    yield* forkParked(Stream.runForEach(serverSettings.streamChanges, () => scheduleAll));
    yield* forkParked(scheduleAll);
  });

  return { drain, start } satisfies SubagentQueue["Service"];
});

export const layer = Layer.effect(SubagentQueue, make);
