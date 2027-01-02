// id: ADR-2026-12-26-dst
import https from "node:https";
import type { AddressInfo } from "node:net";
import { AI_APPS, type AiApp } from "@rbe/orgme-contract";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AiService } from "./aiService.ts";
import { startServer } from "./httpServer.ts";
import { emptySettings, writeSettings, type ProviderSettings } from "./settings.ts";
import { ask, type Ask } from "./testing/client.ts";
import {
  events,
  fakeProvider,
  json,
  lines,
  ON_THE_MACHINE,
  sendInstead,
  sendToHost,
  type FakeProvider,
} from "./testing/fakeProvider.ts";
import { tempFolder } from "./testing/tempFolder.ts";
import { generateSelfSignedCertificate } from "./tls-cert.ts";
import { ToolBox } from "./toolBox.ts";

const TOKENS = new Map(AI_APPS.map((app, index) => [app, String(index).repeat(64)] as const));
const LOCAL: ProviderSettings = {
  provider: "ollama",
  baseUrl: "http://localhost:11434",
  model: "small",
  apiKey: null,
};
const CLOUD: ProviderSettings = {
  provider: "openai-compat",
  baseUrl: "https://ai.example",
  model: "big",
  apiKey: "secret-key",
};
const HELLO = { messages: [{ role: "user", content: "private question" }] };
const OWNER = { "x-orgme-owner-action": "true" };
const FROM_OLLAMA = lines({ message: { content: "Hi" } }, { done: true, eval_count: 1 });
const FROM_CLOUD = events({ choices: [{ delta: { content: "Hi" }, finish_reason: "stop" }] });

const pair = generateSelfSignedCertificate();
let provider: FakeProvider;
let addresses: string[];
let log: string[];
const running: https.Server[] = [];

beforeAll(async () => {
  provider = await fakeProvider();
});
beforeEach(() => {
  provider.seen.length = 0;
  addresses = [];
  log = [];
});
afterAll(async () => {
  for (const server of running) {
    server.close();
    server.closeAllConnections();
  }
  await provider.close();
});

interface Setup {
  local?: ProviderSettings;
  cloud?: ProviderSettings;
  cloudFor?: AiApp[];
  alone?: boolean;
}

async function serve({ local, cloud, cloudFor = [], alone = false }: Setup = {}) {
  const folder = tempFolder();
  const settings = emptySettings();
  for (const app of cloudFor) settings.cloudApps[app] = true;
  writeSettings(folder, { ...settings, local: local ?? null, cloud: cloud ?? null });
  const server = await startServer(
    { host: "127.0.0.1", port: 0, cert: Buffer.from(pair.cert), key: Buffer.from(pair.key) },
    {
      service: new AiService(folder, sendInstead(provider, addresses), ON_THE_MACHINE),
      tools: new ToolBox({
        settingsFolder: folder,
        memoryFolder: null,
        send: sendToHost(provider),
        facts: ON_THE_MACHINE,
      }),
      version: "1.2.3",
      login: null,
      tokens: alone ? null : TOKENS,
      page: (pathname) =>
        pathname === "/" ? { type: "text/html", content: Buffer.from("page") } : null,
      log: (line) => log.push(line),
    },
  );
  running.push(server);
  const base = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const asApp = (app: AiApp, path: string, request: Ask = {}) =>
    ask(base, path, {
      ...request,
      headers: { authorization: `Bearer ${TOKENS.get(app)}`, ...request.headers },
    });
  return { base, asApp };
}

const chat = "/v1/chat/completions";

describe("who may ask", () => {
  it("answers 401 without a token on each path of the pod", async () => {
    const { base } = await serve({ local: LOCAL });
    for (const path of ["/health", "/settings", "/status", "/"])
      expect(await ask(base, path)).toMatchObject({ status: 401 });
    const refused = await ask(base, chat, { body: HELLO });
    expect(refused.status).toBe(401);
    expect(refused.headers["www-authenticate"]).toBe("Bearer");
    expect(provider.seen).toEqual([]);
  });

  it("lets only OrgMe read and change the settings", async () => {
    const { asApp } = await serve();
    expect((await asApp("orgme", "/settings")).status).toBe(200);
    for (const request of [{}, { method: "PUT", body: {} }])
      expect((await asApp("reelbox", "/settings", request)).status).toBe(403);
    expect((await asApp("reelbox", "/settings/test", { body: {} })).status).toBe(403);
    expect((await asApp("reelbox", "/settings/models", { body: {} })).status).toBe(403);
  });

  it("alone: shows the page and the settings, and answers no app", async () => {
    const { base } = await serve({ alone: true, local: LOCAL });
    expect((await ask(base, "/")).text).toBe("page");
    expect((await ask(base, "/settings")).status).toBe(200);
    expect((await ask(base, "/status")).status).toBe(401);
    expect((await ask(base, chat, { body: HELLO })).status).toBe(401);
  });

  it("alone: refuses a page of another site and a name that is not this machine", async () => {
    const { base } = await serve({ alone: true });
    const refused: Record<string, string>[] = [
      { origin: "https://evil.example" },
      { origin: "null" },
      { host: "evil.example" },
    ];
    for (const headers of refused)
      expect(await ask(base, "/settings", { headers })).toMatchObject({ status: 403 });
    expect((await ask(base, "/settings", { headers: { origin: base } })).status).toBe(200);
  });
});

describe("the settings routes", () => {
  it("store the settings and never show the key", async () => {
    const { asApp } = await serve();
    const { cloudApps } = emptySettings();
    const draft = { local: LOCAL, cloud: CLOUD, cloudApps: { ...cloudApps, reelbox: true } };
    const saved = await asApp("orgme", "/settings", { method: "PUT", body: draft });
    expect(saved.status).toBe(200);
    expect(saved.text).not.toContain("secret-key");
    expect((await asApp("orgme", "/settings")).json()).toEqual(saved.json());
    expect((await asApp("reelbox", "/status")).json()).toMatchObject({ external: true });
    expect(addresses).toEqual([]);
  });

  it("list the models of a provider that is not stored yet", async () => {
    const { asApp } = await serve();
    provider.reply(json({ models: [{ name: "b" }, { name: "a" }] }));
    const body = { place: "local", provider: "ollama", baseUrl: LOCAL.baseUrl };
    const answer = await asApp("orgme", "/settings/models", { body });
    expect(answer.json()).toEqual({ models: ["a", "b"] });
  });

  it("send one test question to the stored provider", async () => {
    const { asApp } = await serve({ local: LOCAL });
    provider.reply(FROM_OLLAMA);
    const answer = await asApp("orgme", "/settings/test", { body: { place: "local" } });
    expect(answer.json()).toEqual({ answer: "Hi", model: "small", host: "localhost:11434" });
    const missing = await asApp("orgme", "/settings/test", { body: { place: "cloud" } });
    expect(missing.json()).toMatchObject({ code: "not-set-up" });
    expect((await asApp("orgme", "/settings/test", { body: {} })).status).toBe(400);
  });

  it("refuse a body that is not JSON, too large, or of another type", async () => {
    const { asApp } = await serve();
    const put = (body: unknown, headers = {}) =>
      asApp("orgme", "/settings", { method: "PUT", body, headers });
    expect((await put({}, { "content-type": "text/plain" })).status).toBe(415);
    expect((await put({ x: "a".repeat(70_000) })).status).toBe(413);
    expect((await put({})).status).toBe(400);
  });
});

describe("the AI of an app", () => {
  it("is the local one while its switch is off, also when a cloud AI is set", async () => {
    const { asApp } = await serve({ local: LOCAL, cloud: CLOUD, cloudFor: ["orgme"] });
    provider.reply(FROM_OLLAMA);
    expect((await asApp("reelbox", "/status")).json()).toEqual({
      ready: true,
      provider: "ollama",
      model: "small",
      host: "localhost:11434",
      external: false,
    });
    expect((await asApp("reelbox", chat, { body: HELLO, headers: OWNER })).status).toBe(200);
    expect(addresses).toEqual(["http://localhost:11434/api/chat"]);
  });

  it("is the cloud one with its switch on, and only after an action of the owner", async () => {
    const { asApp } = await serve({ local: LOCAL, cloud: CLOUD, cloudFor: ["reelbox"] });
    provider.reply(FROM_CLOUD);
    const refused = await asApp("reelbox", chat, { body: HELLO });
    expect(refused).toMatchObject({ status: 403 });
    expect(refused.json()).toMatchObject({ code: "owner-action-missing" });
    expect(addresses).toEqual([]);
    expect((await asApp("reelbox", chat, { body: HELLO, headers: OWNER })).status).toBe(200);
    expect(addresses).toEqual(["https://ai.example/v1/chat/completions"]);
  });

  it("never becomes the other one when it fails or is not set", async () => {
    const broken = await serve({ local: LOCAL, cloud: CLOUD });
    provider.reply(json({}, 500));
    const failed = await broken.asApp("reelbox", chat, { body: HELLO, headers: OWNER });
    expect(failed).toMatchObject({ status: 502 });
    expect(addresses).toEqual(["http://localhost:11434/api/chat"]);
    const without = await serve({ cloud: CLOUD });
    const missing = await without.asApp("reelbox", chat, { body: HELLO, headers: OWNER });
    expect(missing.status).toBe(422);
    expect((await without.asApp("reelbox", "/status")).json()).toMatchObject({ ready: false });
    expect(addresses).toHaveLength(1);
  });
});

describe("a chat answer", () => {
  it("is one body in the shape of the OpenAI API", async () => {
    const { asApp } = await serve({ local: LOCAL });
    const called = { id: "x", function: { name: "find", arguments: { q: 1 } } };
    provider.reply(
      lines(
        { message: { content: "Hi", thinking: "hm", tool_calls: [called] } },
        { done: true, prompt_eval_count: 3, eval_count: 1 },
      ),
    );
    expect((await asApp("orgme", chat, { body: HELLO })).json()).toMatchObject({
      object: "chat.completion",
      model: "small",
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: "Hi",
            reasoning_content: "hm",
            tool_calls: [
              { id: "x", type: "function", function: { name: "find", arguments: '{"q":1}' } },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    });
  });

  it("is a stream when the app wants one", async () => {
    const { asApp } = await serve({ local: LOCAL });
    provider.reply(
      lines({ message: { content: "H" } }, { message: { content: "i" } }, { done: true }),
    );
    const body = { ...HELLO, stream: true, stream_options: { include_usage: true } };
    const answer = await asApp("orgme", chat, { body });
    expect(answer.headers["content-type"]).toContain("text/event-stream");
    const parts = answer.text.trim().split("\n\n");
    expect(parts.pop()).toBe("data: [DONE]");
    const chunks = parts.map((part) => JSON.parse(part.slice("data: ".length)));
    expect(chunks.map((chunk) => chunk.choices[0]?.delta)).toEqual([
      { role: "assistant", content: "H" },
      { content: "i" },
      {},
      undefined,
    ]);
    expect(chunks[2].choices[0].finish_reason).toBe("stop");
    expect(chunks[3].usage).toMatchObject({ total_tokens: 0 });
  });

  it("has the status of the failure when the provider fails before the first word", async () => {
    const { asApp } = await serve({ local: LOCAL });
    provider.reply(json({}, 404));
    const answer = await asApp("orgme", chat, { body: { ...HELLO, stream: true } });
    expect(answer.status).toBe(502);
    expect(answer.json()).toMatchObject({ code: "not-found" });
  });

  it("names the status with which the provider refused the request, and not its text", async () => {
    const { asApp } = await serve({ local: LOCAL });
    provider.reply(json({ error: "secret detail" }, 400));
    const answer = await asApp("emailtodisk", chat, { body: HELLO });
    expect(answer.status).toBe(502);
    expect(answer.json()).toMatchObject({ code: "provider-error", providerStatus: 400 });
    expect(answer.text).not.toContain("secret detail");
    expect(log).toEqual(["emailtodisk /v1/chat/completions: 502 provider-error status 400"]);
  });

  it("says how long the model wrote, only when the provider says it", async () => {
    const { asApp } = await serve({ local: LOCAL });
    provider.reply(lines({ done: true, eval_count: 4, eval_duration: 2_000_000_000 }));
    const timed = (await asApp("emailtodisk", chat, { body: HELLO })).json();
    expect(timed).toMatchObject({ usage: { completion_tokens: 4, generation_seconds: 2 } });
    provider.reply(FROM_OLLAMA);
    const untimed = (await asApp("emailtodisk", chat, { body: HELLO })).text;
    expect(untimed).not.toContain("generation_seconds");
  });

  it("gives a tool call without arguments an empty object in the stream", async () => {
    const { asApp } = await serve({
      cloud: { ...CLOUD, provider: "anthropic" },
      cloudFor: ["orgme"],
    });
    provider.reply(
      events(
        { type: "content_block_start", content_block: { type: "tool_use", id: "x", name: "now" } },
        { type: "content_block_delta", delta: { type: "input_json_delta", partial_json: "" } },
        { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: {} },
      ),
    );
    const body = { ...HELLO, stream: true };
    const { text } = await asApp("orgme", chat, { body, headers: OWNER });
    expect(text).toContain('"function":{"arguments":"{}"}');
  });

  it("does not go to a stored local name that is not this machine", async () => {
    const baseUrl = "http://host.containers.internal:11434";
    const { asApp } = await serve({ local: { ...LOCAL, baseUrl } });
    expect((await asApp("orgme", chat, { body: HELLO })).json()).toMatchObject({
      code: "unreachable",
    });
    expect(addresses).toEqual([]);
  });

  it("says in the stream when the provider stops without an end", async () => {
    const { asApp } = await serve({ local: LOCAL });
    provider.reply(lines({ message: { content: "H" } }));
    const answer = await asApp("orgme", chat, { body: { ...HELLO, stream: true } });
    expect(answer.text).toContain('"code":"provider-error"');
    expect(answer.text).not.toContain("[DONE]");
  });
});

describe("the memory of the local model", () => {
  const unload = "/model/unload";

  it("is freed for the app that asks", async () => {
    const { asApp } = await serve({ local: LOCAL });
    provider.reply(json({ done: true }));
    const answer = await asApp("emailtodisk", unload, { method: "POST" });
    expect([answer.status, answer.json()]).toEqual([200, { model: "small" }]);
    expect(provider.seen[0].body).toMatchObject({ model: "small", keep_alive: 0 });
  });

  it("is not asked for when the app uses the cloud AI or has none", async () => {
    const onCloud = await serve({ local: LOCAL, cloud: CLOUD, cloudFor: ["emailtodisk"] });
    expect((await onCloud.asApp("emailtodisk", unload, { method: "POST" })).status).toBe(409);
    const without = await serve();
    expect((await without.asApp("emailtodisk", unload, { method: "POST" })).status).toBe(422);
    expect(provider.seen).toEqual([]);
  });
});

describe("the log and the other paths", () => {
  it("names the app, the place, and the code, and no question and no key", async () => {
    const { asApp } = await serve({ cloud: CLOUD, cloudFor: ["reelbox"] });
    provider.reply(json({ error: "private detail" }, 401));
    await asApp("reelbox", chat, { body: HELLO, headers: OWNER });
    expect(log).toEqual(["reelbox /v1/chat/completions: 502 rejected-key status 401"]);
  });

  it("has one line for an unexpected failure, with its place and without its message", async () => {
    const { asApp } = await serve({ local: LOCAL });
    vi.spyOn(AiService.prototype, "status").mockImplementationOnce(() => {
      throw new TypeError("private text");
    });
    expect((await asApp("reelbox", "/status")).status).toBe(500);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatch(/^reelbox \/status: 500 TypeError at /);
    expect(log[0]).not.toContain("private text");
  });

  // id: ADR-2026-12-26-dst
  it("answers the status with a code when an entry of the settings file is wrong", async () => {
    const { asApp } = await serve({ local: { ...LOCAL, baseUrl: "private text" } });
    const answer = await asApp("reelbox", "/status");
    expect(answer.json()).toMatchObject({ code: "settings-file" });
    expect(log).toEqual(["reelbox /status: 500 settings-file"]);
  });

  it("takes an app that stops an answer for no failure, and stops the provider", async () => {
    const { base } = await serve({ local: LOCAL });
    const stopped = new Promise<void>((resolve) =>
      provider.reply((_req, res) => {
        res.once("close", resolve);
        res.writeHead(200).write(`${JSON.stringify({ message: { content: "H" } })}\n`);
      }),
    );
    const headers = {
      authorization: `Bearer ${TOKENS.get("reelbox")}`,
      "content-type": "application/json",
    };
    const req = https.request(`${base}${chat}`, {
      method: "POST",
      headers,
      rejectUnauthorized: false,
    });
    req.once("response", (res) => res.once("data", () => req.destroy()).on("error", () => {}));
    req.end(JSON.stringify({ ...HELLO, stream: true }));
    await stopped;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(log).toEqual([]);
  });

  it("answers the health route in the shape of the contract", async () => {
    const { asApp } = await serve();
    expect((await asApp("reelbox", "/health")).json()).toEqual({
      name: "ai",
      version: "1.2.3",
      contract: 4,
      tools: true,
    });
  });

  it("answers 404 for an unknown path and 405 for a wrong method", async () => {
    const { asApp } = await serve();
    expect((await asApp("orgme", "/unknown")).status).toBe(404);
    expect((await asApp("orgme", "/status", { method: "DELETE" })).status).toBe(405);
    expect((await asApp("orgme", "/", { method: "POST" })).status).toBe(405);
    expect((await asApp("orgme", "/__proto__")).status).toBe(404);
  });
});

// id: ADR-2027-01-01-enk
describe("the routes of the tools", () => {
  const draft = {
    webFetch: { apps: ["orgme"] },
    braveSearch: { key: "secret-key", apps: ["orgme"] },
    memory: { apps: [] },
    servers: [],
  };
  const put = { method: "PUT", body: draft };

  it("let only OrgMe change the tools, and show no key", async () => {
    const { asApp } = await serve();
    expect((await asApp("reelbox", "/settings/tools")).status).toBe(403);
    expect((await asApp("reelbox", "/settings/tools", put)).status).toBe(403);
    expect((await asApp("reelbox", "/settings/tools/load", { body: {} })).status).toBe(403);
    const saved = await asApp("orgme", "/settings/tools", put);
    expect(saved.json()).toMatchObject({ braveSearch: { keySet: true, apps: ["orgme"] } });
    expect(saved.text).not.toContain("secret-key");
    expect((await asApp("orgme", "/settings/tools")).json()).toEqual(saved.json());
    const gone = await asApp("orgme", "/settings/tools/load", { body: { id: "gone" } });
    expect(gone.status).toBe(404);
  });

  it("give an app its own tools, and nothing to a page without a token", async () => {
    const { asApp } = await serve();
    await asApp("orgme", "/settings/tools", put);
    const { tools } = (await asApp("orgme", "/tools")).json() as { tools: { name: string }[] };
    expect(tools.map(({ name }) => name)).toEqual(["web_fetch", "brave_search"]);
    expect((await asApp("reelbox", "/tools")).json()).toEqual({ tools: [] });
    const { base } = await serve({ alone: true });
    expect((await ask(base, "/tools")).status).toBe(401);
    expect((await ask(base, "/tools/web_fetch", { body: {} })).status).toBe(401);
  });

  it("run an external tool only with the header of the owner action", async () => {
    const { asApp } = await serve();
    await asApp("orgme", "/settings/tools", put);
    provider.reply(json({ web: { results: [] } }));
    const body = { query: "private words" };
    const refused = await asApp("orgme", "/tools/brave_search", { body });
    expect(refused.status).toBe(403);
    expect(refused.json()).toMatchObject({ code: "owner-action-missing" });
    expect(provider.seen).toEqual([]);
    const answer = await asApp("orgme", "/tools/brave_search", { body, headers: OWNER });
    expect(answer.json()).toEqual({ text: "No hit.", failed: false });
    expect((await asApp("orgme", "/tools/brave_search")).status).toBe(405);
  });

  it("have a log line without the words, the key, and an unknown name", async () => {
    const { asApp } = await serve();
    await asApp("orgme", "/settings/tools", put);
    provider.reply(json({ error: "private answer" }, 429));
    const body = { query: "private words" };
    await asApp("orgme", "/tools/brave_search", { body, headers: OWNER });
    await asApp("orgme", "/tools/Private-Name", { body });
    expect(log).toEqual([
      "orgme /tools/brave_search: 502 rate-limited status 429",
      "orgme page: 404",
    ]);
  });
});
