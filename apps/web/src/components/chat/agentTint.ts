import type { ProviderDriverKind } from "@t3tools/contracts";

const TINTS: Partial<Record<string, string>> = {
  codex: "bg-success/12 text-success-foreground",
  claudeAgent: "bg-message-action/15 text-message-action",
  antigravity: "bg-info/12 text-info-foreground",
};

/** TCb: the color behind an agent's icon. */
export const agentTintClass = (driver: ProviderDriverKind | undefined): string =>
  (driver === undefined ? undefined : TINTS[driver]) ?? "bg-muted text-muted-foreground";
