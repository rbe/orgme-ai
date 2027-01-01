import type { AiApp } from "@rbe/orgme-contract";
import { BUILT_IN_NAMES, SERVER_NAME_PATTERN } from "../shared/tools.ts";
import type { McpServerDraft, McpServerView, ToolsDraft, ToolsView } from "../shared/tools.ts";

// The changes of the tools card. Each one is made on the tools as they are stored now, so
// another page that saved in the meantime loses nothing.

export type ToolsChange = (now: ToolsDraft) => ToolsDraft;

function serverDraft({ id, name, url, apps }: McpServerView): McpServerDraft {
  return { id, name, url, apps };
}

/** The stored tools as a body that changes nothing. Each key that it leaves out stays. */
export function draftOfTools({ webFetch, braveSearch, memory, servers }: ToolsView): ToolsDraft {
  return {
    webFetch: { apps: webFetch.apps },
    braveSearch: { apps: braveSearch.apps },
    memory: { apps: memory.apps },
    servers: servers.map(serverDraft),
  };
}

export type BuiltIn = "webFetch" | "braveSearch" | "memory";

function withApp(apps: readonly AiApp[], app: AiApp, isOn: boolean): AiApp[] {
  const others = apps.filter((one) => one !== app);
  return isOn ? [...others, app] : others;
}

export const switchBuiltIn =
  (source: BuiltIn, app: AiApp, isOn: boolean): ToolsChange =>
  (now) => ({ ...now, [source]: { ...now[source], apps: withApp(now[source].apps, app, isOn) } });

export const setBraveKey =
  (key: string | null): ToolsChange =>
  (now) => ({
    ...now,
    // Brave Search does nothing without a key, so its switches go off with it.
    braveSearch: { key, apps: key === null ? [] : now.braveSearch.apps },
  });

const changeServer =
  (id: string, change: (server: McpServerDraft) => McpServerDraft): ToolsChange =>
  (now) => ({
    ...now,
    servers: now.servers.map((server) => (server.id === id ? change(server) : server)),
  });

export const switchServer = (id: string, app: AiApp, isOn: boolean): ToolsChange =>
  changeServer(id, (server) => ({ ...server, apps: withApp(server.apps, app, isOn) }));

export const setServerKey = (id: string, key: string | null): ToolsChange =>
  changeServer(id, (server) => ({ ...server, key }));

export const removeServer =
  (id: string): ToolsChange =>
  (now) => ({ ...now, servers: now.servers.filter((server) => server.id !== id) });

export interface NewServer {
  name: string;
  url: string;
  key: string;
}

export const addServer =
  ({ name, url, key }: NewServer): ToolsChange =>
  (now) => ({
    ...now,
    servers: [...now.servers, { name, url: url.trim(), key: key.trim() || null, apps: [] }],
  });

export function isServerName(name: string): boolean {
  return SERVER_NAME_PATTERN.test(name) && !BUILT_IN_NAMES.some((one) => one === name);
}
