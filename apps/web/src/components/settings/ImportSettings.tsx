import { Link } from "@tanstack/react-router";
import { T, useGT } from "gt-react";

import { useEnvironments } from "../../state/environments";
import { Button } from "../ui/button";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";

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
    </SettingsPageContainer>
  );
}
