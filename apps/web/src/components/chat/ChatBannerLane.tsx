import type {
  EnvironmentId,
  OrchestrationV2ProviderFailureClass,
  ProviderInstanceId,
  ServerProvider,
  ThreadId,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import type { Dispatch, SetStateAction } from "react";
import { formatProviderDriverKindLabel } from "../../providerModels";
import { requestProviderSignIn } from "../settings/providerSignInRouting";
import { isProviderLoginFailure } from "@t3tools/shared/providerLoginFailure";
import {
  dismissProviderStatusBannerForSession,
  ProviderStatusBanner,
} from "./ProviderStatusBanner";
import { dismissThreadErrorBannerForSession, ThreadErrorBanner } from "./ThreadErrorBanner";

/**
 * The banners pinned above the timeline. The dismiss handlers are built here from plain
 * values, so a ChatView render that changes neither banner leaves both cached.
 */
export function ChatBannerLane(props: {
  environmentId: EnvironmentId;
  providerStatus: ServerProvider | null;
  /** The provider the thread runs on, its banner shown or not; a lost sign-in names it. */
  threadProvider: ServerProvider | null;
  providerStatusDismissalKey: string | null;
  onOpenProviderSetup: (instanceId: ProviderInstanceId) => void;
  threadId: ThreadId;
  threadError: string | null;
  threadErrorClass: OrchestrationV2ProviderFailureClass | null;
  threadErrorCode: string | null;
  threadErrorBannerKey: string | null;
  setThreadError: (threadId: ThreadId | null, error: string | null) => void;
  setThreadErrorBannerDismissTick: Dispatch<SetStateAction<number>>;
}) {
  const {
    providerStatus,
    providerStatusDismissalKey,
    onOpenProviderSetup,
    threadId,
    threadError,
    threadErrorClass,
    threadErrorCode,
    threadErrorBannerKey,
    setThreadError,
    setThreadErrorBannerDismissTick,
    threadProvider,
  } = props;
  const navigate = useNavigate();
  // TCb: a turn that failed on a lost sign-in offers to sign in again, which opens that
  // provider's settings and starts the sign-in there.
  const signIn =
    threadProvider !== null &&
    (threadProvider.setup?.canAuthenticate === true || threadProvider.driver === "antigravity") &&
    isProviderLoginFailure({ error: threadError, code: threadErrorCode })
      ? {
          providerName:
            threadProvider.displayName?.trim() ||
            formatProviderDriverKindLabel(threadProvider.driver),
          onSignIn: () => {
            requestProviderSignIn(props.environmentId, threadProvider.instanceId);
            void navigate({
              to: "/settings/providers",
              search: {
                environmentId: props.environmentId,
                instanceId: threadProvider.instanceId,
              },
            });
          },
        }
      : null;
  return (
    <div className="chat-banner-lane pointer-events-none absolute top-0 z-30 flex flex-col">
      <ProviderStatusBanner
        environmentId={props.environmentId}
        status={providerStatus}
        onDismiss={() => dismissProviderStatusBannerForSession(providerStatusDismissalKey)}
        onOpenProviderSetup={onOpenProviderSetup}
      />
      <ThreadErrorBanner
        error={threadError}
        errorClass={threadErrorClass}
        errorCode={threadErrorCode}
        signIn={signIn}
        onDismiss={() => {
          setThreadError(threadId, null);
          dismissThreadErrorBannerForSession(threadErrorBannerKey);
          setThreadErrorBannerDismissTick((tick) => tick + 1);
        }}
      />
    </div>
  );
}
