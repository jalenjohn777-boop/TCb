import type { OrchestrationV2ThreadTokenUsage, ScopedThreadRef } from "@t3tools/contracts";
import { useGT, useLocale } from "gt-react";
import { useState } from "react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { orchestrationEnvironment } from "../../state/orchestration";
import { useEnvironmentQueryData } from "../../state/query";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

/**
 * TCb: the tokens a subagent used. Counts what each answer added and not what it read again from
 * the cache, which would count the same text once per answer.
 */
export function SubagentTokens({
  threadRef,
  live,
  reported,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly live: boolean;
  /** The agent's own count, for a subagent whose thread records no turns. */
  readonly reported: number | null;
}) {
  const gt = useGT();
  const locale = useLocale();
  const formattingLocale = useFormattingLocale();
  const target = {
    environmentId: threadRef.environmentId,
    input: { threadId: threadRef.threadId },
  };
  const read: OrchestrationV2ThreadTokenUsage | null = useEnvironmentQueryData(
    live
      ? orchestrationEnvironment.runningThreadTokenUsage(target)
      : orchestrationEnvironment.threadTokenUsage(target),
  );
  // The last count stays up while the next one loads.
  const [known, setKnown] = useState(read);
  if (read !== null && read !== known) setKnown(read);
  const usage = read ?? known;
  const total =
    usage === null
      ? reported
      : Math.max(0, usage.inputTokens - usage.cachedInputTokens) + usage.outputTokens;
  if (total === null || total === 0) return null;
  const tokens = formatContextWindowTokens(total, formattingLocale);
  const exact = (count: number) => count.toLocaleString(locale);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {gt`${{ tokens }} tokens`}
          </span>
        }
      />
      <TooltipPopup>
        <div className="flex flex-col gap-0.5">
          <span className="text-foreground">{gt`${{ total: exact(total) }} tokens used`}</span>
          {usage === null ? null : (
            <>
              <span className="text-muted-foreground">
                {gt`Input: ${{ input: exact(Math.max(0, usage.inputTokens - usage.cachedInputTokens)) }}`}
              </span>
              <span className="text-muted-foreground">
                {gt`Output: ${{ output: exact(usage.outputTokens) }}`}
              </span>
              <span className="text-muted-foreground">
                {gt`Read from cache, not counted: ${{ cached: exact(usage.cachedInputTokens) }}`}
              </span>
            </>
          )}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
