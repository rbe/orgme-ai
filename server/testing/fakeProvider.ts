import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  providerSender,
  requestSender,
  type OutboundRequest,
  type SendRequest,
  type SendToProvider,
} from "../outbound.ts";
import type { ContainerFacts } from "../thisMachine.ts";

// A model server for the tests, on a free port of this machine.

export const ON_THE_MACHINE: ContainerFacts = {
  inContainer: false,
  hostsFile: "",
  podmanMachine: false,
};

export interface SeenRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown> | null;
}

export type Reply = (req: http.IncomingMessage, res: http.ServerResponse) => void;

export interface FakeProvider {
  baseUrl: string;
  seen: SeenRequest[];
  reply: (next: Reply) => void;
  close: () => Promise<void>;
}

export async function fakeProvider(): Promise<FakeProvider> {
  const seen: SeenRequest[] = [];
  let reply: Reply = (_req, res) => res.writeHead(500).end();
  const server = http.createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += String(part);
    const { method = "", url = "", headers } = req;
    seen.push({ method, url, headers, body: text ? JSON.parse(text) : null });
    reply(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    seen,
    reply: (next) => {
      reply = next;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

export const json =
  (body: unknown, status = 200): Reply =>
  (_req, res) =>
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

export const lines =
  (...parts: unknown[]): Reply =>
  (_req, res) =>
    res.writeHead(200).end(parts.map((part) => `${JSON.stringify(part)}\n`).join(""));

/** Server-sent events. A text part, such as [DONE], stays as it is. */
export const events =
  (...parts: unknown[]): Reply =>
  (_req, res) =>
    res
      .writeHead(200, { "content-type": "text/event-stream" })
      .end(
        parts
          .map((part) => `data: ${typeof part === "string" ? part : JSON.stringify(part)}\n\n`)
          .join(""),
      );

/** Sends each request to the fake provider, whatever host it names, and notes the real address. */
export function sendInstead(provider: FakeProvider, addresses: string[] = []): SendToProvider {
  const send = providerSender(ON_THE_MACHINE);
  return (request) => {
    addresses.push(request.url);
    const { pathname, search } = new URL(request.url);
    return send({ ...request, url: `${provider.baseUrl}${pathname}${search}` });
  };
}

/** The same for the host of a tool: it answers each status, and the test sees each request. */
export function sendToHost(host: FakeProvider, asked: OutboundRequest[] = []): SendRequest {
  const send = requestSender(ON_THE_MACHINE);
  return (request) => {
    asked.push(request);
    const { pathname, search } = new URL(request.url);
    return send({ ...request, address: undefined, url: `${host.baseUrl}${pathname}${search}` });
  };
}
