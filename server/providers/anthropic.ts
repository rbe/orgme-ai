import { listOf, numberOf, objectOf, textOf, type JsonObject } from "../jsonValue.ts";
import { readEvents, readJson } from "../outbound.ts";
import { aiError } from "../requestError.ts";
import {
  offeredTools,
  type ChatEvent,
  type ChatMessage,
  type ChatQuestion,
  type FinishReason,
  type ProviderAdapter,
} from "./chat.ts";

// The own API of Anthropic (Messages). Its OpenAI layer is for tests only.
// The current models refuse temperature, top_p, and a forced tool, so the
// first two are left out and the third is a sentence of the instructions.

const API_VERSION = "2026-10-21";
// The API needs a limit. The thinking of the model counts too.
const DEFAULT_MAX_TOKENS = 32_000;

function headers(apiKey: string | null): Record<string, string> {
  return { "x-api-key": apiKey ?? "", "anthropic-version": API_VERSION };
}

function toolInput(text: string): unknown {
  return JSON.parse(text || "{}");
}

function anthropicMessage(message: Exclude<ChatMessage, { role: "system" }>): {
  role: string;
  content: JsonObject[];
} {
  if (message.role === "tool")
    return {
      role: "user",
      content: [{ type: "tool_result", tool_use_id: message.toolCallId, content: message.content }],
    };
  // The API refuses an empty text block.
  const text = message.content ? [{ type: "text", text: message.content }] : [];
  if (message.role !== "assistant") return { role: "user", content: text };
  const calls = message.toolCalls.map((call) => ({
    type: "tool_use",
    id: call.id,
    name: call.name,
    input: toolInput(call.arguments),
  }));
  return { role: "assistant", content: [...text, ...calls] };
}

/** The messages, with neighbours of one role as one, so that all tool results stand together. */
function anthropicMessages(messages: ChatMessage[]) {
  const joined: { role: string; content: JsonObject[] }[] = [];
  for (const message of messages) {
    if (message.role === "system") continue;
    const next = anthropicMessage(message as Exclude<ChatMessage, { role: "system" }>);
    if (next.content.length === 0) continue;
    const last = joined.at(-1);
    if (last?.role === next.role) last.content.push(...next.content);
    else joined.push(next);
  }
  return joined;
}

function toolInstruction(question: ChatQuestion): string[] {
  if (offeredTools(question).length === 0) return [];
  if (question.toolChoice === "required") return ["Use one of the tools for this answer."];
  if (typeof question.toolChoice === "object")
    return [`Use the tool ${question.toolChoice.name} for this answer.`];
  return [];
}

function instructions(question: ChatQuestion): string | undefined {
  const texts = question.messages
    .filter((message) => message.role === "system")
    .map((message) => message.content);
  if (question.format.type === "json") texts.push("Answer with one JSON object and nothing else.");
  return [...texts, ...toolInstruction(question)].filter(Boolean).join("\n\n") || undefined;
}

function requestBody(question: ChatQuestion, model: string): JsonObject {
  const tools = offeredTools(question);
  return {
    model,
    stream: true,
    max_tokens: question.maxTokens ?? DEFAULT_MAX_TOKENS,
    system: instructions(question),
    messages: anthropicMessages(question.messages),
    tools:
      tools.length > 0
        ? tools.map(({ name, description, parameters }) => ({
            name,
            description,
            input_schema: parameters,
          }))
        : undefined,
    stop_sequences: question.stop.length > 0 ? question.stop : undefined,
    thinking: question.think ? { type: "adaptive", display: "summarized" } : undefined,
    output_config:
      question.format.type === "schema"
        ? { format: { type: "json_schema", schema: question.format.schema } }
        : undefined,
  };
}

function finishReason(reason: string): FinishReason {
  if (reason === "tool_use") return "tool_calls";
  if (reason === "max_tokens" || reason === "model_context_window_exceeded") return "length";
  if (reason === "refusal") return "content_filter";
  if (reason === "schema_enforcement_failed") throw aiError("provider-error");
  return "stop";
}

function inputTokens(value: unknown): number | undefined {
  const usage = objectOf(value);
  const counts = [
    usage.input_tokens,
    usage.cache_creation_input_tokens,
    usage.cache_read_input_tokens,
  ].map(numberOf);
  return counts[0] === undefined
    ? undefined
    : counts.reduce<number>((sum, count) => sum + (count ?? 0), 0);
}

function* deltaEvents(value: unknown, toolIndex: number): Generator<ChatEvent> {
  const delta = objectOf(value);
  if (delta.type === "text_delta") yield { type: "text", text: textOf(delta.text) };
  if (delta.type === "thinking_delta" && textOf(delta.thinking))
    yield { type: "thinking", text: textOf(delta.thinking) };
  if (delta.type === "input_json_delta" && textOf(delta.partial_json))
    yield { type: "tool-arguments", index: toolIndex, text: textOf(delta.partial_json) };
}

async function* readAnswer(events: AsyncIterable<unknown>): AsyncGenerator<ChatEvent> {
  let toolIndex = -1;
  for await (const event of events) {
    const part = objectOf(event);
    const block = objectOf(part.content_block);
    if (part.type === "error") throw aiError("provider-error");
    if (part.type === "message_start")
      yield { type: "usage", inputTokens: inputTokens(objectOf(part.message).usage) };
    if (part.type === "content_block_start" && block.type === "tool_use") {
      toolIndex += 1;
      yield {
        type: "tool-start",
        index: toolIndex,
        id: textOf(block.id),
        name: textOf(block.name),
      };
    }
    if (part.type === "content_block_delta") yield* deltaEvents(part.delta, toolIndex);
    if (part.type === "message_delta") {
      yield { type: "usage", outputTokens: numberOf(objectOf(part.usage).output_tokens) };
      yield { type: "end", reason: finishReason(textOf(objectOf(part.delta).stop_reason)) };
    }
  }
}

export const anthropic: ProviderAdapter = {
  async listModels({ settings, send, signal }) {
    const answer = await send({
      method: "GET",
      url: `${settings.baseUrl}/v1/models?limit=1000`,
      headers: headers(settings.apiKey),
      signal,
    });
    const { data } = objectOf(await readJson(answer));
    return listOf(data).map((model) => textOf(objectOf(model).id));
  },
  async *answer(question, { settings, send, signal }) {
    const answer = await send({
      method: "POST",
      url: `${settings.baseUrl}/v1/messages`,
      headers: headers(settings.apiKey),
      body: requestBody(question, settings.model),
      signal,
    });
    yield* readAnswer(readEvents(answer));
  },
};
