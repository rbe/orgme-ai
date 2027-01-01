// id: ADR-2026-12-26-dst
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { expect, it, onTestFinished } from "vitest";
import { pageFiles } from "./pageFiles.ts";
import { start } from "./start.ts";
import { startOptions } from "./startOptions.ts";
import { ask } from "./testing/client.ts";
import { tempFolder } from "./testing/tempFolder.ts";

async function run(env: NodeJS.ProcessEnv, page: string) {
  const log: string[] = [];
  // The pod has a fixed port. The test takes a free one.
  const options = { ...startOptions([], env), port: 0 };
  const server = await start(options, env, pageFiles(page), "1.2.3", (line) => log.push(line));
  onTestFinished(() => {
    server.close();
    server.closeAllConnections();
  });
  return { base: `https://127.0.0.1:${(server.address() as AddressInfo).port}`, log };
}

it("alone: makes its certificate, shows its page, and says that no AI is set", async () => {
  const settings = tempFolder();
  const page = tempFolder();
  fs.mkdirSync(path.join(page, "assets"));
  fs.writeFileSync(path.join(page, "index.html"), "<p>page</p>");
  fs.writeFileSync(path.join(page, "assets", "a.js"), "1");
  const { base, log } = await run({ ORGME_AI_DIR: settings }, page);
  expect(log).toEqual([
    `orgme-ai 1.2.3 at ${base}, settings in ${settings}, memory in no folder, local AI: not set, cloud AI: not set`,
  ]);
  expect((await ask(base, "/")).text).toBe("<p>page</p>");
  expect((await ask(base, "/assets/a.js")).headers["content-type"]).toContain("text/javascript");
  expect((await ask(base, "/../settings.json")).status).toBe(404);
  expect(fs.statSync(path.join(settings, "tls", "key.pem")).mode & 0o777).toBe(0o600);
});

it("in a pod: writes the client folders beside the certificate, and wants a token", async () => {
  const data = tempFolder();
  const env = { ORGME_AI_DIR: tempFolder(), ORGME_SUBSYSTEM_DIR: data };
  const { base } = await run(env, tempFolder());
  const client = path.join(data, "clients", "ernaehrung");
  expect(fs.readFileSync(path.join(client, "cert.pem"))).toEqual(
    fs.readFileSync(path.join(data, "tls", "cert.pem")),
  );
  const token = fs.readFileSync(path.join(client, "token"), "utf8").trim();
  expect((await ask(base, "/status")).status).toBe(401);
  const answer = await ask(base, "/status", { headers: { authorization: `Bearer ${token}` } });
  expect(answer.json()).toMatchObject({ ready: false, external: false });
});
