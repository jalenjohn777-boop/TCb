import { createFileRoute } from "@tanstack/react-router";

import { NetworkProxySettings } from "../components/settings/NetworkProxySettings";

export const Route = createFileRoute("/_chat/settings/network")({
  component: NetworkProxySettings,
});
