// id: ADR-2026-12-26-dst
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ProviderName } from "../../shared/settings.ts";
import { parseChatRequest } from "../chatQuestion.ts";
import {
  events,
  fakeProvider,
  json,
  lines,
  sendInstead,
  type FakeProvider,
} from "../testing/fakeProvider.ts";
import type { ChatEvent } from "./chat.ts";
import { ADAPTERS } from "./index.ts";

let provider: FakeProvider;

beforeAll(async () => {
  provider = await fakeProvider();
});
beforeEach(() => {
  provider.seen.length = 0;
});
afterAll(() => provider.close());

const TOOL = {
  type: "function",
  function: { name: "find", description: "Finds", parameters: { type: "object" } },
};
const CONVERSATION = {
  messages: [
    { role: "system", content: "Be short." },
    { role: "user", content: "Find a and b" },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        { id: "c1", type: "function", function: { name: "find", arguments: '{"q":"a"}' } },
        { id: "c2", type: "function", function: { name: "find", arguments: '{"q":"b"}' } },
      ],
    },
    { role: "tool", tool_call_id: "c1", content: "A" },
    { role: "tool", tool_call_id: "c2", content: "B" },
  ],
  tools: [TOOL],
  temperature: 0.2,
  max_tokens: 100,
};
const HELLO = { messages: [{ role: "user", content: "Hello" }] };

function call(name: ProviderName, apiKey: string | null, baseUrl: string, onThisMachine = true) {
  const { signal } = new AbortController();
  const settings = { provider: name, baseUrl, model: "m1", apiKey };
  return { settings, onThisMachine, send: sendInstead(provider), signal };
}

async function ask(
  name: ProviderName,
  body: unknown,
  { apiKey = null as string | null, baseUrl = "http://localhost:1", onThisMachine = true } = {},
): Promise<ChatEvent[]> {
  const found: ChatEvent[] = [];
  const answer = ADAPTERS[name].answer(
    parseChatRequest(body).question,
    call(name, apiKey, baseUrl, onThisMachine),
  );
  for await (const event of answer) found.push(event);
  return found;
}

describe("Ollama", () => {
  const END = { done: true, done_reason: "stop", prompt_eval_count: 5, eval_count: 2 };

  it("lists its models", async () => {
    provider.reply(json({ models: [{ name: "a:latest" }, { name: "b" }] }));
    expect(await ADAPTERS.ollama.listModels(call("ollama", null, "http://localhost:1"))).toEqual([
      "a:latest",
      "b",
    ]);
    expect(provider.seen[0]).toMatchObject({ method: "GET", url: "/api/tags" });
  });

  it("gets the conversation, the tools, and the context size in its own shape", async () => {
    provider.reply(lines({ message: { content: "ok" } }, END));
    await ask("ollama", { ...CONVERSATION, num_ctx: 8192, think: false });
    expect(provider.seen[0].url).toBe("/api/chat");
    expect(provider.seen[0].body).toEqual({
      model: "m1",
      stream: true,
      think: false,
      messages: [
        { role: "system", content: "Be short." },
        { role: "user", content: "Find a and b" },
        {
          role: "assistant",
          content: "",
          tool_calls: [
            { function: { name: "find", arguments: { q: "a" } } },
            { function: { name: "find", arguments: { q: "b" } } },
          ],
        },
        { role: "tool", content: "A", tool_name: "find" },
        { role: "tool", content: "B", tool_name: "find" },
      ],
      tools: [TOOL],
      options: { num_ctx: 8192, num_predict: 100, temperature: 0.2 },
    });
  });

  it("answers with thinking, text, tool calls, and token counts", async () => {
    provider.reply(
      lines(
        { message: { thinking: "hm" } },
        { message: { content: "Yes" } },
        { message: { tool_calls: [{ id: "x", function: { name: "find", arguments: { q: 1 } } }] } },
        END,
      ),
    );
    expect(await ask("ollama", HELLO)).toEqual([
      { type: "thinking", text: "hm" },
      { type: "text", text: "Yes" },
      { type: "tool-start", index: 0, id: "x", name: "find" },
      { type: "tool-arguments", index: 0, text: '{"q":1}' },
      { type: "usage", inputTokens: 5, outputTokens: 2 },
      { type: "end", reason: "tool_calls" },
    ]);
  });

  it("takes the schema of the answer, and says when the answer was cut", async () => {
    provider.reply(lines({ ...END, done_reason: "length" }));
    const schema = { type: "object" };
    const response_format = { type: "json_schema", json_schema: { name: "x", schema } };
    const answer = await ask("ollama", { ...HELLO, response_format });
    expect(provider.seen[0].body).toMatchObject({ format: schema });
    expect(answer.at(-1)).toEqual({ type: "end", reason: "length" });
  });

  it("fails on an error in the middle of the answer", async () => {
    provider.reply(lines({ message: { content: "Y" } }, { error: "out of memory" }));
    await expect(ask("ollama", HELLO)).rejects.toMatchObject({ code: "provider-error" });
  });
});

describe("Ollama for the analysis of texts", () => {
  it("gets each sampling value that an app pins", async () => {
    provider.reply(lines({ done: true, done_reason: "stop" }));
    const pinned = {
      temperature: 0,
      top_p: 1,
      top_k: 0,
      seed: 0,
      repeat_penalty: 1,
      presence_penalty: 0,
      frequency_penalty: 0,
    };
    await ask("ollama", { ...HELLO, ...pinned, max_tokens: 8192, num_ctx: 16384, think: false });
    expect(provider.seen[0].body).toMatchObject({
      think: false,
      options: { ...pinned, num_predict: 8192, num_ctx: 16384 },
    });
  });

  it("says how long the model wrote, without its load", async () => {
    provider.reply(lines({ done: true, eval_count: 9, eval_duration: 1_500_000_000 }));
    expect((await ask("ollama", HELLO))[0]).toMatchObject({ outputTokens: 9, seconds: 1.5 });
  });

  it("drops the model without a question to it", async () => {
    provider.reply(json({ done: true, done_reason: "unload" }));
    await ADAPTERS.ollama.unload?.(call("ollama", null, "http://localhost:1"));
    expect(provider.seen[0]).toMatchObject({
      method: "POST",
      url: "/api/generate",
      body: { model: "m1", keep_alive: 0 },
    });
    expect(provider.seen[0].body).not.toHaveProperty("prompt");
  });
});

describe("oMLX for the analysis of texts", () => {
  it("gets the penalties of the OpenAI API and no value that only Ollama knows", async () => {
    provider.reply(events({ choices: [{ delta: {}, finish_reason: "stop" }] }, "[DONE]"));
    const pinned = { presence_penalty: 0, frequency_penalty: 0 };
    await ask("openai-compat", { ...HELLO, ...pinned, top_k: 5, repeat_penalty: 1, num_ctx: 9 });
    const { body } = provider.seen[0];
    expect(body).toMatchObject(pinned);
    for (const name of ["top_k", "repeat_penalty", "num_ctx"])
      expect(body).not.toHaveProperty(name);
  });

  it("says how long the model wrote, without its load", async () => {
    provider.reply(events({ choices: [], usage: { completion_tokens: 9, total_time: 1.5 } }));
    expect(await ask("openai-compat", HELLO)).toEqual([
      { type: "usage", inputTokens: undefined, outputTokens: 9, seconds: 1.5 },
    ]);
  });

  it("drops the model on its own route", async () => {
    provider.reply(json({ status: "ok" }));
    await ADAPTERS["openai-compat"].unload?.(call("openai-compat", "k", "http://localhost:1"));
    expect(provider.seen[0]).toMatchObject({ method: "POST", url: "/v1/models/m1/unload" });
    expect(provider.seen[0].headers.authorization).toBe("Bearer k");
  });
});

describe("a server with the API of OpenAI", () => {
  const STOP = { choices: [{ delta: {}, finish_reason: "stop" }] };

  it("lists its models with the key", async () => {
    provider.reply(json({ data: [{ id: "a" }] }));
    const asked = call("openai-compat", "key-1", "http://localhost:1");
    expect(await ADAPTERS["openai-compat"].listModels(asked)).toEqual(["a"]);
    expect(provider.seen[0].url).toBe("/v1/models");
    expect(provider.seen[0].headers.authorization).toBe("Bearer key-1");
  });

  it("gets the conversation as it is", async () => {
    provider.reply(events(STOP, "[DONE]"));
    await ask("openai-compat", { ...CONVERSATION, tool_choice: "required", think: true });
    expect(provider.seen[0].headers.authorization).toBeUndefined();
    expect(provider.seen[0].body).toEqual({
      ...CONVERSATION,
      model: "m1",
      stream: true,
      stream_options: { include_usage: true },
      tool_choice: "required",
      chat_template_kwargs: { enable_thinking: true },
    });
  });

  it("sends a cloud provider no field that only a local server knows", async () => {
    provider.reply(events(STOP, "[DONE]"));
    const cloud = { apiKey: "k", baseUrl: "https://api.openai.com", onThisMachine: false };
    await ask("openai-compat", { ...HELLO, max_tokens: 9, think: true, num_ctx: 1 }, cloud);
    expect(provider.seen[0].body).toEqual({
      ...HELLO,
      model: "m1",
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: 9,
    });
  });

  it("answers with thinking, text, tool calls, and token counts", async () => {
    const part = (delta: unknown) => ({ choices: [{ delta, finish_reason: null }] });
    provider.reply(
      events(
        part({ role: "assistant", reasoning_content: "hm" }),
        part({ content: "Yes" }),
        part({ tool_calls: [{ index: 0, id: "x", function: { name: "find", arguments: "" } }] }),
        part({ tool_calls: [{ index: 0, function: { arguments: '{"q":1}' } }] }),
        { choices: [{ delta: {}, finish_reason: "tool_calls" }] },
        { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2 } },
        "[DONE]",
      ),
    );
    expect(await ask("openai-compat", HELLO)).toEqual([
      { type: "thinking", text: "hm" },
      { type: "text", text: "Yes" },
      { type: "tool-start", index: 0, id: "x", name: "find" },
      { type: "tool-arguments", index: 0, text: '{"q":1}' },
      { type: "usage", inputTokens: 5, outputTokens: 2 },
      { type: "end", reason: "tool_calls" },
    ]);
  });

  const calls = (...parts: unknown[]) =>
    events(...parts.map((part) => ({ choices: [{ delta: { tool_calls: [part] } }] })), "[DONE]");

  // id: ADR-2026-12-26-dst
  it("keeps apart tool calls that come without an index", async () => {
    provider.reply(
      calls(
        { id: "x", function: { name: "find", arguments: '{"q":' } },
        { function: { arguments: "1}" } },
        { id: "y", function: { name: "find", arguments: '{"q":' } },
        { id: "y", function: { name: "find", arguments: "2}" } },
        { function: { name: "list", arguments: "{}" } },
      ),
    );
    const answer = await ask("openai-compat", HELLO);
    const fallback = expect.stringMatching(/^call_[0-9a-f-]{36}$/);
    expect(answer).toEqual([
      { type: "tool-start", index: 0, id: "x", name: "find" },
      { type: "tool-arguments", index: 0, text: '{"q":' },
      { type: "tool-arguments", index: 0, text: "1}" },
      { type: "tool-start", index: 1, id: "y", name: "find" },
      { type: "tool-arguments", index: 1, text: '{"q":' },
      { type: "tool-arguments", index: 1, text: "2}" },
      { type: "tool-start", index: 2, id: fallback, name: "list" },
      { type: "tool-arguments", index: 2, text: "{}" },
    ]);
  });

  it("fails on an error in the middle of the answer", async () => {
    provider.reply(events({ error: { message: "no" } }));
    await expect(ask("openai-compat", HELLO)).rejects.toMatchObject({ code: "provider-error" });
  });
});

describe("Anthropic", () => {
  const start = { type: "message_start", message: { usage: { input_tokens: 5 } } };
  const end = (stop_reason: string) => [
    { type: "message_delta", delta: { stop_reason }, usage: { output_tokens: 2 } },
    { type: "message_stop" },
  ];

  it("lists its models with the key and the version", async () => {
    provider.reply(json({ data: [{ id: "claude-opus-5-6" }] }));
    const asked = call("anthropic", "key-1", "https://api.anthropic.com");
    expect(await ADAPTERS.anthropic.listModels(asked)).toEqual(["claude-opus-5-6"]);
    expect(provider.seen[0].headers).toMatchObject({
      "x-api-key": "key-1",
      "anthropic-version": "2026-10-21",
    });
  });

  it("gets both tool results in one message, and no temperature", async () => {
    provider.reply(events(start, ...end("end_turn")));
    await ask("anthropic", { ...CONVERSATION, tool_choice: "required", think: true });
    expect(provider.seen[0].url).toBe("/v1/messages");
    expect(provider.seen[0].body).toEqual({
      model: "m1",
      stream: true,
      max_tokens: 100,
      system: "Be short.\n\nUse one of the tools for this answer.",
      thinking: { type: "adaptive", display: "summarized" },
      tools: [{ name: "find", description: "Finds", input_schema: { type: "object" } }],
      messages: [
        { role: "user", content: [{ type: "text", text: "Find a and b" }] },
        {
          role: "assistant",
          content: [
            { type: "tool_use", id: "c1", name: "find", input: { q: "a" } },
            { type: "tool_use", id: "c2", name: "find", input: { q: "b" } },
          ],
        },
        {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: "c1", content: "A" },
            { type: "tool_result", tool_use_id: "c2", content: "B" },
          ],
        },
      ],
    });
  });

  it("answers with thinking, text, tool calls, and token counts", async () => {
    const delta = (part: unknown) => ({ type: "content_block_delta", delta: part });
    provider.reply(
      events(
        start,
        { type: "content_block_start", content_block: { type: "thinking" } },
        delta({ type: "thinking_delta", thinking: "hm" }),
        delta({ type: "signature_delta", signature: "s" }),
        { type: "ping" },
        delta({ type: "text_delta", text: "Yes" }),
        { type: "content_block_start", content_block: { type: "tool_use", id: "x", name: "find" } },
        delta({ type: "input_json_delta", partial_json: '{"q":1}' }),
        ...end("tool_use"),
      ),
    );
    expect(await ask("anthropic", HELLO)).toEqual([
      { type: "usage", inputTokens: 5 },
      { type: "thinking", text: "hm" },
      { type: "text", text: "Yes" },
      { type: "tool-start", index: 0, id: "x", name: "find" },
      { type: "tool-arguments", index: 0, text: '{"q":1}' },
      { type: "usage", outputTokens: 2 },
      { type: "end", reason: "tool_calls" },
    ]);
  });

  it.each([
    ["max_tokens", "length"],
    ["refusal", "content_filter"],
    ["end_turn", "stop"],
  ])("turns the end %s into %s", async (reason, found) => {
    provider.reply(events(start, ...end(reason)));
    expect((await ask("anthropic", HELLO)).at(-1)).toEqual({ type: "end", reason: found });
  });

  it.each([
    [[start, { type: "error", error: { type: "overloaded_error" } }]],
    [[start, ...end("schema_enforcement_failed")]],
  ])("fails on %j", async (parts) => {
    provider.reply(events(...parts));
    await expect(ask("anthropic", HELLO)).rejects.toMatchObject({ code: "provider-error" });
  });
});
