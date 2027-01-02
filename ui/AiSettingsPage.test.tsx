// id: ADR-2026-12-26-dst
import { AI_APPS } from "@rbe/orgme-contract";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CloudApps,
  ProviderDraft,
  ProviderView,
  SettingsDraft,
  SettingsView,
} from "../shared/settings.ts";
import type { ToolsView } from "../shared/tools.ts";
import { AiSettingsPage, navGroup, routes } from "./index.ts";
import { SETTINGS_ERROR_CODES } from "../shared/settings.ts";
import { isTextKey, missingKeys } from "./language.ts";

const OFF = Object.fromEntries(AI_APPS.map((app) => [app, false])) as CloudApps;
const EMPTY: SettingsView = { local: null, cloud: null, cloudApps: OFF };
const LOCAL = {
  provider: "ollama",
  baseUrl: "http://localhost:11434",
  model: "small",
  apiKeySet: false,
} as const;
const CLOUD = {
  provider: "openai-compat",
  baseUrl: "https://ai.example",
  model: "big",
  apiKeySet: true,
} as const;

/** ToolsCard.test.tsx tests the card of the tools. */
const NO_TOOLS: ToolsView = {
  webFetch: { apps: [] },
  braveSearch: { keySet: false, apps: [] },
  memory: { available: true, apps: [] },
  servers: [],
};

interface Call {
  route: string;
  body: unknown;
}

let calls: Call[];

/** Answers each route with its fixed body, or with [status, body]. */
function service(answers: Record<string, unknown>) {
  vi.stubGlobal("fetch", async (url: string, { method, body }: RequestInit) => {
    const route = `${method} ${url}`;
    if (url.startsWith("/ai/settings/tools")) return Response.json(NO_TOOLS);
    calls.push({ route, body: body ? JSON.parse(String(body)) : undefined });
    if (!(route in answers)) throw new TypeError("no connection");
    const answer = answers[route];
    const [status, json] = Array.isArray(answer) ? answer : [200, answer];
    return new Response(JSON.stringify(json), { status });
  });
}

const CLOUD_DRAFT = { provider: "openai-compat", baseUrl: "https://ai.example", model: "big" };

/** The body of each save. */
const saves = () =>
  calls.filter(({ route }) => route === "PUT /ai/settings").map(({ body }) => body);

const routesAsked = () => calls.map(({ route }) => route);

async function card(name: string) {
  const heading = await screen.findByRole("heading", { name });
  return within(heading.closest("section") ?? heading.parentElement!.parentElement!);
}

function show() {
  render(<AiSettingsPage apiBase="/ai" />);
  return userEvent.setup();
}

beforeEach(() => {
  calls = [];
  window.localStorage.setItem("orgme-ai.language", "en");
});

describe("the page of the AI settings", () => {
  it("asks no provider when it opens", async () => {
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL, cloud: CLOUD } });
    show();
    expect(await screen.findByText("small at localhost:11434")).toBeVisible();
    expect(routesAsked()).toEqual(["GET /ai/settings"]);
  });

  it("sets a local AI: provider, model list, and a choice that saves itself", async () => {
    service({
      "GET /ai/settings": EMPTY,
      "POST /ai/settings/models": { models: ["big", "small"] },
      "PUT /ai/settings": { ...EMPTY, local: LOCAL },
    });
    const user = show();
    const local = await card("Local AI");
    await user.selectOptions(local.getByLabelText("Provider"), "ollama");
    expect(local.getByLabelText("Address")).toHaveValue("http://localhost:11434");
    await user.click(local.getByRole("button", { name: "Load models" }));
    expect(await local.findByText("2 models found.")).toBeVisible();
    expect(local.getByText("Not saved yet. Still missing: Model.")).toBeVisible();
    expect(routesAsked()).not.toContain("PUT /ai/settings");
    await user.selectOptions(local.getByLabelText("Choose a model"), "small");
    expect(await local.findByText("Saved.")).toBeVisible();
    expect(calls.at(-1)).toEqual({
      route: "PUT /ai/settings",
      body: {
        local: { provider: "ollama", baseUrl: "http://localhost:11434", model: "small" },
        cloud: null,
        cloudApps: OFF,
      },
    });
    expect(local.getByRole("button", { name: "Send a test question" })).toBeEnabled();
  });

  it("names the host on each button that asks a cloud provider", async () => {
    service({
      "GET /ai/settings": { ...EMPTY, cloud: CLOUD },
      "POST /ai/settings/test": { answer: "OK", model: "big", host: "ai.example" },
    });
    const user = show();
    const cloud = await card("Cloud AI");
    expect(cloud.getByRole("button", { name: "Load models from ai.example" })).toBeVisible();
    await user.click(cloud.getByRole("button", { name: "Send a test question to ai.example" }));
    expect(await cloud.findByText("It works. big answered: OK")).toBeVisible();
    expect(calls.at(-1)?.body).toEqual({ place: "cloud" });
  });

  it("says that a key is stored, and sends it again only when the owner types one", async () => {
    service({ "GET /ai/settings": { ...EMPTY, cloud: CLOUD }, "PUT /ai/settings": EMPTY });
    const user = show();
    const cloud = await card("Cloud AI");
    expect(cloud.getByText(/A key is stored/)).toBeVisible();
    const key = cloud.getByLabelText(/^Key/);
    expect(key).toHaveAttribute("type", "password");
    expect(key).toHaveValue("");
    await user.type(key, "new-key");
    expect(saves()).toEqual([]);
    await user.tab();
    expect(await cloud.findByText("Saved.")).toBeVisible();
    expect(saves()).toEqual([
      expect.objectContaining({ cloud: { ...CLOUD_DRAFT, apiKey: "new-key" } }),
    ]);
  });

  it("removes a stored key when the owner presses the button", async () => {
    service({ "GET /ai/settings": { ...EMPTY, cloud: CLOUD }, "PUT /ai/settings": EMPTY });
    const user = show();
    const cloud = await card("Cloud AI");
    await user.click(cloud.getByRole("button", { name: "Remove the stored key" }));
    expect(await cloud.findByText("Saved.")).toBeVisible();
    expect(saves()).toEqual([expect.objectContaining({ cloud: { ...CLOUD_DRAFT, apiKey: null } })]);
  });

  it("keeps the stored key until the owner gives up on it", async () => {
    service({ "GET /ai/settings": { ...EMPTY, cloud: CLOUD }, "PUT /ai/settings": EMPTY });
    const user = show();
    const cloud = await card("Cloud AI");
    await user.type(cloud.getByLabelText("Address"), "x");
    await user.tab();
    expect(cloud.getByText(/^The stored key belongs to ai\.example\./)).toBeVisible();
    await user.selectOptions(cloud.getByLabelText("Provider"), "none");
    expect(saves()).toEqual([]);

    await user.click(cloud.getByRole("button", { name: "Remove the provider and its key" }));

    expect(await cloud.findByText("Saved.")).toBeVisible();
    expect(saves()).toEqual([expect.objectContaining({ cloud: null })]);
    expect(cloud.getByLabelText("Provider")).toHaveFocus();
  });

  it("removes a provider without a key at once", async () => {
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL }, "PUT /ai/settings": EMPTY });
    const user = show();
    const local = await card("Local AI");
    await user.selectOptions(local.getByLabelText("Provider"), "none");
    expect(await local.findByText("Saved.")).toBeVisible();
    expect(saves()).toEqual([expect.objectContaining({ local: null })]);
  });

  it("saves a text once, on Enter or when the owner leaves the field", async () => {
    const saved = { ...EMPTY, local: { ...LOCAL, model: "smaller" } };
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL }, "PUT /ai/settings": saved });
    const user = show();
    const local = await card("Local AI");
    await user.type(local.getByLabelText("Model"), "er{Enter}");
    expect(await local.findByText("Saved.")).toBeVisible();
    await user.tab();
    expect(saves()).toHaveLength(1);
    expect(local.getByRole("button", { name: "Send a test question" })).toBeEnabled();
  });

  it("tests only what is saved", async () => {
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL } });
    const user = show();
    const local = await card("Local AI");
    await user.type(local.getByLabelText("Model"), "er");
    expect(local.getByRole("button", { name: "Send a test question" })).toBeDisabled();
    expect(local.getByText("The test is possible when your changes are saved.")).toBeVisible();
  });

  it("explains a failure of the provider with its host", async () => {
    service({
      "GET /ai/settings": { ...EMPTY, local: LOCAL },
      "POST /ai/settings/test": [502, { error: "x", code: "unreachable" }],
    });
    const user = show();
    await user.click(await screen.findByRole("button", { name: "Send a test question" }));
    expect(await screen.findByText(/localhost:11434 does not answer/)).toBeVisible();
  });

  it("drops the result of a test when the owner saves a new key", async () => {
    const settings = { ...EMPTY, cloud: CLOUD };
    service({
      "GET /ai/settings": settings,
      "PUT /ai/settings": settings,
      "POST /ai/settings/test": [502, { error: "x", code: "rejected-key" }],
    });
    const user = show();
    const cloud = await card("Cloud AI");
    await user.click(cloud.getByRole("button", { name: /^Send a test question/ }));
    expect(await cloud.findByText("ai.example refused the key.")).toBeVisible();
    await user.type(cloud.getByLabelText(/^Key/), "new-key");
    await user.tab();
    expect(await cloud.findByText("Saved.")).toBeVisible();
    expect(cloud.queryByText("ai.example refused the key.")).toBeNull();
  });

  it("shows the reason of a refused value", async () => {
    service({
      "GET /ai/settings": { ...EMPTY, local: LOCAL },
      "PUT /ai/settings": [400, { error: "x", code: "address-not-local" }],
    });
    const user = show();
    const local = await card("Local AI");
    await user.type(local.getByLabelText("Model"), "x");
    await user.tab();
    expect(await local.findByText(/^localhost:11434 is not on this machine/)).toBeVisible();
    expect(local.getByLabelText("Model")).toHaveValue("smallx");
  });
});

describe("the switch of each app", () => {
  it("cannot be turned on without a cloud AI", async () => {
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL } });
    show();
    const switches = await screen.findAllByLabelText(/may use the cloud AI/);
    expect(switches).toHaveLength(AI_APPS.length);
    for (const one of switches) expect(one).toBeDisabled();
  });

  it("saves only its own app and names the host that the app then asks", async () => {
    const cloudApps = { ...OFF, foodie: true };
    const settings = { ...EMPTY, local: LOCAL, cloud: CLOUD };
    service({ "GET /ai/settings": settings, "PUT /ai/settings": { ...settings, cloudApps } });
    const user = show();
    await user.click(await screen.findByLabelText("foodie may use the cloud AI"));
    expect(await screen.findByText("asks ai.example")).toBeVisible();
    expect(calls.at(-1)?.body).toEqual({
      local: { provider: "ollama", baseUrl: "http://localhost:11434", model: "small" },
      cloud: { provider: "openai-compat", baseUrl: "https://ai.example", model: "big" },
      cloudApps,
    });
  });
});

/** A service that stores what it gets, and that needs a moment for each answer. */
function slowService(first: SettingsView) {
  const service = { stored: first, isDown: false };
  const view = (draft: ProviderDraft | null, now: ProviderView | null): ProviderView | null => {
    if (!draft) return null;
    const { apiKey, ...rest } = draft;
    const isSame = now?.provider === draft.provider && now.baseUrl === draft.baseUrl;
    return { ...rest, apiKeySet: apiKey === undefined ? isSame && now.apiKeySet : apiKey !== null };
  };
  vi.stubGlobal("fetch", async (url: string, { method, body }: RequestInit) => {
    if (url.startsWith("/ai/settings/tools")) return Response.json(NO_TOOLS);
    await new Promise((done) => setTimeout(done, 20));
    if (service.isDown) throw new TypeError("no connection");
    if (method === "PUT") {
      const { local, cloud, cloudApps } = JSON.parse(String(body)) as SettingsDraft;
      const { stored } = service;
      service.stored = {
        local: view(local, stored.local),
        cloud: view(cloud, stored.cloud),
        cloudApps,
      };
    }
    return Response.json(service.stored);
  });
  return service;
}

describe("a change during a save", () => {
  it("is saved too when it is another switch, or the same switch back", async () => {
    const service = slowService({ ...EMPTY, cloud: CLOUD });
    const user = show();
    const orgme = await screen.findByLabelText("OrgMe may use the cloud AI");
    await user.click(orgme);
    await user.click(screen.getByLabelText("reelbox may use the cloud AI"));
    expect(orgme).toBeChecked();
    await user.click(orgme);
    expect(await screen.findByText("Saved.")).toBeVisible();
    expect(service.stored.cloudApps).toEqual({ ...OFF, reelbox: true });
  });

  it("is saved too when it is the old value", async () => {
    const service = slowService({ ...EMPTY, local: LOCAL });
    const user = show();
    const local = await card("Local AI");
    const model = local.getByLabelText("Model");
    await user.type(model, "er{Enter}");
    await user.type(model, "{Backspace}{Backspace}{Enter}");
    expect(await local.findByText("Saved.")).toBeVisible();
    expect(model).toHaveValue("small");
    expect(service.stored.local?.model).toBe("small");
  });

  it("does not delete the key that the save stores", async () => {
    const service = slowService({ ...EMPTY, cloud: { ...CLOUD, apiKeySet: false } });
    const user = show();
    const cloud = await card("Cloud AI");
    await user.type(cloud.getByLabelText(/^Key/), "new-key{Enter}");
    await user.selectOptions(cloud.getByLabelText("Provider"), "none");
    expect(
      await cloud.findByRole("button", { name: "Remove the provider and its key" }),
    ).toBeVisible();
    expect(service.stored.cloud).toEqual(CLOUD);
  });
});

it("saves again after a failure", async () => {
  const service = slowService({ ...EMPTY, local: LOCAL });
  const user = show();
  const local = await card("Local AI");
  service.isDown = true;
  await user.selectOptions(local.getByLabelText("Provider"), "none");
  const again = await local.findByRole("button", { name: "Save again" });
  service.isDown = false;
  await user.click(again);
  expect(await local.findByText("Saved.")).toBeVisible();
  expect(service.stored.local).toBeNull();
});

it("keeps a switch that another page changed in the meantime", async () => {
  const settings = { ...EMPTY, cloud: CLOUD, cloudApps: { ...OFF, reelbox: true } };
  service({ "GET /ai/settings": settings });
  const user = show();
  const one = await screen.findByLabelText("OrgMe may use the cloud AI");
  const off = { ...settings, cloudApps: OFF };
  service({ "GET /ai/settings": off, "PUT /ai/settings": off });
  await user.click(one);
  expect(calls.at(-1)?.body).toMatchObject({ cloudApps: { ...OFF, orgme: true } });
});

describe("the page around the settings", () => {
  it("says when the service does not answer, and loads again", async () => {
    service({});
    const user = show();
    expect(await screen.findByText(/The AI service does not answer/)).toBeVisible();
    service({ "GET /ai/settings": EMPTY });
    await user.click(screen.getByRole("button", { name: "Load again" }));
    expect(await screen.findByRole("heading", { name: "Local AI" })).toBeVisible();
  });

  it("follows the language of a shell at once and shows no switch of its own", async () => {
    service({ "GET /ai/settings": EMPTY });
    const { rerender } = render(<AiSettingsPage apiBase="/ai" language="de" />);
    const local = await card("Lokale KI");
    await userEvent.selectOptions(local.getByLabelText("Anbieter"), "ollama");
    expect(screen.queryByRole("button", { name: "English" })).toBeNull();
    rerender(<AiSettingsPage apiBase="/ai" language="en" />);
    // What the owner typed stays.
    expect((await card("Local AI")).getByLabelText("Provider")).toHaveValue("ollama");
    expect(window.localStorage.getItem("orgme-ai.language")).toBe("en");
  });

  it("has every text in both languages and keeps the choice", async () => {
    expect(missingKeys()).toEqual([]);
    for (const code of SETTINGS_ERROR_CODES) expect(isTextKey(`code_${code}`)).toBe(true);
    service({ "GET /ai/settings": EMPTY });
    const user = show();
    await user.click(screen.getByRole("button", { name: "Deutsch" }));
    expect(await screen.findByRole("heading", { name: "Lokale KI" })).toBeVisible();
    expect(window.localStorage.getItem("orgme-ai.language")).toBe("de");
  });

  it("gives OrgMe one page and one entry for the sidebar", () => {
    expect(routes).toEqual([{ path: "", Page: AiSettingsPage }]);
    expect(navGroup.items).toHaveLength(1);
  });
});

// id: ADR-2026-12-26-dst
describe("alone with a login service", () => {
  it("offers the sign-out, and a new sign-in when the old one ended", async () => {
    document.head.innerHTML = '<meta name="login-service" content="https://localhost:8453">';
    service({ "GET /ai/settings": [401, { error: "You are not signed in.", code: "signed-out" }] });
    window.localStorage.setItem("orgme-ai.language", "en");
    render(<AiSettingsPage apiBase="/ai" />);
    const link = await screen.findByRole("link", { name: "Sign in in a new tab" });
    expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual(["/login", "_blank"]);
    const signOut = screen.getByRole("link", { name: "Sign out" });
    expect(signOut.getAttribute("href")).toBe("https://localhost:8453");
    expect(screen.getByText("You are not signed in.")).toBeTruthy();
    document.head.innerHTML = "";
  });

  it("keeps the input and saves it after a new sign-in", async () => {
    document.head.innerHTML = '<meta name="login-service" content="https://localhost:8453">';
    window.localStorage.setItem("orgme-ai.language", "en");
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL } });
    render(<AiSettingsPage apiBase="/ai" />);
    const local = await card("Local AI");
    const model = local.getByLabelText<HTMLInputElement>("Model");
    service({ "GET /ai/settings": [401, { error: "", code: "signed-out" }] });
    await userEvent.clear(model);
    await userEvent.type(model, "large{Enter}");
    await screen.findByRole("link", { name: "Sign in in a new tab" });
    expect(model.value).toBe("large");

    const stored = { ...EMPTY, local: { ...LOCAL, model: "large" } };
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL }, "PUT /ai/settings": stored });
    await userEvent.click(local.getByRole("button", { name: "Save again" }));
    await vi.waitFor(() => expect(saves()).toMatchObject([{ local: { model: "large" } }]));
    await vi.waitFor(() =>
      expect(screen.queryByRole("link", { name: "Sign in in a new tab" })).toBeNull(),
    );
    document.head.innerHTML = "";
  });

  it("shows neither of them inside OrgMe", async () => {
    document.head.innerHTML = '<meta name="login-service" content="https://localhost:8453">';
    service({ "GET /ai/settings": EMPTY });
    render(<AiSettingsPage apiBase="/ai" language="en" />);
    await screen.findByRole("heading", { name: "Local AI" });
    expect(screen.queryByRole("link", { name: "Sign out" })).toBeNull();
    document.head.innerHTML = "";
  });
});
