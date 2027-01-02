import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type http from "node:http";
import { LOGIN_PATHS, LOGIN_SERVICE } from "@rbe/orgme-contract";
import { CLIENT_NAME, LoginServiceError, type LoginService } from "./loginService.ts";
import { RequestError } from "./requestError.ts";

// How the login service of rbe/orgme-login signs a browser in when this service
// runs alone (rule 20 of rbe/orgme-contract). `/login` and `/login/callback`
// sign in, and each other request needs an active token, except `GET /health`.
// The server has checked Host and Origin before.

const TOKEN_COOKIE = `__Host-${CLIENT_NAME}-login-token`;

/** Each sign-in has a cookie of its own, because two tabs can sign in at the same time. */
const STEP_COOKIE = `__Host-${CLIENT_NAME}-login-step-`;

const STEP_SECONDS = 60 * 60;
const TOKEN_SECONDS = 90 * 24 * 60 * 60;

/** A foreign page can open `/login` again and again, and a browser with too many cookies is refused. */
const MAX_OPEN_STEPS = 3;
const MAX_PAGE_LENGTH = 200;

type PageText = readonly [de: string, en: string];

const REFUSED: PageText = ["Die Anmeldung ist nicht gelungen.", "The sign-in did not succeed."];
const SILENT: PageText = [
  "Der Anmeldedienst antwortet nicht. „make run“ im Ordner des KI-Dienstes startet ihn.",
  "The login service does not answer. “make run” in the folder of the AI service starts it.",
];

/** Whether the request may go on. If not, it has its answer. */
export type LoginGate = (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
) => Promise<boolean>;

type Log = (line: string) => void;

interface Visit {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  /** The address that the browser opened. */
  url: URL;
}

const SAFE_HEADERS = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

function sendPage(res: http.ServerResponse, status: number, [de, en]: PageText): void {
  res.writeHead(status, { ...SAFE_HEADERS, "content-type": "text/html; charset=utf-8" });
  res.end(
    `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${de}</title><p>${de}</p><p lang="en">${en}</p><p><a href="${LOGIN_PATHS.start}">Erneut anmelden / <span lang="en">Sign in again</span></a></p></html>`,
  );
}

function redirect(res: http.ServerResponse, location: string): void {
  res.writeHead(303, { ...SAFE_HEADERS, location });
  res.end();
}

function cookiesOf(req: http.IncomingMessage): { name: string; value: string }[] {
  return (req.headers.cookie ?? "").split(";").map((pair) => {
    const [name = "", ...value] = pair.trim().split("=");
    return { name, value: value.join("=") };
  });
}

const cookieValue = (req: http.IncomingMessage, name: string) =>
  cookiesOf(req).find((cookie) => cookie.name === name)?.value ?? "";

/** `Lax`, because the browser comes back from the page of the login service. */
function setCookie(res: http.ServerResponse, name: string, value: string, seconds: number): void {
  const attributes = `Max-Age=${seconds}; Path=/; HttpOnly; Secure; SameSite=Lax`;
  res.appendHeader("set-cookie", `${name}=${value}; ${attributes}`);
}

const digest = (text: string) => createHash("sha256").update(text);

const sameText = (a: string, b: string) => timingSafeEqual(digest(a).digest(), digest(b).digest());

const randomText = () => randomBytes(32).toString("base64url");

const stepCookie = (state: string) => STEP_COOKIE + digest(state).digest("hex").slice(0, 8);

/** Forgets the oldest sign-ins that this browser did not finish. It sends the oldest cookie first. */
function forgetOldSteps({ req, res }: Visit): void {
  const open = cookiesOf(req).filter(({ name }) => name.startsWith(STEP_COOKIE));
  const old = open.slice(0, Math.max(0, open.length - MAX_OPEN_STEPS + 1));
  for (const { name } of old) setCookie(res, name, "", 0);
}

/**
 * A page of this service. `URL` reads `//host` and `/\host` as a browser does,
 * and it makes `//host` of `/.//host`, so the result is checked too.
 */
function ownPage(to: unknown): string {
  const base = "https://127.0.0.1";
  if (typeof to !== "string" || !to.startsWith("/") || !URL.canParse(to, base)) return "/";
  const { origin, pathname, search } = new URL(to, base);
  const page = pathname + search;
  const isOther =
    origin !== base ||
    page.startsWith("//") ||
    page.startsWith(LOGIN_PATHS.start) ||
    page.length > MAX_PAGE_LENGTH;
  return isOther ? "/" : page;
}

const startAddress = (to: string) =>
  `${LOGIN_PATHS.start}?${new URLSearchParams({ to }).toString()}`;

/** What the browser keeps between the two routes. */
interface Step {
  state: string;
  verifier: string;
  page: string;
}

function readStep(req: http.IncomingMessage, given: string): Step | null {
  try {
    const text = Buffer.from(cookieValue(req, stepCookie(given)), "base64url").toString();
    const { state, verifier, page } = JSON.parse(text) as Step;
    const isStep = typeof state === "string" && typeof verifier === "string";
    return isStep && sameText(given, state) ? { state, verifier, page: ownPage(page) } : null;
  } catch {
    return null; // No cookie, or not one of this route: the owner starts again.
  }
}

/** Whether the browser opens a page, and does not load a part of one. */
function opensPage(req: http.IncomingMessage): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const mode = req.headers["sec-fetch-mode"];
  return mode ? mode === "navigate" : (req.headers.accept ?? "").includes("text/html");
}

async function startSignIn(visit: Visit, service: LoginService): Promise<void> {
  const { res, url } = visit;
  const page = ownPage(url.searchParams.get("to"));
  if (url.hostname !== "127.0.0.1") {
    url.hostname = "127.0.0.1";
    return redirect(res, url.origin + startAddress(page));
  }
  await service.check();
  const step: Step = { state: randomText(), verifier: randomText(), page };
  forgetOldSteps(visit);
  const value = Buffer.from(JSON.stringify(step)).toString("base64url");
  setCookie(res, stepCookie(step.state), value, STEP_SECONDS);
  const asked = new URLSearchParams({
    client_id: CLIENT_NAME,
    response_type: "code",
    scope: "openid",
    redirect_uri: url.origin + LOGIN_PATHS.callback,
    state: step.state,
    code_challenge: digest(step.verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  redirect(res, `${LOGIN_SERVICE.address}/auth?${asked.toString()}`);
}

async function finishSignIn(
  { req, res, url }: Visit,
  service: LoginService,
  log: Log,
): Promise<void> {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const step = code && state ? readStep(req, state) : null;
  const refuse = (reason: string) => {
    log(`page login: 400 ${reason}`);
    sendPage(res, 400, REFUSED);
  };
  if (!code || step === null) return refuse("no sign-in of this browser");
  setCookie(res, stepCookie(step.state), "", 0);
  const callback = url.origin + LOGIN_PATHS.callback;
  const token = await service.tokenOfCode({ code, verifier: step.verifier, callback });
  if (token === null) return refuse("the login service refused the code");
  setCookie(res, TOKEN_COOKIE, token, TOKEN_SECONDS);
  redirect(res, step.page);
}

async function isSignedIn(req: http.IncomingMessage, service: LoginService): Promise<boolean> {
  const token = cookieValue(req, TOKEN_COOKIE);
  return token !== "" && (await service.isActive(token));
}

const SIGN_IN_STEPS: Record<string, typeof finishSignIn> = {
  [LOGIN_PATHS.start]: startSignIn,
  [LOGIN_PATHS.callback]: finishSignIn,
};

export function createLoginGate(service: LoginService, log: Log): LoginGate {
  async function mayGoOn(req: http.IncomingMessage, res: http.ServerResponse, pathname: string) {
    if (pathname === "/health") return true;
    const step = Object.hasOwn(SIGN_IN_STEPS, pathname) ? SIGN_IN_STEPS[pathname] : undefined;
    if (step) {
      if (req.method !== "GET")
        throw new RequestError(405, "This address does not take this method.");
      await step(
        { req, res, url: new URL(req.url ?? "/", `https://${req.headers.host}`) },
        service,
        log,
      );
      return false;
    }
    if (await isSignedIn(req, service)) return true;
    if (!opensPage(req)) throw new RequestError(401, "You are not signed in.", "signed-out");
    redirect(res, startAddress(req.url ?? "/"));
    return false;
  }

  return async (req, res, pathname) => {
    try {
      return await mayGoOn(req, res, pathname);
    } catch (error) {
      if (!(error instanceof LoginServiceError)) throw error;
      const code = "login-service-silent";
      if (!opensPage(req))
        throw new RequestError(503, "The login service does not answer.", code, error.message);
      log(`page login: 503 ${code} ${error.message}`);
      sendPage(res, 503, SILENT);
      return false;
    }
  };
}
