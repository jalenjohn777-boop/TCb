import { EnvironmentId, ProviderInstanceId, type ServerProvider } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { ThreadDetailsAgentLimits } from "./ThreadDetailsAgentLimits";

const environmentId = EnvironmentId.make("environment");
const checkedAt = "2026-12-11T00:00:00.000Z";

function agent(driver: string, usageLimits: Partial<ServerProvider["usageLimits"]>) {
  return {
    instanceId: driver,
    driver,
    enabled: true,
    installed: true,
    auth: { status: "authenticated" },
    models: [],
    usageLimits: { checkedAt, windows: [], ...usageLimits },
  } as unknown as ServerProvider;
}

const limits = (provider: ServerProvider) => (
  <ThreadDetailsAgentLimits
    environmentId={environmentId}
    instanceId={ProviderInstanceId.make(provider.instanceId)}
    providers={[provider]}
    sources={[]}
  />
);

it("shows how much of the 5-hour and weekly limits is used, in the user's language", async () => {
  await using screen = await render(
    limits(
      agent("codex", {
        windows: [
          {
            id: "primary",
            kind: "session",
            label: "Session",
            usedPercent: 18.4,
            windowDurationMins: 300,
          },
          { id: "secondary", kind: "weekly", label: "Weekly", usedPercent: 41 },
          { id: "individual", kind: "monthly", label: "Monthly credit limit", usedPercent: 3 },
        ],
      }),
    ),
    { locale: "zh" },
  );
  await expect.element(screen.getByText("5 小时额度")).toBeVisible();
  await expect.element(screen.getByText("已使用 18%")).toBeVisible();
  await expect.element(screen.getByText("每周额度")).toBeVisible();
  await expect.element(screen.getByText("已使用 41%")).toBeVisible();
  expect(screen.getByText("Monthly credit limit").query()).toBeNull();
});

it("names the models a limit covers", async () => {
  await using screen = await render(
    limits(
      agent("antigravity", {
        windows: [
          { id: "gemini-5h", kind: "session", label: "Gemini · 5-hour", usedPercent: 7 },
          { id: "3p-weekly", kind: "weekly", label: "Claude/GPT · Weekly", usedPercent: 22 },
        ],
      }),
    ),
  );
  await expect.element(screen.getByText("5-hour limit · Gemini")).toBeVisible();
  await expect.element(screen.getByText("Weekly limit · Claude/GPT")).toBeVisible();
});

it("says when limits wait for the user's permission or cannot be read", async () => {
  await using screen = await render(limits(agent("antigravity", { needsUsageAccess: true })));
  await expect.element(screen.getByText("Limits need your permission")).toBeVisible();
  await screen.rerender(
    limits(agent("codex", { unavailable: { reason: "probeFailed", message: "No answer." } })),
  );
  await expect.element(screen.getByText("No answer.")).toBeVisible();
});
