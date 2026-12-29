// The bodies of the settings routes, for the server and for the settings page.
// shared/openapi.json describes the same shapes.
import type { AiApp } from "@rbe/orgme-contract";

export const LOCAL_PROVIDERS = ["ollama", "openai-compat"] as const;
export const CLOUD_PROVIDERS = ["anthropic", "openai-compat"] as const;

export type LocalProvider = (typeof LOCAL_PROVIDERS)[number];
export type CloudProvider = (typeof CLOUD_PROVIDERS)[number];
export type ProviderName = LocalProvider | CloudProvider;
export type Place = "local" | "cloud";

/** The address of the API of Anthropic. The owner cannot change it. */
export const ANTHROPIC_ADDRESS = "https://api.anthropic.com";

/**
 * The address without a slash at the end, and without the /v1 that the service adds itself.
 * A second pass changes nothing, because a stored key belongs to exactly this address.
 */
export function plainAddress(url: URL): string {
  return `${url.origin}${url.pathname}`.replace(/(\/v1|\/)+$/, "");
}

/** Why the service refuses a value of the settings. The page has a text for each code. */
export const SETTINGS_ERROR_CODES = [
  "address-wrong",
  "address-not-local",
  "address-not-cloud",
  "key-wrong",
  "key-missing",
  "key-needs-https",
  "model-missing",
  "model-not-local",
  "settings-file",
] as const;

export type SettingsErrorCode = (typeof SETTINGS_ERROR_CODES)[number];

/** One provider as the page reads it. A stored key never leaves the service. */
export interface ProviderView {
  provider: ProviderName;
  baseUrl: string;
  model: string;
  apiKeySet: boolean;
}

/** One provider as the page saves it. */
export interface ProviderDraft {
  provider: ProviderName;
  baseUrl: string;
  model: string;
  /** Left out: the stored key stays for the same provider and address. null: no key. */
  apiKey?: string | null;
}

export type CloudApps = Record<AiApp, boolean>;

export interface SettingsView {
  local: ProviderView | null;
  cloud: ProviderView | null;
  cloudApps: CloudApps;
}

export interface SettingsDraft {
  local: ProviderDraft | null;
  cloud: ProviderDraft | null;
  cloudApps: CloudApps;
}

/** The body of POST /settings/models. */
export interface ModelsQuestion {
  place: Place;
  provider: ProviderName;
  baseUrl: string;
  apiKey?: string | null;
}

/** The body of POST /settings/test: the stored provider that gets the test question. */
export interface TestQuestion {
  place: Place;
}

export interface TestAnswer {
  answer: string;
  model: string;
  host: string;
}
