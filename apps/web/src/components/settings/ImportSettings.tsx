import type { ImportPathMapping } from "@t3tools/contracts";
import { resolvePastedPath } from "@t3tools/shared/path";
import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import { ArrowRightIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { useEnvironments } from "../../state/environments";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import {
  useScopedSettings,
  useScopedSettingsWriteAllowed,
  useUpdateScopedSettings,
} from "./useScopedSettings";

const EMPTY_MAPPINGS: ReadonlyArray<ImportPathMapping> = [];

/** Compares folders the way Windows and POSIX both accept: either slash, no trailing one, any case. */
const folderKey = (value: string) =>
  value.trim().replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase();

/** The server ignores a mapping whose new folder sits inside its old one, so say so here. */
function importPathMappingProblem(from: string, to: string): "empty" | "nested" | null {
  const fromKey = folderKey(from);
  const toKey = folderKey(to);
  if (fromKey.length === 0 || toKey.length === 0) return "empty";
  return toKey === fromKey || toKey.startsWith(`${fromKey}/`) ? "nested" : null;
}

/** TCb: one place to bring in projects and chats that other agent apps left on each computer. */
export function ImportSettings() {
  const gt = useGT();
  const { environments } = useEnvironments();
  return (
    <SettingsPageContainer className="gap-6">
      <SettingsSection
        id="import-projects"
        title={gt`Import projects and their threads`}
        description={gt`Finds chats that Claude, Codex and other agents saved on the computer. Folders under Downloads and Documents/Codex count as projects; the home folder and temporary folders do not.`}
      >
        {environments.map((environment) => (
          <SettingsRow
            key={environment.environmentId}
            title={environment.label}
            control={
              <Button
                size="sm"
                variant="outline"
                render={<Link to="/welcome" hash={`projects:${environment.environmentId}`} />}
              >
                <T context="verb, opens a page">Open</T>
              </Button>
            }
          />
        ))}
      </SettingsSection>
      <ImportPathMappingsSection />
    </SettingsPageContainer>
  );
}

function ImportPathMappingsSection() {
  const gt = useGT();
  const mappings = useScopedSettings((settings) => settings.importPathMappings) ?? EMPTY_MAPPINGS;
  const updateSettings = useUpdateScopedSettings();
  const canWrite = useScopedSettingsWriteAllowed();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const problem = importPathMappingProblem(from, to);
  const save = (next: ReadonlyArray<ImportPathMapping>) =>
    updateSettings({ importPathMappings: [...next] });
  const add = () => {
    if (problem !== null) return;
    const mapping = { from: from.trim(), to: to.trim() };
    // A second mapping for the same old folder replaces the first.
    save([
      ...mappings.filter((entry) => folderKey(entry.from) !== folderKey(mapping.from)),
      mapping,
    ]);
    setFrom("");
    setTo("");
  };

  return (
    <SettingsSection
      id="import-path-mappings"
      title={gt`Old path mappings`}
      description={gt`When a project has moved, chats recorded in its old folder are imported as if they were made in the new one.`}
    >
      {mappings.map((mapping) => (
        <SettingsRow
          key={mapping.from}
          serverScoped
          settingKeys={["importPathMappings"]}
          title={<span className="break-all font-mono text-xs">{mapping.from}</span>}
          description={
            <span className="flex items-start gap-1 break-all font-mono text-xs">
              <ArrowRightIcon className="mt-0.5 size-3 shrink-0" />
              {mapping.to}
            </span>
          }
          control={
            <Button
              size="icon-sm"
              variant="ghost-destructive"
              disabled={!canWrite}
              aria-label={gt`Remove mapping`}
              onClick={() => save(mappings.filter((entry) => entry !== mapping))}
            >
              <XIcon />
            </Button>
          }
        />
      ))}
      <SettingsRow
        serverScoped
        settingKeys={["importPathMappings"]}
        title={mappings.length === 0 ? gt`No mappings yet.` : gt`Add mapping`}
      >
        <form
          className="mt-3 flex flex-col gap-2 pb-2 sm:flex-row sm:items-center"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <Input
            size="sm"
            className="sm:flex-1"
            value={from}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setFrom((previous) => resolvePastedPath(previous, next));
            }}
            placeholder={gt`Old folder`}
            aria-label={gt`Old folder`}
            spellCheck={false}
            disabled={!canWrite}
          />
          <ArrowRightIcon className="hidden size-4 shrink-0 text-muted-foreground sm:block" />
          <Input
            size="sm"
            className="sm:flex-1"
            value={to}
            onChange={(event) => {
              const next = event.currentTarget.value;
              setTo((previous) => resolvePastedPath(previous, next));
            }}
            placeholder={gt`New folder`}
            aria-label={gt`New folder`}
            spellCheck={false}
            disabled={!canWrite}
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={!canWrite || problem !== null}
          >
            <PlusIcon />
            <T>Add mapping</T>
          </Button>
        </form>
        {problem === "nested" ? (
          <p className="pb-2 text-xs text-destructive">
            <T>The new folder cannot be the old folder or inside it.</T>
          </p>
        ) : null}
      </SettingsRow>
    </SettingsSection>
  );
}
