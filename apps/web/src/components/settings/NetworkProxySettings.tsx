import {
  DEFAULT_SERVER_SETTINGS,
  NetworkProxyMode,
  type EnvironmentId,
  type NetworkProxyStatus,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { useEffect, useRef } from "react";

import { useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { RefreshIcon } from "../ui/refresh-icon";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import {
  useScopedSettings,
  useScopedSettingsMixed,
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

const MODES = {
  system: msg("Follow system proxy"),
  manual: msg("Manual"),
  off: msg("No proxy"),
} satisfies Record<NetworkProxyMode, string>;

/** TCb: the proxy agents and the server's own requests use, per computer. */
export function NetworkProxySettings() {
  const gt = useGT();
  const m = useMessages();
  const settings = useScopedSettings();
  const { targets } = useSettingsScope();
  const scopeKey = targets.map((target) => target.environmentId).join(",");
  const updateSettings = useUpdateScopedSettings();
  const canWrite = useScopedSettingsWriteAllowed();
  const modeMixed = useScopedSettingsMixed(["networkProxyMode"]);
  const urlMixed = useScopedSettingsMixed(["networkProxyUrl"]);
  const bypassMixed = useScopedSettingsMixed(["networkProxyBypass"]);
  const urlEdited = useRef(false);
  const bypassEdited = useRef(false);
  const environmentIds = [...new Set(targets.map((target) => target.environmentId))];

  return (
    <SettingsPageContainer className="gap-6">
      <SettingsSection
        id="network-proxy"
        title={gt`Proxy`}
        description={gt`Codex, Claude, Antigravity and TCb's own requests use this proxy. When it changes, idle agents restart on the new proxy at once; agents still working switch when their current task ends.`}
      >
        <SettingsRow
          serverScoped
          settingKeys={["networkProxyMode"]}
          title={gt`Proxy mode`}
          description={gt`Following the system proxy reads the Windows proxy setting, including an auto-config script, each time it is applied.`}
          resetAction={
            modeMixed || settings.networkProxyMode !== DEFAULT_SERVER_SETTINGS.networkProxyMode ? (
              <SettingResetButton
                ariaLabel={gt`Reset proxy mode to default`}
                onClick={() =>
                  updateSettings({ networkProxyMode: DEFAULT_SERVER_SETTINGS.networkProxyMode })
                }
              />
            ) : null
          }
          control={
            <Select
              value={modeMixed ? null : settings.networkProxyMode}
              disabled={!canWrite}
              onValueChange={(value) => {
                if (NetworkProxyMode.literals.includes(value as NetworkProxyMode)) {
                  updateSettings({ networkProxyMode: value as NetworkProxyMode });
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Proxy mode`}>
                <SelectValue>
                  {(value: NetworkProxyMode | null) =>
                    value === null
                      ? gt({ context: "values differ across targets" })`Mixed`
                      : m(MODES[value])
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {NetworkProxyMode.literals.map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {m(MODES[mode])}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        {!modeMixed && settings.networkProxyMode === "manual" ? (
          <>
            <SettingsRow
              serverScoped
              settingKeys={["networkProxyUrl"]}
              title={gt`Proxy address`}
              description={gt`For example http://127.0.0.1:7890. Without a scheme, http:// is assumed.`}
              control={
                <Input
                  key={`${scopeKey}:${urlMixed}:${settings.networkProxyUrl}`}
                  size="sm"
                  aria-label={gt`Proxy address`}
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={!canWrite}
                  placeholder={
                    urlMixed
                      ? gt({ context: "values differ across targets" })`Mixed`
                      : "http://127.0.0.1:7890"
                  }
                  defaultValue={urlMixed ? "" : settings.networkProxyUrl}
                  onChange={() => {
                    urlEdited.current = true;
                  }}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    if (urlEdited.current && (urlMixed || value !== settings.networkProxyUrl)) {
                      updateSettings({ networkProxyUrl: value });
                    }
                    urlEdited.current = false;
                  }}
                />
              }
            />
            <SettingsRow
              serverScoped
              settingKeys={["networkProxyBypass"]}
              title={gt`Hosts that skip the proxy`}
              description={gt`Comma separated, in NO_PROXY form, such as localhost,127.0.0.1,.local. Empty means localhost only.`}
              control={
                <Input
                  key={`${scopeKey}:${bypassMixed}:${settings.networkProxyBypass}`}
                  size="sm"
                  aria-label={gt`Hosts that skip the proxy`}
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={!canWrite}
                  placeholder={
                    bypassMixed
                      ? gt({ context: "values differ across targets" })`Mixed`
                      : "localhost,127.0.0.1,::1"
                  }
                  defaultValue={bypassMixed ? "" : settings.networkProxyBypass}
                  onChange={() => {
                    bypassEdited.current = true;
                  }}
                  onBlur={(event) => {
                    const value = event.target.value.trim();
                    if (
                      bypassEdited.current &&
                      (bypassMixed || value !== settings.networkProxyBypass)
                    ) {
                      updateSettings({ networkProxyBypass: value });
                    }
                    bypassEdited.current = false;
                  }}
                />
              }
            />
          </>
        ) : null}
      </SettingsSection>
      <SettingsSection
        id="network-proxy-status"
        title={gt`Proxy in use`}
        description={gt`What each computer applied when it last checked.`}
      >
        {environmentIds.map((environmentId) => (
          <NetworkProxyStatusRow key={environmentId} environmentId={environmentId} />
        ))}
      </SettingsSection>
    </SettingsPageContainer>
  );
}

function NetworkProxyStatusRow({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const { environments } = useEnvironments();
  const environment = environments.find((entry) => entry.environmentId === environmentId);
  const label = environment?.label ?? environmentId;
  // The settings that computer confirmed saving, not the page's optimistic copy: a check sent
  // before the write lands still sees the old mode.
  const saved = environment?.serverConfig?.settings;
  const settingsKey =
    saved === undefined
      ? ""
      : `${saved.networkProxyMode}\0${saved.networkProxyUrl}\0${saved.networkProxyBypass}`;
  // Asking with refresh reads the system setting again and re-applies it on that computer.
  const { data, error, isPending, refresh } = useEnvironmentQuery(
    serverEnvironment.networkProxy({ environmentId, input: { refresh: true } }),
    m,
  );
  const shownForSettings = useRef(settingsKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- checks again once the computer has saved a new proxy setting, so the row shows what it applied.
  useEffect(() => {
    if (shownForSettings.current === settingsKey) return;
    shownForSettings.current = settingsKey;
    refresh();
  }, [settingsKey, refresh]);

  return (
    <SettingsRow
      title={label}
      description={
        error !== null ? (
          <span className="text-destructive">{error}</span>
        ) : data === null ? (
          <T>Checking…</T>
        ) : (
          <NetworkProxyStatusText status={data} />
        )
      }
      control={
        <Button
          size="sm"
          variant="outline"
          disabled={isPending}
          aria-label={gt`Check the proxy again`}
          onClick={() => refresh()}
        >
          <RefreshIcon refreshing={isPending} />
          <T>Check again</T>
        </Button>
      }
    />
  );
}

export function NetworkProxyStatusText({ status }: { readonly status: NetworkProxyStatus }) {
  const url = status.proxyUrl ?? "";
  const setting = status.systemSetting ?? "";
  return (
    <span className="flex flex-col gap-0.5">
      <span>
        {status.source === "system" ? (
          <T>
            Using the system proxy <Var>{url}</Var>
          </T>
        ) : status.source === "systemPac" ? (
          <T>
            Using <Var>{url}</Var>, chosen by the system's auto-config script <Var>{setting}</Var>
          </T>
        ) : status.source === "manual" && status.proxyUrl !== null ? (
          <T>
            Using <Var>{url}</Var>
          </T>
        ) : status.source === "inherited" ? (
          <T>
            The system has no proxy; keeping <Var>{url}</Var> that TCb was started with
          </T>
        ) : status.source === "off" ? (
          <T>No proxy is used</T>
        ) : status.source === "none" ? (
          <T>No proxy is used; the system has none</T>
        ) : (
          <T>No proxy is used</T>
        )}
      </span>
      {status.problem !== null ? (
        <span className="text-destructive">
          {status.problem === "manual-empty" ? (
            <T>Enter a proxy address.</T>
          ) : status.problem === "socks-only" ? (
            <T>The system proxy is SOCKS only, which the agents cannot use.</T>
          ) : status.problem === "pac-unresolved" ? (
            <T>The system's auto-config script could not be resolved.</T>
          ) : (
            <T>The system proxy setting could not be read.</T>
          )}
        </span>
      ) : null}
      {status.noProxy !== null && status.proxyUrl !== null ? (
        <span className="break-all text-xs">
          <T>
            Skips the proxy: <Var>{status.noProxy}</Var>
          </T>
        </span>
      ) : null}
      {status.restartPending.length > 0 ? (
        <span className="text-warning-foreground">
          <T>
            Still on the old proxy until their current task ends:{" "}
            <Var>{status.restartPending.join(", ")}</Var>
          </T>
        </span>
      ) : null}
    </span>
  );
}
