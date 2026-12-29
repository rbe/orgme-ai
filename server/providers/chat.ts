// What the service asks a provider, and what it gets back. Each adapter
// translates between these shapes and the API of its provider.
import type { JsonObject } from "../jsonValue.ts";
import type { SendToProvider } from "../outbound.ts";
import type { ProviderSettings } from "../settings.ts";

export interface ToolCall {
  id: string;
  name: string;
  /** The arguments as JSON text. */
  arguments: string;
}

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; toolCalls: ToolCall[] }
  | { role: "tool"; content: string; toolCallId: string };

export interface ToolDefinition {
  name: string;
  description: string;
  /** A JSON Schema. */
  parameters: JsonObject;
}

export type ToolChoice = "auto" | "none" | "required" | { name: string };

/** The form of the answer: free text, any JSON, or JSON of a schema. */
export type AnswerFormat =
  { type: "text" } | { type: "json" } | { type: "schema"; name: string; schema: JsonObject };

export interface ChatQuestion {
  messages: ChatMessage[];
  tools: ToolDefinition[];
  toolChoice: ToolChoice;
  format: AnswerFormat;
  stop: string[];
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  seed?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  /** For Ollama. */
  topK?: number;
  /** For Ollama. */
  repeatPenalty?: number;
  /** Turns the thinking of the model on or off. Left out: the model decides. */
  think?: boolean;
  /** The context size in tokens, for Ollama. */
  contextSize?: number;
}

export type FinishReason = "stop" | "length" | "tool_calls" | "content_filter";

/** One part of an answer, in the order in which the provider sends it. */
export type ChatEvent =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "tool-start"; index: number; id: string; name: string }
  | { type: "tool-arguments"; index: number; text: string }
  | { type: "usage"; inputTokens?: number; outputTokens?: number; seconds?: number }
  | { type: "end"; reason: FinishReason };

export interface ProviderCall {
  settings: ProviderSettings;
  /** True for the local AI, which can take fields that a cloud provider refuses. */
  onThisMachine: boolean;
  send: SendToProvider;
  signal: AbortSignal;
}

/** A question about a server and not to its model. */
type ServerCall<Settings> = Omit<ProviderCall, "settings" | "onThisMachine"> & {
  settings: Settings;
};

export interface ProviderAdapter {
  listModels(call: ServerCall<Connection>): Promise<string[]>;
  answer(question: ChatQuestion, call: ProviderCall): AsyncGenerator<ChatEvent>;
  /** Frees the memory of the model. Only a server on this machine holds one for the owner. */
  unload?(call: ServerCall<ProviderSettings>): Promise<void>;
}

export type Connection = Omit<ProviderSettings, "model">;

/** The header of a key for the API of Ollama or of OpenAI. */
export function bearerHeaders(apiKey: string | null): Record<string, string> {
  return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
}

/** The tools that the model may use. */
export function offeredTools(question: ChatQuestion): ToolDefinition[] {
  return question.toolChoice === "none" ? [] : question.tools;
}
