// The bodies of the routes for the tools of the owner, for the server and for the settings page
// (docs/adr/ADR-2027-01-01-enk.md). shared/openapi.json describes the same shapes.
import type { AiApp, ToolKind } from "@rbe/orgme-contract";

/** The apps that give tools to a model. The page shows one switch for each of them. */
export const TOOL_APPS: readonly AiApp[] = ["orgme"];

/** The host that gets each word of a web search. */
export const BRAVE_HOST = "api.search.brave.com";

/** The form of the name of a server. It is the first part of the name of each of its tools. */
export const SERVER_NAME_PATTERN = /^[a-z][a-z0-9]{0,14}$/;

/** The first parts of the names of the built-in tools. */
export const BUILT_IN_NAMES = ["web", "brave", "memory"] as const;

/** Why the service refuses a value of the tools. The page has a text for each code. */
export const TOOLS_ERROR_CODES = ["name-wrong", "name-taken", "too-many-tools"] as const;

export type ToolsErrorCode = (typeof TOOLS_ERROR_CODES)[number];

/** One tool of a server, as the owner sees it. */
export interface ServerToolView {
  name: string;
  description: string;
  kind: ToolKind;
}

/** One MCP server as the page reads it. A stored key never leaves the service. */
export interface McpServerView {
  id: string;
  name: string;
  url: string;
  keySet: boolean;
  /** The apps whose switch is on. */
  apps: AiApp[];
  /** null: the owner has not loaded the tools yet. */
  tools: ServerToolView[] | null;
}

export interface ToolsView {
  webFetch: { apps: AiApp[] };
  braveSearch: { keySet: boolean; apps: AiApp[] };
  memory: {
    /** False when this copy of the service has no folder for the notes. */
    available: boolean;
    apps: AiApp[];
  };
  servers: McpServerView[];
}

/** One MCP server as the page saves it. */
export interface McpServerDraft {
  /** Left out for a new server. */
  id?: string;
  name: string;
  url: string;
  /** Left out: the stored key stays for the same address. null: no key. */
  key?: string | null;
  apps: AiApp[];
}

export interface ToolsDraft {
  webFetch: { apps: AiApp[] };
  braveSearch: { key?: string | null; apps: AiApp[] };
  memory: { apps: AiApp[] };
  /** A stored server that the list leaves out is deleted with its key. */
  servers: McpServerDraft[];
}

/** The body of POST /settings/tools/load: the stored server that the service asks for its tools. */
export interface LoadQuestion {
  id: string;
}
