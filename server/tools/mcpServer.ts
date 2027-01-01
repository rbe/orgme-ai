import type http from "node:http";
import { Readable } from "node:stream";
import {
  Client,
  ProtocolError,
  StreamableHTTPClientTransport,
  type CallToolResult,
  type FetchLike,
  type Tool as McpTool,
} from "@modelcontextprotocol/client";
import {
  MAX_TOOL_DESCRIPTION,
  TOOL_HOST_PATTERN,
  TOOL_NAME_PATTERN,
  type AiToolAnswer,
  type ToolKind,
} from "@rbe/orgme-contract";
import { version } from "../../package.json" with { type: "json" };
import { codeOfStatus, MAX_SHORT_ANSWER_BYTES, type SendRequest } from "../outbound.ts";
import { aiError, RequestError } from "../requestError.ts";
import type { McpServer } from "../toolSettings.ts";
import { routeOf, type OfferedTool } from "./offeredTool.ts";

// An MCP server that the owner added by its address (docs/adr/ADR-2027-01-01-enk.md). Each load
// and each call is a connection of its own. The package speaks the protocol in both of its forms.
// Every request of it goes through mcpFetch, which reaches only the address of the server.

const MAX_PAGES = 10;
const MAX_NAME_LENGTH = 40;
const END_LIMIT_MS = 1000;

/** What went wrong on the way to the server. The package hides it behind errors of its own. */
class Trouble {
  error: RequestError | null = null;
  private readonly controller = new AbortController();
  /** Ends the whole work. Without it, the package waits for an answer that no longer comes. */
  readonly signal = this.controller.signal;

  note(error: RequestError): void {
    this.error = error;
  }

  stop(error: RequestError): void {
    this.error = error;
    this.controller.abort();
  }
}

/** The parts of an answer, up to a size, so that a server without an end does not fill the memory. */
async function* limited(answer: http.IncomingMessage, trouble: Trouble): AsyncGenerator<Buffer> {
  let size = 0;
  try {
    for await (const part of answer as AsyncIterable<Buffer>) {
      size += part.length;
      if (size > MAX_SHORT_ANSWER_BYTES) throw aiError("provider-error", "answer too large");
      yield part;
    }
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    trouble.stop(error instanceof RequestError ? error : aiError("unreachable", code));
    throw error;
  }
}

const STATUS_WITHOUT_BODY = [204, 205, 304];

function responseOf(answer: http.IncomingMessage, trouble: Trouble): Response {
  const status = answer.statusCode ?? 502;
  const headers = new Headers();
  for (const [name, value] of Object.entries(answer.headers))
    if (value !== undefined) headers.set(name, String(value));
  if (STATUS_WITHOUT_BODY.includes(status)) {
    answer.resume();
    return new Response(null, { status, headers });
  }
  return new Response(Readable.toWeb(Readable.from(limited(answer, trouble))) as ReadableStream, {
    status,
    headers,
  });
}

function mcpFetch(
  server: McpServer,
  send: SendRequest,
  running: AbortSignal,
  trouble: Trouble,
): FetchLike {
  return async (url, init) => {
    const method = init?.method ?? "GET";
    // GET opens a second stream for messages that no call asked for. 405 says that there is none.
    if (method !== "POST" && method !== "DELETE") return new Response(null, { status: 405 });
    if (String(url) !== server.url) throw new Error("another address than the one of the server");
    const headers = Object.fromEntries(new Headers(init?.headers));
    if (server.key !== null) headers.authorization = `Bearer ${server.key}`;
    // The end of a session goes out also when the work was stopped.
    const signal = method === "DELETE" ? AbortSignal.timeout(END_LIMIT_MS) : running;
    const signals = init?.signal ? [signal, init.signal] : [signal];
    try {
      const answer = await send({
        method,
        url: server.url,
        headers,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        signal: AbortSignal.any(signals),
      });
      const status = answer.statusCode ?? 0;
      if (status >= 300) trouble.note(aiError(codeOfStatus(status), `status ${status}`, status));
      return responseOf(answer, trouble);
    } catch (error) {
      if (error instanceof RequestError) trouble.note(error);
      throw error;
    }
  };
}

/** Connects, does one work, and disconnects. */
async function withServer<T>(
  server: McpServer,
  send: SendRequest,
  signal: AbortSignal,
  work: (client: Client, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const trouble = new Trouble();
  const running = AbortSignal.any([signal, trouble.signal]);
  const transport = new StreamableHTTPClientTransport(new URL(server.url), {
    fetch: mcpFetch(server, send, running, trouble),
    requestInit: { redirect: "error" },
    reconnectionOptions: {
      maxRetries: 0,
      initialReconnectionDelay: 0,
      maxReconnectionDelay: 0,
      reconnectionDelayGrowFactor: 1,
    },
  });
  const client = new Client(
    { name: "orgme-ai", version },
    { versionNegotiation: { mode: "auto" }, inputRequired: { autoFulfill: false } },
  );
  try {
    await client.connect(transport, { signal: running });
    trouble.error = null;
    return await work(client, running);
  } catch (error) {
    if (signal.aborted || error instanceof ProtocolError || error instanceof RequestError)
      throw error;
    throw trouble.error ?? aiError("provider-error", (error as Error).name);
  } finally {
    // A server with sessions keeps each one until it is ended. Its answer is not worth a long wait.
    await transport.terminateSession().catch(() => undefined);
    await client.close().catch(() => undefined);
  }
}

/** The tools of the server, as it describes them. Only a button of the owner calls this. */
export async function loadTools(
  server: McpServer,
  send: SendRequest,
  signal: AbortSignal,
): Promise<McpTool[]> {
  try {
    return await withServer(server, send, signal, async (client, running) => {
      const tools: McpTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const answer = await client.listTools(cursor ? { cursor } : undefined, { signal: running });
        tools.push(...answer.tools);
        cursor = answer.nextCursor;
        if (!cursor) return tools;
      }
      throw aiError("provider-error", "too many pages of tools");
    });
  } catch (error) {
    if (error instanceof ProtocolError) throw aiError("provider-error", `protocol ${error.code}`);
    throw error;
  }
}

function textOfContent(content: CallToolResult["content"][number]): string {
  if (content.type === "text") return content.text;
  if (content.type === "resource" && "text" in content.resource) return content.resource.text;
  if (content.type === "resource_link") return `${content.name}: ${content.uri}`;
  return `[left out: ${content.type}]`;
}

function answerOf(result: CallToolResult): AiToolAnswer {
  const text = (result.content ?? []).map(textOfContent).join("\n");
  const structured = result.structuredContent ? JSON.stringify(result.structuredContent) : "";
  return { text: text || structured || "Done.", failed: result.isError === true };
}

async function callTool(
  server: McpServer,
  tool: McpTool,
  args: Record<string, unknown>,
  send: SendRequest,
  signal: AbortSignal,
): Promise<AiToolAnswer> {
  try {
    return await withServer(server, send, signal, async (client, running) =>
      // With the stored definition, the package neither asks for the tools again nor repeats the call.
      // Without an output schema it reports no failure after the tool did its work.
      answerOf(
        await client.callTool(
          { name: tool.name, arguments: args },
          { signal: running, toolDefinition: { ...tool, outputSchema: undefined } },
        ),
      ),
    );
  } catch (error) {
    // The server refuses the call, mostly because of an argument. The model can correct that.
    if (error instanceof ProtocolError) return { text: error.message, failed: true };
    throw error;
  }
}

/** The protocol calls these hints no proof, so a missing one counts as the worse case. */
export function kindOfTool({ annotations }: McpTool): ToolKind {
  if (annotations?.readOnlyHint === true) return "read";
  return annotations?.destructiveHint === false ? "write" : "delete";
}

/** One name in the form of the contract for each tool, in the order of the list. */
export function contractNames(server: string, tools: readonly McpTool[]): string[] {
  const used = new Set<string>();
  return tools.map(({ name }) => {
    const plain = `${server}_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
    let fitted = plain.slice(0, MAX_NAME_LENGTH);
    for (let count = 2; used.has(fitted); count += 1)
      fitted = `${plain.slice(0, MAX_NAME_LENGTH - String(count).length - 1)}_${count}`;
    used.add(fitted);
    return fitted;
  });
}

function descriptionOf(server: McpServer, tool: McpTool): string {
  const from = `[${server.name}, ${new URL(server.url).host}] `.slice(0, 300);
  const text = tool.description?.trim() || tool.title || tool.name;
  return `${from}${text}`.slice(0, MAX_TOOL_DESCRIPTION);
}

function hostsOf(server: McpServer): { hosts?: string[] } {
  const { hostname } = new URL(server.url);
  // localhost and a name without a dot do not fit. The description names the host in each case.
  return hostname.length <= 253 && TOOL_HOST_PATTERN.test(hostname) ? { hosts: [hostname] } : {};
}

/** The stored tools of a server, in the form of the contract. */
export function serverTools(server: McpServer, send: SendRequest): OfferedTool[] {
  const tools = server.tools ?? [];
  const names = contractNames(server.name, tools);
  return tools.map((tool, index) => ({
    tool: {
      ...routeOf(names[index]),
      description: descriptionOf(server, tool),
      input: tool.inputSchema as Record<string, unknown>,
      kind: kindOfTool(tool),
      external: true,
      ...hostsOf(server),
    },
    run: (args, signal) => callTool(server, tool, args, send, signal),
  }));
}

/** False for a tool that the contract cannot hold. */
export function fitsContract(tool: McpTool): boolean {
  return (
    tool.inputSchema?.type === "object" && TOOL_NAME_PATTERN.test(contractNames("a", [tool])[0])
  );
}
