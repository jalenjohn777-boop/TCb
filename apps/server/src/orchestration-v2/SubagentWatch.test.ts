import { assert, describe, it } from "@effect/vitest";
import {
  NodeId,
  type OrchestrationV2ServerCommand,
  type OrchestrationV2Subagent,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as SubagentWatch from "./SubagentWatch.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const parentThreadId = ThreadId.make("parent");
const childThreadId = ThreadId.make("child");
type Quiet = NonNullable<OrchestrationV2Subagent["quiet"]>;

/** One working subagent that last did something at `activeAt` minutes. */
const watching = (
  options: {
    readonly limit?: number;
    readonly task?: object;
    readonly child?: object;
    readonly command?: string;
  } = {},
) => {
  const state = { activeAt: 0, quiet: undefined as Quiet | undefined };
  const wakes: Array<string> = [];
  const cancelled: Array<string> = [];
  const dispatch = (command: OrchestrationV2ServerCommand) =>
    Effect.sync(() => {
      if (command.type === "message.dispatch") wakes.push(command.text);
      if (command.type === "queued-run.cancel") cancelled.push(command.runId);
      if (command.type === "delegated_task.quiet") state.quiet = command.quiet ?? undefined;
      return {} as never;
    });
  const layer = SubagentWatch.layer.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        SqlitePersistence.layerMemory,
        ServerSettings.layerTest(
          options.limit === undefined ? {} : { subagentQuietMinutes: options.limit },
        ),
        Layer.mock(Orchestrator.OrchestratorV2)({ dispatch }),
        Layer.mock(ThreadManagementService.ThreadManagementService)({ dispatch }),
        Layer.mock(ProjectionStore.ProjectionStoreV2)({
          getThreadRecords: (threadId) =>
            Effect.sync(
              () =>
                (threadId === parentThreadId
                  ? {
                      thread: { archivedAt: null, deletedAt: null },
                      runs: [
                        { id: "wake-run", userMessageId: "message:subagent-quiet:task:0:1" },
                        { id: "user-run", userMessageId: "message:user" },
                      ],
                      subagents: [
                        {
                          id: NodeId.make("task"),
                          threadId: parentThreadId,
                          childThreadId,
                          origin: "app_owned",
                          status: "running",
                          title: "Build",
                          prompt: "Build it",
                          startedAt: DateTime.makeUnsafe(0),
                          updatedAt: DateTime.makeUnsafe(0),
                          quiet: state.quiet,
                          ...options.task,
                        },
                      ],
                    }
                  : {
                      thread: { updatedAt: DateTime.makeUnsafe(state.activeAt * 60_000) },
                      runtimeRequests: [],
                      subagents: [],
                      turnItems:
                        options.command === undefined
                          ? []
                          : [{ type: "command_execution", input: options.command }],
                      ...options.child,
                    }) as never,
            ),
        }),
      ),
    ),
  );
  /** Runs the check once a minute, as the service does. */
  const minutes = (count: number) =>
    Effect.gen(function* () {
      const watch = yield* SubagentWatch.SubagentWatch;
      for (let minute = 0; minute < count; minute++) {
        yield* TestClock.adjust("1 minute");
        yield* watch.sweep;
      }
    });
  const run = (test: Effect.Effect<void, never, SubagentWatch.SubagentWatch>) =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`DROP TABLE orchestration_v2_projection_subagents`;
      yield* sql`CREATE TABLE orchestration_v2_projection_subagents (thread_id TEXT, status TEXT)`;
      yield* sql`INSERT INTO orchestration_v2_projection_subagents VALUES ('parent', 'running')`;
      yield* test;
    }).pipe(Effect.orDie, Effect.provide(layer));
  return { state, wakes, cancelled, minutes, run };
};

describe("SubagentWatch", () => {
  it.effect(
    "tells the main agent once a subagent is quiet for the set time, then ever rarer",
    () => {
      const { state, wakes, minutes, run } = watching({ command: "pnpm build" });
      return run(
        Effect.gen(function* () {
          yield* minutes(9);
          assert.isEmpty(wakes);
          yield* minutes(1);
          assert.lengthOf(wakes, 1);
          assert.include(wakes[0], "no activity for 10 minutes");
          assert.include(wakes[0], "pnpm build");
          assert.equal(state.quiet?.reports, 1);
          yield* minutes(9);
          assert.lengthOf(wakes, 1);
          yield* minutes(1);
          assert.lengthOf(wakes, 2);
          yield* minutes(19);
          assert.lengthOf(wakes, 2);
        }),
      );
    },
  );

  it.effect(
    "forgets the silence once the subagent goes on, and drops a report not yet read",
    () => {
      const { state, wakes, cancelled, minutes, run } = watching();
      return run(
        Effect.gen(function* () {
          yield* minutes(10);
          state.activeAt = 10.5;
          yield* minutes(1);
          assert.isUndefined(state.quiet);
          assert.deepEqual(cancelled, ["wake-run"]);
          yield* minutes(9);
          assert.lengthOf(wakes, 1);
          yield* minutes(2);
          assert.lengthOf(wakes, 2);
        }),
      );
    },
  );

  it.effect("does not count the time the computer slept", () => {
    const { wakes, minutes, run } = watching();
    return run(
      Effect.gen(function* () {
        yield* minutes(5);
        yield* TestClock.adjust("8 hours");
        yield* minutes(9);
        assert.isEmpty(wakes);
        yield* minutes(3);
        assert.lengthOf(wakes, 1);
      }),
    );
  });

  it.effect.each([
    ["turned off", { limit: 0 }],
    ["it waits for an answer", { child: { runtimeRequests: [{}] } }],
    [
      "its own subagents work",
      { child: { subagents: [{ status: "running", origin: "app_owned" }] } },
    ],
    ["it was stopped", { task: { completionDelivery: { state: "disposed" } } }],
    ["it is the agent's own subagent", { task: { origin: "provider_native" } }],
    ["it is still queued", { task: { status: "pending" } }],
  ] as const)("says nothing when %s", ([, options]) => {
    const { wakes, minutes, run } = watching(options);
    return run(
      Effect.gen(function* () {
        yield* minutes(30);
        assert.isEmpty(wakes);
      }),
    );
  });
});
