import { assert, describe, it } from "@effect/vitest";
import type { OrchestrationV2ProviderFailure } from "@t3tools/contracts";

import { subagentFailureAdvice, subagentFailureKind } from "./subagentFailure.ts";

const failure = (
  overrides: Partial<OrchestrationV2ProviderFailure>,
): OrchestrationV2ProviderFailure => ({
  class: "provider_error",
  message: "Something broke",
  code: null,
  retryable: null,
  ...overrides,
});

describe("subagent failures", () => {
  it.each([
    ["usage_limit", failure({ class: "usage_limit", message: "Please sign in again" })],
    ["sign_in", failure({ code: "unauthorized" })],
    ["sign_in", failure({ message: "Invalid API key · Please run /login" })],
    ["connection", failure({ class: "transport_error" })],
    ["other", failure({})],
    ["other", undefined],
  ] as const)("tells a %s failure", (kind, input) => {
    assert.equal(subagentFailureKind(input), kind);
  });

  it("advises against retrying what cannot work, and always to tell the user", () => {
    assert.include(subagentFailureAdvice("sign_in"), "Retrying fails until the user signs in");
    assert.include(subagentFailureAdvice("usage_limit"), "Retrying fails until the limit resets");
    for (const kind of ["sign_in", "usage_limit", "connection", "other", undefined] as const) {
      assert.include(subagentFailureAdvice(kind), "Tell the user");
    }
  });
});
