import type { AddressInfo } from "node:net";
import type https from "node:https";
import { AiService } from "./aiService.ts";
import { prepareClients } from "./clients.ts";
import { startServer } from "./httpServer.ts";
import { createLoginGate } from "./loginGate.ts";
import { loginService } from "./loginService.ts";
import { providerSender, requestSender } from "./outbound.ts";
import type { ReadPageFile } from "./pageFiles.ts";
import type { StartOptions } from "./startOptions.ts";
import { containerFacts } from "./thisMachine.ts";
import { ensureServerCertificate } from "./tls-cert.ts";
import { ToolBox } from "./toolBox.ts";

function describeAi(service: AiService): string {
  const { local, cloud } = service.settings();
  const name = (provider: typeof local) => provider?.provider ?? "not set";
  return `local AI: ${name(local)}, cloud AI: ${name(cloud)}`;
}

/** Starts the service and prints its version, its address, and which AI is set. */
export async function start(
  options: StartOptions,
  env: NodeJS.ProcessEnv,
  page: ReadPageFile,
  version: string,
  log: (line: string) => void,
): Promise<https.Server> {
  const { cert, key } = ensureServerCertificate(options);
  const facts = containerFacts(env);
  const service = new AiService(options.settingsFolder, providerSender(facts), facts);
  const ai = describeAi(service);
  const { settingsFolder, memoryFolder } = options;
  const tools = new ToolBox({ settingsFolder, memoryFolder, send: requestSender(facts), facts });
  const tokens = options.dataFolder ? prepareClients(options.dataFolder, cert) : null;
  const login = options.login && createLoginGate(loginService(options.login), log);
  const server = await startServer(
    { host: options.host, port: options.port, cert, key },
    { service, tools, version, tokens, login, page, log },
  );
  const { port } = server.address() as AddressInfo;
  log(
    `orgme-ai ${version} at https://${options.host}:${port}, settings in ${settingsFolder}, memory in ${memoryFolder ?? "no folder"}, ${ai}`,
  );
  return server;
}
