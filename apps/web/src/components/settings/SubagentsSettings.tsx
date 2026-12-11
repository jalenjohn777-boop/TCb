import {
  DEFAULT_SERVER_SETTINGS,
  SubagentAccess,
  SubagentDelegationMode,
  type EnvironmentId,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";

import { useEnvironments } from "../../state/environments";
import { SubagentModelControl, useSubagentProviderEntries } from "../SubagentModelControl";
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

const ACCESS = {
  worktree: msg("Only its own worktree"),
  ask: msg("Ask before each action"),
  shared: msg("The main agent's folder"),
} satisfies Record<SubagentAccess, string>;

const MODES = {
  auto: msg("When I name one, or the main agent decides"),
  named: msg("Only when I name one"),
} satisfies Record<SubagentDelegationMode, string>;

const LIMITS = [1, 2, 3, 4, 5, 6, 8, 10];
const QUIET_MINUTES = [5, 10, 20, 30, 60, 0];

/** TCb: when the main agent hands out work, and what each agent uses when it gets some. */
export function SubagentsSettings() {
  const gt = useGT();
  const m = useMessages();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const canWrite = useScopedSettingsWriteAllowed();
  const modeMixed = useScopedSettingsMixed(["subagentDelegationMode"]);
  const accessMixed = useScopedSettingsMixed(["subagentAccess"]);
  const limitMixed = useScopedSettingsMixed(["subagentLimit"]);
  const quietMixed = useScopedSettingsMixed(["subagentQuietMinutes"]);
  const quietLabel = (minutes: number) =>
    minutes === 0 ? gt`Never` : gt`After ${{ minutes }} min`;
  const { targets } = useSettingsScope();
  const { environments } = useEnvironments();
  const environmentIds = [...new Set(targets.map((target) => target.environmentId))];

  return (
    <SettingsPageContainer className="gap-6">
      <SettingsSection
        id="subagents"
        title={gt`Delegating work`}
        description={gt`The agent you pick in the composer is the main agent. It can hand parts of the work to the other agents, which run at the same time and report back to it.`}
      >
        <SettingsRow
          serverScoped
          settingKeys={["subagentDelegationMode"]}
          title={gt`When to delegate`}
          description={gt`Name an agent or a model in your message, or type @ to pick one. A change applies from your next message.`}
          resetAction={
            modeMixed ||
            settings.subagentDelegationMode !== DEFAULT_SERVER_SETTINGS.subagentDelegationMode ? (
              <SettingResetButton
                ariaLabel={gt`Reset when to delegate to default`}
                onClick={() =>
                  updateSettings({
                    subagentDelegationMode: DEFAULT_SERVER_SETTINGS.subagentDelegationMode,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={modeMixed ? null : settings.subagentDelegationMode}
              disabled={!canWrite}
              onValueChange={(value) => {
                if (SubagentDelegationMode.literals.includes(value as SubagentDelegationMode)) {
                  updateSettings({ subagentDelegationMode: value as SubagentDelegationMode });
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`When to delegate`}>
                <SelectValue>
                  {(value: SubagentDelegationMode | null) =>
                    value === null
                      ? gt({ context: "values differ across targets" })`Mixed`
                      : m(MODES[value])
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {SubagentDelegationMode.literals.map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {m(MODES[mode])}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          serverScoped
          settingKeys={["subagentAccess"]}
          title={gt`What a subagent may change`}
          description={gt`By default each subagent works in its own Git worktree and branch. It can read everything but write only there, and the main agent reviews its work before merging. In a folder without Git, it writes only in that folder. A change applies from the next task.`}
          resetAction={
            accessMixed || settings.subagentAccess !== DEFAULT_SERVER_SETTINGS.subagentAccess ? (
              <SettingResetButton
                ariaLabel={gt`Reset what a subagent may change to default`}
                onClick={() =>
                  updateSettings({ subagentAccess: DEFAULT_SERVER_SETTINGS.subagentAccess })
                }
              />
            ) : null
          }
          control={
            <Select
              value={accessMixed ? null : settings.subagentAccess}
              disabled={!canWrite}
              onValueChange={(value) => {
                if (SubagentAccess.literals.includes(value as SubagentAccess)) {
                  updateSettings({ subagentAccess: value as SubagentAccess });
                }
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`What a subagent may change`}>
                <SelectValue>
                  {(value: SubagentAccess | null) =>
                    value === null
                      ? gt({ context: "values differ across targets" })`Mixed`
                      : m(ACCESS[value])
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {SubagentAccess.literals.map((access) => (
                  <SelectItem key={access} value={access}>
                    {m(ACCESS[access])}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          serverScoped
          settingKeys={["subagentLimit"]}
          title={gt`Subagents at once`}
          description={gt`When the main agent hands out more work than this, the rest wait and start by themselves as others finish. Each main thread counts its own subagents.`}
          resetAction={
            limitMixed || settings.subagentLimit !== DEFAULT_SERVER_SETTINGS.subagentLimit ? (
              <SettingResetButton
                ariaLabel={gt`Reset subagents at once to default`}
                onClick={() =>
                  updateSettings({ subagentLimit: DEFAULT_SERVER_SETTINGS.subagentLimit })
                }
              />
            ) : null
          }
          control={
            <Select
              value={limitMixed ? null : settings.subagentLimit}
              disabled={!canWrite}
              onValueChange={(value) => {
                if (value !== null) updateSettings({ subagentLimit: value });
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Subagents at once`}>
                <SelectValue>
                  {(value: number | null) =>
                    value ?? gt({ context: "values differ across targets" })`Mixed`
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {LIMITS.map((limit) => (
                  <SelectItem key={limit} value={limit}>
                    {limit}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        <SettingsRow
          serverScoped
          settingKeys={["subagentQuietMinutes"]}
          title={gt`When a subagent seems stuck`}
          description={gt`Tells the main agent when a subagent shows no activity for this long. The main agent then decides whether to wait, retry, use another agent or ask you.`}
          resetAction={
            quietMixed ||
            settings.subagentQuietMinutes !== DEFAULT_SERVER_SETTINGS.subagentQuietMinutes ? (
              <SettingResetButton
                ariaLabel={gt`Reset when a subagent seems stuck to default`}
                onClick={() =>
                  updateSettings({
                    subagentQuietMinutes: DEFAULT_SERVER_SETTINGS.subagentQuietMinutes,
                  })
                }
              />
            ) : null
          }
          control={
            <Select
              value={quietMixed ? null : settings.subagentQuietMinutes}
              disabled={!canWrite}
              onValueChange={(value) => {
                if (value !== null) updateSettings({ subagentQuietMinutes: value });
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`When a subagent seems stuck`}>
                <SelectValue>
                  {(value: number | null) =>
                    value === null
                      ? gt({ context: "values differ across targets" })`Mixed`
                      : quietLabel(value)
                  }
                </SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {QUIET_MINUTES.map((minutes) => (
                  <SelectItem key={minutes} value={minutes}>
                    {quietLabel(minutes)}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>
      {environmentIds.map((environmentId) => (
        <SubagentModelsSection
          key={environmentId}
          environmentId={environmentId}
          label={
            environmentIds.length === 1
              ? null
              : (environments.find((entry) => entry.environmentId === environmentId)?.label ??
                environmentId)
          }
        />
      ))}
    </SettingsPageContainer>
  );
}

function SubagentModelsSection({
  environmentId,
  label,
}: {
  readonly environmentId: EnvironmentId;
  readonly label: string | null;
}) {
  const gt = useGT();
  const entries = useSubagentProviderEntries(environmentId);
  return (
    <SettingsSection
      id={label === null ? "subagent-models" : `subagent-models-${environmentId}`}
      title={label ?? gt`Each agent as a subagent`}
      description={gt`The model and effort an agent uses when the main agent hands it work. Name another model in your message to use that one instead. Not set means the agent's first model, or the main agent's own when both are the same agent.`}
    >
      {entries.length === 0 ? (
        <SettingsRow title={<T>No agents are turned on.</T>} />
      ) : (
        entries.map((entry) => (
          <SettingsRow
            key={entry.instanceId}
            title={entry.displayName}
            control={<SubagentModelControl environmentId={environmentId} entry={entry} />}
          />
        ))
      )}
    </SettingsSection>
  );
}
