/**
 * The server as a client of the login service (rbe/orgme-login, rule 20 of
 * rbe/orgme-contract). `ORGME_LOGIN_CLIENT_DIR` names a folder with the secret
 * of this app and the certificate of the service. Both are read at each
 * request. The secret and a token go into no log line and no answer.
 */

import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import {
  LOGIN_ANSWER_SECONDS,
  LOGIN_CLIENT_DIR_VARIABLE,
  LOGIN_CLIENT_FILES,
} from "@rbe/orgme-contract";

const TIMEOUT_MS = 5_000;
const MAX_ANSWER_CHARS = 100_000;

/** The name of the AI service at the login service. */
export const CLIENT_NAME = "ai";

/** Anybody on this machine can send a cookie, so the list of answers has an end. */
const MAX_KEPT_ANSWERS = 200;

/** The service gives no answer, or not the one that it promises. */
export class LoginServiceError extends Error {
  constructor(detail: string, cause?: unknown) {
    super(detail, { cause });
    this.name = "LoginServiceError";
  }
}

/** Where the service is, and the folder with the access to it. */
export interface LoginClient {
  folder: string;
  address: string;
}

export interface CodeOfBrowser {
  code: string;
  verifier: string;
  callback: string;
}

export interface LoginService {
  /** Throws a LoginServiceError when nobody can sign in now. */
  check(): Promise<void>;
  /** The access token for a code, or null when the service refuses the code. */
  tokenOfCode(code: CodeOfBrowser): Promise<string | null>;
  isActive(token: string): Promise<boolean>;
}

interface Answer {
  status: number;
  text: string;
}

const codeOf = (error: unknown) => {
  const { code, name } = error as NodeJS.ErrnoException;
  return code ?? name;
};

function readAccess(folder: string): { secret: string; ca: string } {
  try {
    const secret = fs.readFileSync(path.join(folder, LOGIN_CLIENT_FILES.secret), "utf8").trim();
    const ca = fs.readFileSync(path.join(folder, LOGIN_CLIENT_FILES.cert), "utf8");
    return { secret, ca };
  } catch (error) {
    const files = `the files of ${LOGIN_CLIENT_DIR_VARIABLE} cannot be read`;
    throw new LoginServiceError(`${files} (${codeOf(error)})`, error);
  }
}

function send(address: string, options: https.RequestOptions, body?: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const request = https.request(address, { ...options, signal, agent: false }, (answer) => {
      let text = "";
      answer.setEncoding("utf8");
      answer.on("data", (part: string) => {
        text += part;
        if (text.length > MAX_ANSWER_CHARS) request.destroy(new Error("the answer is too long"));
      });
      answer.on("error", reject);
      answer.on("end", () => resolve({ status: answer.statusCode ?? 0, text }));
    });
    request.on("error", reject);
    request.end(body);
  });
}

async function ask(
  { folder, address }: LoginClient,
  route: string,
  form?: Record<string, string>,
): Promise<Answer> {
  const { secret, ca } = readAccess(folder);
  const body = form && new URLSearchParams(form).toString();
  const headers = body !== undefined && {
    Authorization: `Basic ${Buffer.from(`${CLIENT_NAME}:${secret}`).toString("base64")}`,
    "Content-Type": "application/x-www-form-urlencoded",
    "Content-Length": Buffer.byteLength(body),
  };
  try {
    const options = { method: form ? "POST" : "GET", headers: headers || {}, ca };
    return await send(address + route, options, body);
  } catch (error) {
    throw new LoginServiceError(`no answer (${codeOf(error)})`, error);
  }
}

function fieldsOf({ status, text }: Answer): Record<string, unknown> {
  try {
    const fields: unknown = JSON.parse(text);
    if (typeof fields === "object" && fields !== null) return fields as Record<string, unknown>;
  } catch {
    // Not JSON: the error below says it with the status.
  }
  throw new LoginServiceError(`status ${status} without JSON`);
}

async function askIsActive(client: LoginClient, token: string): Promise<boolean> {
  const answer = await ask(client, "/introspection", { token });
  if (answer.status !== 200) throw new LoginServiceError(`status ${answer.status}`);
  return fieldsOf(answer).active === true;
}

interface KeptAnswer {
  active: Promise<boolean>;
  until: number;
}

export function loginService(client: LoginClient): LoginService {
  const kept = new Map<string, KeptAnswer>();

  /** Requests at the same time share one question. A failure is no answer to keep. */
  function askOnce(token: string): Promise<boolean> {
    const active = askIsActive(client, token);
    kept.set(token, { active, until: Date.now() + LOGIN_ANSWER_SECONDS * 1000 });
    active.catch(() => kept.delete(token));
    const [oldest] = kept.keys();
    if (kept.size > MAX_KEPT_ANSWERS && oldest !== undefined) kept.delete(oldest);
    return active;
  }

  return {
    check: async () => {
      const { status } = await ask(client, "/health");
      if (status !== 200) throw new LoginServiceError(`status ${status}`);
    },
    tokenOfCode: async ({ code, verifier, callback }) => {
      const answer = await ask(client, "/token", {
        grant_type: "authorization_code",
        code,
        code_verifier: verifier,
        redirect_uri: callback,
      });
      if (answer.status === 400) return null;
      const { access_token: token } = fieldsOf(answer);
      if (answer.status !== 200 || typeof token !== "string")
        throw new LoginServiceError(`status ${answer.status}`);
      return token;
    },
    isActive: (token) => {
      const known = kept.get(token);
      if (known && known.until > Date.now()) return known.active;
      kept.delete(token);
      return askOnce(token);
    },
  };
}
