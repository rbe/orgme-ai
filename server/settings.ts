import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AI_APPS, type AiApp } from "@rbe/orgme-contract";
import {
  ANTHROPIC_ADDRESS,
  CLOUD_PROVIDERS,
  LOCAL_PROVIDERS,
  plainAddress,
  type CloudApps,
  type Place,
  type ProviderName,
  type ProviderView,
  type SettingsErrorCode,
  type SettingsView,
} from "../shared/settings.ts";
import { isObject, objectOf, type JsonObject } from "./jsonValue.ts";
import { RequestError } from "./requestError.ts";
import { isOnThisMachine, type ContainerFacts } from "./thisMachine.ts";

// The AI settings of the owner (docs/adr/ADR-2026-12-26-dst.md): one JSON file with mode
// 0600. Two copies of the service can share it, so each request reads it again
// and each write replaces it in one step.

const SETTINGS_FILE = "settings.json";
const MAX_FIELD_LENGTH = 2000;

/** One provider that the owner set. */
export interface ProviderSettings {
  provider: ProviderName;
  baseUrl: string;
  model: string;
  apiKey: string | null;
}

export interface Settings {
  local: ProviderSettings | null;
  cloud: ProviderSettings | null;
  cloudApps: CloudApps;
}

const PROVIDERS: Record<Place, readonly ProviderName[]> = {
  local: LOCAL_PROVIDERS,
  cloud: CLOUD_PROVIDERS,
};

function noCloudApps(): CloudApps {
  return Object.fromEntries(AI_APPS.map((app) => [app, false])) as CloudApps;
}

export function emptySettings(): Settings {
  return { local: null, cloud: null, cloudApps: noCloudApps() };
}

function field(body: JsonObject, name: string, where: string, code: SettingsErrorCode): string {
  const value = body[name];
  if (typeof value !== "string" || !value.trim() || value.length > MAX_FIELD_LENGTH)
    throw new RequestError(
      400,
      `${where}.${name} is not a text of 1 to ${MAX_FIELD_LENGTH}.`,
      code,
    );
  return value.trim();
}

function parseAddress(text: string): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new RequestError(
      400,
      "The address of the provider is not a web address.",
      "address-wrong",
    );
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new RequestError(
      400,
      "The address of the provider does not start with http or https.",
      "address-wrong",
    );
  if (url.username || url.password || url.search || url.hash)
    throw new RequestError(
      400,
      "The address of the provider holds more than a host and a path.",
      "address-wrong",
    );
  return url;
}

function assertPlace(place: Place, url: URL, facts: ContainerFacts): void {
  const here = isOnThisMachine(url, facts);
  if (place === "local" && !here)
    throw new RequestError(
      400,
      `${url.host} is not on this machine. Set it as the cloud AI.`,
      "address-not-local",
    );
  if (place === "cloud" && here)
    throw new RequestError(
      400,
      `${url.host} is on this machine. Set it as the local AI.`,
      "address-not-cloud",
    );
}

function assertKeyIsSafe(place: Place, url: URL, apiKey: string | null): void {
  if (place === "cloud" && apiKey && url.protocol !== "https:")
    throw new RequestError(
      400,
      "A key goes to another machine only over https.",
      "key-needs-https",
    );
}

function readKey(body: JsonObject, where: string): string | null | undefined {
  if (body.apiKey === undefined || body.apiKey === null) return body.apiKey;
  const key = field(body, "apiKey", where, "key-wrong");
  // A key goes into an HTTP header, which takes no space and no control character.
  if (!/^[\x21-\x7e]+$/.test(key))
    throw new RequestError(400, `${where}.apiKey holds a character that no key has.`, "key-wrong");
  return key;
}

function providerName(place: Place, body: JsonObject): ProviderName {
  const provider = PROVIDERS[place].find((name) => name === body.provider);
  if (!provider)
    throw new RequestError(400, `${place}.provider is not one of ${PROVIDERS[place].join(", ")}.`);
  return provider;
}

function isSameConnection(
  stored: ProviderSettings | null,
  provider: ProviderName,
  baseUrl: string,
): boolean {
  return stored?.provider === provider && stored.baseUrl === baseUrl;
}

/** A stored key belongs to one provider at one address. It never goes to another one. */
function keyToUse(
  given: string | null | undefined,
  provider: ProviderName,
  baseUrl: string,
  stored: ProviderSettings | null,
): string | null {
  if (given !== undefined) return given;
  return isSameConnection(stored, provider, baseUrl) ? (stored?.apiKey ?? null) : null;
}

/** Reads a provider without its model, as POST /settings/models sends it. */
export function parseConnection(
  place: Place,
  body: unknown,
  stored: ProviderSettings | null,
  facts: ContainerFacts,
  keepsStoredPlace = false,
): Omit<ProviderSettings, "model"> {
  if (!isObject(body)) throw new RequestError(400, `${place} is not an object.`);
  const provider = providerName(place, body);
  const url = parseAddress(
    provider === "anthropic" ? ANTHROPIC_ADDRESS : field(body, "baseUrl", place, "address-wrong"),
  );
  const baseUrl = plainAddress(url);
  const unchanged = isSameConnection(stored, provider, baseUrl) && !body.apiKey;
  if (!(keepsStoredPlace && unchanged)) assertPlace(place, url, facts);
  const apiKey = keyToUse(readKey(body, place), provider, baseUrl, stored);
  assertKeyIsSafe(place, url, apiKey);
  if (provider === "anthropic" && !apiKey)
    throw new RequestError(400, "Anthropic needs a key.", "key-missing");
  return { provider, baseUrl, apiKey };
}

/**
 * Whether the Ollama of this machine hands the model to the cloud of Ollama. Ollama marks such
 * a model in its tag, as in gpt-oss:120b-cloud and qwen3.5:cloud.
 */
export function runsInTheCloudOfOllama(provider: ProviderName, model: string): boolean {
  return provider === "ollama" && /:(.*-)?cloud$/i.test(model.trim());
}

/** The local AI is on this machine, and so is its model. */
export function assertModelIsLocal(provider: ProviderName, model: string): void {
  if (runsInTheCloudOfOllama(provider, model))
    throw new RequestError(
      400,
      `${model} runs in the cloud of Ollama. The local AI needs a model of this machine.`,
      "model-not-local",
    );
}

function parseProvider(
  place: Place,
  body: unknown,
  stored: ProviderSettings | null,
  facts: ContainerFacts,
): ProviderSettings | null {
  if (body === null) return null;
  // Another copy of the service can have stored an address that this copy
  // refuses. It must not block a save, and each request checks it again.
  const connection = parseConnection(place, body, stored, facts, true);
  const model = field(objectOf(body), "model", place, "model-missing");
  if (place === "local") assertModelIsLocal(connection.provider, model);
  return { ...connection, model };
}

function parseCloudApps(body: unknown): CloudApps {
  const given = objectOf(body);
  for (const app of AI_APPS)
    if (typeof given[app] !== "boolean")
      throw new RequestError(400, `cloudApps.${app} is not true or false.`);
  return Object.fromEntries(AI_APPS.map((app) => [app, given[app]])) as CloudApps;
}

/** Reads the body of PUT /settings. */
export function parseSettings(body: unknown, stored: Settings, facts: ContainerFacts): Settings {
  if (!isObject(body)) throw new RequestError(400, "The body is not an object.");
  return {
    local: parseProvider("local", body.local, stored.local, facts),
    cloud: parseProvider("cloud", body.cloud, stored.cloud, facts),
    cloudApps: parseCloudApps(body.cloudApps),
  };
}

function viewOf(settings: ProviderSettings | null): ProviderView | null {
  if (!settings) return null;
  const { provider, baseUrl, model, apiKey } = settings;
  return { provider, baseUrl, model, apiKeySet: apiKey !== null };
}

/** The settings without their keys. */
export function settingsView(settings: Settings): SettingsView {
  return {
    local: viewOf(settings.local),
    cloud: viewOf(settings.cloud),
    cloudApps: settings.cloudApps,
  };
}

function isStoredAddress(value: unknown): value is string {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  return ["http:", "https:"].includes(new URL(value).protocol);
}

function isStoredProvider(place: Place, value: unknown): value is ProviderSettings {
  const { provider, baseUrl, model, apiKey } = objectOf(value);
  if (!PROVIDERS[place].some((name) => name === provider)) return false;
  if (!isStoredAddress(baseUrl) || typeof model !== "string") return false;
  if (apiKey !== null && typeof apiKey !== "string") return false;
  return !(place === "cloud" && apiKey && new URL(baseUrl).protocol === "http:");
}

// A wrong entry is not dropped, because the next save would lose its key.
function storedProvider(place: Place, value: unknown): ProviderSettings | null {
  if (value === undefined || value === null) return null;
  if (isStoredProvider(place, value)) return value;
  const problem = `${SETTINGS_FILE} holds a wrong ${place} AI. Correct the file or delete it.`;
  throw new RequestError(500, problem, "settings-file");
}

function storedCloudApps(value: unknown): CloudApps {
  const stored = objectOf(value);
  const isOn = (app: AiApp) => stored[app] === true;
  return Object.fromEntries(AI_APPS.map((app) => [app, isOn(app)])) as CloudApps;
}

function fileError(action: string, error: unknown): RequestError {
  const { code } = error as NodeJS.ErrnoException;
  const text = `The service cannot ${action} ${SETTINGS_FILE} in its settings folder.`;
  return new RequestError(500, text, "settings-file", code);
}

function parseFile(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // The message of the parser quotes the file, which holds the keys.
    const problem = `${SETTINGS_FILE} is not valid JSON. Correct the file or delete it.`;
    throw new RequestError(500, problem, "settings-file");
  }
}

export function readSettings(folder: string): Settings {
  let text: string;
  try {
    text = fs.readFileSync(path.join(folder, SETTINGS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptySettings();
    throw fileError("read", error);
  }
  const stored = objectOf(parseFile(text));
  return {
    local: storedProvider("local", stored.local),
    cloud: storedProvider("cloud", stored.cloud),
    cloudApps: storedCloudApps(stored.cloudApps),
  };
}

function replaceFile(folder: string, text: string): void {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const draft = path.join(folder, `.${SETTINGS_FILE}.${randomUUID()}`);
  try {
    fs.writeFileSync(draft, text, { mode: 0o600, flag: "wx" });
    fs.renameSync(draft, path.join(folder, SETTINGS_FILE));
  } finally {
    fs.rmSync(draft, { force: true });
  }
}

export function writeSettings(folder: string, settings: Settings): void {
  try {
    replaceFile(folder, `${JSON.stringify(settings, null, 2)}\n`);
  } catch (error) {
    throw fileError("write", error);
  }
}
