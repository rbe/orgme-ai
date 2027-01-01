import { MAX_TOOLS, type AiApp, type AiToolAnswer, type Tool } from "@rbe/orgme-contract";
import type { ToolsView } from "../shared/tools.ts";
import { isObject, objectOf } from "./jsonValue.ts";
import type { SendRequest } from "./outbound.ts";
import { aiError, RequestError } from "./requestError.ts";
import type { ContainerFacts } from "./thisMachine.ts";
import { braveSearchTool } from "./tools/braveSearch.ts";
import { fitsContract, loadTools, serverTools } from "./tools/mcpServer.ts";
import { memoryTools } from "./tools/memory.ts";
import { shortened, type OfferedTool } from "./tools/offeredTool.ts";
import { webFetchTool, type FindAddresses } from "./tools/webFetch.ts";
import {
  assertServerKeyIsSafe,
  parseTools,
  readTools,
  toolsView,
  writeTools,
  type McpServer,
  type ToolSettings,
} from "./toolSettings.ts";

// What the routes can do with the tools of the owner (docs/adr/ADR-2027-01-01-enk.md): show and
// change them, list them for an app, and call one. Each source is a module in tools/.

/** Below the limit of 30 seconds of OrgMe, so that no call goes on after OrgMe gave up. */
const CALL_LIMIT_MS = 25_000;

/** The number of tools of each built-in source, also when it is not usable now. */
const WEB_FETCH_TOOLS = 1;
const BRAVE_TOOLS = 1;
const MEMORY_TOOLS = 5;

function countFor(app: AiApp, { webFetch, braveSearch, memory, servers }: ToolSettings): number {
  const isOn = ({ apps }: { apps: AiApp[] }) => apps.includes(app);
  const ofServers = servers.filter(isOn).map(({ tools }) => tools?.length ?? 0);
  return [
    isOn(webFetch) ? WEB_FETCH_TOOLS : 0,
    isOn(braveSearch) ? BRAVE_TOOLS : 0,
    isOn(memory) ? MEMORY_TOOLS : 0,
    ...ofServers,
  ].reduce((sum, count) => sum + count, 0);
}

function assertNotTooMany(settings: ToolSettings): void {
  const apps = [settings.webFetch, settings.braveSearch, settings.memory, ...settings.servers];
  for (const app of new Set(apps.flatMap((source) => source.apps))) {
    const count = countFor(app, settings);
    if (count > MAX_TOOLS)
      throw new RequestError(
        400,
        `${app} would get ${count} tools. A model gets at most ${MAX_TOOLS}.`,
        "too-many-tools",
      );
  }
}

const HOST_ERROR_TEXT: Partial<Record<string, string>> = {
  unreachable: "The host of the tool does not answer.",
  "rejected-key": "The host of the tool refused the key.",
  "not-found": "The host of the tool does not have this address.",
  "rate-limited": "The host of the tool takes no more requests now. Try again later.",
  "provider-error": "The host of the tool answered with an error.",
};

/** A failure on the way to a host, with a text that speaks of the tool and not of an AI. */
function hostError(error: unknown): unknown {
  const text = error instanceof RequestError && HOST_ERROR_TEXT[error.code ?? ""];
  return text
    ? new RequestError(error.status, text, error.code, error.cause, error.providerStatus)
    : error;
}

/** Runs a work that ends with the app that asked, or at the time limit. */
async function withinLimit<T>(
  app: AbortSignal,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const limit = AbortSignal.timeout(CALL_LIMIT_MS);
  try {
    return await work(AbortSignal.any([app, limit]));
  } catch (error) {
    if (app.aborted) throw error;
    // Each source has its own error for a request that the limit stopped.
    throw hostError(limit.aborted ? aiError("unreachable", "time limit") : error);
  }
}

export interface ToolBoxParts {
  settingsFolder: string;
  /** null: there are no memory tools. */
  memoryFolder: string | null;
  send: SendRequest;
  facts: ContainerFacts;
  findAddresses?: FindAddresses;
}

export class ToolBox {
  private readonly parts: ToolBoxParts;

  constructor(parts: ToolBoxParts) {
    this.parts = parts;
  }

  private stored(): ToolSettings {
    return readTools(this.parts.settingsFolder);
  }

  private store(settings: ToolSettings): ToolsView {
    assertNotTooMany(settings);
    writeTools(this.parts.settingsFolder, settings);
    return this.view(settings);
  }

  private view(settings: ToolSettings): ToolsView {
    return toolsView(settings, this.parts.memoryFolder !== null);
  }

  settings(): ToolsView {
    return this.view(this.stored());
  }

  saveSettings(body: unknown): ToolsView {
    return this.store(parseTools(body, this.stored(), this.parts.facts));
  }

  /** Asks one stored server for its tools. Only a button of the owner comes here. */
  async load(body: unknown, signal: AbortSignal): Promise<ToolsView> {
    const { id } = objectOf(body);
    const server = this.stored().servers.find((known) => known.id === id);
    if (!server) throw new RequestError(404, "This server does not exist.");
    const tools = await withinLimit(signal, (limited) =>
      loadTools(server, this.sendTo(server), limited),
    );
    if (!tools.every(fitsContract))
      throw aiError("provider-error", "a tool without a usable input");
    // The owner can have changed the settings while the server answered.
    const now = this.stored();
    if (!now.servers.some((known) => known.id === id && known.url === server.url))
      throw new RequestError(404, "This server does not exist.");
    const servers = now.servers.map((known) => (known.id === id ? { ...known, tools } : known));
    return this.store({ ...now, servers });
  }

  /** Checks the key before each request, because a person can change the file. */
  private sendTo(server: McpServer): SendRequest {
    const { send, facts } = this.parts;
    return async (request) => {
      assertServerKeyIsSafe(server, facts);
      return send(request);
    };
  }

  private offeredTo(app: AiApp): OfferedTool[] {
    const { webFetch, braveSearch, memory, servers } = this.stored();
    const { send, findAddresses, memoryFolder } = this.parts;
    const offered = [
      ...(webFetch.apps.includes(app) ? [webFetchTool(send, findAddresses)] : []),
      ...(braveSearch.apps.includes(app) && braveSearch.key
        ? [braveSearchTool(send, braveSearch.key)]
        : []),
      ...(memory.apps.includes(app) && memoryFolder ? memoryTools(memoryFolder) : []),
      ...servers
        .filter(({ apps }) => apps.includes(app))
        .flatMap((server) => serverTools(server, this.sendTo(server))),
    ];
    // No save goes over the limit. A file that a person changed can, and a longer list is no list.
    return offered.slice(0, MAX_TOOLS);
  }

  list(app: AiApp): { tools: Tool[] } {
    return { tools: this.offeredTo(app).map(({ tool }) => tool) };
  }

  async call(
    app: AiApp,
    name: string,
    args: unknown,
    byOwner: boolean,
    signal: AbortSignal,
  ): Promise<AiToolAnswer> {
    const offered = this.offeredTo(app).find(({ tool }) => tool.name === name);
    if (!offered) throw new RequestError(404, "This app has no tool with this name.");
    if (!isObject(args)) throw new RequestError(400, "The body is not an object.");
    if (offered.tool.external && !byOwner)
      throw new RequestError(
        403,
        "The owner has to confirm a call of this tool.",
        "owner-action-missing",
      );
    const { text, failed } = await withinLimit(signal, (limited) => offered.run(args, limited));
    return { text: shortened(text), failed };
  }
}
