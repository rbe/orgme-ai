// id: ADR-2027-01-01-enk
import { toolListProblems } from "@rbe/orgme-contract";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { OutboundRequest } from "./outbound.ts";
import { answerAs, withoutSession, type Ran } from "./testing/fakeMcpServer.ts";
import {
  fakeProvider,
  json,
  ON_THE_MACHINE,
  sendToHost,
  type FakeProvider,
} from "./testing/fakeProvider.ts";
import { tempFolder } from "./testing/tempFolder.ts";
import { ToolBox } from "./toolBox.ts";
import { emptyTools, writeTools, type ToolSettings } from "./toolSettings.ts";

const NOTES = { name: "notes", url: "https://mcp.example/mcp", key: "secret-key", apps: [] };

let host: FakeProvider;
let asked: OutboundRequest[];
let ran: Ran;

beforeAll(async () => {
  host = await fakeProvider();
});
beforeEach(() => {
  asked = [];
  ran = [];
});
afterAll(() => host.close());

const signal = () => AbortSignal.timeout(5000);

function toolBox(settings: Partial<ToolSettings> = {}, hasMemory = true) {
  const settingsFolder = tempFolder();
  writeTools(settingsFolder, { ...emptyTools(), ...settings });
  return new ToolBox({
    settingsFolder,
    memoryFolder: hasMemory ? tempFolder() : null,
    send: sendToHost(host, asked),
    facts: ON_THE_MACHINE,
  });
}

/** What the page sends back after it read the tools. */
function draftOf(box: ToolBox) {
  const { webFetch, braveSearch, memory, servers } = box.settings();
  return {
    webFetch,
    braveSearch: { apps: braveSearch.apps },
    memory: { apps: memory.apps },
    servers: servers.map(({ id, name, url, apps }) => ({ id, name, url, apps })),
  };
}

const ON = { apps: ["orgme" as const] };
const names = (box: ToolBox) => box.list("orgme").tools.map(({ name }) => name);

describe("the list of an app", () => {
  it("is empty at the start", () => {
    expect(names(toolBox())).toEqual([]);
  });

  it("holds only what is on for this app, and asks no host", () => {
    const box = toolBox({ webFetch: ON, braveSearch: { key: "k", ...ON }, memory: ON });
    expect(names(box)).toEqual([
      "web_fetch",
      "brave_search",
      "memory_find",
      "memory_read",
      "memory_add",
      "memory_replace",
      "memory_delete",
    ]);
    expect(toolListProblems(box.list("orgme"))).toEqual([]);
    expect(box.list("ernaehrung")).toEqual({ tools: [] });
    expect(asked).toEqual([]);
  });

  it("leaves out Brave Search without a key and the memory without a folder", () => {
    expect(names(toolBox({ braveSearch: { key: null, ...ON }, memory: ON }, false))).toEqual([]);
  });
});

describe("an own server", () => {
  async function withNotes() {
    answerAs(host, withoutSession(ran));
    const box = toolBox();
    const [{ id }] = box.saveSettings({ ...draftOf(box), servers: [NOTES] }).servers;
    await box.load({ id }, signal());
    return { box, id };
  }

  it("is asked for its tools only by the button, and gets a switch then", async () => {
    answerAs(host, withoutSession(ran));
    const box = toolBox();
    const [server] = box.saveSettings({ ...draftOf(box), servers: [NOTES] }).servers;
    expect(server.tools).toBeNull();
    expect(asked).toEqual([]);
    const [loaded] = (await box.load({ id: server.id }, signal())).servers;
    expect(loaded.tools).toMatchObject([
      { name: "notes_echo_text", description: "Answers the text.", kind: "read" },
      { name: "notes_fail", description: "Fails.", kind: "delete" },
    ]);
    expect(names(box)).toEqual([]);
    const draft = draftOf(box);
    box.saveSettings({ ...draft, servers: [{ ...draft.servers[0], ...ON }] });
    asked.length = 0;
    expect(names(box)).toEqual(["notes_echo_text", "notes_fail"]);
    expect(asked).toEqual([]);
  });

  it("runs a tool only after the owner confirmed the call", async () => {
    const { box } = await withNotes();
    const draft = draftOf(box);
    box.saveSettings({ ...draft, servers: [{ ...draft.servers[0], ...ON }] });
    asked.length = 0;
    const call = (byOwner: boolean) =>
      box.call("orgme", "notes_echo_text", { text: "x" }, byOwner, signal());
    await expect(call(false)).rejects.toMatchObject({ status: 403, code: "owner-action-missing" });
    expect(asked).toEqual([]);
    expect(await call(true)).toEqual({ text: "heard x", failed: false });
  });

  it("keeps its old tools when it does not answer", async () => {
    const { box, id } = await withNotes();
    host.reply(json({}, 500));
    await expect(box.load({ id }, signal())).rejects.toMatchObject({
      code: "provider-error",
      message: "The host of the tool answered with an error.",
    });
    expect(box.settings().servers[0].tools).toHaveLength(2);
    await expect(box.load({ id: "gone" }, signal())).rejects.toMatchObject({ status: 404 });
  });

  it("does not come back when the owner removed it while it answered", async () => {
    const box = toolBox();
    const [{ id }] = box.saveSettings({ ...draftOf(box), servers: [NOTES] }).servers;
    const answer = withoutSession(ran);
    answerAs(host, async (request) => {
      box.saveSettings({ ...draftOf(box), servers: [] });
      return answer(request);
    });
    await expect(box.load({ id }, signal())).rejects.toMatchObject({ status: 404 });
    expect(box.settings().servers).toEqual([]);
  });
});

describe("the limits", () => {
  const manyTools = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      name: `t${index}`,
      inputSchema: { type: "object" as const },
    }));
  const server = (count: number) => ({
    ...NOTES,
    id: "1",
    key: null,
    tools: manyTools(count),
  });

  it("refuses a switch that gives an app more than 30 tools", () => {
    const box = toolBox({ servers: [server(26)] });
    const draft = draftOf(box);
    const servers = [{ ...draft.servers[0], ...ON }];
    expect(box.saveSettings({ ...draft, servers }).servers[0].apps).toEqual(["orgme"]);
    expect(() => box.saveSettings({ ...draft, servers, memory: ON })).toThrow(
      expect.objectContaining({ status: 400, code: "too-many-tools" }),
    );
    expect(names(box)).toHaveLength(26);
  });

  it("cuts a list that a person made too long in the file", () => {
    const box = toolBox({ servers: [{ ...server(40), ...ON }] });
    expect(toolListProblems(box.list("orgme"))).toEqual([]);
  });

  const onlyServer = { servers: [{ ...server(1), ...ON }] };
  it.each([
    ["brave_search", { braveSearch: { key: "k", ...ON } }],
    ["notes_t0", onlyServer],
  ])("end a call of %s after 25 seconds", async (name, settings) => {
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((limit) => {
      expect(limit).toBe(25_000);
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("late", "TimeoutError")), 20);
      return controller.signal;
    });
    onTestFinished(() => timeout.mockRestore());
    host.reply(() => undefined);
    const running = new AbortController().signal;
    await expect(
      toolBox(settings).call("orgme", name, { query: "x" }, true, running),
    ).rejects.toMatchObject({
      status: 502,
      code: "unreachable",
      message: "The host of the tool does not answer.",
    });
  });

  it("cut the text of a tool at 20,000 characters", async () => {
    host.reply(json({ web: { results: [{ description: "x".repeat(30_000) }] } }));
    const box = toolBox({ braveSearch: { key: "k", ...ON } });
    const { text } = await box.call("orgme", "brave_search", { query: "x" }, true, signal());
    expect(text).toHaveLength(20_000);
    expect(text).toMatch(/ \[shortened\]$/);
  });
});

it("sends no key without https, also when a person wrote it into the file", async () => {
  const wrong = { ...NOTES, id: "1", url: "http://mcp.example/mcp", tools: null };
  const box = toolBox({ servers: [wrong] });
  await expect(box.load({ id: "1" }, signal())).rejects.toMatchObject({ code: "key-needs-https" });
  expect(asked).toEqual([]);
});

it("runs a tool of the machine without the owner, and no tool that is off or unknown", async () => {
  const box = toolBox({ memory: ON });
  const call = (name: string, args: unknown) => box.call("orgme", name, args, false, signal());
  expect(await call("memory_add", { name: "a", text: "b" })).toMatchObject({ failed: false });
  await expect(call("web_fetch", {})).rejects.toMatchObject({ status: 404 });
  await expect(call("memory_add", "text")).rejects.toMatchObject({ status: 400 });
});
