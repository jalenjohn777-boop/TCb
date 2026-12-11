import { assert, describe, it } from "@effect/vitest";
import {
  NodeId,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ServerCommand,
  RunId,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as SubagentQueue from "./SubagentQueue.ts";
import { runningSubagentCount, subagentMustQueue } from "./subagentSlots.ts";
import * as ThreadLaunchService from "./ThreadLaunchService.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const parentThreadId = ThreadId.make("parent");
type Status = "pending" | "running" | "completed";

const task = (id: string, status: Status, overrides: object = {}) =>
  ({
    id: NodeId.make(id),
    threadId: parentThreadId,
    childThreadId: ThreadId.make(`child-${id}`),
    origin: "app_owned" as const,
    status,
    ...overrides,
  }) as const;

describe("subagent slots", () => {
  it("counts each working subagent once, and neither queued nor remote ones", () => {
    const subagents = [
      task("a", "running"),
      task("a-followup", "running", { childThreadId: ThreadId.make("child-a") }),
      task("built-in", "running", { origin: "provider_native" }),
      task("queued", "pending"),
      task("remote", "running", { childThreadId: null, remoteChild: {} }),
      task("done", "completed"),
    ];
    assert.equal(runningSubagentCount(subagents), 2);
  });

  it("queues a new subagent when no place is free, or behind one that waits", () => {
    const two = [task("a", "running"), task("b", "running")];
    assert.isFalse(subagentMustQueue(two, 3));
    assert.isTrue(subagentMustQueue([...two, task("c", "running")], 3));
    assert.isTrue(subagentMustQueue([...two, task("c", "pending")], 3));
  });
});

const queueWith = (
  subagents: Array<ReturnType<typeof task>>,
  options: {
    readonly limit?: number;
    readonly stopped?: string;
    readonly prepares?: boolean;
    readonly archived?: boolean;
    readonly events?: PubSub.PubSub<OrchestrationV2DomainEvent>;
  } = {},
) => {
  const started: Array<string> = [];
  const released: Array<string> = [];
  const prepared: Array<string> = [];
  const layer = SubagentQueue.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        SqlitePersistence.layerMemory,
        ServerSettings.layerTest(
          options.limit === undefined ? {} : { subagentLimit: options.limit },
        ),
        Layer.mock(Orchestrator.OrchestratorV2)({
          streamDomainEvents:
            options.events === undefined ? Stream.empty : Stream.fromPubSub(options.events),
        }),
        Layer.mock(ProjectionStore.ProjectionStoreV2)({
          getThreadRecords: (threadId) =>
            Effect.succeed({
              thread: {
                archivedAt: threadId === parentThreadId && options.archived ? "now" : null,
                deletedAt: null,
              },
              subagents,
              runs: [
                {
                  id: RunId.make(`run-${threadId}`),
                  status: threadId === `child-${options.stopped}` ? "interrupted" : "preparing",
                  ...(options.prepares ? { workspacePreparation: { type: "worktree" } } : {}),
                },
              ],
            } as never),
        }),
        Layer.mock(ThreadManagementService.ThreadManagementService)({
          dispatch: (command: OrchestrationV2ServerCommand) =>
            Effect.sync(() => {
              if (command.type === "delegated_task.start") started.push(command.taskId);
              if (command.type === "prepared-run.release") released.push(command.threadId);
              return {} as never;
            }),
        }),
        Layer.mock(ThreadLaunchService.ThreadLaunchService)({
          prepareRun: (input) => Effect.sync(() => void prepared.push(input.threadId)),
        }),
      ),
    ),
  );
  return { layer, started, released, prepared };
};

describe("SubagentQueue", () => {
  it.effect("starts the oldest queued subagents, as many as have a place", () => {
    const { layer, started, released } = queueWith([
      task("a", "running"),
      task("b", "pending"),
      task("c", "pending"),
      task("d", "pending"),
    ]);
    return Effect.gen(function* () {
      yield* (yield* SubagentQueue.SubagentQueue).drain(parentThreadId);
      assert.deepEqual(started, ["b", "c"]);
      assert.deepEqual(released, ["child-b", "child-c"]);
    }).pipe(Effect.provide(layer));
  });

  it.effect("prepares the worktree of one that gets its own", () => {
    const { layer, prepared, released } = queueWith([task("a", "pending")], { prepares: true });
    return Effect.gen(function* () {
      yield* (yield* SubagentQueue.SubagentQueue).drain(parentThreadId);
      assert.deepEqual(prepared, ["child-a"]);
      assert.isEmpty(released);
    }).pipe(Effect.provide(layer));
  });

  it.effect("gives the place of one stopped while it waited to the next", () => {
    const { layer, started } = queueWith([task("a", "pending"), task("b", "pending")], {
      limit: 1,
      stopped: "a",
    });
    return Effect.gen(function* () {
      yield* (yield* SubagentQueue.SubagentQueue).drain(parentThreadId);
      assert.deepEqual(started, ["b"]);
    }).pipe(Effect.provide(layer));
  });

  it.effect("starts nothing at the limit or for an archived main agent", () => {
    const full = queueWith([task("a", "running"), task("b", "pending")], { limit: 1 });
    const archived = queueWith([task("a", "pending")], { archived: true });
    return Effect.gen(function* () {
      for (const { layer, started } of [full, archived]) {
        yield* SubagentQueue.SubagentQueue.pipe(
          Effect.flatMap((queue) => queue.drain(parentThreadId)),
          Effect.provide(layer),
        );
        assert.isEmpty(started);
      }
    });
  });

  it.effect("starts the next one a moment after one finishes", () =>
    Effect.gen(function* () {
      const events = yield* PubSub.unbounded<OrchestrationV2DomainEvent>();
      const { layer, started } = queueWith([task("b", "pending")], { events });
      yield* Effect.gen(function* () {
        yield* (yield* SubagentQueue.SubagentQueue).start();
        yield* Effect.yieldNow;
        yield* PubSub.publish(events, {
          type: "subagent.updated",
          payload: task("a", "completed"),
        } as never);
        yield* Effect.yieldNow;
        assert.isEmpty(started);
        yield* TestClock.adjust("1 second");
        assert.deepEqual(started, ["b"]);
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.scoped),
  );
});
