import { type OrchestrationV2TurnItem, ThreadId, TurnItemId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import type { MessageResolver } from "./i18n/messages";
import { providerErrorPresentation } from "./session-logic";

const now = DateTime.makeUnsafe("2026-12-07T00:00:00.000Z");
/** Stands in for the UI language: every looked-up message comes back marked. */
const translated = (() => "[translated]") as unknown as MessageResolver;

const errorItem = (
  title: string | null,
  failure: { readonly message: string; readonly code: string | null; readonly class?: string },
) =>
  ({
    id: TurnItemId.make("item-error"),
    threadId: ThreadId.make("thread-error"),
    runId: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 0,
    status: "failed",
    title,
    startedAt: now,
    completedAt: now,
    updatedAt: now,
    type: "error",
    failure: {
      class: failure.class ?? "provider_error",
      message: failure.message,
      code: failure.code,
      retryable: false,
    },
  }) as Extract<OrchestrationV2TurnItem, { readonly type: "error" }>;

describe("providerErrorPresentation", () => {
  it("shows the server's default English title in the UI language", () => {
    const presentation = providerErrorPresentation(
      errorItem("Provider error", { message: "Request failed.", code: null }),
      translated,
    );
    expect(presentation.label).toBe("[translated]");
    expect(presentation.detail).toBe("Request failed.");
  });

  it("keeps a title the agent gave", () => {
    const presentation = providerErrorPresentation(
      errorItem("Context window exceeded", { message: "Too long.", code: null }),
      translated,
    );
    expect(presentation.label).toBe("Context window exceeded");
  });

  it("names a lost sign-in and keeps the agent's own words below the explanation", () => {
    const message =
      "Claude could not authenticate. Sign in to Claude Code in this provider's settings.";
    const presentation = providerErrorPresentation(
      errorItem("Provider error", { message, code: "authentication_failed" }),
      translated,
    );
    expect(presentation.label).toBe("[translated]");
    expect(presentation.detail).toBe(`[translated]\n\n${message}`);
  });

  it("leaves a usage limit as a usage limit", () => {
    const presentation = providerErrorPresentation(
      errorItem("Usage limit reached", {
        message: "Please log in again after the reset.",
        code: "usageLimitExceeded",
        class: "usage_limit",
      }),
      translated,
    );
    expect(presentation.detail).toBe("Please log in again after the reset.");
  });
});
