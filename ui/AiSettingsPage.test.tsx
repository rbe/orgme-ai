// id: ADR-2026-12-26-dst
import { AI_APPS } from "@rbe/orgme-contract";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudApps, SettingsView } from "../shared/settings.ts";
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

interface Call {
  route: string;
  body: unknown;
}

let calls: Call[];

/** Answers each route with its fixed body, or with [status, body]. */
function service(answers: Record<string, unknown>) {
  vi.stubGlobal("fetch", async (url: string, { method, body }: RequestInit) => {
    const route = `${method} ${url}`;
    calls.push({ route, body: body ? JSON.parse(String(body)) : undefined });
    if (!(route in answers)) throw new TypeError("no connection");
    const answer = answers[route];
    const [status, json] = Array.isArray(answer) ? answer : [200, answer];
    return new Response(JSON.stringify(json), { status });
  });
}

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

  it("sets a local AI: provider, model list, save", async () => {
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
    await user.selectOptions(local.getByLabelText("Choose a model"), "small");
    await user.click(local.getByRole("button", { name: "Save" }));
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
    await user.click(cloud.getByRole("button", { name: "Save" }));
    expect(calls.at(-1)?.body).toMatchObject({ cloud: { apiKey: "new-key" } });
  });

  it("removes a stored key when the owner ticks the box", async () => {
    service({ "GET /ai/settings": { ...EMPTY, cloud: CLOUD }, "PUT /ai/settings": EMPTY });
    const user = show();
    const cloud = await card("Cloud AI");
    await user.click(cloud.getByLabelText("Remove the stored key when you save"));
    await user.click(cloud.getByRole("button", { name: "Save" }));
    expect(calls.at(-1)?.body).toMatchObject({ cloud: { apiKey: null } });
  });

  it("wants a save before a test", async () => {
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL } });
    const user = show();
    const local = await card("Local AI");
    await user.type(local.getByLabelText("Model"), "er");
    expect(local.getByRole("button", { name: "Send a test question" })).toBeDisabled();
    expect(local.getByText("Save your changes before the test.")).toBeVisible();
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
    await user.click(cloud.getByRole("button", { name: "Save" }));
    expect(await cloud.findByText("Saved.")).toBeVisible();
    expect(cloud.queryByText("ai.example refused the key.")).toBeNull();
    expect(cloud.getByRole("button", { name: "Save" })).toHaveFocus();
  });

  it("shows the reason of a refused value", async () => {
    service({
      "GET /ai/settings": { ...EMPTY, local: LOCAL },
      "PUT /ai/settings": [400, { error: "x", code: "address-not-local" }],
    });
    const user = show();
    const local = await card("Local AI");
    await user.type(local.getByLabelText("Model"), "x");
    await user.click(local.getByRole("button", { name: "Save" }));
    expect(await local.findByText(/^localhost:11434 is not on this machine/)).toBeVisible();
    expect(local.getByLabelText("Model")).toHaveValue("smallx");
  });
});

describe("the switch of each app", () => {
  it("cannot be turned on without a cloud AI", async () => {
    service({ "GET /ai/settings": { ...EMPTY, local: LOCAL } });
    show();
    const switches = await screen.findAllByRole("switch");
    expect(switches).toHaveLength(AI_APPS.length);
    for (const one of switches) expect(one).toBeDisabled();
  });

  it("saves only its own app and names the host that the app then asks", async () => {
    const cloudApps = { ...OFF, ernaehrung: true };
    const settings = { ...EMPTY, local: LOCAL, cloud: CLOUD };
    service({ "GET /ai/settings": settings, "PUT /ai/settings": { ...settings, cloudApps } });
    const user = show();
    await user.click(await screen.findByLabelText("ernaehrung may use the cloud AI"));
    expect(await screen.findByText("asks ai.example")).toBeVisible();
    expect(calls.at(-1)?.body).toEqual({
      local: { provider: "ollama", baseUrl: "http://localhost:11434", model: "small" },
      cloud: { provider: "openai-compat", baseUrl: "https://ai.example", model: "big" },
      cloudApps,
    });
  });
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
