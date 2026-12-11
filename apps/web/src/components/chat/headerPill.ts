/** TCb: a status pill in the chat header, green when all is well and amber when not. */
export const headerPillClass = (tone: "ok" | "warning" | "neutral"): string =>
  [
    "inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs whitespace-nowrap [-webkit-app-region:no-drag] transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    tone === "ok"
      ? "bg-success/12 text-success-foreground hover:bg-success/20"
      : tone === "warning"
        ? "bg-warning/15 text-warning-foreground hover:bg-warning/25"
        : "bg-accent text-muted-foreground hover:text-foreground",
  ].join(" ");
