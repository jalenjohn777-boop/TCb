import { describe, expect, it } from "@effect/vitest";

import { applyProxyEnvironment, decideProxy } from "./NetworkProxy.ts";
import {
  noProxyFromProxyOverride,
  parseWindowsInternetSettings,
  proxyUrlFromProxyServer,
  proxyUrlFromResolvedPac,
} from "./systemProxy.ts";

const REG_OUTPUT = [
  "",
  "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
  "    DisableCachingOfSSLPages    REG_DWORD    0x0",
  "    ProxyEnable    REG_DWORD    0x1",
  "    ProxyServer    REG_SZ    127.0.0.1:7897",
  "    ProxyOverride    REG_SZ    localhost;127.*;192.168.*;10.*;172.16.*;*.local;<local>",
  "    AutoConfigURL    REG_SZ    ",
  "",
  "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings\\Cache",
  "",
].join("\r\n");

describe("parseWindowsInternetSettings", () => {
  it("reads the proxy values and treats empty ones as missing", () => {
    expect(parseWindowsInternetSettings(REG_OUTPUT)).toEqual({
      proxyEnabled: true,
      proxyServer: "127.0.0.1:7897",
      proxyOverride: "localhost;127.*;192.168.*;10.*;172.16.*;*.local;<local>",
      autoConfigUrl: null,
    });
  });

  it("reports a disabled proxy", () => {
    const output = REG_OUTPUT.replace(
      "ProxyEnable    REG_DWORD    0x1",
      "ProxyEnable    REG_DWORD    0x0",
    );
    expect(parseWindowsInternetSettings(output).proxyEnabled).toBe(false);
    expect(parseWindowsInternetSettings("").proxyEnabled).toBe(false);
  });
});

describe("proxyUrlFromProxyServer", () => {
  it("adds http:// to a bare host and port", () => {
    expect(proxyUrlFromProxyServer("127.0.0.1:7897")).toEqual({
      _tag: "Proxy",
      url: "http://127.0.0.1:7897",
    });
  });

  it("prefers the HTTPS entry of a per-protocol setting, then HTTP", () => {
    expect(
      proxyUrlFromProxyServer("http=10.0.0.1:80;https=10.0.0.2:443;socks=10.0.0.3:1080"),
    ).toEqual({
      _tag: "Proxy",
      url: "http://10.0.0.2:443",
    });
    expect(proxyUrlFromProxyServer("http=10.0.0.1:80;socks=10.0.0.3:1080")).toEqual({
      _tag: "Proxy",
      url: "http://10.0.0.1:80",
    });
  });

  it("keeps an explicit scheme and refuses a SOCKS-only setting", () => {
    expect(proxyUrlFromProxyServer("https://proxy.example:8443/")).toEqual({
      _tag: "Proxy",
      url: "https://proxy.example:8443",
    });
    expect(proxyUrlFromProxyServer("socks=127.0.0.1:1080")).toEqual({
      _tag: "Unsupported",
      reason: "socks-only",
    });
  });
});

describe("noProxyFromProxyOverride", () => {
  it("turns Windows wildcards into suffixes and CIDR blocks", () => {
    expect(
      noProxyFromProxyOverride("localhost;127.*;192.168.*;10.*;172.16.*;*.local;<local>;intranet"),
    ).toBe(
      "localhost,127.0.0.1,::1,127.0.0.0/8,192.168.0.0/16,10.0.0.0/8,172.16.0.0/16,.local,intranet",
    );
  });

  it("always keeps the loopback hosts", () => {
    expect(noProxyFromProxyOverride(null)).toBe("localhost,127.0.0.1,::1");
  });
});

describe("proxyUrlFromResolvedPac", () => {
  it("returns the proxy, or null when the script answers DIRECT", () => {
    expect(proxyUrlFromResolvedPac("http://127.0.0.1:7897/\r\n", "https://chatgpt.com/")).toBe(
      "http://127.0.0.1:7897",
    );
    expect(proxyUrlFromResolvedPac("https://chatgpt.com/", "https://chatgpt.com/")).toBeNull();
  });
});

describe("decideProxy", () => {
  const system = {
    networkProxyMode: "system",
    networkProxyUrl: "",
    networkProxyBypass: "",
  } as const;
  const reading = {
    _tag: "Proxy",
    url: "http://127.0.0.1:7897",
    noProxy: "localhost,127.0.0.1,::1",
    pac: false,
    setting: "127.0.0.1:7897",
  } as const;

  it("follows the system proxy", () => {
    const decision = decideProxy(system, reading, {});
    expect(decision.source).toBe("system");
    expect(decision.environment).toMatchObject({
      HTTP_PROXY: "http://127.0.0.1:7897",
      HTTPS_PROXY: "http://127.0.0.1:7897",
      NO_PROXY: "localhost,127.0.0.1,::1",
    });
  });

  it("keeps the started-with proxy when the system has none", () => {
    const decision = decideProxy(
      system,
      { _tag: "Direct", setting: null },
      { HTTPS_PROXY: "http://corp:3128" },
    );
    expect(decision).toMatchObject({
      source: "inherited",
      environment: null,
      proxyUrl: "http://corp:3128",
    });
    expect(decideProxy(system, { _tag: "Direct", setting: null }, {}).source).toBe("none");
  });

  it("uses the manual address, adding http:// and a default bypass list", () => {
    const decision = decideProxy(
      { networkProxyMode: "manual", networkProxyUrl: "127.0.0.1:7890", networkProxyBypass: "" },
      null,
      {},
    );
    expect(decision).toMatchObject({
      source: "manual",
      proxyUrl: "http://127.0.0.1:7890",
      noProxy: "localhost,127.0.0.1,::1",
    });
    expect(
      decideProxy(
        { networkProxyMode: "manual", networkProxyUrl: "", networkProxyBypass: "" },
        null,
        {},
      ),
    ).toMatchObject({ proxyUrl: null, environment: {}, problem: "manual-empty" });
  });

  it("clears every proxy when turned off, even one the server started with", () => {
    expect(
      decideProxy(
        { networkProxyMode: "off", networkProxyUrl: "", networkProxyBypass: "" },
        reading,
        { HTTPS_PROXY: "http://corp:3128" },
      ),
    ).toMatchObject({ source: "off", environment: {}, proxyUrl: null });
  });
});

describe("applyProxyEnvironment", () => {
  it("replaces the proxy variables and leaves the rest", () => {
    const environment: NodeJS.ProcessEnv = {
      PATH: "/bin",
      https_proxy: "http://old:1",
      NO_PROXY: "x",
    };
    applyProxyEnvironment(environment, { HTTPS_PROXY: "http://new:2" }, {});
    expect(environment).toEqual({ PATH: "/bin", HTTPS_PROXY: "http://new:2" });
  });

  it("restores what the server started with", () => {
    const environment: NodeJS.ProcessEnv = { HTTPS_PROXY: "http://new:2" };
    applyProxyEnvironment(environment, null, { HTTPS_PROXY: "http://corp:3128" });
    expect(environment).toEqual({ HTTPS_PROXY: "http://corp:3128" });
  });
});
