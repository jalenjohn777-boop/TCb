import {
  CommandId,
  isOrchestrationV2WorkActive,
  MessageId,
  type OrchestrationV2Subagent,
  type ThreadId,
} from "@t3tools/contracts";
import { reportLabel } from "@t3tools/provider-core/server/notification";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import type * as Scope from "effect/Scope";
import * as SqlClient from "effect/sql/SqlClient";

import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { SUBAGENT_QUIET_WAKE_PREFIX } from "./subagentFailure.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const SWEEP_EVERY = Duration.minutes(1);
/** A longer pause between sweeps means the computer slept, which is no subagent's fault. */
const SLEPT_MS = 3 * 60_000;
const COMMAND_MAX_CHARS = 300;

/** TCb: tells a main agent when one of its subagents shows no activity for a while. */
export class SubagentWatch extends Context.Service<
  SubagentWatch,
  {
    /** Checks every working subagent once. */
    readonly sweep: Effect.Effect<void>;
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
  }
>()("t3/orchestration-v2/SubagentWatch") {}

/** Each report of the same silence waits twice as long as the one before. */
export const quietReportDue = (input: {
  readonly quietMs: number;
  readonly limitMinutes: number;
  readonly reports: number;
}) => input.limitMinutes > 0 && input.quietMs >= input.limitMinutes * 60_000 * 2 ** input.reports;

const wakeMessagePrefix = (task: OrchestrationV2Subagent) =>
  `${SUBAGENT_QUIET_WAKE_PREFIX}${task.id}:`;

const make = Effect.gen(function* () {
  const engine = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const sql = yield* SqlClient.SqlClient;
  const startedAt = yield* DateTime.now;
  /** Silence counts from here at the earliest: the server's start, or the computer's last wake. */
  const awake = yield* Ref.make({ since: startedAt, lastSweep: startedAt });

  /** When the subagent last did something, or null while others have to act first. */
  const lastActivity = Effect.fn("SubagentWatch.lastActivity")(function* (
    task: OrchestrationV2Subagent,
    childThreadId: ThreadId,
  ) {
    const child = yield* projections.getThreadRecords(
      childThreadId,
      ["runtimeRequests", "subagents"],
      { omitSettledSubagents: true, runtimeRequestStatuses: ["pending"] },
    );
    if (child.runtimeRequests.length > 0) return null;
    const own = child.subagents.filter((agent) => isOrchestrationV2WorkActive(agent.status));
    // A subagent that hands work out itself is woken when that stalls.
    if (own.some((agent) => agent.origin === "app_owned")) return null;
    const times = [child.thread.updatedAt, task.startedAt ?? task.updatedAt];
    for (const agent of own) {
      times.push(agent.updatedAt);
      if (agent.childThreadId !== null) {
        times.push((yield* projections.getThreadRecords(agent.childThreadId, [])).thread.updatedAt);
      }
    }
    return times.reduce(DateTime.max);
  });

  const markQuiet = (task: OrchestrationV2Subagent, quiet: OrchestrationV2Subagent["quiet"]) =>
    threads.dispatch({
      type: "delegated_task.quiet",
      commandId: CommandId.make(
        `server:subagent-quiet:${task.id}:${quiet === undefined ? `over:${task.quiet?.since.epochMilliseconds}` : `${quiet.since.epochMilliseconds}:${quiet.reports}`}`,
      ),
      parentThreadId: task.threadId,
      taskId: task.id,
      quiet: quiet ?? null,
    });

  const report = Effect.fn("SubagentWatch.report")(function* (
    task: OrchestrationV2Subagent,
    childThreadId: ThreadId,
    quiet: NonNullable<OrchestrationV2Subagent["quiet"]>,
    quietMs: number,
  ) {
    const { turnItems } = yield* projections.getThreadRecords(childThreadId, ["turnItems"], {
      turnItemTypes: ["command_execution"],
      turnItemStatuses: ["running"],
    });
    const command = turnItems.findLast((item) => item.type === "command_execution");
    const label = reportLabel(task.title?.trim() || task.prompt);
    const key = `${task.id}:${quiet.since.epochMilliseconds}:${quiet.reports}`;
    yield* engine.dispatch({
      type: "message.dispatch",
      commandId: CommandId.make(`server:subagent-quiet-wake:${key}`),
      threadId: task.threadId,
      messageId: MessageId.make(
        `${wakeMessagePrefix(task)}${quiet.since.epochMilliseconds}:${quiet.reports}`,
      ),
      text: [
        `Delegated task ${task.id}${label === undefined ? "" : ` ("${label}")`} has shown no activity for ${Math.floor(quietMs / 60_000)} minutes and may be stuck.`,
        ...(command?.type === "command_execution"
          ? [`It is still running this command: ${command.input.slice(0, COMMAND_MAX_CHARS)}`]
          : []),
        `Check it with task_status, and read its thread ${childThreadId} with t3_thread_read. A long build, test or download can look like this, and it may have gone on since. Then decide: leave it running, send its thread a message, or stop it with task_cancel and start the work again, with another agent if this one keeps failing. If you cannot tell, ask the user. If you leave it, end your turn: you are told again only if it stays silent much longer.`,
      ].join("\n\n"),
      notification: {
        source: { kind: "delegated_task", taskIds: [task.id], childThreadId },
        outcome: "updated",
        summary: `Delegated task${label === undefined ? "" : ` "${label}"`} has gone quiet`,
      },
      attachments: [],
      dispatchMode: { type: "queue_after_active" },
      createdBy: "agent",
      creationSource: "server",
    });
    yield* markQuiet(task, quiet);
  });

  /** The subagent went on: its card says so, and a report still waiting its turn is dropped. */
  const clear = Effect.fn("SubagentWatch.clear")(function* (task: OrchestrationV2Subagent) {
    yield* markQuiet(task, undefined);
    const { runs } = yield* projections.getThreadRecords(task.threadId, ["runs"], {
      runStatuses: ["queued"],
    });
    for (const run of runs) {
      if (!run.userMessageId.startsWith(wakeMessagePrefix(task))) continue;
      yield* engine.dispatch({
        type: "queued-run.cancel",
        commandId: CommandId.make(`server:subagent-quiet-cancel:${run.id}`),
        threadId: task.threadId,
        runId: run.id,
      });
    }
  });

  const check = Effect.fn("SubagentWatch.check")(
    function* (task: OrchestrationV2Subagent, childThreadId: ThreadId, limitMinutes: number) {
      const active = yield* lastActivity(task, childThreadId);
      const { since: countsFrom } = yield* Ref.get(awake);
      const now = yield* DateTime.now;
      if (task.quiet !== undefined) {
        if (active === null || active.epochMilliseconds > task.quiet.since.epochMilliseconds) {
          yield* clear(task);
          return;
        }
      }
      if (active === null) return;
      const since = task.quiet?.since ?? DateTime.max(active, countsFrom);
      const quietMs =
        now.epochMilliseconds - Math.max(since.epochMilliseconds, countsFrom.epochMilliseconds);
      const reports = task.quiet?.reports ?? 0;
      if (!quietReportDue({ quietMs, limitMinutes, reports })) return;
      yield* report(task, childThreadId, { since, reports: reports + 1 }, quietMs);
    },
    (effect, task) =>
      effect.pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("checking a subagent for activity failed", { taskId: task.id, cause }),
        ),
      ),
  );

  const sweep: SubagentWatch["Service"]["sweep"] = Effect.gen(function* () {
    const now = yield* DateTime.now;
    yield* Ref.update(awake, ({ since, lastSweep }) => ({
      since: now.epochMilliseconds - lastSweep.epochMilliseconds > SLEPT_MS ? now : since,
      lastSweep: now,
    }));
    const { subagentQuietMinutes } = yield* serverSettings.getSettings;
    const rows = yield* sql<{ readonly thread_id: ThreadId }>`
      SELECT DISTINCT thread_id FROM orchestration_v2_projection_subagents
      WHERE status = 'running'
    `;
    for (const { thread_id } of rows) {
      const parent = yield* projections.getThreadRecords(thread_id, ["subagents"], {
        omitSettledSubagents: true,
      });
      if (parent.thread.archivedAt !== null || parent.thread.deletedAt !== null) continue;
      for (const task of parent.subagents) {
        if (
          task.origin !== "app_owned" ||
          task.status !== "running" ||
          task.childThreadId === null ||
          // The user or the main agent stopped it: nobody waits for it.
          task.completionDelivery?.state === "disposed"
        ) {
          continue;
        }
        yield* check(task, task.childThreadId, subagentQuietMinutes);
      }
    }
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("checking subagents for activity failed", { cause }),
    ),
    Effect.withSpan("SubagentWatch.sweep"),
  );

  const start: SubagentWatch["Service"]["start"] = Effect.fn("SubagentWatch.start")(function* () {
    yield* forkParked(sweep.pipe(Effect.repeat(Schedule.spaced(SWEEP_EVERY))));
  });

  return { sweep, start } satisfies SubagentWatch["Service"];
});

export const layer = Layer.effect(SubagentWatch, make);
