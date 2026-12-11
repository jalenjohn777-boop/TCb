import { AuthSettingsWriteScope, type EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { XIcon } from "lucide-react";

import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../hooks/useSettings";
import { getAppModelOptionsForInstance, selectsPlanAgent } from "../modelSelection";
import { providerInstanceEntriesFor, type ProviderInstanceEntry } from "../providerInstances";
import { useEnvironmentProviders } from "../state/environments";
import { useEnvironmentScope } from "../state/session";
import type { ComposerControlSize } from "./chat/ComposerControl";
import { ProviderModelPicker } from "./chat/ProviderModelPicker";
import { TraitsPicker } from "./chat/TraitsPicker";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "./settings/settingsLayout";
import { Button } from "./ui/button";

/** TCb: the agents on a computer that can take delegated work. */
export function useSubagentProviderEntries(
  environmentId: EnvironmentId,
): ReadonlyArray<ProviderInstanceEntry> {
  const settings = useEnvironmentSettings(environmentId);
  const providers = useEnvironmentProviders().get(environmentId);
  return providerInstanceEntriesFor(providers ?? [], settings, null).filter(
    (entry) => entry.enabled && entry.isAvailable,
  );
}

/** TCb: picks the model and effort one agent uses when the main agent hands it work. */
export function SubagentModelControl({
  environmentId,
  entry,
  size = "sm",
}: {
  readonly environmentId: EnvironmentId;
  readonly entry: ProviderInstanceEntry;
  readonly size?: ComposerControlSize;
}) {
  const gt = useGT();
  const settings = useEnvironmentSettings(environmentId);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const saved = settings.subagentModels[entry.instanceId];
  const entries = [entry];
  const optionsByInstance = new Map([
    [entry.instanceId, getAppModelOptionsForInstance(settings, entry, saved?.model ?? null)],
  ]);
  const name = entry.displayName;

  if ((optionsByInstance.get(entry.instanceId)?.length ?? 0) === 0) {
    return (
      <span className="ms-auto text-xs text-muted-foreground">
        <T>No models yet</T>
      </span>
    );
  }

  return (
    <div className="ms-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-1">
      <ProviderModelPicker
        size={size}
        environmentId={environmentId}
        activeInstanceId={entry.instanceId}
        model={saved?.model ?? ""}
        lockedProvider={null}
        instanceEntries={entries}
        modelOptionsByInstance={optionsByInstance}
        triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
        triggerAriaLabel={gt`Model ${{ name }} uses as a subagent`}
        {...(saved === undefined
          ? { triggerLabel: gt({ context: "subagent model not chosen" })`Not set` }
          : {})}
        disabled={!canWrite}
        popupAlign="end"
        onInstanceModelChange={(instanceId, model) => {
          if (model === saved?.model) return;
          updateSettings({ subagentModels: { [instanceId]: { model } } });
        }}
      />
      {saved === undefined ? null : (
        <>
          <TraitsPicker
            size={size}
            provider={entry.driverKind}
            models={entry.models}
            model={saved.model}
            modelOptions={saved.options}
            allowPromptInjectedEffort={false}
            includePlanAgent={selectsPlanAgent(saved.options)}
            triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
            disabled={!canWrite}
            onModelOptionsChange={(options) =>
              updateSettings({
                subagentModels: {
                  [entry.instanceId]: {
                    model: saved.model,
                    ...(options === undefined ? {} : { options }),
                  },
                },
              })
            }
          />
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={!canWrite}
            aria-label={gt`Clear ${{ name }}'s subagent model`}
            onClick={() => updateSettings({ subagentModels: { [entry.instanceId]: null } })}
          >
            <XIcon />
          </Button>
        </>
      )}
    </div>
  );
}
