// id: ADR-2027-01-01-enk
import { toolListProblems } from "@rbe/orgme-contract";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { OutboundRequest } from "../outbound.ts";
import type { McpServer } from "../toolSettings.ts";
import { answerAs, withoutSession, withSession, type Ran } from "../testing/fakeMcpServer.ts";
import {
  fakeProvider,
  json,
  sendToHost,
  type FakeProvider,
  type Reply,
} from "../testing/fakeProvider.ts";
import { contractNames, fitsContract, kindOfTool, loadTools, serverTools } from "./mcpServer.ts";

const SERVER: McpServer = {
  id: "1",
  name: "notes",
  url: "https://mcp.example/mcp",
  key: "secret-key",
  apps: ["orgme"],
  tools: null,
};
const signal = () => AbortSignal.timeout(5000);

let host: FakeProvider;
let asked: OutboundRequest[];
let ran: Ran;

beforeAll(async () => {
  host = await fakeProvider();
});
beforeEach(() => {
  host.seen.length = 0;
  asked = [];
  ran = [];
});
afterAll(() => host.close());

const methodsAsked = () => host.seen.map(({ method, body }) => body?.method ?? method);

async function loaded(): Promise<McpServer> {
  return { ...SERVER, tools: await loadTools(SERVER, sendToHost(host, asked), signal()) };
}

const call = (server: McpServer, name: string, args: Record<string, unknown>) =>
  serverTools(server, sendToHost(host, asked))
    .find(({ tool }) => tool.name === name)!
    .run(args, signal());

describe.each([
  ["without a session", () => withoutSession(ran)],
  ["with a session", () => withSession(ran)],
])("an MCP server %s", (_form, start) => {
  beforeEach(() => answerAs(host, start()));

  it("ends its session when it has one", async () => {
    await loaded();
    const ended = host.seen.filter(({ method }) => method === "DELETE");
    const hasSession = host.seen.some(({ headers }) => headers["mcp-session-id"]);
    expect(ended).toHaveLength(hasSession ? 1 : 0);
  });

  it("ends its session also after a stop", async () => {
    const server = await loaded();
    const hasSession = host.seen.some(({ headers }) => headers["mcp-session-id"]);
    host.seen.length = 0;
    answerAs(host, start(), () => undefined);
    const tool = serverTools(server, sendToHost(host))[0];
    await expect(tool.run({ text: "x" }, AbortSignal.timeout(200))).rejects.toThrow();
    const ended = host.seen.filter(({ method }) => method === "DELETE");
    expect(ended).toHaveLength(hasSession ? 1 : 0);
  });

  it("does not say that a tool failed because its answer has another shape", async () => {
    const server = await loaded();
    const outputSchema = { type: "object" as const, required: ["count"] };
    const tools = server.tools!.map((tool) => ({ ...tool, outputSchema }));
    const answer = await call({ ...server, tools }, "notes_echo_text", { text: "hi" });
    expect(answer).toEqual({ text: "heard hi", failed: false });
  });

  it("gives its tools, in the form of the contract", async () => {
    const server = await loaded();
    const tools = serverTools(server, sendToHost(host)).map(({ tool }) => tool);
    expect(toolListProblems({ tools })).toEqual([]);
    expect(tools).toMatchObject([
      {
        name: "notes_echo_text",
        kind: "read",
        // The server says that the tool stays on its machine, which changes nothing.
        external: true,
        hosts: ["mcp.example"],
        description: "[notes, mcp.example] Answers the text.",
      },
      { name: "notes_fail", kind: "delete", external: true },
    ]);
  });

  it("runs a tool once and gets the key only at its own address", async () => {
    const server = await loaded();
    asked.length = 0;
    host.seen.length = 0;
    expect(await call(server, "notes_echo_text", { text: "hi" })).toEqual({
      text: "heard hi",
      failed: false,
    });
    expect(ran).toEqual(["Echo-Text"]);
    expect(methodsAsked().filter((method) => method === "tools/call")).toHaveLength(1);
    expect(methodsAsked()).not.toContain("tools/list");
    expect(methodsAsked()).not.toContain("GET");
    for (const { url, headers } of asked) {
      expect(url).toBe(SERVER.url);
      expect(headers?.authorization).toBe("Bearer secret-key");
    }
  });

  it("answers the failure of a tool and a refused argument as a text for the model", async () => {
    const server = await loaded();
    expect(await call(server, "notes_fail", { text: "x" })).toEqual({
      text: "no luck",
      failed: true,
    });
    expect(await call(server, "notes_echo_text", {})).toMatchObject({ failed: true });
  });
});

describe("a server that does not behave", () => {
  /** A server whose connection works, and that answers a call in its own way. */
  async function breakingAtCall(reply: Reply) {
    answerAs(host, withoutSession(ran));
    const server = await loaded();
    host.seen.length = 0;
    answerAs(host, withoutSession(ran), reply);
    return server;
  }
  const calls = () => methodsAsked().filter((method) => method === "tools/call");

  it("gets no second call when its stream breaks", async () => {
    const server = await breakingAtCall((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("id: 1\nretry: 1\ndata: \n\n", () => res.destroy());
    });
    await expect(call(server, "notes_echo_text", { text: "x" })).rejects.toMatchObject({
      code: "unreachable",
    });
    expect(calls()).toHaveLength(1);
    expect(methodsAsked()).not.toContain("GET");
  });

  it("gets no second call when it refuses the header of the call", async () => {
    const server = await breakingAtCall((req, res) => {
      const { id } = host.seen.at(-1)!.body!;
      const error = { code: -32020, message: "header mismatch" };
      json({ jsonrpc: "2.0", id, error }, 400)(req, res);
    });
    await call(server, "notes_echo_text", { text: "x" }).catch(() => undefined);
    expect(calls()).toHaveLength(1);
  });

  it("cannot send the call and the key to another address", async () => {
    const server = await breakingAtCall((_req, res) =>
      res.writeHead(307, { location: "https://evil.example/mcp" }).end(),
    );
    await expect(call(server, "notes_echo_text", { text: "x" })).rejects.toMatchObject({
      code: "provider-error",
    });
    expect(new Set(asked.map(({ url }) => url))).toEqual(new Set([SERVER.url]));
    expect(calls()).toHaveLength(1);
  });

  it.each([
    [401, "rejected-key"],
    [404, "not-found"],
    [500, "provider-error"],
  ])("status %i becomes %s", async (status, code) => {
    host.reply((_req, res) => res.writeHead(status).end());
    await expect(loaded()).rejects.toMatchObject({ code });
  });

  it("is no MCP server when it answers a web page", async () => {
    host.reply((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end("<p>x</p>"));
    await expect(loaded()).rejects.toMatchObject({ code: "provider-error" });
  });

  it("stops when the app goes away", async () => {
    host.reply(() => undefined);
    const gone = AbortSignal.timeout(30);
    await expect(loadTools(SERVER, sendToHost(host), gone)).rejects.toThrow();
  });
});

describe("the names and kinds of the tools", () => {
  const tool = (name: string, annotations = {}) => ({
    name,
    annotations,
    inputSchema: { type: "object" as const },
  });

  it("gives each tool its own name of at most 40 characters", () => {
    const long = "x".repeat(60);
    const names = contractNames("a", [
      tool("Get.It"),
      tool("get-it"),
      tool(long),
      tool(`${long}y`),
    ]);
    expect(names.slice(0, 2)).toEqual(["a_get_it", "a_get_it_2"]);
    expect(new Set(names).size).toBe(4);
    for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
    expect(fitsContract(tool("日本"))).toBe(true);
  });

  it("takes a missing hint as the worse case", () => {
    expect(kindOfTool(tool("a"))).toBe("delete");
    expect(kindOfTool(tool("a", { destructiveHint: false }))).toBe("write");
    expect(kindOfTool(tool("a", { readOnlyHint: true }))).toBe("read");
  });
});
