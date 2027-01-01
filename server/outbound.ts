import http from "node:http";
import https from "node:https";
import net from "node:net";
import type { AiErrorCode } from "@rbe/orgme-contract";
import { aiError, RequestError } from "./requestError.ts";
import { connectHost, type ContainerFacts } from "./thisMachine.ts";

// The one place that sends a request to a provider or to the host of a tool. It uses no proxy of the
// environment and follows no redirect, so a request reaches only the host that
// the owner set. It has no limit for the whole answer, because a local model
// can need minutes for its first word.

const CONNECT_LIMIT_MS = 10_000;

// Own agents, because the global ones of Node can take a proxy from the environment.
const AGENTS = { "http:": new http.Agent(), "https:": new https.Agent() };

export interface OutboundRequest {
  method: "GET" | "POST" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  /** Goes out as JSON. */
  body?: unknown;
  /** Connects to this address and not to the one that the name has. */
  address?: string;
  signal: AbortSignal;
}

/** Answers each status. The caller reads or destroys the answer. */
export type SendRequest = (request: OutboundRequest) => Promise<http.IncomingMessage>;

export type SendToProvider = (request: OutboundRequest) => Promise<http.IncomingMessage>;

export function codeOfStatus(status: number): AiErrorCode {
  if (status === 401 || status === 403) return "rejected-key";
  if (status === 404) return "not-found";
  if (status === 429) return "rate-limited";
  return "provider-error";
}

function requestOptions(request: OutboundRequest, url: URL, facts: ContainerFacts) {
  return {
    method: request.method,
    agent: AGENTS[url.protocol as keyof typeof AGENTS],
    host: request.address ?? connectHost(url, facts),
    port: url.port || undefined,
    path: `${url.pathname}${url.search}`,
    // The provider sees the address that the owner typed. Ollama refuses others.
    headers: { host: url.host, accept: "*/*", "user-agent": "ai-service", ...request.headers },
    // The certificate of the provider names the host of the address. An IP address has no name.
    servername: net.isIP(url.hostname.replace(/^\[|\]$/g, "")) ? undefined : url.hostname,
    signal: request.signal,
  };
}

// Over https, the connection stands only after the TLS handshake. A reused
// connection has no second handshake.
function limitConnect(outgoing: http.ClientRequest, secure: boolean, limitMs: number): void {
  const timer = setTimeout(
    () => outgoing.destroy(Object.assign(new Error("no connection"), { code: "ETIMEDOUT" })),
    limitMs,
  );
  const connected = () => clearTimeout(timer);
  outgoing.once("close", connected);
  outgoing.once("socket", (socket) => {
    if (outgoing.reusedSocket) connected();
    else if (secure) socket.once("secureConnect", connected);
    else if (!socket.connecting) connected();
    else socket.once("connect", connected);
  });
}

/** Returns the function that sends each request of this service. */
export function requestSender(
  facts: ContainerFacts,
  connectLimitMs = CONNECT_LIMIT_MS,
): SendRequest {
  return (request) =>
    new Promise((resolve, reject) => {
      const url = new URL(request.url);
      const body = request.body === undefined ? undefined : JSON.stringify(request.body);
      const options = requestOptions(request, url, facts);
      if (body !== undefined)
        Object.assign(options.headers, {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
        });
      const secure = url.protocol === "https:";
      const outgoing = (secure ? https : http).request(options);
      limitConnect(outgoing, secure, connectLimitMs);
      outgoing.once("error", (error: NodeJS.ErrnoException) =>
        reject(aiError("unreachable", error.code)),
      );
      outgoing.once("response", resolve);
      outgoing.end(body);
    });
}

/** Returns the function that asks a provider and answers only a status of 200. */
export function providerSender(
  facts: ContainerFacts,
  connectLimitMs = CONNECT_LIMIT_MS,
): SendToProvider {
  const send = requestSender(facts, connectLimitMs);
  return async (request) => {
    const answer = await send(request);
    if (answer.statusCode === 200) return answer;
    answer.destroy();
    const status = answer.statusCode ?? 0;
    throw aiError(codeOfStatus(status), `status ${status}`, status);
  };
}

// No answer of a model comes near this size. It stops a server that never ends.
const MAX_ANSWER_BYTES = 64 * 1024 * 1024;
const MAX_LINE_LENGTH = 4 * 1024 * 1024;

/** The parts of an answer. A connection that breaks is an error of the provider's side. */
async function* receivedParts(answer: http.IncomingMessage): AsyncGenerator<Buffer> {
  let size = 0;
  try {
    for await (const part of answer as AsyncIterable<Buffer>) {
      size += part.length;
      if (size > MAX_ANSWER_BYTES) throw aiError("provider-error", "answer too large");
      yield part;
    }
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw aiError("unreachable", (error as NodeJS.ErrnoException).code);
  }
}

export const MAX_SHORT_ANSWER_BYTES = 4 * 1024 * 1024;

/** Reads the whole body of a short answer. */
export async function readShortBody(answer: http.IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of receivedParts(answer)) {
    size += part.length;
    if (size > MAX_SHORT_ANSWER_BYTES) throw aiError("provider-error", "answer too large");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** Reads a short JSON answer, such as a list of models. */
export async function readJson(answer: http.IncomingMessage): Promise<unknown> {
  const body = await readShortBody(answer);
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    throw aiError("provider-error");
  }
}

/** The lines of an answer, each one as soon as it is complete. */
export async function* readLines(answer: http.IncomingMessage): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let rest = "";
  for await (const part of receivedParts(answer)) {
    const lines = (rest + decoder.decode(part, { stream: true })).split("\n");
    rest = lines.pop() ?? "";
    if (rest.length > MAX_LINE_LENGTH) throw aiError("provider-error", "line too long");
    for (const line of lines) yield line.replace(/\r$/, "");
  }
  if (rest) yield rest;
}

/** The JSON of each data line of an event stream, up to [DONE]. */
export async function* readEvents(answer: http.IncomingMessage): AsyncGenerator<unknown> {
  for await (const line of readLines(answer)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice("data:".length).trim();
    if (data === "[DONE]") return;
    yield parseLine(data);
  }
}

/** The JSON of one line of a provider. */
export function parseLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    throw aiError("provider-error");
  }
}
