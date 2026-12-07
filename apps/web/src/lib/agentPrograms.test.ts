import type { ProviderInstallState, ServerProvider } from "@t3tools/contracts";
import { msg } from "gt-react";
import { describe, expect, it } from "vite-plus/test";

import {
  agentProgramInstallAction,
  agentProgramMissing,
  agentProgramProviders,
  agentProgramSource,
  agentProgramVersion,
} from "./agentPrograms";

const provider = (fields: Partial<Record<keyof ServerProvider, unknown>>) =>
  ({ enabled: true, installed: true, version: null, ...fields }) as unknown as ServerProvider;

describe("agent programs", () => {
  it("lists enabled local agents in a fixed order", () => {
    const list = [
      provider({ instanceId: "antigravity", driver: "antigravity" }),
      provider({ instanceId: "claudeAgent", driver: "claudeAgent" }),
      provider({ instanceId: "off", driver: "codex", enabled: false }),
      provider({ instanceId: "opencode", driver: "opencode" }),
      provider({ instanceId: "codex", driver: "codex" }),
    ];
    expect(agentProgramProviders(list).map((entry) => entry.instanceId)).toEqual([
      "codex",
      "claudeAgent",
      "antigravity",
    ]);
  });

  it("names where each program comes from", () => {
    const desktop = { source: "desktop", path: "C:\\codex.exe" };
    expect(agentProgramSource(provider({ driver: "codex", program: desktop }))).toBe(
      msg("Bundled with the Codex desktop app"),
    );
    expect(agentProgramSource(provider({ driver: "claudeAgent", program: desktop }))).toBe(
      msg("Bundled with the Claude desktop app"),
    );
    expect(
      agentProgramSource(provider({ driver: "codex", program: { source: "default", path: "x" } })),
    ).toBe(msg("Installed separately (found on PATH)"));
    expect(
      agentProgramSource(provider({ driver: "codex", program: { source: "custom", path: "x" } })),
    ).toBe(msg("The path set in the agent's settings"));
    expect(agentProgramSource(provider({ driver: "antigravity" }))).toBe(
      msg("Installed separately"),
    );
  });

  it("offers to install only a missing program the agent can install itself", () => {
    const missing = provider({
      installed: false,
      setup: { canAuthenticate: true, canInstall: true },
    });
    const state = (fields: Partial<ProviderInstallState>) =>
      ({
        phase: "idle",
        operationId: null,
        installedVersion: null,
        ...fields,
      }) as ProviderInstallState;

    expect(agentProgramInstallAction(missing, state({}))).toBe("install");
    expect(agentProgramInstallAction(missing, state({ phase: "failed" }))).toBe("retry");
    expect(agentProgramInstallAction(missing, state({ phase: "cancelled" }))).toBe("retry");
    expect(
      agentProgramInstallAction(
        missing,
        state({ phase: "downloading", operationId: "op" as ProviderInstallState["operationId"] }),
      ),
    ).toBe("cancel");
    // Still unknown, or installed with the status check behind: nothing to press.
    expect(agentProgramInstallAction(missing, null)).toBeNull();
    expect(agentProgramInstallAction(missing, state({ installedVersion: "0.174.0" }))).toBeNull();
    // A custom path or a managed runtime cannot be installed from here.
    const custom = provider({
      installed: false,
      setup: { canAuthenticate: true, canInstall: false },
    });
    expect(agentProgramInstallAction(custom, state({}))).toBeNull();
    // A program that is there needs no install.
    const present = provider({ setup: { canAuthenticate: true, canInstall: true } });
    expect(agentProgramInstallAction(present, state({}))).toBeNull();
  });

  it("reads the version and a missing program", () => {
    expect(agentProgramVersion(provider({ version: "1.0", installedVersion: "1.1" }))).toBe("1.1");
    expect(agentProgramVersion(provider({ version: "1.0" }))).toBe("1.0");
    expect(agentProgramMissing(provider({ installed: false }))).toBe(true);
    expect(agentProgramMissing(provider({}))).toBe(false);
  });
});
