import { EnvironmentId, NodeId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { threadEnvironment } from "../../state/threads";
import { SubagentComposer, SubagentStopButton } from "./SubagentControls";

const commands = vi.hoisted(() => ({
  startTurn: vi.fn(async (_value: unknown): Promise<unknown> => ({ _tag: "Success" })),
  interruptTurn: vi.fn(async (_value: unknown): Promise<unknown> => ({ _tag: "Success" })),
}));

vi.mock(import("../../state/use-orchestration-command"), async (original) => ({
  ...(await original()),
  useOrchestrationCommand: ((command: unknown) =>
    command === threadEnvironment.startTurn ? commands.startTurn : commands.interruptTurn) as never,
}));

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useQuietThreadProjection: () =>
    ({
      projection: { thread: { runtimeMode: "full-access", interactionMode: "default" } },
    }) as never,
}));

const environmentId = EnvironmentId.make("environment");
const child = scopeThreadRef(environmentId, ThreadId.make("child"));
const parent = scopeThreadRef(environmentId, ThreadId.make("parent"));

it("sends a message to the subagent's own thread and clears the box", async () => {
  await using screen = await render(
    <SubagentComposer draftKey="send" threadRef={child} relay={null} />,
  );
  const box = screen.getByRole("textbox", { name: "Message this subagent" });
  await box.fill("Only check the tests");
  await userEvent.keyboard("{Enter}");
  await expect.element(box).toHaveValue("");
  expect(commands.startTurn.mock.lastCall?.[0]).toMatchObject({
    environmentId,
    input: { threadId: "child", message: { role: "user", text: "Only check the tests" } },
  });
});

it("passes a message for a provider's own subagent through the agent that started it", async () => {
  await using screen = await render(
    <SubagentComposer
      draftKey="relay"
      threadRef={parent}
      relay={{ agent: "Codex", title: "Find dead code" }}
    />,
  );
  const box = screen.getByRole("textbox", {
    name: "Ask Codex to pass a message to this subagent",
  });
  await box.fill("Skip the docs");
  await screen.getByRole("button", { name: "Send message" }).click();
  expect(commands.startTurn.mock.lastCall?.[0]).toMatchObject({
    input: {
      threadId: "parent",
      message: { text: 'Pass this on to your subagent "Find dead code": Skip the docs' },
    },
  });
});

it("keeps a message that could not be sent", async () => {
  commands.startTurn.mockResolvedValueOnce({ _tag: "Failure", cause: { reasons: [] } });
  await using screen = await render(
    <SubagentComposer draftKey="fail" threadRef={child} relay={null} />,
  );
  const box = screen.getByRole("textbox", { name: "Message this subagent" });
  await box.fill("Still here");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(commands.startTurn.mock.lastCall?.[0]).toMatchObject({
      input: { message: { text: "Still here" } },
    }),
  );
  await expect.element(box).toHaveValue("Still here");
});

it("stops the subagent's task", async () => {
  const input = { threadId: parent.threadId, subagentId: NodeId.make("task") };
  await using screen = await render(
    <SubagentStopButton environmentId={environmentId} input={input} title="Find dead code" />,
  );
  await screen.getByRole("button", { name: "Stop subagent Find dead code" }).click();
  expect(commands.interruptTurn).toHaveBeenCalledWith({ environmentId, input });
});
