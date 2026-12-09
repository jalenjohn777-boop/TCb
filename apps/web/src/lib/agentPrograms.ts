import type {
  ProgramSelfCheckReason,
  ProviderInstallState,
  ServerProvider,
} from "@t3tools/contracts";
import { msg } from "gt-react";

/** TCb: the agents whose command-line program TCb runs, in the order they are listed. */
const AGENT_PROGRAM_DRIVERS: ReadonlyArray<string> = ["codex", "claudeAgent", "antigravity"];

/** The enabled agents that run a local program, in a fixed order. */
export function agentProgramProviders(
  providers: ReadonlyArray<ServerProvider>,
): ReadonlyArray<ServerProvider> {
  return providers
    .filter((provider) => provider.enabled && AGENT_PROGRAM_DRIVERS.includes(provider.driver))
    .toSorted(
      (a, b) => AGENT_PROGRAM_DRIVERS.indexOf(a.driver) - AGENT_PROGRAM_DRIVERS.indexOf(b.driver),
    );
}

/** An enabled agent whose program could not be found or started. */
export const agentProgramMissing = (provider: ServerProvider): boolean => !provider.installed;

/** The version the program reported, when it was checked. */
export const agentProgramVersion = (provider: ServerProvider): string | null =>
  provider.installedVersion ?? provider.version;

const INSTALLING_PHASES: ReadonlySet<ProviderInstallState["phase"]> = new Set([
  "downloading",
  "extracting",
  "verifying",
]);

export const agentProgramInstalling = (installation: ProviderInstallState | null): boolean =>
  installation !== null && INSTALLING_PHASES.has(installation.phase);

/**
 * What the agent programs page offers for a missing program: the vendor's install script, a
 * retry after a failed or cancelled one, or a way to stop one running. Nothing while the install
 * state is unknown, when the agent cannot install itself (a custom path or a managed runtime), or
 * once an install finished and only the status check is behind.
 */
export function agentProgramInstallAction(
  provider: ServerProvider,
  installation: ProviderInstallState | null,
): "install" | "retry" | "cancel" | null {
  if (!agentProgramMissing(provider) || provider.setup?.canInstall !== true) return null;
  if (installation === null) return null;
  if (agentProgramInstalling(installation)) return installation.operationId ? "cancel" : null;
  if (installation.installedVersion !== null) return null;
  return installation.phase === "failed" || installation.phase === "cancelled"
    ? "retry"
    : "install";
}

/** Where the agent's program comes from, in words. */
export function agentProgramSource(provider: ServerProvider) {
  switch (provider.program?.source) {
    case "desktop":
      return provider.driver === "codex"
        ? msg("Bundled with the Codex desktop app")
        : msg("Bundled with the Claude desktop app");
    case "default":
      return msg("Installed separately (found on PATH)");
    case "custom":
      return msg("The path set in the agent's settings");
    default:
      return provider.driver === "antigravity"
        ? msg("Installed separately")
        : msg("Chosen by the agent's settings");
  }
}

/** TCb: what about an agent's program needs a look, most serious first; null when nothing. */
export type AgentProgramAttention = "missing" | "selfCheckFailed" | "fallback";

export function agentProgramAttention(provider: ServerProvider): AgentProgramAttention | null {
  if (agentProgramMissing(provider)) return "missing";
  if (provider.program?.selfCheck?.status === "failed") return "selfCheckFailed";
  if (provider.program?.fallbackFrom !== undefined) return "fallback";
  return null;
}

const ATTENTION_ORDER: ReadonlyArray<AgentProgramAttention> = [
  "missing",
  "selfCheckFailed",
  "fallback",
];

/** The most serious attention among these agents. */
export function agentProgramsAttention(
  providers: ReadonlyArray<ServerProvider>,
): AgentProgramAttention | null {
  const found = new Set(providers.map(agentProgramAttention));
  return ATTENTION_ORDER.find((attention) => found.has(attention)) ?? null;
}

/** Why a self-check did not pass, in words. */
export function agentProgramSelfCheckReason(reason: ProgramSelfCheckReason) {
  switch (reason) {
    case "notStarted":
      return msg("it would not start");
    case "noModels":
      return msg("it listed no models");
    case "noSession":
      return msg("it could not open a session");
    case "timedOut":
      return msg("it did not answer in time");
    case "signedOut":
      return msg("the agent is signed out");
    default:
      return msg("it failed");
  }
}
