// id: ADR-2026-12-26-dst
import http from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { providerSender, readEvents, readJson, readLines } from "./outbound.ts";
import {
  events,
  fakeProvider,
  json,
  ON_THE_MACHINE,
  type FakeProvider,
} from "./testing/fakeProvider.ts";

const send = providerSender(ON_THE_MACHINE);
let provider: FakeProvider;

beforeAll(async () => {
  provider = await fakeProvider();
});
beforeEach(() => {
  provider.seen.length = 0;
});
afterAll(() => provider.close());

const get = (signal = new AbortController().signal) =>
  send({ method: "GET", url: `${provider.baseUrl}/x`, signal });

async function all<T>(parts: AsyncIterable<T>): Promise<T[]> {
  const found: T[] = [];
  for await (const part of parts) found.push(part);
  return found;
}

describe("a request to a provider", () => {
  it("does not follow a redirect", async () => {
    provider.reply((_req, res) => res.writeHead(302, { location: "/other" }).end());
    await expect(get()).rejects.toMatchObject({ code: "provider-error" });
    expect(provider.seen.map(({ url }) => url)).toEqual(["/x"]);
  });

  it("does not use the proxy of the environment", async () => {
    const agent = http.globalAgent;
    http.globalAgent = new http.Agent({ proxyEnv: { HTTP_PROXY: "http://127.0.0.1:1" } });
    provider.reply(json({ fine: true }));
    try {
      expect(await readJson(await get())).toEqual({ fine: true });
    } finally {
      http.globalAgent = agent;
    }
  });

  it.each([
    [401, "rejected-key"],
    [403, "rejected-key"],
    [404, "not-found"],
    [429, "rate-limited"],
    [500, "provider-error"],
  ])("turns status %i into %s, without the text of the provider", async (status, code) => {
    provider.reply(json({ error: "secret detail" }, status));
    const failure = await get().catch((error: unknown) => error as Error);
    expect(failure).toMatchObject({ code });
    expect((failure as Error).message).not.toContain("secret detail");
  });

  it("says when nothing listens at the address", async () => {
    const gone = await fakeProvider();
    await gone.close();
    const { signal } = new AbortController();
    await expect(send({ method: "GET", url: gone.baseUrl, signal })).rejects.toMatchObject({
      code: "unreachable",
      status: 502,
      cause: "ECONNREFUSED",
    });
  });

  it("stops when the app goes away", async () => {
    const app = new AbortController();
    const stopped = new Promise<void>((resolve) =>
      provider.reply((_req, res) => {
        res.once("close", resolve);
        app.abort();
      }),
    );
    await expect(get(app.signal)).rejects.toThrow();
    await stopped;
  });
});

describe("the answer of a provider", () => {
  it("joins a line and a letter that come in two parts", async () => {
    const text = Buffer.from("für\nzwei");
    provider.reply((_req, res) => {
      res.writeHead(200);
      res.write(text.subarray(0, 2));
      setTimeout(() => res.end(text.subarray(2)), 20);
    });
    expect(await all(readLines(await get()))).toEqual(["für", "zwei"]);
  });

  it("ends at [DONE]", async () => {
    provider.reply(events({ a: 1 }, "[DONE]", { a: 2 }));
    expect(await all(readEvents(await get()))).toEqual([{ a: 1 }]);
  });

  it("is an error when it is not JSON", async () => {
    provider.reply((_req, res) => res.writeHead(200).end("<html>"));
    await expect(readJson(await get())).rejects.toMatchObject({ code: "provider-error" });
    provider.reply(events("{broken"));
    await expect(all(readEvents(await get()))).rejects.toMatchObject({ code: "provider-error" });
  });

  it("is an error when a line never ends", async () => {
    provider.reply((_req, res) => res.writeHead(200).end("x".repeat(5 * 1024 * 1024)));
    await expect(all(readLines(await get()))).rejects.toMatchObject({ code: "provider-error" });
  });

  it("is an error when the connection breaks", async () => {
    provider.reply((_req, res) => {
      res.writeHead(200);
      res.write("start\n", () => res.destroy());
    });
    const answer = await get();
    await expect(all(readLines(answer))).rejects.toMatchObject({ code: "unreachable" });
  });
});
