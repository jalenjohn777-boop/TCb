import type { ServerProviderUsageWindow } from "@t3tools/contracts";

type NamedWindow = Pick<ServerProviderUsageWindow, "kind" | "label" | "windowDurationMins">;

const SESSION_MINS = 5 * 60;
/** How agents name the plain windows. Anything else in a label says which models it covers. */
const PLAIN_NAMES = new Set(["session", "5-hour", "weekly"]);

/** The 5-hour and weekly limits. An agent with neither shows what it has. */
export function mainLimitWindows<T extends NamedWindow>(windows: readonly T[]): readonly T[] {
  const main = windows.filter(({ kind }) => kind === "session" || kind === "weekly");
  return main.length > 0 ? main : windows;
}

/** A limit's name: its period, and the models it covers if not all. */
export function limitWindowName(window: NamedWindow): {
  readonly period: "fiveHour" | "weekly" | null;
  readonly scope: string | null;
} {
  const period =
    window.kind === "weekly"
      ? "weekly"
      : window.kind === "session" && (window.windowDurationMins ?? SESSION_MINS) === SESSION_MINS
        ? "fiveHour"
        : null;
  if (period === null) return { period, scope: window.label };
  const scope = window.label
    .split(" · ")
    .filter((part) => !PLAIN_NAMES.has(part.trim().toLowerCase()))
    .join(" · ");
  return { period, scope: scope === "" ? null : scope };
}
