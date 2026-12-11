import { describe, expect, it } from "vite-plus/test";

import { isProviderLoginFailure } from "./providerLoginFailure.ts";

describe("isProviderLoginFailure", () => {
  it("recognizes the codes agents give a lost sign-in", () => {
    expect(isProviderLoginFailure({ error: "Request failed", code: "unauthorized" })).toBe(true);
    expect(isProviderLoginFailure({ error: "Request failed", code: "api_error_401" })).toBe(true);
  });

  it("recognizes the wording of a lost sign-in", () => {
    for (const error of [
      "Claude could not authenticate. Sign in to Claude Code in this provider's settings, or run `claude auth login` on this environment's machine, then start a new thread.",
      "unexpected status 401 Unauthorized: Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.",
      'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired."}}',
      "Invalid API key · Please run /login",
      "Not logged in · Please run /login",
      "rpc error: code = UNAUTHENTICATED desc = Request had invalid authentication credentials.",
    ]) {
      expect(isProviderLoginFailure({ error, code: null }), error).toBe(true);
    }
  });

  it("leaves other failures alone", () => {
    for (const [error, code] of [
      ["You've hit your usage limit. Upgrade to Pro or try again later.", "usageLimitExceeded"],
      [
        "stream disconnected before completion: error sending request",
        "responseStreamDisconnected",
      ],
      ["Claude API is overloaded (529). Try again shortly.", "api_error_529"],
      ["The model `gpt-9` does not exist or you do not have access to it.", "badRequest"],
      ["Your organization does not have access to Claude. Please login again.", "api_error_403"],
    ] as const) {
      expect(isProviderLoginFailure({ error, code }), error).toBe(false);
    }
    expect(isProviderLoginFailure({ error: null, code: "unauthorized" })).toBe(false);
  });
});
