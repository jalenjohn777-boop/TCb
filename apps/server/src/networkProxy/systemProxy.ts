/**
 * TCb: turns the operating system's proxy setting into the HTTP_PROXY / HTTPS_PROXY / NO_PROXY
 * values that Codex, Claude, Antigravity and Node's fetch understand.
 */

/** Hosts that never go through a proxy, whatever the setting says. */
export const ALWAYS_DIRECT_HOSTS = ["localhost", "127.0.0.1", "::1"] as const;

export interface WindowsInternetSettings {
  readonly proxyEnabled: boolean;
  readonly proxyServer: string | null;
  readonly proxyOverride: string | null;
  readonly autoConfigUrl: string | null;
}

/** Reads `reg query "HKCU\...\Internet Settings"` output; names are matched without case. */
export function parseWindowsInternetSettings(output: string): WindowsInternetSettings {
  const values = new Map<string, string>();
  for (const line of output.split(/\r?\n/u)) {
    const match = /^\s+(\S+)\s+(REG_\w+)\s*(.*)$/u.exec(line);
    if (match === null) continue;
    values.set(match[1]!.toLowerCase(), match[3]!.trim());
  }
  const text = (name: string) => {
    const value = values.get(name.toLowerCase());
    return value === undefined || value.length === 0 ? null : value;
  };
  const enabled = text("ProxyEnable");
  return {
    proxyEnabled:
      enabled !== null && Number.parseInt(enabled, enabled.startsWith("0x") ? 16 : 10) !== 0,
    proxyServer: text("ProxyServer"),
    proxyOverride: text("ProxyOverride"),
    autoConfigUrl: text("AutoConfigURL"),
  };
}

export type ProxyServerResult =
  | { readonly _tag: "Proxy"; readonly url: string }
  | { readonly _tag: "Unsupported"; readonly reason: string };

const withScheme = (address: string) =>
  /^[a-z][a-z0-9+.-]*:\/\//iu.test(address) ? address : `http://${address}`;

/**
 * Windows stores either one `host:port` for every protocol or `http=…;https=…;socks=…`. The agents
 * talk HTTPS, so the HTTPS entry wins, then HTTP; a SOCKS-only setting is not usable by them.
 */
export function proxyUrlFromProxyServer(proxyServer: string): ProxyServerResult {
  const entries = proxyServer
    .split(";")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) return { _tag: "Unsupported", reason: "empty" };
  const byProtocol = new Map<string, string>();
  let plain: string | undefined;
  for (const entry of entries) {
    const separator = entry.indexOf("=");
    if (separator === -1) plain ??= entry;
    else
      byProtocol.set(
        entry.slice(0, separator).trim().toLowerCase(),
        entry.slice(separator + 1).trim(),
      );
  }
  const address = plain ?? byProtocol.get("https") ?? byProtocol.get("http");
  if (address !== undefined && address.length > 0) {
    return { _tag: "Proxy", url: withScheme(address).replace(/\/+$/u, "") };
  }
  return byProtocol.has("socks")
    ? { _tag: "Unsupported", reason: "socks-only" }
    : { _tag: "Unsupported", reason: "empty" };
}

/**
 * Windows bypass entries use `*` wildcards (`*.local`, `192.168.*`) and `<local>`; NO_PROXY takes
 * domain suffixes and CIDR blocks. `<local>` (plain host names) has no NO_PROXY form and is dropped.
 */
export function noProxyFromProxyOverride(proxyOverride: string | null): string {
  const hosts: Array<string> = [...ALWAYS_DIRECT_HOSTS];
  for (const raw of (proxyOverride ?? "").split(";")) {
    const entry = raw.trim();
    if (entry.length === 0 || entry.toLowerCase() === "<local>") continue;
    const ipPrefix = /^(\d{1,3}(?:\.\d{1,3}){0,2})\.\*$/u.exec(entry);
    if (ipPrefix !== null) {
      const octets = ipPrefix[1]!.split(".");
      const padded = [...octets, ...Array.from({ length: 4 - octets.length }, () => "0")];
      hosts.push(`${padded.join(".")}/${octets.length * 8}`);
      continue;
    }
    if (entry.startsWith("*.")) {
      hosts.push(entry.slice(1));
      continue;
    }
    if (entry.includes("*")) continue;
    hosts.push(entry);
  }
  return [...new Set(hosts)].join(",");
}

/** `GetSystemWebProxy().GetProxy(url)` returns the URL itself when the script says DIRECT. */
export function proxyUrlFromResolvedPac(resolved: string, target: string): string | null {
  const trimmed = resolved.trim();
  if (trimmed.length === 0) return null;
  const normalize = (value: string) => value.replace(/\/+$/u, "").toLowerCase();
  if (normalize(trimmed) === normalize(target)) return null;
  return trimmed.replace(/\/+$/u, "");
}

/** The address PAC resolution is asked about: the agents' busiest endpoint. */
export const PAC_PROBE_URL = "https://chatgpt.com/";

export const PROXY_ENVIRONMENT_NAMES = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
  "no_proxy",
] as const;

/** The variables to set; every other proxy variable is removed. Lower case is for POSIX tools. */
export function proxyEnvironment(
  proxyUrl: string,
  noProxy: string,
): Readonly<Record<string, string>> {
  return {
    HTTP_PROXY: proxyUrl,
    HTTPS_PROXY: proxyUrl,
    NO_PROXY: noProxy,
    http_proxy: proxyUrl,
    https_proxy: proxyUrl,
    no_proxy: noProxy,
  };
}
