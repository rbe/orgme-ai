// id: ADR-2026-12-26-dst
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AiService } from "./aiService.ts";
import { parseChatRequest } from "./chatQuestion.ts";
import { emptySettings, writeSettings } from "./settings.ts";
import { events, fakeProvider, sendInstead, type FakeProvider } from "./testing/fakeProvider.ts";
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
