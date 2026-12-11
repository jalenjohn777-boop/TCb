import type { OrchestrationV2ThreadTokenUsage } from "@t3tools/contracts";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { SubagentTokens } from "./SubagentTokens";

const state = vi.hoisted(() => ({ usage: null as unknown }));

vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQueryData: (() => state.usage) as never,
}));

const threadRef = scopeThreadRef(EnvironmentId.make("environment"), ThreadId.make("child"));

it("shows what a subagent used without what it read again from the cache", async () => {
  state.usage = {
    inputTokens: 107_083,
    cachedInputTokens: 96_750,
    outputTokens: 234,
  } satisfies OrchestrationV2ThreadTokenUsage;
  await using screen = await render(
    <SubagentTokens threadRef={threadRef} live={false} reported={null} />,
  );
  await screen.getByText("11k tokens").hover();
  await expect.element(screen.getByText("10,567 tokens used")).toBeVisible();
  await expect.element(screen.getByText("Read from cache, not counted: 96,750")).toBeVisible();
});

it("falls back to the count the agent reports, and shows nothing without one", async () => {
  state.usage = null;
  await using screen = await render(
    <>
      <SubagentTokens threadRef={threadRef} live reported={4_321} />
      <p>end</p>
    </>,
  );
  await expect.element(screen.getByText("4.3k tokens")).toBeVisible();
  await screen.rerender(
    <>
      <SubagentTokens threadRef={threadRef} live reported={null} />
      <p>end</p>
    </>,
  );
  await expect.element(screen.getByText("end")).toBeVisible();
  expect(screen.getByText(/tokens/).query()).toBeNull();
});
