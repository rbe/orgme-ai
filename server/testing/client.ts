import http from "node:http";
import https from "node:https";

export interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  text: string;
  json: () => Record<string, unknown>;
}

export interface Ask {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
}

/** Asks the service under test. The test has made its certificate itself. */
export function ask(base: string, path: string, { method, headers, body }: Ask = {}) {
  return new Promise<Answer>((resolve, reject) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const type = text === undefined ? {} : { "content-type": "application/json" };
    const options = { method: method ?? (text ? "POST" : "GET"), rejectUnauthorized: false };
    const req = https.request(`${base}${path}`, { ...options, headers: { ...type, ...headers } });
    req.once("error", reject);
    req.once("response", async (res) => {
      let received = "";
      for await (const part of res) received += String(part);
      const { statusCode = 0, headers: answered } = res;
      resolve({
        status: statusCode,
        headers: answered,
        text: received,
        json: () => JSON.parse(received) as Record<string, unknown>,
      });
    });
    req.end(text);
  });
}
