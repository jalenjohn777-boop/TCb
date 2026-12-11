import { describe, expect, it } from "vite-plus/test";

import { limitWindowName, mainLimitWindows } from "./ThreadDetailsAgentLimits.logic";

describe("agent limit names", () => {
  it.each([
    ["session", "Session", 300, { period: "fiveHour", scope: null }],
    ["session", "Session", undefined, { period: "fiveHour", scope: null }],
    ["weekly", "Weekly", 10_080, { period: "weekly", scope: null }],
    ["weekly", "Weekly · Opus", 10_080, { period: "weekly", scope: "Opus" }],
    ["session", "Gemini · 5-hour", 300, { period: "fiveHour", scope: "Gemini" }],
    ["weekly", "Claude/GPT · Weekly", 10_080, { period: "weekly", scope: "Claude/GPT" }],
    ["session", "3-hour", 180, { period: null, scope: "3-hour" }],
    ["monthly", "Monthly", undefined, { period: null, scope: "Monthly" }],
  ] as const)("reads a %s limit called %s", (kind, label, windowDurationMins, name) => {
    expect(
      limitWindowName({
        kind,
        label,
        ...(windowDurationMins === undefined ? {} : { windowDurationMins }),
      }),
    ).toEqual(name);
  });

  it("shows the 5-hour and weekly limits, or whatever else there is", () => {
    const session = { kind: "session", label: "Session" } as const;
    const monthly = { kind: "monthly", label: "Monthly" } as const;
    expect(mainLimitWindows([session, monthly])).toEqual([session]);
    expect(mainLimitWindows([monthly])).toEqual([monthly]);
  });
});
