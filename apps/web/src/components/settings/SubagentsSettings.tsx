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

/** TCb: when the main agent hands out work, and what each agent uses when it gets some. */
export function SubagentsSettings() {
  const gt = useGT();
  const m = useMessages();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const canWrite = useScopedSettingsWriteAllowed();
  const modeMixed = useScopedSettingsMixed(["subagentDelegationMode"]);
  const accessMixed = useScopedSettingsMixed(["subagentAccess"]);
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
