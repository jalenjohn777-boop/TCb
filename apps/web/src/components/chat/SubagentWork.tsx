import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  deriveRunlessWorkStartedAt,
  deriveThreadActivityRun,
  deriveThreadStructureRuntime,
} from "@t3tools/client-runtime/state/thread-execution";
import type { RunAttemptId, RunId, ScopedThreadRef } from "@t3tools/contracts";
import { T } from "gt-react";
import { use, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useIncrementalTimelineEntries } from "../../hooks/useIncrementalTimelineEntries";
import { observeResize } from "../../lib/observeResize";
import { deriveActiveWorkStartedAt, derivePhase } from "../../session-logic";
import {
  useQuietThreadProjection,
  useThreadStatus,
  useTimelineVisibleTurnItems,
} from "../../state/entities";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  type TimelineRowActivityState,
  type TimelineRowSharedState,
  type WorkGroupViewState,
} from "./timelineRowContext";
import { useIncrementalTimelineRows, useStableRows } from "./useTimelineRows";

const NO_MESSAGES: ReadonlyArray<never> = [];
const NO_TURN_DIFFS: ReadonlyArray<never> = [];
const NO_REQUEST_IDS: ReadonlyArray<never> = [];
const NO_APPROVALS: TimelineRowSharedState["pendingApprovals"] = new Map();
const NO_RETRYABLE_RUNS: ReadonlySet<RunId> = new Set();
const LIVE_EDGE_PX = 8;
const ignore = () => {};

function toggled<A>(values: ReadonlySet<A>, value: A): ReadonlySet<A> {
  const next = new Set(values);
  if (!next.delete(value)) next.add(value);
  return next;
}

/**
 * TCb: what a subagent thought, ran and answered, live inside its card in the main thread.
 * Subscribes to the subagent's own thread, so mount it only while the card is open.
 */
export function SubagentWork({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const threadKey = scopedThreadKey(threadRef);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const status = useThreadStatus(threadRef);
  if (projection === null) {
    return (
      <p className="px-3 py-2 text-xs text-muted-foreground">
        {status === "deleted" ? <T>This thread is no longer available.</T> : <T>Loading…</T>}
      </p>
    );
  }
  return <SubagentRows key={threadKey} threadRef={threadRef} threadKey={threadKey} />;
}

function SubagentRows({
  threadRef,
  threadKey,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly threadKey: string;
}) {
  const outer = use(TimelineRowCtx);
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const visibleTurnItems = useTimelineVisibleTurnItems(threadRef);
  // A forked subagent inherits the main thread's rows, which are right above its card.
  const ownTurnItems = visibleTurnItems.filter((row) => row.visibility === "local");
  const entries = useIncrementalTimelineEntries(threadKey, {
    visibleTurnItems: ownTurnItems,
    optimisticMessages: NO_MESSAGES,
    ...(projection === null
      ? {}
      : { attempts: projection.attempts, nodes: projection.nodes, plans: projection.plans }),
  });
  const runs = projection?.runs ?? NO_MESSAGES;
  const activityRun = projection === null ? null : deriveThreadActivityRun(projection);
  const runtime = projection === null ? null : deriveThreadStructureRuntime(projection);
  const runlessWorkStartedAt = projection === null ? null : deriveRunlessWorkStartedAt(projection);
  const isWorking = derivePhase(runtime) === "running" || runlessWorkStartedAt !== null;

  // A settled turn folds its work in a thread of its own. Here the work is what the card is for.
  const [toggledRunIds, setToggledRunIds] = useState<ReadonlySet<RunId>>(new Set());
  const [toggledAttemptIds, setToggledAttemptIds] = useState<ReadonlySet<RunAttemptId>>(new Set());
  const [toggledGroupIds, setToggledGroupIds] = useState<ReadonlySet<string>>(new Set());
  const [workGroupViewState] = useState<WorkGroupViewState>(() => ({
    scrollPositions: new Map(),
    expandedEntries: new Set(),
  }));
  const expandedRunIds = new Set(toggledRunIds);
  for (const { id } of runs) {
    if (!expandedRunIds.delete(id)) expandedRunIds.add(id);
  }
  const rows = useStableRows(
    useIncrementalTimelineRows(threadKey, {
      timelineEntries: entries,
      latestRun: activityRun,
      runningRunId: runtime?.activeRunId ?? null,
      expandedRunIds,
      expandedAttemptIds: toggledAttemptIds,
      expandedWorkGroupIds: toggledGroupIds,
      isWorking,
      runlessWorkActive: runlessWorkStartedAt !== null,
      activeTurnStartedAt:
        deriveActiveWorkStartedAt(activityRun, runtime, null) ?? runlessWorkStartedAt,
      turnDiffSummaries: NO_TURN_DIFFS,
      supportsConversationRollback: false,
      toolCallVisibility: "showAll",
    }),
    threadKey,
  );

  const worktreePath = projection?.thread.worktreePath ?? null;
  // Read-only: replying, forking, rewinding and approvals stay in the subagent's own thread.
  const rowState: TimelineRowSharedState = {
    ...outer,
    routeThreadKey: threadKey,
    displayThreadKey: threadKey,
    threadRef,
    runs,
    markdownCwd: worktreePath ?? outer.markdownCwd,
    workspaceRoot: worktreePath ?? outer.workspaceRoot,
    pendingApprovals: NO_APPROVALS,
    respondingRequestIds: NO_REQUEST_IDS,
    canOperateThread: false,
    onRespondToApproval: undefined,
    citationRequest: null,
    onReplyToResponse: undefined,
    onForkFromRun: undefined,
    onRevertToTurnCount: ignore,
    onUseArtifactTemplate: ignore,
    onSendAppMessage: undefined,
    onAppFullscreenChange: ignore,
    onRunShellCommand: undefined,
    onOpenToolDiff: undefined,
    findActive: false,
    turnItemSource: undefined,
    workflowOpening: null,
    onToggleTurnFold: (runId) => setToggledRunIds((ids) => toggled(ids, runId)),
    onToggleAttemptFold: (attemptId) => setToggledAttemptIds((ids) => toggled(ids, attemptId)),
    onToggleWorkGroup: (groupId) => setToggledGroupIds((ids) => toggled(ids, groupId)),
    onToggleWorkEntry: ignore,
    onCancelWorktreeSetup: null,
    retryableWorkspacePreparationRunIds: NO_RETRYABLE_RUNS,
    onRetryWorkspacePreparation: null,
    onWorktreeSetupWorkLocally: null,
    onOpenWorktreeSetupTerminal: null,
    workGroupViewState,
  };
  const activity: TimelineRowActivityState = {
    isWorking,
    isCompacting: false,
    isRevertingCheckpoint: false,
    awaitingUser: false,
    isPreparingWorktree: false,
    providerStartingLabel: null,
    providerStarting: null,
    latestRunId: activityRun?.runId ?? null,
    backgroundWorktreeSetup: null,
    liveAnswerPreview: null,
  };
  return (
    <TimelineRowActivityCtx value={activity}>
      <TimelineRowCtx value={rowState}>
        <LiveEdgeScroller follow={isWorking}>
          {rows.map((row) => (
            <div key={row.id}>{outer.renderNestedRow?.(row)}</div>
          ))}
        </LiveEdgeScroller>
      </TimelineRowCtx>
    </TimelineRowActivityCtx>
  );
}

/** Keeps the newest work in view until the reader scrolls up. */
function LiveEdgeScroller({
  follow,
  children,
}: {
  readonly follow: boolean;
  readonly children: ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const atLiveEdgeRef = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- streamed rows grow by themselves, so only layout knows when to scroll
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!follow || !scroller || !content) return;
    return observeResize(content, () => {
      if (atLiveEdgeRef.current) scroller.scrollTop = scroller.scrollHeight;
    });
  }, [follow]);
  return (
    <div
      ref={scrollerRef}
      data-subagent-work
      className="max-h-80 overflow-y-auto overflow-x-clip px-3 pt-2 select-text"
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        atLiveEdgeRef.current = scrollHeight - scrollTop - clientHeight <= LIVE_EDGE_PX;
      }}
    >
      <div ref={contentRef}>{children}</div>
    </div>
  );
}
