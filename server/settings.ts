import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { AI_APPS, type AiApp } from "@rbe/orgme-contract";
import {
  ANTHROPIC_ADDRESS,
  CLOUD_PROVIDERS,
  LOCAL_PROVIDERS,
  type CloudApps,
  type Place,
  type ProviderName,
  type ProviderView,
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

function field(body: JsonObject, name: string, where: string): string {
  const value = body[name];
  if (typeof value !== "string" || !value.trim() || value.length > MAX_FIELD_LENGTH)
    throw new RequestError(400, `${where}.${name} is not a text of 1 to ${MAX_FIELD_LENGTH}.`);
  return value.trim();
}

function parseAddress(text: string): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new RequestError(400, "The address of the provider is not a web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new RequestError(400, "The address of the provider does not start with http or https.");
  if (url.username || url.password || url.search || url.hash)
    throw new RequestError(400, "The address of the provider holds more than a host and a path.");
  return url;
}

/** The address without a slash at the end, and without the /v1 that the service adds itself. */
function plainAddress(url: URL): string {
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "").replace(/\/v1$/, "");
}

function assertPlace(place: Place, url: URL, facts: ContainerFacts): void {
  const here = isOnThisMachine(url, facts);
  if (place === "local" && !here)
    throw new RequestError(400, `${url.host} is not on this machine. Set it as the cloud AI.`);
  if (place === "cloud" && here)
    throw new RequestError(400, `${url.host} is on this machine. Set it as the local AI.`);
}

function assertKeyIsSafe(place: Place, url: URL, apiKey: string | null): void {
  if (place === "cloud" && apiKey && url.protocol !== "https:")
    throw new RequestError(400, "A key goes to another machine only over https.");
}

function readKey(body: JsonObject, where: string): string | null | undefined {
  if (body.apiKey === undefined || body.apiKey === null) return body.apiKey;
  const key = field(body, "apiKey", where);
  // A key goes into an HTTP header, which takes no space and no control character.
  if (!/^[\x21-\x7e]+$/.test(key))
    throw new RequestError(400, `${where}.apiKey holds a character that no key has.`);
  return key;
}

function providerName(place: Place, body: JsonObject): ProviderName {
  const provider = PROVIDERS[place].find((name) => name === body.provider);
  if (!provider)
    throw new RequestError(400, `${place}.provider is not one of ${PROVIDERS[place].join(", ")}.`);
  return provider;
}

/** A stored key belongs to one provider at one address. It never goes to another one. */
function keyToUse(
  given: string | null | undefined,
  provider: ProviderName,
  baseUrl: string,
  stored: ProviderSettings | null,
): string | null {
  if (given !== undefined) return given;
  return stored?.provider === provider && stored.baseUrl === baseUrl ? stored.apiKey : null;
}

/** Reads a provider without its model, as POST /settings/models sends it. */
export function parseConnection(
  place: Place,
  body: unknown,
  stored: ProviderSettings | null,
  facts: ContainerFacts,
): Omit<ProviderSettings, "model"> {
  if (!isObject(body)) throw new RequestError(400, `${place} is not an object.`);
  const provider = providerName(place, body);
  const url = parseAddress(
    provider === "anthropic" ? ANTHROPIC_ADDRESS : field(body, "baseUrl", place),
  );
  assertPlace(place, url, facts);
  const baseUrl = plainAddress(url);
  const apiKey = keyToUse(readKey(body, place), provider, baseUrl, stored);
  assertKeyIsSafe(place, url, apiKey);
  if (provider === "anthropic" && !apiKey) throw new RequestError(400, "Anthropic needs a key.");
  return { provider, baseUrl, apiKey };
}

function parseProvider(
  place: Place,
  body: unknown,
  stored: ProviderSettings | null,
  facts: ContainerFacts,
): ProviderSettings | null {
  if (body === null) return null;
  const connection = parseConnection(place, body, stored, facts);
  return { ...connection, model: field(objectOf(body), "model", place) };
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

function storedProvider(value: unknown): ProviderSettings | null {
  return isObject(value) ? (value as unknown as ProviderSettings) : null;
}

function storedCloudApps(value: unknown): CloudApps {
  const stored = objectOf(value);
  const isOn = (app: AiApp) => stored[app] === true;
  return Object.fromEntries(AI_APPS.map((app) => [app, isOn(app)])) as CloudApps;
}

export function readSettings(folder: string): Settings {
  let text: string;
  try {
    text = fs.readFileSync(path.join(folder, SETTINGS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptySettings();
    throw error;
  }
  const stored = objectOf(JSON.parse(text));
  return {
    local: storedProvider(stored.local),
    cloud: storedProvider(stored.cloud),
    cloudApps: storedCloudApps(stored.cloudApps),
  };
}

export function writeSettings(folder: string, settings: Settings): void {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const draft = path.join(folder, `.${SETTINGS_FILE}.${randomUUID()}`);
  try {
    fs.writeFileSync(draft, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    fs.renameSync(draft, path.join(folder, SETTINGS_FILE));
  } finally {
    fs.rmSync(draft, { force: true });
  }
}
