import { randomUUID } from "node:crypto";
import { listOf, numberOf, objectOf, textOf, type JsonObject } from "../jsonValue.ts";
import { readEvents, readJson } from "../outbound.ts";
import { aiError } from "../requestError.ts";
import {
  bearerHeaders,
  offeredTools,
  type AnswerFormat,
  type ChatEvent,
  type ChatMessage,
  type ChatQuestion,
  type FinishReason,
  type ProviderAdapter,
  type ToolChoice,
} from "./chat.ts";

// A server with the API of OpenAI: oMLX, LM Studio, or llama.cpp on this
// machine, or a cloud provider.

const FINISH_REASONS: readonly FinishReason[] = ["stop", "length", "tool_calls", "content_filter"];

function openaiMessage(message: ChatMessage): JsonObject {
  if (message.role === "tool")
    return { role: "tool", content: message.content, tool_call_id: message.toolCallId };
  if (message.role !== "assistant" || message.toolCalls.length === 0)
    return { role: message.role, content: message.content };
  return {
    role: "assistant",
    content: message.content || null,
    tool_calls: message.toolCalls.map((call) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments },
    })),
  };
}

function toolChoice(choice: ToolChoice): unknown {
  return typeof choice === "string"
    ? choice
    : { type: "function", function: { name: choice.name } };
}

function toolFields(question: ChatQuestion): JsonObject {
  const tools = offeredTools(question);
  if (tools.length === 0) return {};
  return {
    tools: tools.map((tool) => ({ type: "function", function: tool })),
    tool_choice: toolChoice(question.toolChoice),
  };
}

function responseFormat(format: AnswerFormat): JsonObject | undefined {
  if (format.type === "text") return undefined;
  if (format.type === "json") return { type: "json_object" };
  return {
    type: "json_schema",
    json_schema: { name: format.name, strict: true, schema: format.schema },
  };
}

// OpenAI itself refuses max_tokens for its newer models, and a local server
// knows only that name.
function answerLimit(question: ChatQuestion, hostname: string): JsonObject {
  const name = hostname === "api.openai.com" ? "max_completion_tokens" : "max_tokens";
  return { [name]: question.maxTokens };
}

// Only a server on this machine takes this field. A cloud provider refuses it.
function thinkingField(question: ChatQuestion, onThisMachine: boolean): JsonObject {
  if (question.think === undefined || !onThisMachine) return {};
  return { chat_template_kwargs: { enable_thinking: question.think } };
}

function requestBody(
  question: ChatQuestion,
  { model, baseUrl }: { model: string; baseUrl: string },
  onThisMachine: boolean,
): JsonObject {
  return {
    model,
    stream: true,
    stream_options: { include_usage: true },
    messages: question.messages.map(openaiMessage),
    ...toolFields(question),
    response_format: responseFormat(question.format),
    temperature: question.temperature,
    top_p: question.topP,
    seed: question.seed,
    presence_penalty: question.presencePenalty,
    frequency_penalty: question.frequencyPenalty,
    stop: question.stop.length > 0 ? question.stop : undefined,
    ...answerLimit(question, new URL(baseUrl).hostname),
    ...thinkingField(question, onThisMachine),
  };
}

/** The id of each started call by its index, in the order of the start. */
type StartedCalls = Map<number, string>;

// Some servers send no index. Then a new id starts a call, or a name without
// an id, and each other part belongs to the last call.
function callIndex(delta: JsonObject, name: string, started: StartedCalls): number {
  const given = numberOf(delta.index);
  if (given !== undefined) return given;
  const id = textOf(delta.id);
  const known = [...started].find(([, usedId]) => usedId === id);
  if (known) return known[0];
  const last = [...started.keys()].at(-1);
  if (last !== undefined && !id && !name) return last;
  return Math.max(-1, ...started.keys()) + 1;
}

function* toolEvents(value: unknown, started: StartedCalls): Generator<ChatEvent> {
  const delta = objectOf(value);
  const called = objectOf(delta.function);
  const index = callIndex(delta, textOf(called.name), started);
  if (!started.has(index)) {
    const id = textOf(delta.id) || `call_${randomUUID()}`;
    started.set(index, id);
    yield { type: "tool-start", index, id, name: textOf(called.name) };
  }
  if (textOf(called.arguments))
    yield { type: "tool-arguments", index, text: textOf(called.arguments) };
}

function* usageEvents(value: unknown): Generator<ChatEvent> {
  const usage = objectOf(value);
  const inputTokens = numberOf(usage.prompt_tokens);
  const outputTokens = numberOf(usage.completion_tokens);
  if (inputTokens === undefined && outputTokens === undefined) return;
  // oMLX adds the time of the generation without the load of the model.
  yield { type: "usage", inputTokens, outputTokens, seconds: numberOf(usage.total_time) };
}

function* deltaEvents(value: unknown, started: StartedCalls): Generator<ChatEvent> {
  const delta = objectOf(value);
  const thinking = textOf(delta.reasoning_content) || textOf(delta.reasoning);
  if (thinking) yield { type: "thinking", text: thinking };
  if (textOf(delta.content)) yield { type: "text", text: textOf(delta.content) };
  for (const call of listOf(delta.tool_calls)) yield* toolEvents(call, started);
}

async function* readAnswer(events: AsyncIterable<unknown>): AsyncGenerator<ChatEvent> {
  const started: StartedCalls = new Map();
  let reason: FinishReason | undefined;
  for await (const event of events) {
    const part = objectOf(event);
    if (part.error) throw aiError("provider-error");
    const choice = objectOf(listOf(part.choices)[0]);
    yield* deltaEvents(choice.delta, started);
    reason = FINISH_REASONS.find((known) => known === choice.finish_reason) ?? reason;
    yield* usageEvents(part.usage);
  }
  if (reason) yield { type: "end", reason };
}

export const openaiCompat: ProviderAdapter = {
  async listModels({ settings, send, signal }) {
    const answer = await send({
      method: "GET",
      url: `${settings.baseUrl}/v1/models`,
      headers: bearerHeaders(settings.apiKey),
      signal,
    });
    const { data } = objectOf(await readJson(answer));
    return listOf(data).map((model) => textOf(objectOf(model).id));
  },
  async *answer(question, { settings, onThisMachine, send, signal }) {
    const answer = await send({
      method: "POST",
      url: `${settings.baseUrl}/v1/chat/completions`,
      headers: bearerHeaders(settings.apiKey),
      body: requestBody(question, settings, onThisMachine),
      signal,
    });
    yield* readAnswer(readEvents(answer));
  },
  // A route of oMLX. The API of OpenAI has none, so another server answers not-found.
  async unload({ settings, send, signal }) {
    const answer = await send({
      method: "POST",
      url: `${settings.baseUrl}/v1/models/${encodeURIComponent(settings.model)}/unload`,
      headers: bearerHeaders(settings.apiKey),
      body: {},
      signal,
    });
    await readJson(answer);
  },
};
