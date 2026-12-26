import type { ProviderName } from "../../shared/settings.ts";
import { anthropic } from "./anthropic.ts";
import type { ProviderAdapter } from "./chat.ts";
import { ollama } from "./ollama.ts";
import { openaiCompat } from "./openaiCompat.ts";

export const ADAPTERS: Record<ProviderName, ProviderAdapter> = {
  ollama,
  anthropic,
  "openai-compat": openaiCompat,
};
