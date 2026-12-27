import {
  ANTHROPIC_ADDRESS,
  CLOUD_PROVIDERS,
  LOCAL_PROVIDERS,
  plainAddress,
  type Place,
  type ProviderDraft,
  type ProviderName,
  type ProviderView,
} from "../shared/settings.ts";

// The state of the form of one provider, apart from its look.

export interface FormState {
  provider: ProviderName | "none";
  baseUrl: string;
  model: string;
  /** What the owner typed. Empty: the stored key stays. */
  key: string;
}

export const PROVIDER_CHOICES: Record<Place, readonly ProviderName[]> = {
  local: LOCAL_PROVIDERS,
  cloud: CLOUD_PROVIDERS,
};

const FIRST_ADDRESS: Record<Place, Record<ProviderName, string>> = {
  local: {
    ollama: "http://localhost:11434",
    // The address of oMLX. LM Studio uses port 1234, and llama.cpp 8080.
    "openai-compat": "http://localhost:8000",
    anthropic: "",
  },
  cloud: {
    anthropic: ANTHROPIC_ADDRESS,
    "openai-compat": "https://api.openai.com",
    ollama: "",
  },
};

export function firstAddress(place: Place, provider: ProviderName): string {
  return FIRST_ADDRESS[place][provider];
}

export function formOf(view: ProviderView | null): FormState {
  if (!view) return { provider: "none", baseUrl: "", model: "", key: "" };
  const { provider, baseUrl, model } = view;
  return { provider, baseUrl, model, key: "" };
}

/** The form after the owner chose another provider. */
export function withProvider(place: Place, provider: FormState["provider"]): FormState {
  const baseUrl = provider === "none" ? "" : firstAddress(place, provider);
  return { provider, baseUrl, model: "", key: "" };
}

function keyOf(form: FormState): Pick<ProviderDraft, "apiKey"> {
  return form.key.trim() ? { apiKey: form.key.trim() } : {};
}

export function draftOfForm(form: FormState): ProviderDraft | null {
  if (form.provider === "none") return null;
  const { provider, baseUrl, model } = form;
  return { provider, baseUrl: baseUrl.trim(), model: model.trim(), ...keyOf(form) };
}

/** A stored provider as a draft. Without apiKey the service keeps the key. */
export function draftOfView(view: ProviderView | null): ProviderDraft | null {
  if (!view) return null;
  const { provider, baseUrl, model } = view;
  return { provider, baseUrl, model };
}

export function hasChanges(form: FormState, stored: ProviderView | null): boolean {
  const same = formOf(stored);
  return (Object.keys(same) as (keyof FormState)[]).some((name) => form[name] !== same[name]);
}

/** True while the stored key still belongs to the provider and the address of the form. */
export function keepsStoredKey(form: FormState, stored: ProviderView | null): boolean {
  return (
    stored?.apiKeySet === true &&
    stored.provider === form.provider &&
    stored.baseUrl === addressOf(form.baseUrl.trim())
  );
}

/** The fields that still need a value before the service can store the provider. */
export function missingFields(
  form: FormState,
  stored: ProviderView | null,
): ("address" | "key" | "model")[] {
  if (form.provider === "none") return [];
  const hasKey = form.key.trim() !== "" || keepsStoredKey(form, stored);
  const isEmpty = {
    address: form.baseUrl.trim() === "",
    key: form.provider === "anthropic" && !hasKey,
    model: form.model.trim() === "",
  };
  return (["address", "key", "model"] as const).filter((field) => isEmpty[field]);
}

export function isComplete(form: FormState, stored: ProviderView | null): boolean {
  return missingFields(form, stored).length === 0;
}

/**
 * True when a save would delete the stored key, because it belongs to another
 * provider or address. The key cannot be read again, so only a button does that.
 */
export function losesStoredKey(form: FormState, stored: ProviderView | null): boolean {
  return stored?.apiKeySet === true && form.key.trim() === "" && !keepsStoredKey(form, stored);
}

/** The address as the service stores it, or the text itself while it is no address. */
export function addressOf(text: string): string {
  return URL.canParse(text) ? plainAddress(new URL(text)) : text;
}

/** The host of an address, or the text itself while it is no address. */
export function hostOf(address: string): string {
  return URL.canParse(address) ? new URL(address).host : address;
}
