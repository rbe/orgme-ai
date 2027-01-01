// id: ADR-2026-12-26-dst
import http from "node:http";
import https from "node:https";
import net, { type AddressInfo } from "node:net";
import tls from "node:tls";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { providerSender, requestSender, readEvents, readJson, readLines } from "./outbound.ts";
import {
  events,
  fakeProvider,
  json,
  ON_THE_MACHINE,
  type FakeProvider,
} from "./testing/fakeProvider.ts";
import { generateSelfSignedCertificate } from "./tls-cert.ts";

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

  // id: ADR-2027-01-01-enk
  it("connects to the address that the caller checked, whatever the name says", async () => {
    provider.reply(json({ fine: true }));
    const { port } = new URL(provider.baseUrl);
    const { signal } = new AbortController();
    const url = `http://no-such-name.invalid:${port}/x`;
    const answer = await requestSender(ON_THE_MACHINE)({
      method: "GET",
      url,
      address: "127.0.0.1",
      signal,
    });
    expect(await readJson(answer)).toEqual({ fine: true });
    expect(provider.seen[0].headers.host).toBe(`no-such-name.invalid:${port}`);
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

describe("the limit for the connection", () => {
  const limited = providerSender(ON_THE_MACHINE, 200);
  const ask = (port: number) => {
    const { signal } = new AbortController();
    return limited({ method: "GET", url: `https://127.0.0.1:${port}/x`, signal });
  };

  // id: ADR-2026-12-26-dst
  it("holds for a provider that does not answer the TLS handshake", async () => {
    const sockets: net.Socket[] = [];
    const silent = net.createServer((socket) => sockets.push(socket));
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    try {
      await expect(ask((silent.address() as AddressInfo).port)).rejects.toMatchObject({
        code: "unreachable",
        cause: "ETIMEDOUT",
      });
    } finally {
      for (const socket of sockets) socket.destroy();
      silent.close();
    }
  });

  // id: ADR-2026-12-26-dst
  it("ends with the handshake, so a slow answer over https arrives", async () => {
    const pair = generateSelfSignedCertificate();
    const trusted = tls.getCACertificates("default");
    tls.setDefaultCACertificates([...trusted, pair.cert]);
    const slow = https.createServer(pair, (_req, res) => {
      setTimeout(() => res.end('{"fine":true}'), 400);
    });
    await new Promise<void>((resolve) => slow.listen(0, "127.0.0.1", resolve));
    try {
      const answer = await ask((slow.address() as AddressInfo).port);
      expect(await readJson(answer)).toEqual({ fine: true });
    } finally {
      tls.setDefaultCACertificates(trusted);
      slow.close();
      slow.closeAllConnections();
    }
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
