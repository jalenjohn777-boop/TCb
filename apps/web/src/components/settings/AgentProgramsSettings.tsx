import {
  AuthProvidersManageScope,
  type EnvironmentId,
  type ServerProvider,
} from "@t3tools/contracts";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT, useMessages, Var } from "gt-react";
import { useRef, useState } from "react";

import { m } from "~/i18n/messages";

import {
  agentProgramInstallAction,
  agentProgramInstalling,
  agentProgramMissing,
  agentProgramProviders,
  agentProgramSelfCheckReason,
  agentProgramSource,
  agentProgramVersion,
} from "../../lib/agentPrograms";
import { formatProviderDriverKindLabel } from "../../providerModels";
import { useEnvironmentProviders, useEnvironments } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";

/** TCb: which program each agent runs, per computer, and where it came from. */
export function AgentProgramsSettings() {
  const gt = useGT();
  const { targets } = useSettingsScope();
  const { environments } = useEnvironments();
  const providersByEnvironment = useEnvironmentProviders();
  const environmentIds = [...new Set(targets.map((target) => target.environmentId))];

  return (
    <SettingsPageContainer className="gap-6">
      {environmentIds.map((environmentId) => {
        const label =
          environments.find((entry) => entry.environmentId === environmentId)?.label ??
          environmentId;
        const providers = agentProgramProviders(providersByEnvironment.get(environmentId) ?? []);
        return (
          <SettingsSection
            key={environmentId}
            id={environmentIds.length === 1 ? "agent-programs" : `agent-programs-${environmentId}`}
            title={environmentIds.length === 1 ? gt`Agent programs` : label}
            description={gt`Codex and Claude run the program their desktop app ships when it is installed, and a separately installed one otherwise. When a desktop app updates, idle agents switch to the new program at once; agents still working switch when their current task ends. A program not seen before is self-checked first: it must start, list models and open a session, without sending anything. If it fails and another copy on this computer passes, the agent runs that one instead. A path typed in an agent's settings is always kept. A missing program can be installed here with the vendor's own install script.`}
          >
            {providers.length === 0 ? (
              <SettingsRow title={<T>No agents are turned on.</T>} />
            ) : (
              providers.map((provider) => (
                <AgentProgramRow
                  key={provider.instanceId}
                  environmentId={environmentId}
                  provider={provider}
                />
              ))
            )}
          </SettingsSection>
        );
      })}
    </SettingsPageContainer>
  );
}

function AgentProgramRow({
  environmentId,
  provider,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider;
}) {
  const gt = useGT();
  const canRefresh = useAtomValue(serverEnvironment.refreshProviders.permissionAtom(environmentId));
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    label: "Check agent program",
  });
  const [checking, setChecking] = useState(false);
  const name = provider.displayName?.trim() || formatProviderDriverKindLabel(provider.driver);

  const check = async () => {
    setChecking(true);
    await refreshProviders({ environmentId, input: { instanceId: provider.instanceId } });
    setChecking(false);
  };

  return (
    <SettingsRow
      title={name}
      description={<AgentProgramDescription provider={provider} />}
      control={
        <div className="flex flex-col items-end gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={!canRefresh || checking}
            aria-label={gt`Check ${{ name }}'s program again`}
            onClick={() => void check()}
          >
            <RefreshIcon refreshing={checking} />
            <T>Check again</T>
          </Button>
          {agentProgramMissing(provider) && provider.setup?.canInstall === true ? (
            <AgentProgramInstall environmentId={environmentId} provider={provider} name={name} />
          ) : null}
        </div>
      }
    />
  );
}

/**
 * TCb: installs a missing program with the vendor's install script, the same one the welcome
 * page and the provider settings run; it puts the CLI where TCb looks and on the user's PATH.
 */
function AgentProgramInstall({
  environmentId,
  provider,
  name,
}: {
  readonly environmentId: EnvironmentId;
  readonly provider: ServerProvider;
  readonly name: string;
}) {
  const gt = useGT();
  const messages = useMessages();
  const target = { environmentId, input: { instanceId: provider.instanceId } };
  const { data: installation, error: queryError } = useEnvironmentQuery(
    serverEnvironment.providerInstallState(target),
    messages,
  );
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const commandOptions = { reportFailure: false, reportDefect: false };
  const startInstall = useAtomCommand(serverEnvironment.startProviderInstall, commandOptions);
  const cancelInstall = useAtomCommand(serverEnvironment.cancelProviderInstall, commandOptions);
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const action = agentProgramInstallAction(provider, installation);

  const run = async <A, E>(request: () => Promise<AtomCommandResult<A, E>>) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError(null);
    const settled = await settlePromise(request);
    pendingRef.current = false;
    setPending(false);
    if (settled._tag === "Failure") {
      setError(gt`Installation failed. Try again.`);
      return;
    }
    const result = settled.value;
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      setError(
        failure instanceof Error
          ? (thrownErrorMessage(failure, m) ?? failure.message)
          : gt`Installation failed. Try again.`,
      );
    }
  };

  const progress =
    installation !== null && agentProgramInstalling(installation)
      ? installation.phase === "downloading"
        ? installation.totalBytes === null
          ? gt`Downloading ${{ downloaded: (installation.downloadedBytes / 1_000_000).toFixed(1) }} MB.`
          : gt`Downloading ${{ downloaded: (installation.downloadedBytes / 1_000_000).toFixed(1) }} MB of ${{ total: (installation.totalBytes / 1_000_000).toFixed(1) }} MB.`
        : installation.phase === "extracting"
          ? gt`Extracting ${{ name }}.`
          : gt`Checking ${{ name }}.`
      : null;
  const failureMessage =
    installation !== null && installation.phase === "failed" ? installation.message : null;
  const shownError = error ?? queryError ?? failureMessage;

  return (
    <div className="flex max-w-64 flex-col items-end gap-1 text-right text-xs">
      {progress !== null ? (
        <p role="status" className="text-muted-foreground tabular-nums">
          {progress}
        </p>
      ) : null}
      {action === "cancel" ? (
        <Button
          size="sm"
          variant="outline"
          disabled={pending || !canManage}
          onClick={() => {
            const operationId = installation?.operationId;
            if (!operationId) return;
            void run(() =>
              cancelInstall({
                environmentId,
                input: { instanceId: provider.instanceId, operationId },
              }),
            );
          }}
        >
          <T>Cancel installation</T>
        </Button>
      ) : action !== null ? (
        <Button
          size="sm"
          disabled={pending || !canManage}
          onClick={() => void run(() => startInstall(target))}
        >
          {action === "retry" ? gt`Retry installation` : gt`Install ${{ name }}`}
        </Button>
      ) : null}
      {shownError ? (
        <p role="alert" className="text-destructive [overflow-wrap:anywhere]">
          {shownError}
        </p>
      ) : null}
    </div>
  );
}

/** Source, version and location of an agent's program; also the header's tooltip line. */
export function AgentProgramDescription({ provider }: { readonly provider: ServerProvider }) {
  const m = useMessages();
  const version = agentProgramVersion(provider);
  return (
    <span className="flex flex-col gap-0.5">
      <span>
        {m(agentProgramSource(provider))}
        {version !== null ? (
          <>
            {" · "}
            <T>
              Version <Var>{version}</Var>
            </T>
          </>
        ) : null}
      </span>
      {agentProgramMissing(provider) ? (
        <span className="text-warning-foreground">
          <T>The program could not be found or started.</T>
        </span>
      ) : null}
      {provider.program !== undefined ? (
        <span className="font-mono text-2xs break-all opacity-80">{provider.program.path}</span>
      ) : null}
      {provider.program !== undefined && !agentProgramMissing(provider) ? (
        <AgentProgramSelfCheck program={provider.program} />
      ) : null}
    </span>
  );
}

/** TCb: the self-check of a new program file, and a fallback when the preferred one failed. */
function AgentProgramSelfCheck({
  program,
}: {
  readonly program: NonNullable<ServerProvider["program"]>;
}) {
  const m = useMessages();
  const { selfCheck, fallbackFrom } = program;
  return (
    <>
      {fallbackFrom !== undefined ? (
        <span className="text-warning-foreground">
          <T>
            Fell back: the preferred program
            <Var>{fallbackFrom.version ? ` ${fallbackFrom.version}` : ""}</Var> failed its
            self-check (<Var>{m(agentProgramSelfCheckReason(fallbackFrom.reason))}</Var>), so this
            one runs in its place. The preferred one is tried again when it updates, or within 6
            hours.
          </T>
          <span className="block font-mono text-2xs break-all opacity-80">{fallbackFrom.path}</span>
        </span>
      ) : null}
      {selfCheck?.status === "passed" ? (
        <span>
          <T>Self-check passed: it starts, lists models and opens a session.</T>
        </span>
      ) : selfCheck?.status === "unverified" && selfCheck.reason !== undefined ? (
        <span>
          <T>
            Not self-checked yet: <Var>{m(agentProgramSelfCheckReason(selfCheck.reason))}</Var>.
          </T>
        </span>
      ) : selfCheck?.status === "failed" && selfCheck.reason !== undefined ? (
        <span className="text-warning-foreground">
          <T>
            Self-check failed: <Var>{m(agentProgramSelfCheckReason(selfCheck.reason))}</Var>. When
            another copy on this computer passes, the agent switches to it.
          </T>
          {selfCheck.detail ? (
            <span className="block font-mono text-2xs break-all opacity-80">
              {selfCheck.detail}
            </span>
          ) : null}
        </span>
      ) : null}
    </>
  );
}
