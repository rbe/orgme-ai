// id: ADR-2026-12-26-dst
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { ReadPageFile } from "./pageFiles.ts";
import { start } from "./start.ts";
import { startOptions } from "./startOptions.ts";
import { type Answer, ask } from "./testing/client.ts";
import { type FakeLoginService, fakeLoginService } from "./testing/fakeLoginService.ts";
import { tempFolder } from "./testing/tempFolder.ts";

const MINUTE_MS = 60_000;
const DATA = "/settings";
const HTML = { accept: "text/html" };

let login: FakeLoginService;
let base: string;
let log: string[];

const page: ReadPageFile = (pathname) =>
  pathname === "/index.html" || pathname === "/"
    ? { type: "text/html; charset=utf-8", content: Buffer.from("<head></head><p>page</p>") }
    : null;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  login = await fakeLoginService();
  log = [];
  const env = { ORGME_AI_DIR: tempFolder(), ...login.env };
  const options = { ...startOptions([], env), port: 0 };
  const server = await start(options, env, page, "1.2.3", (line) => log.push(line));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  base = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => vi.useRealTimers());

const get = (route: string, headers: Record<string, string> = {}) => ask(base, route, { headers });

/** What the browser sends next: the cookies that the answer sets. */
const cookiesOf = ({ headers }: Answer) => ({
  cookie: (headers["set-cookie"] ?? []).map((line) => line.split(";")[0]).join("; "),
});

const queryOf = ({ headers }: Answer) => new URL(headers.location ?? "").searchParams;

async function signIn(to = "/") {
  const start = await get(`/login?to=${encodeURIComponent(to)}`);
  const state = queryOf(start).get("state") ?? "";
  const back = await get(`/login/callback?code=${login.code}&state=${state}`, cookiesOf(start));
  return { start, back, signedIn: cookiesOf(back) };
}

describe("the sign-in at the login service", () => {
  it("opens the page again that the owner wanted, with a token as a cookie", async () => {
    const { start, back, signedIn } = await signIn("/?q=a");
    expect(start.status).toBe(303);
    expect(start.headers.location).toMatch(/^https:\/\/localhost:8453\/auth\?/);
    const query = queryOf(start);
    expect(query.get("client_id")).toBe("ai");
    expect(query.get("redirect_uri")).toBe(`${base}/login/callback`);
    expect(back.headers.location).toBe("/?q=a");
    const [sent] = login.exchanges;
    expect(sent?.redirect_uri).toBe(query.get("redirect_uri"));
    const challenge = createHash("sha256").update(sent?.code_verifier ?? "");
    expect(challenge.digest("base64url")).toBe(query.get("code_challenge"));
    const cookie = back.headers["set-cookie"]?.find((line) => line.includes("the-token"));
    expect(cookie).toMatch(/^__Host-ai-login-token=the-token; /);
    for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"])
      expect(cookie).toContain(part);
    expect((await get(DATA, signedIn)).status).toBe(200);
  });

  it("goes back only to a page of this service", async () => {
    for (const to of [
      "https://example.org",
      "//example.org",
      "/\\example.org",
      "/.//example.org",
      "/%2e//example.org",
      "/login?to=/login",
      `/${"a".repeat(200)}`,
    ])
      expect((await signIn(to)).back.headers.location).toBe("/");
  });

  it("goes from localhost to the address that the login service knows", async () => {
    const answer = await get("/login?to=/?a", { host: `localhost:${new URL(base).port}` });
    expect(answer.headers.location).toBe(`${base}/login?to=%2F%3Fa`);
    expect((await get("/login", { host: "example.org" })).status).toBe(403);
  });

  it("refuses an answer that this browser did not ask for", async () => {
    const start = await get("/login");
    const state = queryOf(start).get("state") ?? "";
    const own = cookiesOf(start);
    const refused = [
      await get(`/login/callback?code=${login.code}&state=${state}`),
      await get(`/login/callback?code=${login.code}&state=other`, own),
      await get(`/login/callback?error=access_denied&state=${state}`, own),
      await get(`/login/callback?code=old&state=${state}`, own),
    ];
    for (const answer of refused) {
      expect(answer.status).toBe(400);
      expect(String(answer.headers["set-cookie"])).not.toContain("the-token");
    }
    const unknown = "page login: 400 no sign-in of this browser";
    const old = "page login: 400 the login service refused the code";
    expect(log.slice(1)).toEqual([unknown, unknown, unknown, old]);
  });

  it("works in two tabs, and keeps only the three newest sign-ins that are not finished", async () => {
    const tabs = [await get("/login?to=/?a"), await get("/login?to=/?b")];
    const cookie = tabs.map((tab) => cookiesOf(tab).cookie).join("; ");
    for (const [index, page] of ["/?a", "/?b"].entries()) {
      const state = queryOf(tabs[index]!).get("state") ?? "";
      const back = await get(`/login/callback?code=${login.code}&state=${state}`, { cookie });
      expect(back.headers.location).toBe(page);
    }
    const open = [1, 2, 3, 4].map((n) => `__Host-ai-login-step-${n}=x`).join("; ");
    const cleared = ((await get("/login", { cookie: open })).headers["set-cookie"] ?? [])
      .filter((line) => line.includes("Max-Age=0"))
      .map((line) => line.split("=")[0]);
    expect(cleared).toEqual(["__Host-ai-login-step-1", "__Host-ai-login-step-2"]);
  });
});

describe("a request with a login service", () => {
  it("needs a sign-in, except for the health", async () => {
    const refused = await get(DATA);
    expect([refused.status, refused.json()]).toEqual([
      401,
      { error: "You are not signed in.", code: "signed-out" },
    ]);
    const wrong = { cookie: "__Host-ai-login-token=other" };
    expect((await get(DATA, wrong)).status).toBe(401);
    expect((await get("/index.html")).status).toBe(401);
    expect((await get("/health")).status).toBe(200);
    expect((await get("/?a=b", HTML)).headers.location).toBe("/login?to=%2F%3Fa%3Db");
    expect((await ask(base, "/login", { method: "POST" })).status).toBe(405);
  });

  it("shows the page with the address of the service, and takes a change", async () => {
    const { signedIn } = await signIn();
    const shown = await get("/", signedIn);
    expect(shown.text).toContain('<meta name="login-service" content="https://localhost:8453" />');
    const body = (await get(DATA, signedIn)).json();
    const save = { method: "PUT", body, headers: signedIn };
    expect((await ask(base, DATA, save)).status).toBe(200);
    const foreign = { ...save, headers: { ...signedIn, origin: "https://127.0.0.1:1" } };
    expect((await ask(base, DATA, foreign)).status).toBe(403);
  });

  it("is refused at most a minute after the sign-out, and asks once a minute", async () => {
    const { signedIn } = await signIn();
    await Promise.all([1, 2, 3].map(() => get(DATA, signedIn)));
    expect(login.questions).toBe(1);
    login.active = false;
    vi.setSystemTime(Date.now() + MINUTE_MS);
    expect((await get(DATA, signedIn)).status).toBe(401);
  });

  it("is refused with a reason while the service is silent", async () => {
    const { signedIn } = await signIn();
    login.stop();
    log.length = 0;
    const answer = await get(DATA, signedIn);
    expect([answer.status, answer.json().code]).toEqual([503, "login-service-silent"]);
    const shown = await get("/", { ...signedIn, ...HTML });
    expect([shown.status, shown.text.includes("make run")]).toEqual([503, true]);
    expect(log).toEqual([
      "page /settings: 503 login-service-silent no answer (ECONNREFUSED)",
      "page login: 503 login-service-silent no answer (ECONNREFUSED)",
    ]);
  });
});

describe("the variables of the login service", () => {
  it("connect only a service that runs alone, over https", () => {
    const env = { ORGME_LOGIN_CLIENT_DIR: "/login-client" };
    expect(startOptions([], env).login).toEqual({
      folder: "/login-client",
      address: "https://host.containers.internal:8453",
    });
    expect(startOptions([], { ...env, ORGME_SUBSYSTEM_DIR: "/pod" }).login).toBeNull();
    expect(startOptions([], {}).login).toBeNull();
    const http = { ...env, ORGME_LOGIN_URL: "http://127.0.0.1:1" };
    expect(() => startOptions([], http)).toThrow("ORGME_LOGIN_URL is not an https address");
  });
});
