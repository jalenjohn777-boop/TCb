import type { OrchestrationV2ProviderFailure, OrchestrationV2Subagent } from "@t3tools/contracts";
import { isProviderLoginFailure } from "@t3tools/shared/providerLoginFailure";

/** TCb: starts the id of a message telling a main agent that its subagent went quiet. */
export const SUBAGENT_QUIET_WAKE_PREFIX = "message:subagent-quiet:";

type FailureKind = NonNullable<OrchestrationV2Subagent["failureKind"]>;

/** TCb: why a subagent failed, as far as it matters for what to do next. */
export function subagentFailureKind(
  failure: Pick<OrchestrationV2ProviderFailure, "class" | "code" | "message"> | undefined,
): FailureKind {
  if (failure === undefined) return "other";
  if (failure.class === "usage_limit") return "usage_limit";
  if (isProviderLoginFailure({ error: failure.message, code: failure.code })) return "sign_in";
  return failure.class === "transport_error" ? "connection" : "other";
}

const ADVICE = {
  sign_in:
    "Cause: this agent's sign-in no longer works. Retrying fails until the user signs in again in Settings. Hand the work to another agent, or ask the user to sign in.",
  usage_limit:
    "Cause: this agent reached its usage limit. Retrying fails until the limit resets. Hand the work to another agent, or ask the user.",
  connection:
    "Cause: the connection to this agent's provider failed. Retry once by sending its thread a message to go on. If that fails too, hand the work to another agent or ask the user.",
  other:
    "Decide what to do: send its thread a message to try again, hand the work to another agent, do it yourself, or ask the user.",
} satisfies Record<FailureKind, string>;

/** TCb: what the main agent can do about a subagent that failed. */
export const subagentFailureAdvice = (kind: FailureKind | undefined) =>
  `${ADVICE[kind ?? "other"]} Work it did before failing may still be in its checkout. Tell the user what failed and what you did about it.`;
