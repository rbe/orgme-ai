import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  AI_MEMORY_DIR_VARIABLE,
  AI_SERVICE,
  AI_SETTINGS_DIR_VARIABLE,
  LOGIN_CLIENT_DIR_VARIABLE,
  LOGIN_SERVICE,
  LOGIN_URL_VARIABLE,
  SUBSYSTEM_DIR_VARIABLE,
  TLS_CERT_FILE,
  TLS_KEY_FILE,
} from "@rbe/orgme-contract";
import type { LoginClient } from "./loginService.ts";

// How the service starts: alone, or in a pod for the apps
// (docs/adr/ADR-2026-12-26-dst.md).

export interface StartOptions {
  host: string;
  port: number;
  settingsFolder: string;
  /** The folder of the memory notes, or null without memory tools. */
  memoryFolder: string | null;
  /** The folder of the pod that holds the client folders, or null when the service runs alone. */
  dataFolder: string | null;
  /** The login service that signs the browser in, or null when nobody signs in. */
  login: LoginClient | null;
  certPath: string;
  keyPath: string;
  help: boolean;
}

export const HELP = `orgme-ai: the AI settings of the owner, and the way of each app to the AI

Usage:
  main.js [--host 127.0.0.1] [--port ${AI_SERVICE.port}]

Options:
  --host      Address to bind. Default: 127.0.0.1
  --port      Port to listen on. Default: ${AI_SERVICE.port}, or PORT
  -h, --help  Show this help

Environment:
  ${AI_SETTINGS_DIR_VARIABLE}
    The folder of settings.json. Default: orgme-ai in $XDG_CONFIG_HOME or in
    ~/.config. It holds the keys, so no other container mounts it.
  ${SUBSYSTEM_DIR_VARIABLE}
    Set in the pod of an app. The service then listens on 127.0.0.1:${AI_SERVICE.port},
    keeps its certificate in this folder, and writes a client folder with a
    token for each app. Every request then needs a token.
  ${AI_MEMORY_DIR_VARIABLE}
    The folder of the memory notes, one Markdown file for each note. Without
    it there are no memory tools.
  ${LOGIN_CLIENT_DIR_VARIABLE}
    The folder with the access to the login service (rbe/orgme-login), when
    this service runs alone. Without it, the settings page needs no sign-in.
  ${LOGIN_URL_VARIABLE}
    The address of the login service for this server.
    Default: ${LOGIN_SERVICE.serverAddress}.
  ORGME_PODMAN_MACHINE
    1 in a container on a Mac whose Podman is older than 5.6.`;

function settingsFolder(env: NodeJS.ProcessEnv): string {
  const configHome = env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.resolve(env[AI_SETTINGS_DIR_VARIABLE] || path.join(configHome, "orgme-ai"));
}

function readLogin(env: NodeJS.ProcessEnv): LoginClient | null {
  const folder = env[LOGIN_CLIENT_DIR_VARIABLE];
  if (!folder) return null;
  const address = env[LOGIN_URL_VARIABLE] || LOGIN_SERVICE.serverAddress;
  if (!URL.canParse(address) || new URL(address).protocol !== "https:")
    throw new Error(`${LOGIN_URL_VARIABLE} is not an https address`);
  return { folder: path.resolve(folder), address: address.replace(/\/+$/, "") };
}

function readPort(text: string): number {
  const port = Number(text);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Invalid port: ${text}`);
  return port;
}

export function startOptions(args: string[], env: NodeJS.ProcessEnv): StartOptions {
  const { values } = parseArgs({
    args,
    options: {
      host: { type: "string", default: "127.0.0.1" },
      port: { type: "string", default: env.PORT || String(AI_SERVICE.port) },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const settings = settingsFolder(env);
  const memory = env[AI_MEMORY_DIR_VARIABLE];
  const pod = env[SUBSYSTEM_DIR_VARIABLE];
  const dataFolder = pod ? path.resolve(pod) : null;
  return {
    host: dataFolder ? "127.0.0.1" : values.host,
    port: dataFolder ? AI_SERVICE.port : readPort(values.port),
    settingsFolder: settings,
    memoryFolder: memory ? path.resolve(memory) : null,
    dataFolder,
    login: dataFolder ? null : readLogin(env),
    certPath: path.join(dataFolder ?? settings, TLS_CERT_FILE),
    keyPath: path.join(dataFolder ?? settings, TLS_KEY_FILE),
    help: values.help,
  };
}
