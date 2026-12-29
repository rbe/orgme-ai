import { randomUUID } from "node:crypto";
import { listOf, numberOf, objectOf, textOf, type JsonObject } from "../jsonValue.ts";
import { parseLine, readJson, readLines } from "../outbound.ts";
import { aiError } from "../requestError.ts";
import {
  bearerHeaders,
  offeredTools,
  type AnswerFormat,
  type ChatEvent,
  type ChatMessage,
  type ChatQuestion,
  type ProviderAdapter,
} from "./chat.ts";

// The own API of Ollama. Its OpenAI layer takes no context size.

function toolNames(messages: ChatMessage[]): Map<string, string> {
  const calls = messages.flatMap((message) =>
    message.role === "assistant" ? message.toolCalls : [],
  );
  return new Map(calls.map((call) => [call.id, call.name]));
}

function ollamaMessage(message: ChatMessage, names: Map<string, string>): JsonObject {
  if (message.role === "tool")
    return {
      role: "tool",
      content: message.content,
      tool_name: names.get(message.toolCallId) ?? "",
    };
  if (message.role !== "assistant" || message.toolCalls.length === 0)
    return { role: message.role, content: message.content };
  return {
    role: "assistant",
    content: message.content,
    tool_calls: message.toolCalls.map((call) => ({
      function: { name: call.name, arguments: JSON.parse(call.arguments) as unknown },
    })),
  };
}

function formatField(format: AnswerFormat): JsonObject {
  if (format.type === "text") return {};
  return { format: format.type === "json" ? "json" : format.schema };
}

function options(question: ChatQuestion): JsonObject {
  return {
    num_ctx: question.contextSize,
    num_predict: question.maxTokens,
    temperature: question.temperature,
    top_p: question.topP,
    top_k: question.topK,
    repeat_penalty: question.repeatPenalty,
    presence_penalty: question.presencePenalty,
    frequency_penalty: question.frequencyPenalty,
    seed: question.seed,
    stop: question.stop.length > 0 ? question.stop : undefined,
  };
}

function requestBody(question: ChatQuestion, model: string): JsonObject {
  const names = toolNames(question.messages);
  const tools = offeredTools(question);
  return {
    model,
    stream: true,
    messages: question.messages.map((message) => ollamaMessage(message, names)),
    tools:
      tools.length > 0 ? tools.map((tool) => ({ type: "function", function: tool })) : undefined,
    ...formatField(question.format),
    think: question.think,
    options: options(question),
  };
}

function* toolEvents(call: unknown, index: number): Generator<ChatEvent> {
  const { id } = objectOf(call);
  const called = objectOf(objectOf(call).function);
  yield {
    type: "tool-start",
    index,
    id: textOf(id) || `call_${randomUUID()}`,
    name: textOf(called.name),
  };
  yield { type: "tool-arguments", index, text: JSON.stringify(called.arguments ?? {}) };
}

/** The time of the generation alone. Ollama counts in nanoseconds, and the load of the model apart. */
function generationSeconds(part: JsonObject): number | undefined {
  const nanoseconds = numberOf(part.eval_duration);
  return nanoseconds === undefined ? undefined : nanoseconds / 1e9;
}

function* endEvents(part: JsonObject, calledTool: boolean): Generator<ChatEvent> {
  yield {
    type: "usage",
    inputTokens: numberOf(part.prompt_eval_count),
    outputTokens: numberOf(part.eval_count),
    seconds: generationSeconds(part),
  };
  if (part.done_reason === "length") yield { type: "end", reason: "length" };
  else yield { type: "end", reason: calledTool ? "tool_calls" : "stop" };
}

async function* readAnswer(lines: AsyncIterable<string>): AsyncGenerator<ChatEvent> {
  let toolCount = 0;
  for await (const line of lines) {
    if (!line.trim()) continue;
    const part = objectOf(parseLine(line));
    if (part.error !== undefined) throw aiError("provider-error");
    const message = objectOf(part.message);
    if (textOf(message.thinking)) yield { type: "thinking", text: textOf(message.thinking) };
    if (textOf(message.content)) yield { type: "text", text: textOf(message.content) };
    for (const call of listOf(message.tool_calls)) yield* toolEvents(call, toolCount++);
    if (part.done === true) yield* endEvents(part, toolCount > 0);
  }
}

export const ollama: ProviderAdapter = {
  async listModels({ settings, send, signal }) {
    const answer = await send({
      method: "GET",
      url: `${settings.baseUrl}/api/tags`,
      headers: bearerHeaders(settings.apiKey),
      signal,
    });
    const { models } = objectOf(await readJson(answer));
    return listOf(models).map((model) => textOf(objectOf(model).name));
  },
  async *answer(question, { settings, send, signal }) {
    const answer = await send({
      method: "POST",
      url: `${settings.baseUrl}/api/chat`,
      headers: bearerHeaders(settings.apiKey),
      body: requestBody(question, settings.model),
      signal,
    });
    yield* readAnswer(readLines(answer));
  },
  // A request without a prompt generates nothing, and keep_alive 0 drops the model after it.
  async unload({ settings, send, signal }) {
    const answer = await send({
      method: "POST",
      url: `${settings.baseUrl}/api/generate`,
      headers: bearerHeaders(settings.apiKey),
      body: { model: settings.model, keep_alive: 0, stream: false },
      signal,
    });
    await readJson(answer);
  },
};
