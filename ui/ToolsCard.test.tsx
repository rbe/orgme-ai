// id: ADR-2027-01-01-enk
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SETTINGS_ERROR_CODES } from "../shared/settings.ts";
import {
  TOOLS_ERROR_CODES,
  type McpServerView,
  type ToolsDraft,
  type ToolsView,
} from "../shared/tools.ts";
import { isTextKey, translator } from "./language.ts";
import { ToolsCard } from "./ToolsCard.tsx";

const EMPTY: ToolsView = {
  webFetch: { apps: [] },
  braveSearch: { keySet: false, apps: [] },
  memory: { available: true, apps: [] },
  servers: [],
};
const NOTES: McpServerView = {
  id: "1",
  name: "notes",
  url: "https://mcp.example/mcp",
  keySet: false,
  apps: [],
  tools: null,
};
const TOOLS: McpServerView["tools"] = [
  { name: "notes_find", description: "Finds <b>a</b> note.", kind: "read" },
  { name: "notes_drop", description: "", kind: "delete" },
];

/** A service that stores what the card saves. */
function service(stored: ToolsView) {
  const fake = { stored, asked: [] as string[], saved: [] as ToolsDraft[], refuses: "" };
  const save = (draft: ToolsDraft): void => {
    fake.saved.push(draft);
    const keySet = (key: string | null | undefined, now = false) =>
      key === undefined ? now : key !== null;
    fake.stored = {
      webFetch: draft.webFetch,
      braveSearch: {
        keySet: keySet(draft.braveSearch.key, fake.stored.braveSearch.keySet),
        apps: draft.braveSearch.apps,
      },
      memory: { ...fake.stored.memory, apps: draft.memory.apps },
      servers: draft.servers.map(({ key, ...server }) => {
        const now = fake.stored.servers.find(({ id }) => id === server.id);
        return {
          ...server,
          id: server.id ?? "new",
          keySet: keySet(key, now?.keySet),
          tools: now?.tools ?? null,
        };
      }),
    };
  };
  vi.stubGlobal("fetch", async (url: string, { method, body }: RequestInit) => {
    fake.asked.push(`${method} ${url}`);
    if (fake.refuses && method !== "GET")
      return Response.json({ error: "x", code: fake.refuses }, { status: 400 });
    if (method === "PUT") save(JSON.parse(String(body)) as ToolsDraft);
    if (method === "POST") {
      const { id } = JSON.parse(String(body)) as { id: string };
      const load = (one: McpServerView) => (one.id === id ? { ...one, tools: TOOLS } : one);
      fake.stored = { ...fake.stored, servers: fake.stored.servers.map(load) };
    }
    return Response.json(fake.stored);
  });
  return fake;
}

function show() {
  render(<ToolsCard apiBase="/ai" t={translator("en")} />);
  return userEvent.setup();
}

const source = async (name: string) => within(await screen.findByRole("region", { name }));

describe("the built-in tools", () => {
  it("start off, and a switch saves itself and nothing else", async () => {
    const fake = service(EMPTY);
    const user = show();
    const web = await source("Web Fetch");
    const one = web.getByRole("switch", { name: "OrgMe may use Web Fetch" });
    expect(one).not.toBeChecked();
    await user.click(one);
    expect(await web.findByText("Saved.")).toBeVisible();
    expect(one).toBeChecked();
    expect(fake.stored).toEqual({ ...EMPTY, webFetch: { apps: ["orgme"] } });
  });

  it("need a key for Brave Search, and name the host that gets the words", async () => {
    const fake = service(EMPTY);
    const user = show();
    const brave = await source("Brave Search");
    expect(brave.getByText(/Your words go to api\.search\.brave\.com/)).toBeVisible();
    expect(brave.getByRole("switch")).toBeDisabled();
    await user.type(brave.getByLabelText("Key of Brave Search"), " new-key {Enter}");
    expect(await brave.findByText(/A key is stored/)).toBeVisible();
    expect(fake.saved.at(-1)?.braveSearch.key).toBe("new-key");
    expect(brave.getByLabelText("Key of Brave Search")).toHaveValue("");
    await user.click(brave.getByRole("switch"));
    await user.click(brave.getByRole("button", { name: "Remove the stored key" }));
    expect(await brave.findByText(/Type a key first/)).toBeVisible();
    expect(brave.getByLabelText("Key of Brave Search")).toHaveFocus();
    expect(fake.stored.braveSearch).toEqual({ keySet: false, apps: [] });
  });

  it("keep a typed key that was not saved", async () => {
    const fake = service(EMPTY);
    fake.refuses = "key-wrong";
    const user = show();
    const brave = await source("Brave Search");
    await user.type(brave.getByLabelText("Key of Brave Search"), "new-key{Enter}");
    expect(await brave.findByText(/a character that no key has/)).toBeVisible();
    expect(brave.getByLabelText("Key of Brave Search")).toHaveValue("new-key");
  });

  it("say when there is no folder for the memory", async () => {
    service({ ...EMPTY, memory: { available: false, apps: [] } });
    show();
    const memory = await source("Memory");
    expect(memory.getByRole("switch")).toBeDisabled();
    expect(memory.getByText(/has no folder for the notes/)).toBeVisible();
  });

  it("keep what another page saved in the meantime", async () => {
    const fake = service(EMPTY);
    const user = show();
    const memory = await source("Memory");
    fake.stored = { ...fake.stored, servers: [NOTES] };
    await user.click(memory.getByRole("switch"));
    expect(await screen.findByRole("region", { name: "notes" })).toBeVisible();
    expect(fake.stored.servers).toEqual([NOTES]);
  });

  it("show the reason of a refusal and turn the switch back", async () => {
    const fake = service(EMPTY);
    fake.refuses = "too-many-tools";
    const user = show();
    const memory = await source("Memory");
    await user.click(memory.getByRole("switch"));
    expect(await memory.findByText(/at most 30 tools/)).toBeVisible();
    expect(memory.getByRole("switch")).not.toBeChecked();
  });
});

describe("an own server", () => {
  const form = async () => within(await screen.findByRole("form", { name: /Add your own/ }));

  it("is added with its name and address, and asked only by its button", async () => {
    const fake = service(EMPTY);
    const user = show();
    const add = await form();
    await user.type(add.getByLabelText("Short name"), "notes");
    await user.type(add.getByLabelText("Address"), "https://mcp.example/mcp");
    await user.click(add.getByRole("button", { name: "Add the server" }));
    expect(await add.findByText("notes is added. Load its tools now.")).toBeVisible();
    expect(add.getByLabelText("Short name")).toHaveValue("");
    expect(fake.saved.at(-1)?.servers).toEqual([
      { name: "notes", url: "https://mcp.example/mcp", key: null, apps: [] },
    ]);
    expect(fake.asked).not.toContain("POST /ai/settings/tools/load");

    const notes = await source("notes");
    expect(notes.getByRole("switch")).toBeDisabled();
    await user.click(notes.getByRole("button", { name: "Load the tools from mcp.example" }));
    expect(await notes.findByText("2 tools", { selector: "summary" })).toBeVisible();
    await user.click(notes.getByText("2 tools", { selector: "summary" }));
    expect(notes.getByText(/Finds <b>a<\/b> note\./)).toBeVisible();
    await user.click(notes.getByRole("switch", { name: "OrgMe may use notes" }));
    expect(await notes.findByText("Saved.")).toBeVisible();
    expect(fake.stored.servers[0].apps).toEqual(["orgme"]);
  });

  it("is not sent with a wrong name or without an address", async () => {
    const fake = service(EMPTY);
    const user = show();
    const add = await form();
    await user.type(add.getByLabelText("Short name"), "My Notes");
    await user.click(add.getByRole("button", { name: "Add the server" }));
    expect(add.getByText(/^The name has 1 to 15 small letters/)).toBeVisible();
    expect(add.getByLabelText("Short name")).toBeInvalid();
    expect(add.getByText("Type the web address of the server.")).toBeVisible();
    expect(fake.saved).toEqual([]);
  });

  it("keeps the typed values when the service refuses them", async () => {
    const fake = service(EMPTY);
    fake.refuses = "key-needs-https";
    const user = show();
    const add = await form();
    await user.type(add.getByLabelText("Short name"), "notes");
    await user.type(add.getByLabelText("Address"), "http://mcp.example");
    await user.click(add.getByRole("button", { name: "Add the server" }));
    expect(await add.findByText(/only over https/)).toBeVisible();
    expect(add.getByLabelText("Address")).toHaveValue("http://mcp.example");
    expect(add.getByLabelText("Address")).toBeInvalid();
    expect(add.getByLabelText("Short name")).toBeValid();
  });

  it("says which server did not answer", async () => {
    const fake = service({ ...EMPTY, servers: [NOTES] });
    fake.refuses = "provider-error";
    const user = show();
    const notes = await source("notes");
    await user.click(notes.getByRole("button", { name: /^Load the tools/ }));
    expect(await notes.findByText(/mcp\.example did not answer as an MCP server/)).toBeVisible();
  });

  it("goes away with its key, and the focus moves to the form", async () => {
    const fake = service({ ...EMPTY, servers: [{ ...NOTES, keySet: true }] });
    const user = show();
    const notes = await source("notes");
    await user.click(notes.getByRole("button", { name: "Remove notes and its key" }));
    const add = await form();
    await vi.waitFor(() => expect(add.getByLabelText("Short name")).toHaveFocus());
    expect(screen.queryByRole("region", { name: "notes" })).toBeNull();
    expect(fake.stored.servers).toEqual([]);
  });

  it("gets a new key without a change of the rest", async () => {
    const server = { ...NOTES, tools: TOOLS, apps: ["orgme" as const] };
    const fake = service({ ...EMPTY, servers: [server] });
    const user = show();
    const notes = await source("notes");
    await user.type(notes.getByLabelText(/^Key/), "new-key");
    await user.tab();
    expect(await notes.findByText(/A key is stored/)).toBeVisible();
    expect(fake.saved.at(-1)?.servers[0]).toMatchObject({ key: "new-key", apps: ["orgme"] });
  });
});

it("says when the tools cannot be read, and loads them again", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ error: "x", code: "settings-file" }, { status: 500 }),
  );
  const user = show();
  expect(await screen.findByText(/cannot read or write tools\.json/)).toBeVisible();
  service(EMPTY);
  await user.click(screen.getByRole("button", { name: "Load again" }));
  expect(await screen.findByRole("region", { name: "Web Fetch" })).toBeVisible();
});

it("has a text for each code of the service", () => {
  for (const code of [...SETTINGS_ERROR_CODES, ...TOOLS_ERROR_CODES])
    expect(isTextKey(`code_${code}`)).toBe(true);
});
