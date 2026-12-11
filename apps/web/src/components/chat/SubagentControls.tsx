import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import type { NodeId, ProviderInstanceId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { useState } from "react";

import { newMessageId } from "../../lib/utils";
import { useQuietThreadProjection } from "../../state/entities";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { requestProviderSignIn } from "../settings/providerSignInRouting";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";

/** What stopping a subagent interrupts: its task on the thread that started it, or its thread. */
export interface SubagentStopInput {
  readonly threadId: ThreadId;
  readonly subagentId?: NodeId;
}

/** TCb: stops a subagent from its card. */
export function SubagentStopButton(props: {
  readonly environmentId: ScopedThreadRef["environmentId"];
  readonly input: SubagentStopInput;
  readonly title: string;
}) {
  const gt = useGT();
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const [stopping, setStopping] = useState(false);
  const stop = async () => {
    setStopping(true);
    const result = await interruptTurn({ environmentId: props.environmentId, input: props.input });
    setStopping(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add({ type: "error", title: gt`Could not stop subagent` });
    }
  };
  return (
    <Button
      size="icon-xs"
      variant="ghost"
      aria-label={gt`Stop subagent ${{ threadTitle: props.title }}`}
      disabled={stopping}
      onClick={() => void stop()}
    >
      {stopping ? <Spinner aria-hidden size="xs" /> : <SquareIcon className="fill-current" />}
    </Button>
  );
}

/** TCb: signs an agent in again after its subagent failed on a lost sign-in. */
export function SubagentSignInButton(props: {
  readonly environmentId: ScopedThreadRef["environmentId"];
  readonly instanceId: ProviderInstanceId;
}) {
  const navigate = useNavigate();
  return (
    <Button
      size="xs"
      variant="outline"
      onClick={() => {
        requestProviderSignIn(props.environmentId, props.instanceId);
        void navigate({ to: "/settings/providers", search: { ...props } });
      }}
    >
      <T>Sign in again</T>
    </Button>
  );
}

// Virtualized rows unmount, so a half-written message is kept here.
const drafts = new Map<string, string>();

/**
 * TCb: talks to a subagent from its card. A provider takes no messages for the subagents it starts
 * itself, so with `relay` the message goes to the agent that started it, which passes it on.
 */
export function SubagentComposer(props: {
  readonly draftKey: string;
  /** The thread the message goes to. */
  readonly threadRef: ScopedThreadRef;
  readonly relay: { readonly agent: string; readonly title: string } | null;
}) {
  const gt = useGT();
  const { relay, threadRef } = props;
  const thread = useQuietThreadProjection(threadRef)?.projection.thread;
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const draftKey = `${scopedThreadKey(threadRef)}:${props.draftKey}`;
  const [text, setText] = useState(() => drafts.get(draftKey) ?? "");
  const [sending, setSending] = useState(false);
  const update = (next: string) => {
    drafts.set(draftKey, next);
    setText(next);
  };
  const message = text.trim();
  const canSend = message !== "" && !sending && thread !== undefined;
  const send = async () => {
    if (!canSend) return;
    setSending(true);
    const result = await startTurn({
      environmentId: threadRef.environmentId,
      input: {
        threadId: threadRef.threadId,
        message: {
          messageId: newMessageId(),
          role: "user",
          text:
            relay === null
              ? message
              : gt`Pass this on to your subagent "${{ title: relay.title }}": ${{ message }}`,
          attachments: [],
        },
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        createdAt: new Date().toISOString(),
      },
    });
    setSending(false);
    if (result._tag === "Success") update("");
    else if (!isAtomCommandInterrupted(result)) {
      toastManager.add({ type: "error", title: gt`Could not message subagent` });
    }
  };
  const label =
    relay === null
      ? gt`Message this subagent`
      : gt`Ask ${{ agent: relay.agent }} to pass a message to this subagent`;
  return (
    <div className="flex items-end gap-1.5 border-t border-border/60 p-2">
      <Textarea
        size="sm"
        rows={1}
        aria-label={label}
        placeholder={label}
        value={text}
        readOnly={sending}
        onChange={(event) => update(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.altKey ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          )
            return;
          event.preventDefault();
          void send();
        }}
      />
      <Button
        size="icon-sm"
        aria-label={gt`Send message`}
        disabled={!canSend}
        onClick={() => void send()}
      >
        {sending ? <Spinner aria-hidden size="xs" /> : <ArrowUpIcon />}
      </Button>
    </div>
  );
}
