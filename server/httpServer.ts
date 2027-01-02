import { once } from "node:events";
import http from "node:http";
import https from "node:https";
import {
  AI_CHAT_PATH,
  AI_SERVICE,
  AI_STATUS_PATH,
  CONTRACT_VERSION,
  LOGIN_SERVICE,
  OWNER_ACTION_HEADER,
  TOOLS_PATH,
  type AiApp,
} from "@rbe/orgme-contract";
import type { AiService, AppAnswer } from "./aiService.ts";
import { answerBody, answerChunks } from "./chatAnswer.ts";
import { parseChatRequest } from "./chatQuestion.ts";
import { appOfRequest, type ClientTokens } from "./clients.ts";
import type { LoginGate } from "./loginGate.ts";
import type { ReadPageFile } from "./pageFiles.ts";
import { LOGIN_ADDRESS_NAME } from "../shared/login.ts";
import { errorBody, RequestError } from "./requestError.ts";
import { isLoopbackHost } from "./thisMachine.ts";
import type { ToolBox } from "./toolBox.ts";

// The routes of the service (shared/openapi.json).

const MAX_SETTINGS_BYTES = 64 * 1024;
const MAX_ARGUMENTS_BYTES = 1024 * 1024;
const MAX_QUESTION_BYTES = 32 * 1024 * 1024;

/**
 * Who asks. In the pod, a token names the app. A service that runs alone has no
 * token, and its owner uses the settings page in a browser of the machine.
 */
type Caller = AiApp | "page";

export interface ServerParts {
  service: AiService;
  tools: ToolBox;
  version: string;
  /** null when the service runs alone. */
  tokens: ClientTokens | null;
  /** Lets only a signed-in browser pass. null when nobody signs in. */
  login: LoginGate | null;
  page: ReadPageFile;
  log: (line: string) => void;
}

interface Exchange {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  parts: ServerParts;
  caller: Caller;
  signal: AbortSignal;
}

type Route = (exchange: Exchange) => Promise<void> | void;

const COMMON_HEADERS = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { ...COMMON_HEADERS, "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readBody(req: http.IncomingMessage, limit: number): Promise<unknown> {
  if (!req.headers["content-type"]?.startsWith("application/json"))
    throw new RequestError(415, "The body is not application/json.");
  const received: Buffer[] = [];
  let size = 0;
  for await (const part of req as AsyncIterable<Buffer>) {
    size += part.length;
    if (size > limit) throw new RequestError(413, "The body is too large.");
    received.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(received).toString("utf8"));
  } catch {
    throw new RequestError(400, "The body is not JSON.");
  }
}

// A web page of another site can send a request to this machine. Its browser
// then names that site in Origin, or a name that is not this machine in Host.
function assertOwnPage(req: http.IncomingMessage): void {
  const host = req.headers.host ?? "";
  const { origin } = req.headers;
  if (!URL.canParse(`https://${host}`) || !isLoopbackHost(new URL(`https://${host}`).hostname))
    throw new RequestError(403, "This address is not an address of the AI service.");
  if (origin !== undefined && (!URL.canParse(origin) || new URL(origin).host !== host))
    throw new RequestError(403, "Only the page of the AI service may ask here.");
}

function identify(req: http.IncomingMessage, tokens: ClientTokens | null): Caller {
  if (!tokens) {
    assertOwnPage(req);
    return "page";
  }
  const app = appOfRequest(req.headers.authorization, tokens);
  if (!app) throw new RequestError(401, "The token is missing or wrong.");
  return app;
}

function askingApp({ caller }: Exchange): AiApp {
  if (caller !== "page") return caller;
  throw new RequestError(401, "Only an app with a token may ask here.");
}

function assertMayChangeSettings({ caller }: Exchange): void {
  if (caller !== "page" && caller !== "orgme")
    throw new RequestError(403, "Only OrgMe may read or change the AI settings.");
}

/** A route of the settings page. */
function settingsRoute(answer: (exchange: Exchange) => Promise<unknown> | unknown): Route {
  return async (exchange) => {
    assertMayChangeSettings(exchange);
    sendJson(exchange.res, 200, await answer(exchange));
  };
}

const settingsBody = ({ req }: Exchange) => readBody(req, MAX_SETTINGS_BYTES);

async function streamAnswer(
  { res, parts, caller, signal }: Exchange,
  answer: AppAnswer,
  usage: boolean,
): Promise<void> {
  const chunks = answerChunks(answer.events, answer.model, usage);
  // The first part decides the status: after it, the answer is a stream.
  const first = await chunks.next();
  res.writeHead(200, { ...COMMON_HEADERS, "content-type": "text/event-stream; charset=utf-8" });
  const write = (body: unknown) => res.write(`data: ${JSON.stringify(body)}\n\n`);
  try {
    if (!first.done) write(first.value);
    for await (const chunk of chunks) if (!write(chunk)) await once(res, "drain", { signal });
    res.end("data: [DONE]\n\n");
  } catch (error) {
    // The app went away, which is no failure of the provider.
    if (signal.aborted || !(error instanceof RequestError)) throw error;
    logFailure(parts, caller, answer.provider, error);
    write({ error: { message: error.message, code: error.code } });
    res.end();
  }
}

function isByOwner(req: http.IncomingMessage): boolean {
  return req.headers[OWNER_ACTION_HEADER] === "true";
}

async function chatRoute(exchange: Exchange): Promise<void> {
  const app = askingApp(exchange);
  const { req, res, parts, signal } = exchange;
  const { question, stream, includeUsage } = parseChatRequest(
    await readBody(req, MAX_QUESTION_BYTES),
  );
  const byOwner = isByOwner(req);
  const answer = parts.service.answer(app, question, byOwner, signal);
  if (stream) await streamAnswer(exchange, answer, includeUsage);
  else sendJson(res, 200, await answerBody(answer.events, answer.model));
}

/** The path of a call. The rest of it is the name of the tool. */
const TOOL_CALL_START = `${TOOLS_PATH}/`;

function toolCallRoute(name: string): Route {
  return async (exchange) => {
    const app = askingApp(exchange);
    const { req, res, parts, signal } = exchange;
    const args = await readBody(req, MAX_ARGUMENTS_BYTES);
    sendJson(res, 200, await parts.tools.call(app, name, args, isByOwner(req), signal));
  };
}

const ROUTES: Record<string, Partial<Record<string, Route>>> = {
  "/health": {
    GET: ({ res, parts }) =>
      sendJson(res, 200, {
        name: AI_SERVICE.name,
        version: parts.version,
        contract: CONTRACT_VERSION,
        tools: true,
      }),
  },
  "/settings": {
    GET: settingsRoute(({ parts }) => parts.service.settings()),
    PUT: settingsRoute(async (exchange) =>
      exchange.parts.service.saveSettings(await settingsBody(exchange)),
    ),
  },
  "/settings/models": {
    POST: settingsRoute(async (exchange) =>
      exchange.parts.service.models(await settingsBody(exchange), exchange.signal),
    ),
  },
  "/settings/test": {
    POST: settingsRoute(async (exchange) =>
      exchange.parts.service.test(await settingsBody(exchange), exchange.signal),
    ),
  },
  "/settings/tools": {
    GET: settingsRoute(({ parts }) => parts.tools.settings()),
    PUT: settingsRoute(async (exchange) =>
      exchange.parts.tools.saveSettings(await settingsBody(exchange)),
    ),
  },
  "/settings/tools/load": {
    POST: settingsRoute(async (exchange) =>
      exchange.parts.tools.load(await settingsBody(exchange), exchange.signal),
    ),
  },
  [TOOLS_PATH]: {
    GET: (exchange) => sendJson(exchange.res, 200, exchange.parts.tools.list(askingApp(exchange))),
  },
  [AI_STATUS_PATH]: {
    GET: (exchange) =>
      sendJson(exchange.res, 200, exchange.parts.service.status(askingApp(exchange))),
  },
  [AI_CHAT_PATH]: { POST: chatRoute },
  "/model/unload": {
    POST: async (exchange) =>
      sendJson(
        exchange.res,
        200,
        await exchange.parts.service.unload(askingApp(exchange), exchange.signal),
      ),
  },
};

/** Tells the page where the owner signs out. */
function withLoginAddress(html: Buffer): string {
  const meta = `<meta name="${LOGIN_ADDRESS_NAME}" content="${LOGIN_SERVICE.address}" />`;
  return html.toString("utf8").replace("</head>", `${meta}</head>`);
}

function sendPage({ req, res, parts }: Exchange, pathname: string): void {
  const file = parts.page(pathname);
  if (!file) throw new RequestError(404, "This address does not exist.");
  if (req.method !== "GET" && req.method !== "HEAD")
    throw new RequestError(405, "This address does not take this method.");
  res.writeHead(200, {
    ...COMMON_HEADERS,
    "content-type": file.type,
    "content-security-policy":
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
  });
  const isHtml = file.type.startsWith("text/html");
  const content = parts.login && isHtml ? withLoginAddress(file.content) : file.content;
  res.end(req.method === "HEAD" ? undefined : content);
}

function methodsOf(pathname: string): Partial<Record<string, Route>> | undefined {
  if (pathname.startsWith(TOOL_CALL_START))
    return { POST: toolCallRoute(pathname.slice(TOOL_CALL_START.length)) };
  return Object.hasOwn(ROUTES, pathname) ? ROUTES[pathname] : undefined;
}

/** The path for the log. An unknown one could hold anything, so it is only a page. */
function placeOf(pathname: string): string {
  const isTool = /^\/tools\/[a-z][a-z0-9_]{0,39}$/.test(pathname);
  return isTool || Object.hasOwn(ROUTES, pathname) ? pathname : "page";
}

async function dispatch(exchange: Exchange, pathname: string): Promise<void> {
  const methods = methodsOf(pathname);
  if (!methods) return sendPage(exchange, pathname);
  const route = methods[exchange.req.method ?? ""];
  if (!route) throw new RequestError(405, "This address does not take this method.");
  await route(exchange);
}

/** One line for a failure. It holds no text of the request and none of the provider. */
function logFailure(parts: ServerParts, caller: string, where: string, error: RequestError): void {
  const { status, code, cause } = error;
  parts.log(`${caller} ${where}: ${[status, code, cause].filter(Boolean).join(" ")}`);
}

function sendFailure(res: http.ServerResponse, error: RequestError): void {
  if (res.headersSent || res.destroyed) {
    res.destroy();
    return;
  }
  if (error.status === 401) res.setHeader("www-authenticate", "Bearer");
  // The rest of a body that is too large is not read.
  if (error.status === 413) res.setHeader("connection", "close");
  sendJson(res, error.status, errorBody(error));
}

function knownError(error: unknown): RequestError {
  if (error instanceof RequestError) return error;
  // The message can hold a value, so only the kind and the place in the code go to the log.
  const { name, stack } = error instanceof Error ? error : new Error("no error object");
  const place = stack?.split("\n").find((line) => /^\s+at /.test(line)) ?? "";
  const text = "The AI service has an internal error. Its log names the kind.";
  return new RequestError(500, text, undefined, `${name} ${place.trim()}`.trim());
}

async function handle(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  parts: ServerParts,
): Promise<void> {
  // The provider stops when the app or the browser goes away.
  const gone = new AbortController();
  res.once("close", () => gone.abort());
  const pathname = (req.url ?? "/").split("?")[0];
  let caller: Caller | "unknown" = "unknown";
  try {
    caller = identify(req, parts.tokens);
    if (parts.login && !(await parts.login(req, res, pathname))) return;
    await dispatch({ req, res, parts, caller, signal: gone.signal }, pathname);
  } catch (error) {
    if (gone.signal.aborted) return;
    const known = knownError(error);
    logFailure(parts, caller, placeOf(pathname), known);
    sendFailure(res, known);
  }
}

export interface Listen {
  host: string;
  port: number;
  cert: Buffer;
  key: Buffer;
}

export function startServer(listen: Listen, parts: ServerParts): Promise<https.Server> {
  const server = https.createServer({ cert: listen.cert, key: listen.key }, (req, res) => {
    void handle(req, res, parts);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(listen.port, listen.host, () => {
      server.off("error", reject);
      resolve(server);
    });
  });
}
