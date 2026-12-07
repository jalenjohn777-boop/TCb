import type { EnvironmentId } from "@t3tools/contracts";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  hasProviderSignInRequest,
  requestProviderSignIn,
  takeProviderSignInRequest,
} from "./providerSignInRouting";

const local = "local" as EnvironmentId;
const remote = "remote" as EnvironmentId;

describe("provider sign-in requests", () => {
  afterEach(() => {
    vi.useRealTimers();
    takeProviderSignInRequest(local, "codex");
  });

  it("is taken once, by the provider it names", () => {
    requestProviderSignIn(local, "codex");
    expect(hasProviderSignInRequest(remote, "codex")).toBe(false);
    expect(hasProviderSignInRequest(local, "claudeAgent")).toBe(false);
    expect(takeProviderSignInRequest(local, "claudeAgent")).toBe(false);
    expect(hasProviderSignInRequest(local, "codex")).toBe(true);
    expect(takeProviderSignInRequest(local, "codex")).toBe(true);
    expect(takeProviderSignInRequest(local, "codex")).toBe(false);
  });

  it("lapses after a minute", () => {
    vi.useFakeTimers();
    requestProviderSignIn(local, "codex");
    vi.advanceTimersByTime(61_000);
    expect(hasProviderSignInRequest(local, "codex")).toBe(false);
    expect(takeProviderSignInRequest(local, "codex")).toBe(false);
  });
});
