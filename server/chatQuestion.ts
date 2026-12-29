import { isObject, listOf, numberOf, objectOf, textOf, type JsonObject } from "./jsonValue.ts";
import type {
  AnswerFormat,
  ChatMessage,
  ChatQuestion,
  ToolCall,
  ToolChoice,
  ToolDefinition,
} from "./providers/chat.ts";
import { RequestError } from "./requestError.ts";

// Reads the body of POST /v1/chat/completions, which has the shape of the
// OpenAI API. Four fields are not in that API: think, num_ctx, top_k, and
// repeat_penalty.

export interface ChatRequest {
  question: ChatQuestion;
  stream: boolean;
  includeUsage: boolean;
}

function refuse(text: string): never {
  throw new RequestError(400, text);
}

function messageText(content: unknown, where: string): string {
  if (typeof content === "string") return content;
  if (content === null || content === undefined) return "";
  if (!Array.isArray(content)) refuse(`${where}.content is not a text.`);
  return content
    .map((part) =>
      objectOf(part).type === "text"
        ? textOf(objectOf(part).text)
        : refuse(`${where}.content holds a part that is not a text.`),
    )
    .join("");
}

function parseToolCall(value: unknown, where: string): ToolCall {
  const called = objectOf(objectOf(value).function);
  const call = {
    id: textOf(objectOf(value).id),
    name: textOf(called.name),
    arguments: textOf(called.arguments) || "{}",
  };
  if (!call.id || !call.name) refuse(`${where}.tool_calls has a call without an id or a name.`);
  try {
    if (!isObject(JSON.parse(call.arguments))) throw new SyntaxError("not an object");
  } catch {
    refuse(`${where}.tool_calls has arguments that are not a JSON object.`);
  }
  return call;
}

function parseMessage(value: unknown, index: number): ChatMessage {
  const where = `messages[${index}]`;
  const message = objectOf(value);
  const content = messageText(message.content, where);
  switch (message.role) {
    case "system":
    case "developer":
      return { role: "system", content };
    case "user":
      return { role: "user", content };
    case "assistant":
      return {
        role: "assistant",
        content,
        toolCalls: listOf(message.tool_calls).map((call) => parseToolCall(call, where)),
      };
    case "tool":
      if (!textOf(message.tool_call_id)) refuse(`${where}.tool_call_id is missing.`);
      return { role: "tool", content, toolCallId: textOf(message.tool_call_id) };
    default:
      return refuse(`${where}.role is not one of system, user, assistant, or tool.`);
  }
}

function parseMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value) || value.length === 0) refuse("messages is not a list with a message.");
  return value.map(parseMessage);
}

function parseTool(value: unknown, index: number): ToolDefinition {
  const tool = objectOf(objectOf(value).function);
  if (!textOf(tool.name)) refuse(`tools[${index}] is not a function with a name.`);
  return {
    name: textOf(tool.name),
    description: textOf(tool.description),
    parameters: isObject(tool.parameters) ? tool.parameters : { type: "object", properties: {} },
  };
}

function parseToolChoice(value: unknown): ToolChoice {
  if (value === undefined || value === null || value === "auto") return "auto";
  if (value === "none" || value === "required") return value;
  const name = textOf(objectOf(objectOf(value).function).name);
  return name ? { name } : refuse("tool_choice is not auto, none, required, or a function.");
}

function parseFormat(value: unknown): AnswerFormat {
  const format = objectOf(value);
  if (value === undefined || value === null || format.type === "text") return { type: "text" };
  if (format.type === "json_object") return { type: "json" };
  const { name, schema } = objectOf(format.json_schema);
  if (format.type !== "json_schema" || !isObject(schema))
    refuse("response_format is not text, json_object, or json_schema with a schema.");
  return { type: "schema", name: textOf(name) || "answer", schema };
}

/** A field that may be missing or null, and that is refused with a value of another type. */
function optional<T>(body: JsonObject, name: string, read: (value: unknown) => T | undefined) {
  const value = body[name];
  if (value === undefined || value === null) return undefined;
  return read(value) ?? refuse(`${name} has a value of the wrong type.`);
}

const asList = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : undefined);
const asBoolean = (value: unknown) => (typeof value === "boolean" ? value : undefined);

function parseStop(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).map(textOf).filter(Boolean);
}

function parseQuestion(body: JsonObject): ChatQuestion {
  return {
    messages: parseMessages(body.messages),
    tools: (optional(body, "tools", asList) ?? []).map(parseTool),
    toolChoice: parseToolChoice(body.tool_choice),
    format: parseFormat(body.response_format),
    stop: parseStop(body.stop),
    maxTokens:
      optional(body, "max_completion_tokens", numberOf) ?? optional(body, "max_tokens", numberOf),
    temperature: optional(body, "temperature", numberOf),
    topP: optional(body, "top_p", numberOf),
    seed: optional(body, "seed", numberOf),
    presencePenalty: optional(body, "presence_penalty", numberOf),
    frequencyPenalty: optional(body, "frequency_penalty", numberOf),
    topK: optional(body, "top_k", numberOf),
    repeatPenalty: optional(body, "repeat_penalty", numberOf),
    think: optional(body, "think", asBoolean),
    contextSize: optional(body, "num_ctx", numberOf),
  };
}

export function parseChatRequest(body: unknown): ChatRequest {
  if (!isObject(body)) refuse("The body is not an object.");
  return {
    question: parseQuestion(body),
    stream: optional(body, "stream", asBoolean) ?? false,
    includeUsage: objectOf(body.stream_options).include_usage === true,
  };
}
