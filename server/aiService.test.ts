// id: ADR-2026-12-26-dst
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AiService } from "./aiService.ts";
import { parseChatRequest } from "./chatQuestion.ts";
import { emptySettings, writeSettings } from "./settings.ts";
import {
  events,
  fakeProvider,
  json,
  ON_THE_MACHINE,
  sendInstead,
  type FakeProvider,
} from "./testing/fakeProvider.ts";
import { tempFolder } from "./testing/tempFolder.ts";

const IN_CONTAINER = {
  inContainer: true,
  hostsFile: "10.0.0.1 host.containers.internal\n",
  podmanMachine: false,
};

let provider: FakeProvider;

beforeAll(async () => {
  provider = await fakeProvider();
});
afterAll(() => provider.close());

describe("the local AI of a service in a container", () => {
  // id: ADR-2026-12-26-dst
  it("takes the thinking switch at the name of the machine", async () => {
    const folder = tempFolder();
    const baseUrl = "http://host.containers.internal:8000";
    const local = { provider: "openai-compat" as const, baseUrl, model: "m1", apiKey: null };
    writeSettings(folder, { ...emptySettings(), local });
    provider.reply(events({ choices: [{ delta: {}, finish_reason: "stop" }] }, "[DONE]"));
    const service = new AiService(folder, sendInstead(provider), IN_CONTAINER);
    const { question } = parseChatRequest({
      messages: [{ role: "user", content: "Hello" }],
      think: false,
    });
    for await (const event of service.answer("orgme", question, false, AbortSignal.timeout(5000))
      .events)
      expect(event.type).toBe("end");
    expect(provider.seen[0].body).toMatchObject({
      chat_template_kwargs: { enable_thinking: false },
    });
  });
});

describe("a model that Ollama hands to its cloud", () => {
  const local = (model: string) => ({
    provider: "ollama" as const,
    baseUrl: provider.baseUrl,
    model,
    apiKey: null,
  });
  const serviceWith = (model: string) => {
    const folder = tempFolder();
    writeSettings(folder, { ...emptySettings(), local: local(model) });
    return new AiService(folder, sendInstead(provider), ON_THE_MACHINE);
  };

  // id: ADR-2026-12-26-dst
  it.each(["gpt-oss:120b-cloud", "qwen3.5:cloud"])("%s gets no question", (model) => {
    const service = serviceWith(model);
    const before = provider.seen.length;
    const { question } = parseChatRequest({ messages: [{ role: "user", content: "Hello" }] });

    expect(service.status("emailtodisk")).toMatchObject({ model, external: true });
    expect(() => service.answer("emailtodisk", question, true, AbortSignal.timeout(5000))).toThrow(
      "runs in the cloud of Ollama",
    );
    expect(() => service.saveSettings({ ...emptySettings(), local: local(model) })).toThrow(
      "runs in the cloud of Ollama",
    );
    expect(provider.seen.length).toBe(before);
  });

  // id: ADR-2026-12-26-dst
  it("is not in the list of models", async () => {
    const names = ["small:1b", "qwen3.5:cloud", "cloudy:7b"];
    provider.reply(json({ models: names.map((name) => ({ name })) }));
    const body = { place: "local", provider: "ollama", baseUrl: provider.baseUrl };
    const { models } = await serviceWith("small:1b").models(body, AbortSignal.timeout(5000));
    expect(models).toEqual(["cloudy:7b", "small:1b"]);
  });
});
