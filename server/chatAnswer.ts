import { randomUUID } from "node:crypto";
import type { JsonObject } from "./jsonValue.ts";
import type { ChatEvent, FinishReason, ToolCall } from "./providers/chat.ts";
import { aiError } from "./requestError.ts";

// Writes the parts of an answer in the shape of the OpenAI API: as one body,
// or as the chunks of a stream. reasoning_content holds the thinking, as the
// servers of local models send it.

interface AnswerHead {
  id: string;
  created: number;
  model: string;
}

interface Usage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  /** Not in the OpenAI API: how long the model wrote, without its load. Missing when unknown. */
  generation_seconds?: number;
}

function answerHead(model: string): AnswerHead {
  return { id: `chatcmpl-${randomUUID()}`, created: Math.floor(Date.now() / 1000), model };
}

class TokenCount {
  private input = 0;
  private output = 0;
  private seconds: number | undefined;

  add(event: ChatEvent & { type: "usage" }): void {
    this.input = event.inputTokens ?? this.input;
    this.output = event.outputTokens ?? this.output;
    this.seconds = event.seconds ?? this.seconds;
  }

  usage(): Usage {
    const tokens = {
      prompt_tokens: this.input,
      completion_tokens: this.output,
      total_tokens: this.input + this.output,
    };
    return this.seconds === undefined ? tokens : { ...tokens, generation_seconds: this.seconds };
  }
}

function deltaOf(event: ChatEvent): JsonObject | undefined {
  switch (event.type) {
    case "text":
      return { content: event.text };
    case "thinking":
      return { reasoning_content: event.text };
    case "tool-start":
      return {
        tool_calls: [
          {
            index: event.index,
            id: event.id,
            type: "function",
            function: { name: event.name, arguments: "" },
          },
        ],
      };
    case "tool-arguments":
      return { tool_calls: [{ index: event.index, function: { arguments: event.text } }] };
    default:
      return undefined;
  }
}

/** The chunks of a stream. An answer that breaks off without its end is an error. */
export async function* answerChunks(
  events: AsyncIterable<ChatEvent>,
  model: string,
  includeUsage: boolean,
): AsyncGenerator<JsonObject> {
  const head = { ...answerHead(model), object: "chat.completion.chunk" };
  const chunk = (delta: JsonObject, reason: FinishReason | null) => ({
    ...head,
    choices: [{ index: 0, delta, finish_reason: reason }],
  });
  const count = new TokenCount();
  let reason: FinishReason | undefined;
  let first = true;
  // An app parses the arguments as JSON, so a call without any gets an empty object.
  const withoutArguments = new Set<number>();
  for await (const event of events) {
    if (event.type === "usage") count.add(event);
    if (event.type === "end") reason = event.reason;
    if (event.type === "tool-start") withoutArguments.add(event.index);
    if (event.type === "tool-arguments") withoutArguments.delete(event.index);
    const delta = deltaOf(event);
    if (!delta) continue;
    yield chunk(first ? { role: "assistant", ...delta } : delta, null);
    first = false;
  }
  if (!reason) throw aiError("provider-error");
  for (const index of withoutArguments)
    yield chunk({ tool_calls: [{ index, function: { arguments: "{}" } }] }, null);
  yield chunk({}, reason);
  if (includeUsage) yield { ...head, choices: [], usage: count.usage() };
}

interface CollectedAnswer {
  text: string;
  thinking: string;
  toolCalls: ToolCall[];
  reason: FinishReason;
  usage: Usage;
}

/** Waits for the whole answer. */
export async function collectAnswer(events: AsyncIterable<ChatEvent>): Promise<CollectedAnswer> {
  const count = new TokenCount();
  const calls = new Map<number, ToolCall>();
  let text = "";
  let thinking = "";
  let reason: FinishReason | undefined;
  for await (const event of events) {
    if (event.type === "text") text += event.text;
    if (event.type === "thinking") thinking += event.text;
    if (event.type === "tool-start")
      calls.set(event.index, { id: event.id, name: event.name, arguments: "" });
    if (event.type === "tool-arguments") {
      const call = calls.get(event.index);
      if (call) call.arguments += event.text;
    }
    if (event.type === "usage") count.add(event);
    if (event.type === "end") reason = event.reason;
  }
  if (!reason) throw aiError("provider-error");
  return { text, thinking, toolCalls: [...calls.values()], reason, usage: count.usage() };
}

/** The one body of an answer without a stream. */
export async function answerBody(
  events: AsyncIterable<ChatEvent>,
  model: string,
): Promise<JsonObject> {
  const { text, thinking, toolCalls, reason, usage } = await collectAnswer(events);
  const message: JsonObject = { role: "assistant", content: text || null };
  if (thinking) message.reasoning_content = thinking;
  if (toolCalls.length > 0)
    message.tool_calls = toolCalls.map((call) => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments || "{}" },
    }));
  return {
    ...answerHead(model),
    object: "chat.completion",
    choices: [{ index: 0, message, finish_reason: reason }],
    usage,
  };
}
