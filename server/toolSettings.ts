import { randomUUID } from "node:crypto";
import type { Tool as McpTool } from "@modelcontextprotocol/client";
import { AI_APPS, type AiApp } from "@rbe/orgme-contract";
import { BUILT_IN_NAMES, SERVER_NAME_PATTERN, type ToolsView } from "../shared/tools.ts";
import { isObject, listOf, objectOf, type JsonObject } from "./jsonValue.ts";
import { RequestError } from "./requestError.ts";
import { assertKeyIsSafe, isStoredAddress, parseAddress, readKey } from "./settings.ts";
import { readSettingsFile, wrongFile, writeSettingsFile } from "./settingsFile.ts";
import { isOnThisMachine, type ContainerFacts } from "./thisMachine.ts";
import { contractNames, kindOfTool } from "./tools/mcpServer.ts";

// The tools of the owner (docs/adr/ADR-2027-01-01-enk.md): one file beside settings.json. An
// older copy of the service does not know this file, so it deletes nothing in it.

const TOOLS_FILE = "tools.json";
const MAX_SERVERS = 30;

export interface McpServer {
  id: string;
  name: string;
  url: string;
  key: string | null;
  apps: AiApp[];
  /** As the server describes them. null: the owner has not loaded them. */
  tools: McpTool[] | null;
}

export interface ToolSettings {
  webFetch: { apps: AiApp[] };
  braveSearch: { key: string | null; apps: AiApp[] };
  memory: { apps: AiApp[] };
  servers: McpServer[];
}

export function emptyTools(): ToolSettings {
  return {
    webFetch: { apps: [] },
    braveSearch: { key: null, apps: [] },
    memory: { apps: [] },
    servers: [],
  };
}

function parseApps(body: JsonObject, where: string): AiApp[] {
  const { apps } = body;
  if (!Array.isArray(apps) || !apps.every((app) => AI_APPS.includes(app as AiApp)))
    throw new RequestError(400, `${where}.apps is not a list of apps.`);
  return AI_APPS.filter((app) => apps.includes(app));
}

function parseServerName(value: unknown): string {
  if (
    typeof value !== "string" ||
    !SERVER_NAME_PATTERN.test(value) ||
    BUILT_IN_NAMES.some((name) => name === value)
  )
    throw new RequestError(
      400,
      `The name of a server is 1 to 15 small letters and digits, starts with a letter, and is none of ${BUILT_IN_NAMES.join(", ")}.`,
      "name-wrong",
    );
  return value;
}

function parseServerUrl(value: unknown): URL {
  if (typeof value !== "string" || value.length > 2000)
    throw new RequestError(400, "The address of a server is not a text.", "address-wrong");
  return parseAddress(value.trim(), "a server");
}

/** Refuses a key that would go to another machine without https. */
export function assertServerKeyIsSafe(
  { url, key }: Pick<McpServer, "url" | "key">,
  facts: ContainerFacts,
): void {
  const address = new URL(url);
  assertKeyIsSafe(isOnThisMachine(address, facts), address, key);
}

function parseServer(body: unknown, stored: ToolSettings, facts: ContainerFacts): McpServer {
  const given = objectOf(body);
  const known = stored.servers.find(({ id }) => id === given.id);
  if (given.id !== undefined && !known)
    throw new RequestError(409, "This server does not exist any more. Load the page again.");
  const name = parseServerName(given.name);
  const url = parseServerUrl(given.url);
  const apps = parseApps(given, `servers.${name}`);
  const sameUrl = known?.url === url.href;
  const givenKey = readKey({ ...given, apiKey: given.key }, `servers.${name}`);
  const key = givenKey === undefined ? (sameUrl ? known.key : null) : givenKey;
  assertServerKeyIsSafe({ url: url.href, key }, facts);
  return {
    id: known?.id ?? randomUUID(),
    name,
    url: url.href,
    key,
    // The owner switched on the tools of the old address, and not those of a new one.
    apps: sameUrl ? apps : [],
    tools: sameUrl ? known.tools : null,
  };
}

function assertNamesDiffer(servers: readonly McpServer[]): void {
  const names = servers.map(({ name }) => name);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice) throw new RequestError(400, `Two servers have the name ${twice}.`, "name-taken");
}

/** Reads the body of PUT /settings/tools. */
export function parseTools(
  body: unknown,
  stored: ToolSettings,
  facts: ContainerFacts,
): ToolSettings {
  const { webFetch, braveSearch, memory, servers } = objectOf(body);
  if (!Array.isArray(servers) || servers.length > MAX_SERVERS)
    throw new RequestError(400, `servers is not a list of at most ${MAX_SERVERS}.`);
  const brave = objectOf(braveSearch);
  const braveKey = readKey({ apiKey: brave.key }, "braveSearch");
  const next = {
    webFetch: { apps: parseApps(objectOf(webFetch), "webFetch") },
    braveSearch: {
      key: braveKey === undefined ? stored.braveSearch.key : braveKey,
      apps: parseApps(brave, "braveSearch"),
    },
    memory: { apps: parseApps(objectOf(memory), "memory") },
    servers: servers.map((server) => parseServer(server, stored, facts)),
  };
  assertNamesDiffer(next.servers);
  return next;
}

function storedApps(value: unknown): AiApp[] {
  const apps = listOf(objectOf(value).apps);
  return AI_APPS.filter((app) => apps.includes(app));
}

function isStoredKey(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isStoredTool(value: unknown): value is McpTool {
  const { name, inputSchema } = objectOf(value);
  return typeof name === "string" && isObject(inputSchema) && inputSchema.type === "object";
}

function storedServer(value: unknown): McpServer {
  const { id, name, url, key, tools } = objectOf(value);
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    !SERVER_NAME_PATTERN.test(name) ||
    !isStoredAddress(url) ||
    !isStoredKey(key) ||
    !(tools === null || (Array.isArray(tools) && tools.every(isStoredTool)))
  )
    throw wrongFile(TOOLS_FILE, "holds a wrong server");
  return { id, name, url, key, apps: storedApps(value), tools };
}

export function readTools(folder: string): ToolSettings {
  const file = readSettingsFile(folder, TOOLS_FILE);
  if (file === undefined) return emptyTools();
  const { webFetch, braveSearch, memory, servers } = objectOf(file);
  const { key = null } = objectOf(braveSearch);
  if (!isStoredKey(key)) throw wrongFile(TOOLS_FILE, "holds a wrong key");
  if (!Array.isArray(servers)) throw wrongFile(TOOLS_FILE, "holds no list of servers");
  return {
    webFetch: { apps: storedApps(webFetch) },
    braveSearch: { key, apps: storedApps(braveSearch) },
    memory: { apps: storedApps(memory) },
    servers: servers.map(storedServer),
  };
}

export function writeTools(folder: string, tools: ToolSettings): void {
  writeSettingsFile(folder, TOOLS_FILE, tools);
}

/** The tools without their keys. */
export function toolsView(tools: ToolSettings, hasMemoryFolder: boolean): ToolsView {
  return {
    webFetch: tools.webFetch,
    braveSearch: { keySet: tools.braveSearch.key !== null, apps: tools.braveSearch.apps },
    memory: { available: hasMemoryFolder, apps: tools.memory.apps },
    servers: tools.servers.map(({ key, tools: loaded, ...server }) => {
      const names = contractNames(server.name, loaded ?? []);
      const view = loaded?.map((tool, index) => ({
        name: names[index],
        description: tool.description ?? "",
        kind: kindOfTool(tool),
      }));
      return { ...server, keySet: key !== null, tools: view ?? null };
    }),
  };
}
