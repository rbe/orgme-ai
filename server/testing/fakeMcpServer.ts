import type http from "node:http";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import {
  createMcpHandler,
  fromJsonSchema,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import type { FakeProvider, Reply } from "./fakeProvider.ts";

// An MCP server for the tests. It answers through the fake host, so the test sees each request.

type Answer = (request: Request) => Promise<Response>;

const TEXT_INPUT = fromJsonSchema<{ text: string }>({
  type: "object",
  required: ["text"],
  properties: { text: { type: "string" } },
});

/** The names of the tools that ran. */
export type Ran = string[];

function toolServer(ran: Ran): McpServer {
  const server = new McpServer({ name: "fake", version: "1.0.0" });
  server.registerTool(
    "Echo-Text",
    {
      description: "Answers the text.",
      inputSchema: TEXT_INPUT,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ text }) => {
      ran.push("Echo-Text");
      return { content: [{ type: "text", text: `heard ${text}` }] };
    },
  );
  server.registerTool("fail", { description: "Fails.", inputSchema: TEXT_INPUT }, () => {
    ran.push("fail");
    return { content: [{ type: "text", text: "no luck" }], isError: true };
  });
  return server;
}

/** The form without a session, since version 2026-07-28 of the protocol. */
export function withoutSession(ran: Ran): Answer {
  const handler = createMcpHandler(() => toolServer(ran), { legacy: "reject" });
  return (request) => handler.fetch(request);
}

/** The older form with a session, which the client ends with DELETE. */
export function withSession(ran: Ran): Answer {
  const sessions = new Map<string, WebStandardStreamableHTTPServerTransport>();
  const open = async () => {
    const id = `session-${sessions.size + 1}`;
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => id,
    });
    sessions.set(id, transport);
    await toolServer(ran).connect(transport);
    return transport;
  };
  return async (request) => {
    const known = sessions.get(request.headers.get("mcp-session-id") ?? "");
    return (known ?? (await open())).handleRequest(request);
  };
}

/** Lets the fake host answer as this MCP server. ofCall takes the place of each tools/call. */
export function answerAs(host: FakeProvider, answer: Answer, ofCall?: Reply): void {
  const reply = async (res: http.ServerResponse) => {
    const { method, url, headers, body } = host.seen.at(-1)!;
    const response = await answer(
      new Request(`${host.baseUrl}${url}`, {
        method,
        headers: headers as Record<string, string>,
        body: body === null ? undefined : JSON.stringify(body),
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body as ReadableStream).pipe(res);
    else res.end();
  };
  host.reply((req, res) => {
    if (ofCall && host.seen.at(-1)?.body?.method === "tools/call") ofCall(req, res);
    else void reply(res);
  });
}
