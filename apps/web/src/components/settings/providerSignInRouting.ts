import type { PreparedConnection } from "@t3tools/client-runtime/connection";
import type { EnvironmentId } from "@t3tools/contracts";
import { isLoopbackHost } from "@t3tools/shared/preview";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { environmentPresentations } from "../../state/presentation";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { readPreparedConnection } from "../../state/session";

/**
 * Whether the server runs on this client's machine. An SSH tunnel also gives a loopback URL, but
 * only for the forwarded API port, so the provider's callback port on the remote stays unreachable.
 */
export const isLocalConnection = (connection: PreparedConnection | null) =>
  connection !== null &&
  connection.target._tag !== "SshConnectionTarget" &&
  isLoopbackHost(new URL(connection.httpBaseUrl).hostname);

const isLocalEnvironment = (environmentId: EnvironmentId) =>
  isLocalConnection(readPreparedConnection(environmentId));

/**
 * Where a provider's sign-in should send its callback: `server` when this client runs on the
 * server's own machine, so the vendor's page can reach the server's localhost, and `client`
 * otherwise. Read when the sign-in starts, not at render, because a Set up can start a sign-in
 * minutes after the click once an install finishes.
 */
export function readProviderAuthCallbackMode(environmentId: EnvironmentId): "server" | "client" {
  return isLocalEnvironment(environmentId) ? "server" : "client";
}

// A loopback server can receive the provider's callback itself, unless the
// desktop shell offers to catch it on the client.
export const prefersClientCallback = (local: boolean) =>
  !local || window.desktopBridge !== undefined;

/**
 * How a ChatGPT account sign-in started now reaches the provider. The desktop shell catches that
 * callback itself, and a remote server can hand the sign-in to the primary environment.
 */
export function readChatGptSignInRouting(environmentId: EnvironmentId) {
  const local = isLocalEnvironment(environmentId);
  const clientCallback = prefersClientCallback(local);
  const primaryEnvironmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
  const primaryAuthEnvironmentId =
    !local &&
    primaryEnvironmentId !== null &&
    appAtomRegistry.get(environmentPresentations.presentationAtom(primaryEnvironmentId))?.connection
      .phase === "connected" &&
    isLocalEnvironment(primaryEnvironmentId) &&
    (window.desktopBridge !== undefined || isLoopbackHost(window.location.hostname))
      ? primaryEnvironmentId
      : null;
  return {
    clientCallback,
    remoteWeb: clientCallback && !window.desktopBridge,
    primaryAuthEnvironmentId,
  };
}

// TCb: a sign-in asked for elsewhere, such as the chat's "Sign in again", that the provider's
// settings start as soon as they show. One request at a time; showing it consumes it, and one
// not consumed within a minute lapses, so a later visit to the settings does not start one.
const SIGN_IN_REQUEST_TTL_MS = 60_000;
let requestedSignIn: { readonly key: string; readonly at: number } | null = null;
const signInKey = (environmentId: EnvironmentId, instanceId: string) =>
  `${environmentId}\u0000${instanceId}`;

export function requestProviderSignIn(environmentId: EnvironmentId, instanceId: string): void {
  requestedSignIn = { key: signInKey(environmentId, instanceId), at: Date.now() };
}

export function hasProviderSignInRequest(
  environmentId: EnvironmentId,
  instanceId: string,
): boolean {
  return (
    requestedSignIn !== null &&
    requestedSignIn.key === signInKey(environmentId, instanceId) &&
    Date.now() - requestedSignIn.at <= SIGN_IN_REQUEST_TTL_MS
  );
}

export function takeProviderSignInRequest(
  environmentId: EnvironmentId,
  instanceId: string,
): boolean {
  if (requestedSignIn === null || requestedSignIn.key !== signInKey(environmentId, instanceId)) {
    return false;
  }
  const fresh = Date.now() - requestedSignIn.at <= SIGN_IN_REQUEST_TTL_MS;
  requestedSignIn = null;
  return fresh;
}
