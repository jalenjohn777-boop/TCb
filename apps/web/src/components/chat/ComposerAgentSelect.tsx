import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ChevronDownIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { useComposerDraftStore } from "../../composerDraftStore";
import type { AppModelOption } from "../../modelSelection";
import type { ProviderInstanceEntry } from "../../providerInstances";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import { ComposerControl, type ComposerControlSize } from "./ComposerControl";
import { useComposerMenuProps } from "./composerEventScope";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { agentTintClass } from "./agentTint";
import { useComposerMenuState } from "./useComposerMenuState";

/** The model an agent starts with when it is picked by name. */
export function agentStartModel(
  instanceId: ProviderInstanceId,
  rememberedModel: string | undefined,
  options: ReadonlyArray<AppModelOption>,
): string | null {
  if (rememberedModel !== undefined && options.some(({ slug }) => slug === rememberedModel)) {
    return rememberedModel;
  }
  return options.find(({ isDefault }) => isDefault)?.slug ?? options[0]?.slug ?? null;
}

/** TCb: the main agent, picked apart from its model. */
export function ComposerAgentSelect({
  entries,
  activeInstanceId,
  lockedProvider,
  lockedContinuationGroupKey,
  modelOptionsByInstance,
  size,
  hidden,
  disabled,
  onSelect,
}: {
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly activeInstanceId: ProviderInstanceId;
  readonly lockedProvider: ProviderDriverKind | null;
  readonly lockedContinuationGroupKey: string | null;
  readonly modelOptionsByInstance: ReadonlyMap<ProviderInstanceId, ReadonlyArray<AppModelOption>>;
  readonly size: ComposerControlSize;
  readonly hidden: boolean;
  readonly disabled: boolean;
  readonly onSelect: (instanceId: ProviderInstanceId, model: string) => void;
}) {
  const gt = useGT();
  const floatingLayerProps = useComposerMenuProps();
  const [open, setOpen] = useComposerMenuState(hidden);
  const active = entries.find(({ instanceId }) => instanceId === activeInstanceId);
  const choices = entries.filter(
    (entry) =>
      entry.instanceId === activeInstanceId ||
      (entry.enabled &&
        entry.isAvailable &&
        (lockedProvider === null ||
          (entry.driverKind === lockedProvider &&
            (lockedContinuationGroupKey === null ||
              entry.continuationGroupKey === lockedContinuationGroupKey)))),
  );
  if (active === undefined) return null;
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        disabled={disabled || choices.length < 2}
        render={
          <ComposerControl
            size={size}
            className="ps-1.5"
            data-composer-agent-select
            aria-label={gt`Main agent: ${{ name: active.displayName }}`}
          />
        }
      >
        <AgentDot entry={active} />
        <span data-composer-control-label>{active.displayName}</span>
        <ChevronDownIcon aria-hidden data-composer-control-chevron className="size-3!" />
      </MenuTrigger>
      <MenuPopup align="start" {...floatingLayerProps}>
        <MenuRadioGroup
          value={activeInstanceId}
          onValueChange={(value) => {
            const entry = choices.find(({ instanceId }) => instanceId === value);
            if (entry === undefined || entry.instanceId === activeInstanceId) return;
            const model = agentStartModel(
              entry.instanceId,
              useComposerDraftStore.getState().stickyModelSelectionByProvider[entry.instanceId]
                ?.model,
              modelOptionsByInstance.get(entry.instanceId) ?? [],
            );
            if (model !== null) onSelect(entry.instanceId, model);
            setOpen(false);
          }}
        >
          {choices.map((entry) => (
            <MenuRadioItem key={entry.instanceId} value={entry.instanceId}>
              <span className="flex items-center gap-2">
                <AgentDot entry={entry} />
                {entry.displayName}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

function AgentDot({ entry }: { readonly entry: ProviderInstanceEntry }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-4.5 shrink-0 items-center justify-center rounded-full",
        agentTintClass(entry.driverKind),
      )}
    >
      <ProviderInstanceIcon
        driverKind={entry.driverKind}
        displayName={entry.displayName}
        acpRegistryAgentId={entry.acpRegistryAgentId}
        acpRegistryIconUrl={entry.acpRegistryIconUrl}
        iconClassName="size-3"
      />
    </span>
  );
}
