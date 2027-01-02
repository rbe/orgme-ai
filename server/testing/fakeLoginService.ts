import { once } from "node:events";
import fs from "node:fs";
import type http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import path from "node:path";
import {
  LOGIN_CLIENT_DIR_VARIABLE,
  LOGIN_CLIENT_FILES,
  LOGIN_URL_VARIABLE,
} from "@rbe/orgme-contract";
import { onTestFinished } from "vitest";
import { ensureServerCertificate } from "../tls-cert.ts";
import { tempFolder } from "./tempFolder.ts";

const SECRET = "5".repeat(64);

export interface FakeLoginService {
  /** The one code that it takes, and the token that it gives for it. */
  code: string;
  token: string;
  active: boolean;
  /** The forms of `/token`, and the number of questions about a token. */
  exchanges: Record<string, string>[];
  questions: number;
  /** The variables that connect this service to it. */
  env: NodeJS.ProcessEnv;
  stop(): void;
}

/** The login service of rbe/orgme-login as this service sees it. It stops after the test. */
export async function fakeLoginService(): Promise<FakeLoginService> {
  const folder = tempFolder();
  const certPath = path.join(folder, LOGIN_CLIENT_FILES.cert);
  const tls = ensureServerCertificate({ certPath, keyPath: path.join(folder, "key.pem") });
  fs.writeFileSync(path.join(folder, LOGIN_CLIENT_FILES.secret), `${SECRET}\n`);
  const server = https
    .createServer(tls, (req, res) => void answer(req, res))
    .listen(0, "127.0.0.1");
  await once(server, "listening");
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };
  onTestFinished(stop);
  const { port } = server.address() as AddressInfo;
  const service: FakeLoginService = {
    code: "the-code",
    token: "the-token",
    active: true,
    exchanges: [],
    questions: 0,
    env: {
      [LOGIN_CLIENT_DIR_VARIABLE]: folder,
      [LOGIN_URL_VARIABLE]: `https://127.0.0.1:${port}`,
    },
    stop,
  };

  const authorization = `Basic ${Buffer.from(`ai:${SECRET}`).toString("base64")}`;

  function answerForm(route: string | undefined, form: Record<string, string>): [number, object] {
    if (route === "/introspection") {
      service.questions++;
      return [200, { active: service.active && form.token === service.token }];
    }
    service.exchanges.push(form);
    if (form.code !== service.code) return [400, { error: "invalid_grant" }];
    return [200, { access_token: service.token, token_type: "Bearer" }];
  }

  async function answer(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let text = "";
    for await (const part of req) text += String(part);
    const send = (status: number, body: object) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/health") send(200, { name: "login" });
    else if (req.headers.authorization !== authorization) send(401, { error: "invalid_client" });
    else send(...answerForm(req.url, Object.fromEntries(new URLSearchParams(text))));
  }
  return service;
}
