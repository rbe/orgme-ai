import type { AiApp, AiStatus } from "@rbe/orgme-contract";
import type { Place, TestAnswer } from "../shared/settings.ts";
import { collectAnswer } from "./chatAnswer.ts";
import { objectOf } from "./jsonValue.ts";
import type { SendToProvider } from "./outbound.ts";
import type { ChatEvent, ChatQuestion } from "./providers/chat.ts";
import { ADAPTERS } from "./providers/index.ts";
import { aiError, RequestError } from "./requestError.ts";
import {
  parseConnection,
  parseSettings,
  readSettings,
  settingsView,
  writeSettings,
  type ProviderSettings,
  type Settings,
} from "./settings.ts";
import { isOnThisMachine, type ContainerFacts } from "./thisMachine.ts";

// What the routes can ask: the settings, the AI of an app, and an answer
// (docs/adr/ADR-2026-12-26-dst.md).

const MODEL_LIST_LIMIT_MS = 10_000;

const TEST_QUESTION: ChatQuestion = {
  messages: [{ role: "user", content: "Answer with the one word: OK" }],
  tools: [],
  toolChoice: "auto",
  format: { type: "text" },
  stop: [],
  maxTokens: 2000,
};

export interface AppAnswer {
  model: string;
  provider: string;
  events: AsyncIterable<ChatEvent>;
}

interface AppProvider {
  place: Place;
  settings: ProviderSettings | null;
}

/** The provider of an app. The switch decides, and there is no second choice. */
function providerOfApp(settings: Settings, app: AiApp): AppProvider {
  const place = settings.cloudApps[app] ? "cloud" : "local";
  return { place, settings: settings[place] };
}

function hostOf(settings: ProviderSettings): string {
  return new URL(settings.baseUrl).host;
}

function readPlace(body: unknown): Place {
  const { place } = objectOf(body);
  if (place !== "local" && place !== "cloud")
    throw new RequestError(400, "place is not local or cloud.");
  return place;
}

export class AiService {
  private readonly folder: string;
  private readonly send: SendToProvider;
  private readonly facts: ContainerFacts;

  constructor(folder: string, send: SendToProvider, facts: ContainerFacts) {
    this.folder = folder;
    this.send = send;
    this.facts = facts;
  }

  settings() {
    return settingsView(readSettings(this.folder));
  }

  saveSettings(body: unknown) {
    const settings = parseSettings(body, readSettings(this.folder), this.facts);
    writeSettings(this.folder, settings);
    return settingsView(settings);
  }

  /** The models of a provider that the owner is about to choose. */
  async models(body: unknown, signal: AbortSignal): Promise<{ models: string[] }> {
    const place = readPlace(body);
    const stored = readSettings(this.folder)[place];
    const settings = parseConnection(place, body, stored, this.facts);
    const limited = AbortSignal.any([signal, AbortSignal.timeout(MODEL_LIST_LIMIT_MS)]);
    const models = await ADAPTERS[settings.provider].listModels({
      settings,
      send: this.send,
      signal: limited,
    });
    return { models: models.filter(Boolean).sort() };
  }

  /** Sends one fixed question to a stored provider. */
  async test(body: unknown, signal: AbortSignal): Promise<TestAnswer> {
    const place = readPlace(body);
    const settings = readSettings(this.folder)[place];
    if (!settings) throw aiError("not-set-up");
    const { text } = await collectAnswer(this.ask(place, settings, TEST_QUESTION, signal));
    return { answer: text.trim().slice(0, 500), model: settings.model, host: hostOf(settings) };
  }

  status(app: AiApp): AiStatus {
    const { place, settings } = providerOfApp(readSettings(this.folder), app);
    if (!settings)
      return { ready: false, provider: null, model: null, host: null, external: false };
    return {
      ready: true,
      provider: settings.provider,
      model: settings.model,
      host: hostOf(settings),
      external: place === "cloud",
    };
  }

  answer(app: AiApp, question: ChatQuestion, byOwner: boolean, signal: AbortSignal): AppAnswer {
    const { place, settings } = providerOfApp(readSettings(this.folder), app);
    if (!settings) throw aiError("not-set-up");
    if (place === "cloud" && !byOwner) throw aiError("owner-action-missing");
    return {
      model: settings.model,
      provider: settings.provider,
      events: this.ask(place, settings, question, signal),
    };
  }

  private ask(
    place: Place,
    settings: ProviderSettings,
    question: ChatQuestion,
    signal: AbortSignal,
  ) {
    // Another copy of the service can have stored a name that is not this machine here.
    if (place === "local" && !isOnThisMachine(new URL(settings.baseUrl), this.facts))
      throw aiError("unreachable", "not on this machine");
    return ADAPTERS[settings.provider].answer(question, {
      settings,
      onThisMachine: place === "local",
      send: this.send,
      signal,
    });
  }
}
