import type {
  NetworkProxyStatus,
  NetworkProxyStatusInput,
  ServerSettings,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import { applyFetchProxyFromEnvironment } from "../outboundHttp.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ServerSettingsModule from "../serverSettings.ts";
import {
  ALWAYS_DIRECT_HOSTS,
  PAC_PROBE_URL,
  PROXY_ENVIRONMENT_NAMES,
  noProxyFromProxyOverride,
  parseWindowsInternetSettings,
  proxyEnvironment,
  proxyUrlFromProxyServer,
  proxyUrlFromResolvedPac,
} from "./systemProxy.ts";

/**
 * TCb: keeps the proxy variables of the server process in line with the proxy setting and, when
 * following the system, with the system proxy as it changes. The server's own fetch follows at
 * once; provider instances copy the environment when built, so they are rebuilt on `changes`.
 */
export class NetworkProxy extends Context.Service<
  NetworkProxy,
  {
    readonly status: (input: NetworkProxyStatusInput) => Effect.Effect<NetworkProxyStatus>;
    /** Each status whose proxy address or bypass list differs from the one applied before. */
    readonly changes: Stream.Stream<NetworkProxyStatus>;
    /** Records which agents still wait to restart with the current proxy, for the status. */
    readonly setRestartPending: (names: ReadonlyArray<string>) => Effect.Effect<void>;
  }
>()("t3/networkProxy/NetworkProxy") {}

/** How often the system proxy is read again while following it. */
export const SYSTEM_PROXY_POLL_INTERVAL = "60 seconds";

/** What the operating system says, before the setting decides what to do with it. */
export type SystemProxyReading =
  | {
      readonly _tag: "Proxy";
      readonly url: string;
      readonly noProxy: string;
      readonly pac: boolean;
      readonly setting: string;
    }
  | { readonly _tag: "Direct"; readonly setting: string | null }
  | {
      readonly _tag: "Unavailable";
      readonly problem: string | null;
      readonly setting: string | null;
    };

const INTERNET_SETTINGS_KEY =
  "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";

export const readWindowsSystemProxy = Effect.fn("NetworkProxy.readWindowsSystemProxy")(function* (
  processRunner: ProcessRunner.ProcessRunner["Service"],
) {
  const query = yield* processRunner
    .run({
      command: "reg",
      args: ["query", INTERNET_SETTINGS_KEY],
      timeout: "5 seconds",
      timeoutBehavior: "timedOutResult",
      maxOutputBytes: 256 * 1024,
      outputMode: "truncate",
    })
    .pipe(Effect.option);
  if (query._tag === "None" || query.value.timedOut || query.value.code !== 0) {
    return {
      _tag: "Unavailable",
      problem: "registry-unreadable",
      setting: null,
    } as SystemProxyReading;
  }
  const settings = parseWindowsInternetSettings(query.value.stdout);
  const noProxy = noProxyFromProxyOverride(settings.proxyOverride);

  if (settings.autoConfigUrl !== null) {
    // The script decides per address; ask Windows what it picks for the agents' main endpoint.
    const script = [
      "$ErrorActionPreference='Stop'",
      `$u=[Uri]'${PAC_PROBE_URL}'`,
      "[System.Net.WebRequest]::GetSystemWebProxy().GetProxy($u).AbsoluteUri",
    ].join(";");
    const resolved = yield* processRunner
      .run({
        command: "powershell.exe",
        args: ["-NoProfile", "-NonInteractive", "-Command", script],
        timeout: "20 seconds",
        timeoutBehavior: "timedOutResult",
        maxOutputBytes: 64 * 1024,
        outputMode: "truncate",
      })
      .pipe(Effect.option);
    if (resolved._tag === "Some" && !resolved.value.timedOut && resolved.value.code === 0) {
      const url = proxyUrlFromResolvedPac(resolved.value.stdout, PAC_PROBE_URL);
      return url === null
        ? ({ _tag: "Direct", setting: settings.autoConfigUrl } as SystemProxyReading)
        : ({
            _tag: "Proxy",
            url,
            noProxy,
            pac: true,
            setting: settings.autoConfigUrl,
          } as SystemProxyReading);
    }
    if (!settings.proxyEnabled || settings.proxyServer === null) {
      return {
        _tag: "Unavailable",
        problem: "pac-unresolved",
        setting: settings.autoConfigUrl,
      } as SystemProxyReading;
    }
  }

  if (!settings.proxyEnabled || settings.proxyServer === null) {
    return { _tag: "Direct", setting: null } as SystemProxyReading;
  }
  const server = proxyUrlFromProxyServer(settings.proxyServer);
  return server._tag === "Proxy"
    ? ({
        _tag: "Proxy",
        url: server.url,
        noProxy,
        pac: false,
        setting: settings.proxyServer,
      } as SystemProxyReading)
    : ({
        _tag: "Unavailable",
        problem: server.reason,
        setting: settings.proxyServer,
      } as SystemProxyReading);
});

type ProxySettings = Pick<
  ServerSettings,
  "networkProxyMode" | "networkProxyUrl" | "networkProxyBypass"
>;

export interface ProxyDecision {
  readonly source: NetworkProxyStatus["source"];
  /** The variables to set; null keeps the ones the server was started with. */
  readonly environment: Readonly<Record<string, string>> | null;
  readonly proxyUrl: string | null;
  readonly noProxy: string | null;
  readonly systemSetting: string | null;
  readonly problem: string | null;
}

const proxyOf = (environment: Readonly<Record<string, string | undefined>>) => {
  const read = (name: string) => {
    const value = environment[name] ?? environment[name.toLowerCase()];
    return value === undefined || value.trim().length === 0 ? null : value.trim();
  };
  return {
    proxyUrl: read("HTTPS_PROXY") ?? read("HTTP_PROXY") ?? read("ALL_PROXY"),
    noProxy: read("NO_PROXY"),
  };
};

/** Pure: what the setting and the system reading mean for the proxy variables. */
export function decideProxy(
  settings: ProxySettings,
  system: SystemProxyReading | null,
  inherited: Readonly<Record<string, string | undefined>>,
): ProxyDecision {
  const keepInherited = (systemSetting: string | null, problem: string | null): ProxyDecision => {
    const { proxyUrl, noProxy } = proxyOf(inherited);
    return {
      source: proxyUrl === null ? "none" : "inherited",
      environment: null,
      proxyUrl,
      noProxy,
      systemSetting,
      problem,
    };
  };
  switch (settings.networkProxyMode) {
    case "off":
      return {
        source: "off",
        environment: {},
        proxyUrl: null,
        noProxy: null,
        systemSetting: null,
        problem: null,
      };
    case "manual": {
      const url = settings.networkProxyUrl.trim();
      if (url.length === 0) {
        return {
          source: "manual",
          environment: {},
          proxyUrl: null,
          noProxy: null,
          systemSetting: null,
          problem: "manual-empty",
        };
      }
      const proxyUrl = /^[a-z][a-z0-9+.-]*:\/\//iu.test(url) ? url : `http://${url}`;
      const noProxy = settings.networkProxyBypass.trim() || ALWAYS_DIRECT_HOSTS.join(",");
      return {
        source: "manual",
        environment: proxyEnvironment(proxyUrl, noProxy),
        proxyUrl,
        noProxy,
        systemSetting: null,
        problem: null,
      };
    }
    case "system": {
      if (system === null) return keepInherited(null, null);
      if (system._tag === "Proxy") {
        return {
          source: system.pac ? "systemPac" : "system",
          environment: proxyEnvironment(system.url, system.noProxy),
          proxyUrl: system.url,
          noProxy: system.noProxy,
          systemSetting: system.setting,
          problem: null,
        };
      }
      return keepInherited(system.setting, system._tag === "Unavailable" ? system.problem : null);
    }
  }
}

/** Replaces every proxy variable in `environment`: removed, then set from `next`, or restored. */
export function applyProxyEnvironment(
  environment: NodeJS.ProcessEnv,
  next: Readonly<Record<string, string>> | null,
  inherited: Readonly<Record<string, string | undefined>>,
): void {
  for (const name of PROXY_ENVIRONMENT_NAMES) delete environment[name];
  const values = next ?? inherited;
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined) environment[name] = value;
  }
}

export const make = Effect.fn("NetworkProxy.make")(function* (options?: {
  /** Reads the system proxy; null where the platform has no reader. */
  readonly readSystem?: Effect.Effect<SystemProxyReading | null>;
  readonly applyFetchProxy?: (active: boolean) => void;
}) {
  const serverSettings = yield* ServerSettingsModule.ServerSettingsService;
  const processRunner = yield* ProcessRunner.ProcessRunner;
  const environment = yield* HostProcess.Environment;
  const platform = yield* HostProcess.Platform;
  const readSystem =
    options?.readSystem ??
    (platform === "win32" ? readWindowsSystemProxy(processRunner) : Effect.succeed(null));
  const applyFetchProxy = options?.applyFetchProxy ?? applyFetchProxyFromEnvironment;

  // The proxy variables the server was started with; restored when the setting adds none.
  const inherited: Record<string, string | undefined> = {};
  for (const name of PROXY_ENVIRONMENT_NAMES) {
    if (environment[name] !== undefined) inherited[name] = environment[name];
  }

  const lock = yield* Semaphore.make(1);
  const statusRef = yield* Ref.make<NetworkProxyStatus | null>(null);
  const changes = yield* PubSub.unbounded<NetworkProxyStatus>();
  const restartPendingRef = yield* Ref.make<ReadonlyArray<string>>([]);

  const apply = (settings: ProxySettings) =>
    lock.withPermit(
      Effect.gen(function* () {
        const system = settings.networkProxyMode === "system" ? yield* readSystem : null;
        const decision = decideProxy(settings, system, inherited);
        applyProxyEnvironment(environment, decision.environment, inherited);
        applyFetchProxy(decision.proxyUrl !== null);
        const status: NetworkProxyStatus = {
          mode: settings.networkProxyMode,
          source: decision.source,
          proxyUrl: decision.proxyUrl,
          noProxy: decision.noProxy,
          systemSetting: decision.systemSetting,
          problem: decision.problem,
          restartPending: yield* Ref.get(restartPendingRef),
          checkedAt: DateTime.formatIso(yield* DateTime.now),
        };
        const previous = yield* Ref.getAndSet(statusRef, status);
        if (previous?.proxyUrl !== status.proxyUrl || previous?.source !== status.source) {
          yield* Effect.logInfo("network proxy applied", {
            mode: status.mode,
            source: status.source,
            proxyUrl: status.proxyUrl,
            problem: status.problem,
          });
        }
        if (
          previous !== null &&
          (previous.proxyUrl !== status.proxyUrl || previous.noProxy !== status.noProxy)
        ) {
          yield* PubSub.publish(changes, status);
        }
        return status;
      }),
    );

  const currentSettings = serverSettings.getSettings.pipe(
    Effect.orElseSucceed((): ProxySettings => ({
      networkProxyMode: "system",
      networkProxyUrl: "",
      networkProxyBypass: "",
    })),
  );

  // Applied before the layers that start agents are built, so their first spawn sees it.
  yield* apply(yield* currentSettings);

  yield* serverSettings.streamChanges.pipe(
    Stream.map((settings): ProxySettings => ({
      networkProxyMode: settings.networkProxyMode,
      networkProxyUrl: settings.networkProxyUrl,
      networkProxyBypass: settings.networkProxyBypass,
    })),
    Stream.changesWith(
      (left, right) =>
        left.networkProxyMode === right.networkProxyMode &&
        left.networkProxyUrl === right.networkProxyUrl &&
        left.networkProxyBypass === right.networkProxyBypass,
    ),
    Stream.runForEach((settings) => apply(settings)),
    Effect.forkScoped,
  );

  // Proxy apps switch the system proxy on and off while TCb runs; notice it without a restart.
  yield* currentSettings.pipe(
    Effect.flatMap((settings) =>
      settings.networkProxyMode === "system" ? apply(settings) : Effect.void,
    ),
    Effect.repeat(Schedule.spaced(SYSTEM_PROXY_POLL_INTERVAL)),
    Effect.delay(SYSTEM_PROXY_POLL_INTERVAL),
    Effect.forkScoped,
  );

  const status = Effect.fn("NetworkProxy.status")(function* (input: NetworkProxyStatusInput) {
    const known = yield* Ref.get(statusRef);
    const current =
      known !== null && input.refresh !== true ? known : yield* apply(yield* currentSettings);
    return { ...current, restartPending: yield* Ref.get(restartPendingRef) };
  });

  const setRestartPending = (names: ReadonlyArray<string>) => Ref.set(restartPendingRef, names);

  return NetworkProxy.of({ status, changes: Stream.fromPubSub(changes), setRestartPending });
});

export const layer = Layer.effect(NetworkProxy, make());
