import * as Schema from "effect/Schema";

import { IsoDateTime } from "./baseSchemas.ts";
import { NetworkProxyMode } from "./settings.ts";

/**
 * TCb: where the proxy in effect came from. `system` and `systemPac` follow the operating system
 * (a fixed proxy server or an auto-config script); `inherited` keeps the proxy variables the server
 * was started with because the system has none; `none` means no proxy is used.
 */
export const NetworkProxySource = Schema.Literals([
  "system",
  "systemPac",
  "manual",
  "inherited",
  "off",
  "none",
]);
export type NetworkProxySource = typeof NetworkProxySource.Type;

export const NetworkProxyStatus = Schema.Struct({
  mode: NetworkProxyMode,
  source: NetworkProxySource,
  /** The proxy agents and the server's own requests now use, or null for none. */
  proxyUrl: Schema.NullOr(Schema.String),
  /** Hosts that skip the proxy, in NO_PROXY form. */
  noProxy: Schema.NullOr(Schema.String),
  /** What the operating system reported, for display (e.g. `127.0.0.1:7897` or a PAC address). */
  systemSetting: Schema.NullOr(Schema.String),
  /** Why the system setting could not be read or used, if it could not. */
  problem: Schema.NullOr(Schema.String),
  /**
   * Agents still running with the proxy they started with after it changed; each restarts with
   * the new proxy once its current work ends. Display names.
   */
  restartPending: Schema.Array(Schema.String),
  checkedAt: IsoDateTime,
});
export type NetworkProxyStatus = typeof NetworkProxyStatus.Type;

export const NetworkProxyStatusInput = Schema.Struct({
  /** Read the system setting again instead of returning the last result. */
  refresh: Schema.optionalKey(Schema.Boolean),
});
export type NetworkProxyStatusInput = typeof NetworkProxyStatusInput.Type;
